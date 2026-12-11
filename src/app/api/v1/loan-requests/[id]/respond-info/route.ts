// =============================================================================
// Bankscart Loan Request Respond to Information Request API Route
// POST /api/v1/loan-requests/[id]/respond-info -> Borrower answers information request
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
    if (!body.responseNotes || typeof body.responseNotes !== 'string' || body.responseNotes.trim().length < 5) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'responseNotes (minimum 5 characters) is required.' },
        { status: 400 }
      );
    }

    const resubmitted = await BorrowerLoanRequestService.respondToInformationRequest({
      loanRequestId: params.id,
      authUserId,
      responseNotes: body.responseNotes.trim(),
      supplementaryDocuments: body.supplementaryDocuments,
    });

    return NextResponse.json({
      success: true,
      message: 'Information response submitted successfully; application returned to review queue.',
      loanRequest: serializeWithBigInt(resubmitted),
    });
  } catch (err: any) {
    const msg = err.message || 'Information response failed';
    const isIdor = msg.includes('FORBIDDEN_IDOR');
    const isState = msg.includes('must be ADDITIONAL_INFORMATION_REQUIRED');
    return NextResponse.json(
      {
        success: false,
        code: isIdor ? 'FORBIDDEN_IDOR' : isState ? 'INVALID_STATE' : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      { status: isIdor ? 403 : isState ? 409 : 500 }
    );
  }
}
