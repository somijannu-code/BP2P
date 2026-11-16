import { NextRequest, NextResponse } from 'next/server';
import { LoanSettlementService } from '@/lib/servicing/settlement';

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
    const { closureType = 'NORMAL_MATURITY', closedByUserId = 'OPERATIONS_OFFICER' } = body;

    const record = await LoanSettlementService.closeLoan(
      loanId,
      closureType,
      closedByUserId
    );

    const safeRecord = JSON.parse(
      JSON.stringify(record, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
    );

    return NextResponse.json({
      success: true,
      message: 'Loan successfully closed and No-Objection Certificate issued',
      data: safeRecord
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || 'Loan closure failed' },
      { status: 500 }
    );
  }
}
