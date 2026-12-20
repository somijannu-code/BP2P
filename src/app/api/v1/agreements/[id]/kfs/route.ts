// GET /api/v1/agreements/[id]/kfs — Key Fact Statement for this agreement's actual terms (Phase 73).
// The borrower of the agreement, or staff (operations, compliance, admin). Lenders and other borrowers: 404.
import { NextRequest } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { buildAgreementKfs } from '@/lib/borrower/kfs';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return json({ success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' }, 401);
    }
    const kfs = await buildAgreementKfs(String(id));
    if (!kfs) return json({ success: false, code: 'NOT_FOUND', error: 'Agreement not found.' }, 404);
    const isStaff = auth.isOperations || auth.isCompliance || auth.role === 'ADMIN';
    if (!isStaff) {
      if (!auth.isBorrower) return json({ success: false, code: 'NOT_FOUND', error: 'Agreement not found.' }, 404);
      const db = await PostgresConnectionManager.getClient();
      const me = (await db.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [authUserId])).rows[0];
      if (!me?.participant_id || String(me.participant_id) !== kfs.borrowerId) {
        return json({ success: false, code: 'NOT_FOUND', error: 'Agreement not found.' }, 404);
      }
    }
    return json({ success: true, kfs });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
