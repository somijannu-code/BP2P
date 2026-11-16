import { NextResponse } from 'next/server';
import { getUser, getWallet, createFmppInvestment } from '@/lib/db';

export async function POST(req: Request) {
  try {
    const { amount, tenureMonths, targetIrr } = await req.json();
    const numAmount = Number(amount);
    if (!numAmount || numAmount < 500) {
      return NextResponse.json({ success: false, error: 'Minimum investment in FMPP is ₹500' }, { status: 400 });
    }

    const user = getUser();
    const wallet = getWallet(user.id);
    if (numAmount > wallet.balance) {
      return NextResponse.json({ success: false, error: 'Insufficient wallet balance. Please add funds first.' }, { status: 400 });
    }

    const investment = createFmppInvestment(user.id, numAmount, Number(tenureMonths) || 12, Number(targetIrr) || 12.8);
    const updatedWallet = getWallet(user.id);

    return NextResponse.json({
      success: true,
      investment,
      wallet: updatedWallet,
      message: `Successfully invested ₹${numAmount.toLocaleString('en-IN')} in FMPP ${tenureMonths}M Plan.`,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
