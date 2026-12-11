// =============================================================================
// Bankscart Underwriting Maker-Checker Review API Route
// POST /api/v1/underwriting/review -> Privileged Underwriter Review Actions
// Phase 19: Dual Control, Segregation of Duties & Overwrite Protection
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { UnderwritingService } from '@/lib/underwriting/service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required for review action.' },
        { status: 401 }
      );
    }

    // Role verification: Must be operations, maker, checker, or admin
    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Forbidden: Underwriter or Operations privileges required.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { action, applicationId, recommendation, decision, notes, reason } = body;

    if (!applicationId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'applicationId is required.' },
        { status: 400 }
      );
    }

    if (!notes || typeof notes !== 'string' || notes.trim().length < 5) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Comprehensive reviewer notes (minimum 5 chars) are required.' },
        { status: 400 }
      );
    }

    // 1. MAKER RECOMMENDATION
    if (action === 'MAKER_RECOMMENDATION') {
      if (!auth.isMaker && auth.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ROLE', error: 'Forbidden: Maker role required to submit recommendation.' },
          { status: 403 }
        );
      }

      const validRecs = ['APPROVE_RECOMMENDATION', 'DECLINE_RECOMMENDATION', 'REQUEST_MORE_INFORMATION'];
      if (!validRecs.includes(recommendation)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: `Invalid recommendation. Allowed: ${validRecs.join(', ')}` },
          { status: 400 }
        );
      }

      const res = await UnderwritingService.submitMakerRecommendation({
        applicationId,
        makerUserId: authUserId,
        recommendation,
        notes: notes.trim(),
      });

      return NextResponse.json({
        success: true,
        message: 'Maker recommendation recorded successfully.',
        application: serializeWithBigInt(res.application),
      });
    }

    // 2. CHECKER DECISION
    if (action === 'CHECKER_DECISION') {
      if (!auth.isChecker && auth.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ROLE', error: 'Forbidden: Checker role required to record final decision.' },
          { status: 403 }
        );
      }

      const validDecisions = ['APPROVE_RECOMMENDATION', 'DECLINE_RECOMMENDATION', 'APPROVED_ELIGIBLE', 'DECLINED'];
      if (!validDecisions.includes(decision)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: `Invalid decision. Allowed: ${validDecisions.join(', ')}` },
          { status: 400 }
        );
      }

      const normalizedDecision =
        decision === 'APPROVE_RECOMMENDATION' || decision === 'APPROVED_ELIGIBLE'
          ? 'APPROVE_RECOMMENDATION'
          : 'DECLINE_RECOMMENDATION';

      const res = await UnderwritingService.submitCheckerDecision({
        applicationId,
        checkerUserId: authUserId,
        decision: normalizedDecision,
        notes: notes.trim(),
      });

      return NextResponse.json({
        success: true,
        message: 'Checker decision recorded successfully.',
        application: serializeWithBigInt(res.application),
      });
    }

    // 3. REQUEST MORE INFORMATION
    if (action === 'REQUEST_MORE_INFORMATION') {
      const res = await UnderwritingService.requestMoreInformation({
        applicationId,
        reviewerUserId: authUserId,
        reviewerRole: auth.role,
        requestedItems: body.requestedItems || [notes.trim()],
        notes: notes.trim(),
      });

      return NextResponse.json({
        success: true,
        message: 'Information request recorded successfully.',
        application: serializeWithBigInt(res.application),
      });
    }

    // 4. OVERRIDE
    if (action === 'OVERRIDE') {
      if (auth.role !== 'ADMIN' && auth.role !== 'OPERATIONS_CHECKER') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ROLE', error: 'Forbidden: Only Checker or Admin can override assessment.' },
          { status: 403 }
        );
      }

      if (!body.newRecommendation) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: 'newRecommendation is required for override.' },
          { status: 400 }
        );
      }

      const res = await UnderwritingService.overrideAssessment({
        applicationId,
        authorizedUserId: authUserId,
        authorizedRole: auth.role,
        overrideReason: reason || notes.trim(),
        newRecommendation: body.newRecommendation,
        notes: notes.trim(),
      });

      return NextResponse.json({
        success: true,
        message: 'Assessment override recorded successfully.',
        application: serializeWithBigInt(res.application),
      });
    }

    return NextResponse.json(
      { success: false, code: 'INVALID_ACTION', error: `Unknown review action '${action}'.` },
      { status: 400 }
    );
  } catch (err: any) {
    const msg = err.message || 'Review action failed';
    const isConflict = msg.includes('DUAL_CONTROL_VIOLATION') || msg.includes('SEGREGATION_OF_DUTIES_VIOLATION');
    const isStateError = msg.includes('INVALID_STATE');
    const status = isConflict ? 403 : isStateError ? 409 : 400;

    return NextResponse.json(
      { success: false, code: 'REVIEW_ERROR', error: redactInternal(msg) },
      { status }
    );
  }
}
