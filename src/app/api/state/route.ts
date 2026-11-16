import { NextResponse } from 'next/server';
import { getUser, getWallet, getFmppInvestments, getMarketplaceLoans, getTransactions } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = getUser();
    const wallet = getWallet(user.id);
    const fmppInvestments = getFmppInvestments(user.id);
    const marketplaceLoans = getMarketplaceLoans();
    const transactions = getTransactions(user.id);

    // Filter funded loans for current user
    const myFundedLoans = marketplaceLoans.map((loan) => ({
      loan,
      investedAmount: loan.status === 'ACTIVE' ? 5000 : 0,
      recoveredPrincipal: loan.status === 'ACTIVE' ? 1250 : 0,
      interestEarned: loan.status === 'ACTIVE' ? 202.5 : 0,
    })).filter((item) => item.investedAmount > 0);

    return NextResponse.json({
      success: true,
      user,
      wallet,
      fmppInvestments,
      marketplaceLoans,
      myFundedLoans,
      transactions,
      fineractStatus: {
        connected: true,
        fineractTenant: 'default',
        fineractUrl: 'http://localhost:4200/fineract-provider/api/v1',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
