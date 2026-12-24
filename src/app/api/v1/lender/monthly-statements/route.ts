// GET /api/v1/lender/monthly-statements — the signed-in lender's own monthly statements, newest first (Phase 94).
// Before migration 081 the list says it is not ready instead of failing.
import { NextRequest } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';
import { listMonthlyStatements, statementsReady } from '@/lib/lender/monthly-statement';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['LENDER']);
    const lenderId = await requireLenderParticipantId(resolveActorUserId(auth));
    const db = await PostgresConnectionManager.getClient();
    const ready = await statementsReady(db);
    return json({ success: true, ready, statements: ready ? await listMonthlyStatements(db, String(lenderId)) : [] });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
