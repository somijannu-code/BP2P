// GET /api/v1/admin/payment-help?status=OPEN|CLOSED — Phase 91: borrowers who told us they have trouble paying, oldest first.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { listPaymentHelp, paymentHelpReady } from '@/lib/servicing/payment-help';
import { PAYMENT_HELP_WORK_ROLES } from '@/lib/servicing/payment-help-policy';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COLLECTIONS', 'COMPLIANCE', 'GRO', 'AUDITOR']);
    const db = await PostgresConnectionManager.getClient();
    const schemaReady = await paymentHelpReady(db);
    const status = req.nextUrl.searchParams.get('status') === 'CLOSED' ? 'CLOSED' : 'OPEN';
    return NextResponse.json({ success: true, schemaReady, canWork: (PAYMENT_HELP_WORK_ROLES as readonly string[]).includes(auth.role), requests: schemaReady ? await listPaymentHelp(db, status) : [] }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
