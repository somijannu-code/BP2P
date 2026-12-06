// GET /api/v1/lender/payins — the signed-in lender's own pay-ins (Phase 65D).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { LenderPayinService } from '@/lib/funding/payin-service';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['LENDER']);
    const lenderId = await requireLenderParticipantId(resolveActorUserId(auth));
    return NextResponse.json(serialize({ success: true, payins: await LenderPayinService.listForLender(lenderId) }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
