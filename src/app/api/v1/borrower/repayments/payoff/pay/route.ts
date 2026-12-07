// POST /api/v1/borrower/repayments/payoff/pay — pay off the loan against today's quote.
// Body: { agreementId, quoteHash }. The quote is recomputed server-side; a different hash (terms changed
// or the IST day rolled over) → 409 QUOTE_STALE. Production → 423. Sandbox → 409
// PREPAYMENT_POLICY_NOT_APPROVED until the prepayment and waiver policies are approved (no money moves).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { buildPayoffQuote } from '@/lib/collections/payoff';
import { payoffErrorResponse } from '../http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const b = await req.json().catch(() => ({}));
    if (FinancialExecutionGate.getEnvironment() === 'production') {
      FinancialExecutionGate.assertOperationAllowed('COLLECTION');
      throw new Error('LIVE_COLLECTION_NOT_CONFIGURED: no licensed collection adapter is configured; live payoff is blocked.');
    }
    const quote = await buildPayoffQuote({ agreementId: String(b.agreementId ?? ''), borrowerParticipantId: borrowerId });
    if (typeof b.quoteHash !== 'string' || b.quoteHash !== quote.quoteHash) {
      throw new Error('QUOTE_STALE: the payoff quote has changed or expired; request a new quote.');
    }
    throw new Error(`PREPAYMENT_POLICY_NOT_APPROVED: early payoff cannot be collected yet — ${quote.blockers.map((x) => x.code).join(', ')}. No money has moved.`);
  } catch (err) {
    return payoffErrorResponse(err);
  }
}
