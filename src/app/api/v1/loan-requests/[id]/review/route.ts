// =============================================================================
// Bankscart Loan Request Operations Review API Route
// POST /api/v1/loan-requests/[id]/review -> Privileged Operations Review Actions
// Phase 20: Maker-Checker Dual Control, Anti-Self-Review & Overwrite Protection
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required for operations review.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Forbidden: Operations or Admin privileges required.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { action, notes, reason } = body;

    if (!action) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'action is required.' },
        { status: 400 }
      );
    }

    // 1. START_REVIEW
    if (action === 'START_REVIEW') {
      const updated = await BorrowerLoanRequestService.startOperationsReview(
        params.id,
        authUserId,
        auth.role
      );
      return NextResponse.json({
        success: true,
        message: 'Operations review started successfully.',
        loanRequest: serializeWithBigInt(updated),
      });
    }

    // 2. MAKER_RECOMMENDATION
    if (action === 'MAKER_RECOMMENDATION') {
      if (!auth.isMaker && auth.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ROLE', error: 'Forbidden: Maker role required for recommendations.' },
          { status: 403 }
        );
      }

      const validRecs = [
        'APPROVE_RECOMMENDATION',
        'DECLINE_RECOMMENDATION',
        'REQUEST_MORE_INFORMATION',
        'RETURN_TO_BORROWER',
      ];
      if (!validRecs.includes(body.recommendation)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: `Invalid recommendation. Allowed: ${validRecs.join(', ')}` },
          { status: 400 }
        );
      }

      const makerNote = reviewNoteText(notes);
      const makerNoteError = missingReviewNoteResponse(makerNote);
      if (makerNoteError) return makerNoteError;
      const updated = await BorrowerLoanRequestService.submitMakerRecommendation({
        loanRequestId: params.id,
        makerUserId: authUserId,
        makerRole: auth.role,
        recommendation: body.recommendation,
        notes: makerNote,
        requestedItems: body.requestedItems,
        returnReason: reason || body.returnReason,
      });

      return NextResponse.json({
        success: true,
        message: 'Maker recommendation recorded successfully.',
        loanRequest: serializeWithBigInt(updated),
      });
    }

    // 3. CHECKER_DECISION
    if (action === 'CHECKER_DECISION') {
      if (!auth.isChecker && auth.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ROLE', error: 'Forbidden: Checker role required for final decision.' },
          { status: 403 }
        );
      }

      const validDecisions = ['APPROVE_FOR_NEXT_STAGE', 'REJECT'];
      if (!validDecisions.includes(body.decision)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: `Invalid decision. Allowed: ${validDecisions.join(', ')}` },
          { status: 400 }
        );
      }

      const checkerNote = reviewNoteText(notes);
      const checkerNoteError = missingReviewNoteResponse(checkerNote);
      if (checkerNoteError) return checkerNoteError;
      const updated = await BorrowerLoanRequestService.submitCheckerDecision({
        loanRequestId: params.id,
        checkerUserId: authUserId,
        checkerRole: auth.role,
        decision: body.decision,
        notes: checkerNote,
        decisionReason: reviewNoteText(reason || body.decisionReason) || checkerNote,
        incomeExceptionReason: reviewNoteText(body.incomeExceptionReason) || undefined,
      });

      return NextResponse.json({
        success: true,
        message: 'Checker final decision recorded successfully.',
        loanRequest: serializeWithBigInt(updated),
      });
    }

    return NextResponse.json(
      { success: false, code: 'INVALID_ACTION', error: `Unknown review action '${action}'.` },
      { status: 400 }
    );
  } catch (err: any) {
    const msg = err.message || 'Review action failed';
    const isAntiSelf = msg.includes('ANTI_SELF_REVIEW_VIOLATION');
    const isDualControl = msg.includes('DUAL_CONTROL_VIOLATION') || msg.includes('SEGREGATION_OF_DUTIES_VIOLATION');
    const isAlreadyDecided = msg.includes('ALREADY_DECIDED');
    const isState = msg.includes('Cannot submit') || msg.includes('status');

    const incomeNotChecked = msg.startsWith('INCOME_NOT_CHECKED:');
    if (incomeNotChecked) {
      return NextResponse.json({ success: false, code: 'INCOME_NOT_CHECKED', error: redactInternal(msg.replace(/^INCOME_NOT_CHECKED:\s*/, '')) }, { status: 409 });
    }
    const status = (isAntiSelf || isDualControl) ? 403 : (isAlreadyDecided || isState) ? 409 : 400;

    return NextResponse.json(
      {
        success: false,
        code: isAntiSelf
          ? 'ANTI_SELF_REVIEW_VIOLATION'
          : isDualControl
          ? 'DUAL_CONTROL_VIOLATION'
          : isAlreadyDecided
          ? 'ALREADY_DECIDED'
          : 'REVIEW_ERROR',
        error: redactInternal(msg),
      },
      { status }
    );
  }
}
