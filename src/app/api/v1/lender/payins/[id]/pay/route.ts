// POST /api/v1/lender/payins/[id]/pay — the lender pays their own commitment into the Lenders'
// Escrow Account (Phase 65D). An explicit per-loan action by the lender (Model A).
// Sandbox: simulated receipt from the lender's own verified bank account. Production: 423.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { LenderPayinService } from '@/lib/funding/payin-service';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['LENDER']);
    const actor = resolveActorUserId(auth);
    const limited = await throttle(req, THROTTLE_RULES.paymentAction, String(actor));
    if (limited) return limited;
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const lenderId = await requireLenderParticipantId(actor);
    const body = await req.json().catch(() => ({}));
    const r = await LenderPayinService.pay({
      payinId: id, lenderParticipantId: lenderId, authUserId: actor,
      idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
    });
    return NextResponse.json(serialize({ success: true, isExisting: r.isExisting, payin: r.payin }), { status: r.isExisting ? 200 : 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
