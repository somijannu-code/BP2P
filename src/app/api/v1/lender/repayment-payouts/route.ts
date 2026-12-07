// GET /api/v1/lender/repayment-payouts — the signed-in lender's own repayment shares paid (or pending)
// from the Borrowers' Escrow (Phase 65K).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireLenderParticipantId } from '@/lib/funding/lender-identity';
import { listLenderRepaymentPayouts } from '@/lib/collections/views';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['LENDER']);
    const lenderId = await requireLenderParticipantId(resolveActorUserId(auth));
    return NextResponse.json(serialize({ success: true, payouts: await listLenderRepaymentPayouts(lenderId) }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
