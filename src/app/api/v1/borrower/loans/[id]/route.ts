// GET /api/v1/borrower/loans/[id] — one of the signed-in borrower's own loans with its EMI schedule (Phase 71).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { getBorrowerLoan } from '@/lib/collections/views';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    const result = await getBorrowerLoan(String(borrowerId), String(id));
    if (!result) return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Loan not found.' }, { status: 404 });
    return NextResponse.json(serialize({ success: true, ...result }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
