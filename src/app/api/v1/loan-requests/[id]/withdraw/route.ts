// =============================================================================
// Bankscart Loan Request Withdrawal API Route
// POST /api/v1/loan-requests/[id]/withdraw -> Borrower voluntary withdrawal
// Phase 20: Borrower Loan Request & Application Lifecycle Foundation
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const withdrawn = await BorrowerLoanRequestService.withdrawRequest(
      params.id,
      authUserId,
      body.reason
    );

    return NextResponse.json({
      success: true,
      message: 'Loan request withdrawn successfully.',
      loanRequest: serializeWithBigInt(withdrawn),
    });
  } catch (err: any) {
    const msg = err.message || 'Withdrawal failed';
    const isIdor = msg.includes('FORBIDDEN_IDOR');
    const isTerminal = msg.includes('terminal state');
    return NextResponse.json(
      {
        success: false,
        code: isIdor ? 'FORBIDDEN_IDOR' : isTerminal ? 'INVALID_STATE' : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      { status: isIdor ? 403 : isTerminal ? 409 : 500 }
    );
  }
}
