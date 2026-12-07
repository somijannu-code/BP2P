// GET /api/v1/borrower/repayments/payoff?agreementId= — early payoff quote for the signed-in borrower's
// own disbursed loan. Valid until the end of the IST day; bound by quoteHash. Currently not payable:
// see `blockers` (prepayment and waiver policies not approved).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { buildPayoffQuote } from '@/lib/collections/payoff';
import { serialize } from '@/lib/disbursement/http';
import { payoffErrorResponse } from './http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const agreementId = req.nextUrl.searchParams.get('agreementId') || '';
    return NextResponse.json(serialize({ success: true, quote: await buildPayoffQuote({ agreementId, borrowerParticipantId: borrowerId }) }));
  } catch (err) {
    return payoffErrorResponse(err);
  }
}
