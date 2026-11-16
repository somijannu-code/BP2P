import { NextResponse } from 'next/server';
import { getUser, getWallet, updateWalletBalance } from '@/lib/db';
import Database from 'better-sqlite3';
import path from 'path';

const db = new Database(path.join(process.cwd(), 'lendenclub_p2p.db'));

export async function POST(req: Request) {
  try {
    const { amount } = await req.json();
    const numAmount = Number(amount);
    if (!numAmount || numAmount <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid withdrawal amount' }, { status: 400 });
    }

    const user = getUser();
    const wallet = getWallet(user.id);
    if (numAmount > wallet.balance) {
      return NextResponse.json({ success: false, error: 'Insufficient available escrow balance' }, { status: 400 });
    }

    const updatedWallet = updateWalletBalance(user.id, -numAmount);

    db.prepare(`
      INSERT INTO transactions (id, userId, type, amount, status, referenceId, description, timestamp)
      VALUES (?, ?, 'WITHDRAWAL', ?, 'COMPLETED', ?, ?, ?)
    `).run(
      `tx_${Date.now()}`,
      user.id,
      numAmount,
      `IMPS-${Math.floor(10000000 + Math.random() * 90000000)}`,
      `Instant IMPS withdrawal to verified bank (${user.bankAccount})`,
      new Date().toISOString().replace('T', ' ').substring(0, 19)
    );

    return NextResponse.json({ success: true, wallet: updatedWallet });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
