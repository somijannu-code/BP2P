// POST /api/v1/operations/reconciliation/sandbox-statement — SANDBOX ONLY: generate the simulated bank
// statement for an escrow account and day from the platform's sandbox movements (Phase 65H). 423 in production.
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
    const r = await EscrowReconService.generateSandboxStatement({
      escrowAccountId: String(b.escrowAccountId ?? ''), statementDate: String(b.statementDate ?? ''), actorUserId: actor, actorRole: auth.role,
      omitRefs: Array.isArray(b.omitRefs) ? b.omitRefs.map(String).slice(0, 100) : undefined,
    });
    return NextResponse.json(serialize({ success: true, ...r }), { status: 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
