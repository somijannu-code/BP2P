// GET  /api/v1/borrower/loans/[id]/cooling-off — can I exit this loan, and what would I repay? (Phase 73)
// POST /api/v1/borrower/loans/[id]/cooling-off — ask to exit within the cooling-off period: { reason? }
// Own loans only. The amount is principal + proportionate APR for the days used; no penalty.
import { NextRequest } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { coolingOffQuote, requestCoolingOffExit } from '@/lib/borrower/cooling-off';
import { borrowerFeatureErrorResponse, json } from '@/lib/borrower/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const quote = await coolingOffQuote(String(borrowerId), String(id));
    if (!quote) return json({ success: false, code: 'NOT_FOUND', error: 'Loan not found.' }, 404);
    return json({ success: true, quote });
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['BORROWER']);
    const authUserId = resolveActorUserId(auth);
    const borrowerId = await requireBorrowerParticipantId(authUserId);
    const b = await req.json().catch(() => ({}));
    const row = await requestCoolingOffExit({
      borrowerParticipantId: String(borrowerId), authUserId, agreementId: String(id),
      reason: typeof b.reason === 'string' ? b.reason : undefined,
    });
    return json({ success: true, request: { id: String(row.id), status: row.status, totalPayablePaise: String(row.total_payable_paise) } }, 201);
  } catch (err) {
    return borrowerFeatureErrorResponse(err);
  }
}
