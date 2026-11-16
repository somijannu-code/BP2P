import { NextResponse } from 'next/server';
import { getUser, getWallet, fundLoanDirectly } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const { loanId, amount } = await req.json();
    const numAmount = Number(amount);
    if (!numAmount || numAmount < 100) {
      return NextResponse.json({ success: false, error: 'Minimum funding amount is ₹100' }, { status: 400 });
    }

    const user = getUser();
    const wallet = getWallet(user.id);
    if (numAmount > wallet.balance) {
      return NextResponse.json({ success: false, error: 'Insufficient wallet balance.' }, { status: 400 });
    }

    const updatedLoan = fundLoanDirectly(user.id, loanId, numAmount);
    const updatedWallet = getWallet(user.id);

    return NextResponse.json({
      success: true,
      loan: updatedLoan,
      wallet: updatedWallet,
      message: `Funded ₹${numAmount.toLocaleString('en-IN')} towards ${updatedLoan.borrowerName}'s loan.`,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
