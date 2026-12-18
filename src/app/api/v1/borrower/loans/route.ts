// GET /api/v1/borrower/loans — the signed-in borrower's disbursed loans (Phase 71).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { listBorrowerLoans } from '@/lib/collections/views';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    return NextResponse.json(serialize({ success: true, loans: await listBorrowerLoans(String(borrowerId)) }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
