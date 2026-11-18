import { NextRequest, NextResponse } from 'next/server';
import { getUser, getWallet, getFmppInvestments, getMarketplaceLoans, getTransactions } from '@/lib/db';
import { SessionManager } from '@/lib/auth/session';
import { UserRole } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const existingSession = SessionManager.parseSessionFromRequest(req);
    const devPersonaAllowed = SessionManager.isDevPersonaSwitchAllowed();

    // In staging/production, /api/state must NEVER auto-issue an unauthenticated session cookie
    // or expose unrestricted role escalation.
    if (!existingSession.valid && !devPersonaAllowed) {
      return NextResponse.json(
        {
          success: false,
          code: 'AUTHENTICATION_REQUIRED',
          error: 'Authentication required. Please sign in via /api/v1/auth/login.',
        },
        { status: 401 }
      );
    }

    const user = getUser();
    const wallet = getWallet(user.id);
    const fmppInvestments = getFmppInvestments(user.id);
    const marketplaceLoans = getMarketplaceLoans();
    const transactions = getTransactions(user.id);

    const myFundedLoans = marketplaceLoans
      .map((loan) => ({
        loan,
        investedAmount: loan.status === 'ACTIVE' ? 5000 : 0,
        recoveredPrincipal: loan.status === 'ACTIVE' ? 1250 : 0,
        interestEarned: loan.status === 'ACTIVE' ? 202.5 : 0,
      }))
      .filter((item) => item.investedAmount > 0);

    const res = NextResponse.json({
      success: true,
      user: {
        ...user,
        activeRole: existingSession.valid && existingSession.payload ? existingSession.payload.role : user.activeRole,
      },
      wallet,
      fmppInvestments,
      marketplaceLoans,
      myFundedLoans,
      transactions,
      authMode: devPersonaAllowed ? 'dev_persona' : 'staging_credentials',
      fineractStatus: {
        connected: false,
        mode: 'SIMULATED',
        fineractTenant: 'default',
      },
    });

    // Only issue automatic dev cookie when explicit dev persona switching is authorized
    if (!existingSession.valid && devPersonaAllowed) {
      const activeRole = (user.activeRole || 'LENDER') as UserRole;
      const activeUserId = activeRole === 'BORROWER' ? '101' : activeRole === 'LENDER' ? '201' : '1';
      const { csrfToken, csrfTokenHash } = SessionManager.generateCsrfToken();
      const token = SessionManager.createSessionToken(activeUserId, activeRole, 3600, {
        csrfTokenHash,
        authMethod: 'dev_persona',
      });
      SessionManager.setSessionCookies(res, token, csrfToken, 3600);
    }

    return res;
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
