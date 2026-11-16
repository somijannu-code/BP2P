import { NextResponse } from 'next/server';
import { getUser, applyForLoan } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const { purpose, amount, tenureMonths } = await req.json();
    const numAmount = Number(amount);
    if (!numAmount || numAmount < 10000 || numAmount > 500000) {
      return NextResponse.json({ success: false, error: 'Loan amount must be between ₹10,000 and ₹5,00,000' }, { status: 400 });
    }

    const user = getUser();
    const loan = applyForLoan(user.borrowerId, user.name, purpose || 'Personal Requirement', numAmount, Number(tenureMonths) || 12);

    return NextResponse.json({
      success: true,
      loan,
      message: 'Loan application submitted successfully and listed on P2P marketplace for funding!',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
