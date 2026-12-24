// =============================================================================
// Bankscart Loan Request Submit API Route
// POST /api/v1/loan-requests/[id]/submit -> Submits loan request with statutory consent
// Phase 20: Pre-flight Eligibility Gates, Versioning & Statutory Consent Capture
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';
import { missingDeclarations } from '@/lib/loan-request/declarations';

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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to submit request.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const consentAccepted = Boolean(body.consentAccepted);

    if (!consentAccepted) {
      return NextResponse.json(
        {
          success: false,
          code: 'CONSENT_REQUIRED',
          error: 'Affirmative statutory consent declaration is mandatory before submission.',
        },
        { status: 400 }
      );
    }

    // F65-24: each declaration must be ticked, and the borrower must state (again, at submission) what they
    // owe on other P2P platforms — 0 is a valid answer, a missing answer is not.
    const missing = missingDeclarations(body.declarations);
    const amount = body.declaredOtherP2pOutstandingPaise;
    if (amount === undefined || amount === null || amount === '') missing.push('P2P_OTHER_PLATFORMS_AMOUNT');
    if (missing.length > 0) {
      return NextResponse.json(
        { success: false, code: 'DECLARATION_REQUIRED', missing, error: `Please accept every declaration and state your outstanding P2P borrowing elsewhere. Missing: ${missing.join(', ')}.` },
        { status: 400 }
      );
    }

    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: params.id,
      authUserId,
      consentAccepted,
      declarations: body.declarations,
      declarationsVersion: typeof body.declarationsVersion === 'string' ? body.declarationsVersion : '',
      declaredOtherP2pOutstandingPaise: String(amount),
    });

    return NextResponse.json({
      success: true,
      message: 'Loan request successfully submitted for operations review.',
      loanRequest: serializeWithBigInt(submitted),
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const msg = err.message || 'Submission failed';
    const declCode = (/^(DECLARATION_REQUIRED|DECLARATIONS_VERSION_MISMATCH|INVALID_DECLARED_AMOUNT):/.exec(msg) || [])[1];
    if (declCode) {
      return NextResponse.json(
        { success: false, code: declCode, error: msg.replace(/^[A-Z_]+:\s*/, '') },
        { status: declCode === 'DECLARATIONS_VERSION_MISMATCH' ? 409 : 400 }
      );
    }
    const isIdor = msg.includes('FORBIDDEN_IDOR');
    const isCap = msg.includes('Statutory Limit Breach');
    const isGate = msg.includes('Eligibility Gate Failure') || msg.includes('Cannot re-submit') || isCap;
    return NextResponse.json(
      {
        success: false,
        code: isIdor ? 'FORBIDDEN_IDOR' : isCap ? 'STATUTORY_CAP_EXCEEDED' : isGate ? 'ELIGIBILITY_GATE_FAILED' : 'INTERNAL_ERROR',
        error: redactInternal(msg),
      },
      { status: isIdor ? 403 : isGate ? 400 : 500 }
    );
  }
}
