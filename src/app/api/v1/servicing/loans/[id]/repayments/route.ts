import { NextRequest, NextResponse } from 'next/server';
import { RepaymentAllocationService } from '@/lib/servicing/allocation';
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

    const body = await request.json();
    const { amountPaise, chargesPaise = 0, transactionId, actorId = 'BORROWER_PORTAL' } = body;

    if (!amountPaise || BigInt(amountPaise) <= 0n) {
      return NextResponse.json({ success: false, error: 'Valid amountPaise is required' }, { status: 400 });
    }

    const txnId = transactionId || `TXN-REPAY-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const result = await RepaymentAllocationService.allocateRepayment({
      loanId: BigInt(loanId),
      paymentAmountPaise: BigInt(amountPaise),
      chargesDuePaise: BigInt(chargesPaise),
      providerTransactionId: txnId,
      allocatedBy: actorId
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
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to allocate repayment' },
      { status: 500 }
    );
  }
}
