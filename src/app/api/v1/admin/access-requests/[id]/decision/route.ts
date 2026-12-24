// POST /api/v1/admin/access-requests/[id]/decision — Phase 92: { decision: APPROVE | REJECT | WITHDRAW, reason }.
// Approve and reject: a different person from the requester, and never the person it is about. Which roles may decide
// depends on the kind of request (src/lib/staff/access-policy.ts). Withdraw: the requester only.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { AccessRequests } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    // Operations and makers may only withdraw their own request to lift a block; the service refuses the rest.
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER', 'OPERATIONS', 'OPERATIONS_MAKER']);
    const b = await req.json().catch(() => ({}));
    const out = await AccessRequests.decide(staffActor(req, auth), { requestId: id, decision: b?.decision, reason: b?.reason });
    return NextResponse.json({ success: true, ...out }, { headers: NO_STORE });
  } catch (err) {
    return accessErrorResponse(err);
  }
}
