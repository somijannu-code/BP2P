// =============================================================================
// Simulated Repayment Reversal API Route
// POST /api/v1/servicing/payments/[id]/reverse
// Phase 26: Simulated Repayment Reversal (Operations Checker / Admin Only)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentService } from '@/lib/servicing/repayment-service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    // Maker cannot reverse without Checker authority!
    RBACGuard.requireRole(auth, ['OPERATIONS_CHECKER', 'ADMIN']);

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : 1);
    const actorRole = auth.role || 'OPERATIONS_CHECKER';

    const body = await req.json().catch(() => ({}));

    // Workstream A Security Hardening: Reject inline settlement proof bypass
    if (body.settlementProofReference !== undefined || body.manualReconciliationRef !== undefined) {
      return NextResponse.json(
        {
          success: false,
          code: 'ERR_INLINE_SETTLEMENT_REF_DEPRECATED',
          error:
            'Inline settlement reference bypass is prohibited. An approved reconciliation case ID must be provided via reconciliationCaseId.',
        },
        { status: 422 }
      );
    }

    const { reason, reconciliationCaseId } = body;

    if (!reason || reason.trim().length < 5) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_REVERSAL_REASON',
          error: 'A substantive reversal reason of at least 5 characters is required.',
        },
        { status: 400 }
      );
    }

    const paymentEventId = BigInt(params.id);

    const result = await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId,
      reason,
      actorUserId: BigInt(authUserId),
      actorRole,
      reconciliationCaseId: reconciliationCaseId ? BigInt(reconciliationCaseId) : undefined,
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        simulationNotice: 'SIMULATED_PAYMENT_REVERSAL — NO REAL MONEY MOVED',
        message: 'Simulated repayment successfully reversed and balances restored.',
        data: result,
      }),
      { status: 200 }
    );
  } catch (error: any) {
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'REVERSAL_FAILED',
        error: error.message,
      },
      { status: 400 }
    );
  }
}
