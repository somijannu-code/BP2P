// POST /api/v1/operations/disbursements/[id]/execute — executes an APPROVED disbursement (Phase 65C).
// Sandbox: simulated escrow transfer, agreement → DISBURSED, schedule anchored to the value date.
// Production: blocked by FinancialExecutionGate and the absence of a live escrow adapter.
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
    const r = await DisbursementService.execute({ disbursementId: id, actorUserId: actor, actorRole: auth.role });
    const failed = (r as any).failed;
    return NextResponse.json(
      serialize({ success: !failed, isExisting: r.isExisting, disbursement: r.disbursement, schedule: r.schedule ? { scheduleId: (r.schedule as any).schedule?.id, installments: (r.schedule as any).installments?.length } : null, ...(failed ? { code: failed === 'TRANSFER_STATUS_UNKNOWN' ? 'DISBURSEMENT_TRANSFER_STATUS_UNKNOWN' : 'DISBURSEMENT_TRANSFER_FAILED', error: failed === 'TRANSFER_STATUS_UNKNOWN' ? 'The bank has not confirmed this transfer. Do not retry or cancel: reconcile it against the bank statement.' : failed } : {}) }),
      { status: failed ? 502 : 200 }
    );
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
