// POST /api/v1/operations/disbursements/[id]/cancel — withdraw, reject or cancel a disbursement that
// has not settled (Phase 65E). Body: { reason } (≥ 10 characters). Moves no money.
// Requester may withdraw their own REQUESTED disbursement; a checker may reject REQUESTED or cancel APPROVED.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { DisbursementService } from '@/lib/disbursement/disbursement-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS', 'OPERATIONS_CHECKER', 'ADMIN']);
    const actor = resolveActorUserId(auth);
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const body = await req.json().catch(() => ({}));
    const r = await DisbursementService.cancel({ disbursementId: id, actorUserId: actor, actorRole: auth.role, reason: typeof body.reason === 'string' ? body.reason : '' });
    return NextResponse.json(serialize({ success: true, isExisting: r.isExisting, disbursement: r.disbursement }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
