// POST /api/v1/operations/reconciliation/statements — import bank statement lines for one escrow
// account and day (Phase 65H). Body: { escrowAccountId, statementDate, lines: [...] }. Duplicates skipped.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { EscrowReconService } from '@/lib/reconciliation/escrow-recon-service';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);
    const actor = resolveActorUserId(auth);
    const b = await req.json().catch(() => ({}));
    const r = await EscrowReconService.importStatement({
      escrowAccountId: String(b.escrowAccountId ?? ''), statementDate: String(b.statementDate ?? ''), lines: b.lines,
      source: 'BANK_FILE', actorUserId: actor, actorRole: auth.role,
    });
    return NextResponse.json(serialize({ success: true, ...r }), { status: 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
