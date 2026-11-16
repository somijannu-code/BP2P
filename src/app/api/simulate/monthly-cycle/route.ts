import { NextResponse } from 'next/server';
import { simulateMonthlyCycle, getUser, getWallet, getTransactions } from '@/lib/db';

export async function POST() {
  try {
    const result = simulateMonthlyCycle();
    const user = getUser();
    const wallet = getWallet(user.id);
    const transactions = getTransactions(user.id);

    return NextResponse.json({
      success: true,
      result,
      wallet,
      transactions,
      message: `Simulated monthly EMI cycle. Credited ₹${result.totalPaidOut.toLocaleString('en-IN')} across active borrower loans.`,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
