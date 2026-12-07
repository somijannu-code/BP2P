// POST /api/v1/operations/collections/[id]/distribute — checker pays each lender's share of a borrower
// repayment out of the Borrowers' Escrow (Phase 65J). Idempotent; the daily 17:30 IST job does the same.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { CollectionService } from '@/lib/collections/collection-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_CHECKER', 'ADMIN']);
    const actor = resolveActorUserId(auth);
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const summary = await CollectionService.distribute({ collectionId: id, actorUserId: actor, actorRole: auth.role });
    const r = await CollectionService.get(id);
    return NextResponse.json(serialize({ success: true, summary, ...r }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
