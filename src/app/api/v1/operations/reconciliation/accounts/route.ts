// GET /api/v1/operations/reconciliation/accounts — escrow accounts (masked) and the environment, for the
// reconciliation screen (Phase 65K). Read-only; operations, compliance and audit.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { EscrowReconService } from '@/lib/reconciliation/escrow-recon-service';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { disbursementErrorResponse, serialize } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    resolveActorUserId(auth);
    return NextResponse.json(serialize({
      success: true,
      viewerRole: auth.role,
      environment: FinancialExecutionGate.getEnvironment() === 'production' ? 'PRODUCTION' : 'SANDBOX',
      today: istBusinessDate(),
      accounts: await EscrowReconService.listAccounts(),
    }));
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
