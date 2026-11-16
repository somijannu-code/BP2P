import { NextRequest, NextResponse } from 'next/server';
import { RepaymentAllocationService } from '@/lib/servicing/allocation';
import { RBACGuard } from '@/lib/auth/rbac';
import crypto from 'crypto';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const loanId = parseInt(params.id, 10);
    if (isNaN(loanId)) {
      return NextResponse.json({ success: false, error: 'Invalid loan ID' }, { status: 400 });
    }

    const auth = RBACGuard.extractAuth(request);
    // Strict RBAC Separation: Collections officers and Lenders cannot alter allocations or mutate ledger balances
    RBACGuard.assertFinancialMutationAllowed(auth);

    const body = await request.json();
    const { amountPaise, chargesPaise = 0, transactionId, actorId } = body;

    if (!amountPaise || BigInt(amountPaise) <= 0n) {
      return NextResponse.json({ success: false, error: 'Valid amountPaise is required' }, { status: 400 });
    }

    const assignedActor = actorId || auth.userId || 'OPS_SERVICING_PORTAL';
    const txnId = transactionId || `TXN-REPAY-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const result = await RepaymentAllocationService.allocateRepayment({
      loanId: BigInt(loanId),
      paymentAmountPaise: BigInt(amountPaise),
      chargesDuePaise: BigInt(chargesPaise),
      providerTransactionId: txnId,
      allocatedBy: assignedActor
    });

    const safeResult = JSON.parse(
      JSON.stringify(result, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: 'Repayment successfully allocated according to waterfall rules',
      data: safeResult
    });
  } catch (error: any) {
    return RBACGuard.handleAuthError(error);
  }
}
