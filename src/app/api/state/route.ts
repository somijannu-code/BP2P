import { NextRequest, NextResponse } from 'next/server';
import { getUser, getWallet, getFmppInvestments, getMarketplaceLoans, getTransactions } from '@/lib/db';
import { SessionManager } from '@/lib/auth/session';
import { UserRole } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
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

    const res = NextResponse.json({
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

    // Ensure client receives a cryptographically signed session cookie if not present or invalid
    const existingSession = SessionManager.parseSessionFromRequest(req);
    if (!existingSession.valid) {
      const activeRole = (user.activeRole || 'LENDER') as UserRole;
      const activeUserId = activeRole === 'BORROWER' ? '101' : activeRole === 'LENDER' ? '201' : '1';
      const token = SessionManager.createSessionToken(activeUserId, activeRole);
      res.cookies.set('ldc_session', token, {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        maxAge: 86400,
      });
    }

    return res;
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
