// GET /api/v1/admin/payment-help/flags — Phase 91: loan agreements with an open payment-help request, for the mark on
// collection screens. No names or messages.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { openPaymentHelpFlags } from '@/lib/servicing/payment-help';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS', 'COMPLIANCE', 'GRO', 'AUDITOR']);
    return NextResponse.json({ success: true, flags: await openPaymentHelpFlags(await PostgresConnectionManager.getClient()) }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
