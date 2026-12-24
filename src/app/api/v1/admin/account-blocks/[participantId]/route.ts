// GET /api/v1/admin/account-blocks/[participantId] — Phase 92: one customer's block now, its history, any open request to
// lift it, and who could approve one. Used by CustomerAccessControls on the borrower and lender pages.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { customerBlockView } from '@/lib/compliance/account-block-views';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ participantId: string }> }) {
  try {
    const { participantId } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'AUDITOR']);
    return NextResponse.json({ success: true, ...(await customerBlockView(staffActor(req, auth), participantId)) }, { headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}
