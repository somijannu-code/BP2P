import { NextRequest, NextResponse } from 'next/server';
import { LoanSettlementService } from '@/lib/servicing/settlement';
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
    // Settlement execution and quotes require OPERATIONS, ADMIN, or BORROWER (for quote generation)
    const body = await request.json();
    const { action, waiverPaise = 0, quoteUuid, paymentAmountPaise, transactionId } = body;

    if (action === 'GENERATE_QUOTE') {
      const quote = await LoanSettlementService.generateSettlementQuote(
        loanId,
        BigInt(waiverPaise),
        7
      );
      const safeQuote = JSON.parse(
        JSON.stringify(quote, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({
        success: true,
        message: 'Settlement quote generated successfully',
        data: safeQuote,
      });
    }

    if (action === 'EXECUTE_SETTLEMENT') {
      RBACGuard.assertFinancialMutationAllowed(auth);

      if (!quoteUuid || !paymentAmountPaise) {
        return NextResponse.json(
          { success: false, error: 'quoteUuid and paymentAmountPaise are required' },
          { status: 400 }
        );
      }
      const txnId = transactionId || `TXN-SETTLE-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const settlement = await LoanSettlementService.executeFinalSettlement(
        loanId,
        quoteUuid,
        BigInt(paymentAmountPaise),
        txnId
      );
      const safeSettlement = JSON.parse(
        JSON.stringify(settlement, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
      );
      return NextResponse.json({
        success: true,
        message: 'Loan successfully settled and balance cleared',
        data: safeSettlement,
      });
    }

    return NextResponse.json(
      { success: false, error: 'Invalid action. Supported: GENERATE_QUOTE, EXECUTE_SETTLEMENT' },
      { status: 400 }
    );
  } catch (error: any) {
    return RBACGuard.handleAuthError(error);
  }
}
