// POST /api/v1/borrower/repayments/pay — the borrower pays an instalment into the Borrowers' Escrow
// Account from their own verified bank account (Phase 65J). Body: { installmentId, idempotencyKey, amountPaise? }
// (amountPaise optional: part-payment of 1 … outstanding paise; overpayment refused).
// Sandbox: simulated bank credit. Production: 423 (no live collection adapter).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { CollectionService } from '@/lib/collections/collection-service';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER']);
    const actor = resolveActorUserId(auth);
    const limited = await throttle(req, THROTTLE_RULES.paymentAction, String(actor));
    if (limited) return limited;
    const borrowerId = await requireBorrowerParticipantId(actor);
    const b = await req.json().catch(() => ({}));
    if (!/^\d+$/.test(String(b.installmentId ?? ''))) return NextResponse.json({ success: false, code: 'INVALID_PAYLOAD', error: 'installmentId is required.' }, { status: 400 });
    const r = await CollectionService.pay({ installmentId: String(b.installmentId), borrowerParticipantId: borrowerId, authUserId: actor, idempotencyKey: typeof b.idempotencyKey === 'string' ? b.idempotencyKey : '',
      amountPaise: b.amountPaise === undefined || b.amountPaise === null ? undefined : String(b.amountPaise) });
    return NextResponse.json(serialize({ success: true, isExisting: r.isExisting, collection: r.collection }), { status: r.isExisting ? 200 : 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
