// GET /api/v1/borrower/repayments/noc — the signed-in borrower's closed loans and their no-dues certificates.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { P2pLoanClosureService } from '@/lib/servicing/p2p-closure';
import { closureErrorResponse } from '../../../operations/loan-closures/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    return NextResponse.json({ success: true, certificates: await P2pLoanClosureService.nocsForBorrower(String(borrowerId)) });
  } catch (err) {
    return closureErrorResponse(err);
  }
}
