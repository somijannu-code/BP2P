// POST /api/v1/operations/reconciliation/items/[id]/propose — maker proposes a resolution. Body: { action: MARK_TRANSFER_SUCCESS | MARK_TRANSFER_FAILED | ACCEPT_WITH_EXPLANATION, notes ≥ 10 } (Phase 65H).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { EscrowReconService } from '@/lib/reconciliation/escrow-recon-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);
    const actor = resolveActorUserId(auth);
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const b = await req.json().catch(() => ({}));
    const item = await EscrowReconService.propose({ itemId: id, action: b.action, notes: typeof b.notes === 'string' ? b.notes : '', actorUserId: actor, actorRole: auth.role });
    return NextResponse.json(serialize({ success: true, item }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
