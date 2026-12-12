// POST /api/v1/operations/reconciliation/runs — reconcile one escrow account for one Indian business
// date (Phase 65H). Body: { escrowAccountId, businessDate }. Each run is numbered and kept.
// GET  ?escrowAccountId=&businessDate=&limit= — recent runs with open-item counts (Phase 65K). Read-only.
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
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS', 'OPERATIONS_CHECKER', 'ADMIN']);
    const actor = resolveActorUserId(auth);
    const b = await req.json().catch(() => ({}));
    const run = await EscrowReconService.run({ escrowAccountId: String(b.escrowAccountId ?? ''), businessDate: String(b.businessDate ?? ''), actorUserId: actor, actorRole: auth.role });
    return NextResponse.json(serialize({ success: true, run }), { status: 201 });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    resolveActorUserId(auth);
    const q = req.nextUrl.searchParams;
    const runs = await EscrowReconService.listRuns({
      escrowAccountId: q.get('escrowAccountId') || undefined, businessDate: q.get('businessDate') || undefined, limit: Number(q.get('limit') || 50),
    });
    return NextResponse.json(serialize({ success: true, runs }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
