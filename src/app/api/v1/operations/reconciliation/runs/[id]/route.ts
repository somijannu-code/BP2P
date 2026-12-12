// GET /api/v1/operations/reconciliation/runs/[id] — run with every matched item and exception (Phase 65H).
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { EscrowReconService } from '@/lib/reconciliation/escrow-recon-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    const viewer = resolveActorUserId(auth);
    if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, code: 'INVALID_ID' }, { status: 400 });
    const r = await EscrowReconService.getRun(id, viewer);
    if (!r) return NextResponse.json({ success: false, code: 'RECON_RUN_NOT_FOUND' }, { status: 404 });
    return NextResponse.json(serialize({ success: true, ...r }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
