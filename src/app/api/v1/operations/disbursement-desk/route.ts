// GET /api/v1/operations/disbursement-desk — agreements ready to fund or recently disbursed, with
// funding call, disbursement and next step (Phase 65F). Read-only; operations, compliance and audit.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { loadDisbursementDesk } from '@/lib/disbursement/desk';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    return NextResponse.json(serialize({ success: true, viewerRole: auth.role, rows: await loadDisbursementDesk(100, resolveActorUserId(auth)) }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
