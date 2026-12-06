// POST /api/v1/operations/disbursements/[id]/approve — independent checker approval (Phase 65C). Body: { notes }.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { DisbursementService } from '@/lib/disbursement/disbursement-service';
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
    const body = await req.json().catch(() => ({}));
    const d = await DisbursementService.approve({ disbursementId: id, checkerUserId: actor, checkerRole: auth.role, notes: typeof body.notes === 'string' ? body.notes : '' });
    return NextResponse.json(serialize({ success: true, disbursement: d }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
