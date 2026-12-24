// =============================================================================
// Bankscart Loan Request Resubmit Returned Request API Route
// POST /api/v1/loan-requests/[id]/resubmit -> Borrower resubmits returned request
// Phase 20: Borrower Loan Request & Application Lifecycle Foundation
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { parsePositivePaise } from '@/lib/financial/parse-paise';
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
    if (!body.correctionExplanation || typeof body.correctionExplanation !== 'string' || body.correctionExplanation.trim().length < 5) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'correctionExplanation (minimum 5 characters) is required.' },
        { status: 400 }
      );
    }

    let requestedAmountPaise: bigint | undefined;
    if (body.requestedAmountPaise !== undefined && body.requestedAmountPaise !== null && body.requestedAmountPaise !== '') {
      const parsed = parsePositivePaise(body.requestedAmountPaise);
      if (parsed === null) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: 'requestedAmountPaise must be a positive whole integer.' },
          { status: 400 }
        );
      }
      requestedAmountPaise = parsed;
    }
    const requestedTenureMonths = body.requestedTenureMonths
      ? parseInt(body.requestedTenureMonths, 10)
      : undefined;

    const resubmitted = await BorrowerLoanRequestService.resubmitReturnedRequest({
      loanRequestId: params.id,
      authUserId,
      requestedAmountPaise,
      requestedTenureMonths,
      loanPurpose: body.loanPurpose,
      correctionExplanation: body.correctionExplanation.trim(),
    });

    return NextResponse.json({
      success: true,
      message: 'Loan request corrections resubmitted successfully; returned to review queue.',
      loanRequest: serializeWithBigInt(resubmitted),
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const msg = err.message || 'Resubmission failed';
    const isIdor = msg.includes('FORBIDDEN_IDOR');
    const isState = msg.includes('must be RETURNED_TO_BORROWER');
    const isClient = msg.includes('violates statutory cap');
    return NextResponse.json(
      {
        success: false,
        code: isIdor ? 'FORBIDDEN_IDOR' : isState ? 'INVALID_STATE' : isClient ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      { status: isIdor ? 403 : isState ? 409 : isClient ? 400 : 500 }
    );
  }
}
