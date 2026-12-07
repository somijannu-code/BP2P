// GET /api/v1/borrower/repayments/collections — the signed-in borrower's own repayments (Phase 65J).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { CollectionService } from '@/lib/collections/collection-service';
import { requireBorrowerParticipantId } from '@/lib/funding/lender-identity';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['BORROWER']);
    const borrowerId = await requireBorrowerParticipantId(resolveActorUserId(auth));
    return NextResponse.json(serialize({ success: true, collections: await CollectionService.listForBorrower(borrowerId) }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
