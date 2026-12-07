// GET /api/v1/borrower/repayments/installments — the signed-in borrower's own instalments on
// disbursed loans (Phase 65K). Used by the "Pay EMI" screen.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { listBorrowerInstallments } from '@/lib/collections/views';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    return NextResponse.json(serialize({ success: true, installments: await listBorrowerInstallments(borrowerId) }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
