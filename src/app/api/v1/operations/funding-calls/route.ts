// POST /api/v1/operations/funding-calls — operations maker opens the lenders' funding call for a
// PRE_DISBURSEMENT_READY agreement (Phase 65D). Body: { agreementId }. Idempotent per agreement.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { LenderPayinService } from '@/lib/funding/payin-service';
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
    const r = await LenderPayinService.openFundingCall({ agreementId: String(body.agreementId), actorUserId: actor, actorRole: auth.role });
    return NextResponse.json(serialize({ success: true, isExisting: r.isExisting, fundingCall: r.fundingCall }), { status: r.isExisting ? 200 : 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
