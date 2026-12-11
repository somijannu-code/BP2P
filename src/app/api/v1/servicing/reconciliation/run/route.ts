// =============================================================================
// Servicing Reconciliation API Route
// POST /api/v1/servicing/reconciliation/run
// Phase 26: Servicing Reconciliation Run & Anomaly Detection
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { ReconciliationService } from '@/lib/servicing/reconciliation-service';
import { requireExactRole, resolveActorUserId, authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'SYSTEM']);

    const authUserId = resolveActorUserId(auth);

    const result = await ReconciliationService.runReconciliation(BigInt(authUserId));

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        message:
          result.exceptions.length === 0
            ? 'Reconciliation completed with zero exceptions detected.'
            : `Reconciliation completed with ${result.exceptions.length} exception(s) detected.`,
        data: result,
      }),
      { status: 200 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'RECONCILIATION_FAILED',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
