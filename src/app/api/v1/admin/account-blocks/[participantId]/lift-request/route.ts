// POST /api/v1/admin/account-blocks/[participantId]/lift-request — Phase 92: { reason, keepNoNewBusiness? }: ask for a
// block to be lifted (or loosened to "no new business"). A different person approves it.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { AccessRequests } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ participantId: string }> }) {
  try {
    const { participantId } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const b = await req.json().catch(() => ({}));
    const request = await AccessRequests.liftBlock(staffActor(req, auth), { participantId, keepNoNewBusiness: b?.keepNoNewBusiness === true, reason: b?.reason });
    return NextResponse.json({ success: true, pendingApproval: true, request }, { status: 202, headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}
