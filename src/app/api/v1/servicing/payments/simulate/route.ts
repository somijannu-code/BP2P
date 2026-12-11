// =============================================================================
// Simulated Repayment Recording API Route
// POST /api/v1/servicing/payments/simulate
// Phase 26: Simulated Repayment Recording (Operations Maker Only)
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { RepaymentService } from '@/lib/servicing/repayment-service';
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

    // Borrowers and Lenders CANNOT self-record simulated payments!
    requireExactRole(auth, ['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS', 'SYSTEM']);

    const authUserId = resolveActorUserId(auth);
    const actorRole = auth.role;

    const body = await req.json();
    const {
      agreementId,
      installmentId,
      amountPaise,
      paymentDate,
      paymentReference,
      idempotencyKey,
      notes,
    } = body;

    if (!agreementId || !installmentId || !amountPaise || !paymentDate || !paymentReference || !idempotencyKey) {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_PAYLOAD',
          error: 'agreementId, installmentId, amountPaise, paymentDate, paymentReference, and idempotencyKey are required.',
        },
        { status: 400 }
      );
    }

    const result = await RepaymentService.recordSimulatedPayment({
      agreementId: BigInt(agreementId),
      installmentId: BigInt(installmentId),
      amountPaise: BigInt(amountPaise),
      paymentDate,
      paymentReference,
      idempotencyKey,
      actorUserId: BigInt(authUserId),
      actorRole,
      notes,
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        simulationNotice: 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED',
        message: result.isExisting
          ? 'Payment was already recorded with matching idempotency key.'
          : 'Simulated repayment successfully recorded and attributed to participating lenders.',
        data: result,
      }),
      { status: result.isExisting ? 200 : 201 }
    );
  } catch (error: any) {
    {
      const denied = authErrorResponse(error);
      if (denied) return denied;
    }
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'PAYMENT_RECORDING_FAILED',
        error: redactInternal(error.message),
      },
      { status: 400 }
    );
  }
}
