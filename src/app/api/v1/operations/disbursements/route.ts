// POST /api/v1/operations/disbursements — operations maker requests disbursement of a
// PRE_DISBURSEMENT_READY agreement (Phase 65C). Body: { agreementId, notes?, idempotencyKey }.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { DisbursementService } from '@/lib/disbursement/disbursement-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);
    const actor = resolveActorUserId(auth);
    const body = await req.json().catch(() => ({}));
    if (!body.agreementId || !/^\d+$/.test(String(body.agreementId))) {
      return NextResponse.json({ success: false, code: 'INVALID_PAYLOAD', error: 'agreementId is required.' }, { status: 400 });
    }
    const r = await DisbursementService.request({
      agreementId: String(body.agreementId), makerUserId: actor, makerRole: auth.role,
      notes: typeof body.notes === 'string' ? body.notes : undefined,
      idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : '',
    });
    return NextResponse.json(serialize({ success: true, isExisting: r.isExisting, disbursement: r.disbursement }), { status: r.isExisting ? 200 : 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
