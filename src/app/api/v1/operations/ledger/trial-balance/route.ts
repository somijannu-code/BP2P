// GET /api/v1/operations/ledger/trial-balance — trial balance, escrow positions and ledger controls
// (Phase 65G). Read-only; checkers, admin, compliance and audit.
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { escrowLedgerReport } from '@/lib/accounting/escrow-controls';
import { disbursementErrorResponse } from '@/lib/disbursement/http';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_CHECKER', 'ADMIN', 'COMPLIANCE', 'AUDITOR']);
    return NextResponse.json({ success: true, ...(await escrowLedgerReport()) });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
