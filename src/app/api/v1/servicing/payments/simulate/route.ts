// =============================================================================
// Simulated Repayment Recording API Route
// POST /api/v1/servicing/payments/simulate
// Phase 26: Simulated Repayment Recording (Operations Maker Only)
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

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    // Borrowers and Lenders CANNOT self-record simulated payments!
    RBACGuard.requireRole(auth, ['OPERATIONS_MAKER', 'ADMIN', 'OPERATIONS', 'SYSTEM']);

    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : 1);
    const actorRole = auth.role || 'OPERATIONS_MAKER';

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
    return NextResponse.json(
      {
        success: false,
        code: error.message.includes(':') ? error.message.split(':')[0] : 'PAYMENT_RECORDING_FAILED',
        error: error.message,
      },
      { status: 400 }
    );
  }
}
