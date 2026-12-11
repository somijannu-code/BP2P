// =============================================================================
// Bankscart Underwriting Assessment Execution & Reassessment API Route
// GET  /api/v1/underwriting/assess?applicationId=<id> -> Retrieve latest assessment
// POST /api/v1/underwriting/assess -> Trigger assessment / reassessment
// Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
// =============================================================================

import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';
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

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to view assessment.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const applicationId = searchParams.get('applicationId');

    if (!applicationId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'applicationId is required.' },
        { status: 400 }
      );
    }

    const app = await UnderwritingService.getApplication(applicationId);
    if (!app) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'Application not found.' },
        { status: 404 }
      );
    }

    // Anti-IDOR: Only owner or operations/admin
    if (app.authUserId !== authUserId && !auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Forbidden: You cannot inspect another borrower’s assessment.' },
        { status: 403 }
      );
    }

    const isBorrowerOnly = app.authUserId === authUserId && !auth.isOperations && auth.role !== 'ADMIN';
    const assessment = await UnderwritingService.getLatestAssessment(applicationId);
    const assessmentHistory = await UnderwritingService.getAssessmentHistory(applicationId);
    const reviewHistory = await UnderwritingService.getReviewHistory(applicationId, {
      redactNotes: isBorrowerOnly,
    });

    return NextResponse.json({
      success: true,
      application: serializeWithBigInt(app),
      assessment: assessment ? serializeWithBigInt(assessment) : null,
      assessmentHistory: serializeWithBigInt(assessmentHistory),
      reviewHistory: serializeWithBigInt(reviewHistory),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to retrieve assessment.') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to trigger assessment.' },
        { status: 401 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const body = await req.json().catch(() => ({}));
    const { applicationId, triggerReason } = body;

    if (!applicationId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'applicationId is required.' },
        { status: 400 }
      );
    }

    const app = await UnderwritingService.getApplication(applicationId);
    if (!app) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'Application not found.' },
        { status: 404 }
      );
    }

    // Anti-IDOR check
    if (app.authUserId !== authUserId && !auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Forbidden: Cannot trigger assessment for another applicant.' },
        { status: 403 }
      );
    }

    const reason = triggerReason || (app.authUserId === authUserId ? 'Borrower requested reassessment' : 'Underwriter reassessment');
    const assessment = await UnderwritingService.reassessApplication(applicationId, authUserId, reason);
    const updatedApp = await UnderwritingService.getApplication(applicationId);

    return NextResponse.json({
      success: true,
      message: 'Assessment executed successfully.',
      application: serializeWithBigInt(updatedApp),
      assessment: serializeWithBigInt(assessment),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'ASSESSMENT_ERROR', error: redactInternal(err.message) || 'Failed to execute assessment.' },
      { status: 400 }
    );
  }
}
