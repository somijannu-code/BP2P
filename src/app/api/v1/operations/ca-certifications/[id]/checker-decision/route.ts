// =============================================================================
// Operations CA Net-Worth Certification Checker Decision API Route
// POST /api/v1/operations/ca-certifications/[id]/checker-decision
// Phase 22.1: Independent Commitment Integrity & CA Certification Audit
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { CaCertificationService } from '@/lib/compliance/ca-certification-service';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';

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

    // Role check: the checker permission (ADMIN, OPERATIONS_CHECKER, COMPLIANCE). The maker role never decides.
    if (auth.role === 'OPERATIONS_MAKER' || !AdminRbacService.hasPermission(auth, 'DECIDE_CA_CERT_CHECKER')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Operations Checker or Admin role required to decide on CA certificate.' },
        { status: 403 }
      );
    }

    try {
      RBACGuard.requireCsrfForCookieMutation(req, auth);
    } catch (csrfErr: any) {
      return RBACGuard.handleAuthError(csrfErr);
    }

    const caseId = BigInt(params.id);
    const body = await req.json().catch(() => ({}));
    const decision = body.decision;
    const notes = reviewNoteText(body.notes);
    const noteError = missingReviewNoteResponse(notes);

    if (decision !== 'APPROVED' && decision !== 'REJECTED') {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: "decision must be 'APPROVED' or 'REJECTED'.",
        },
        { status: 400 }
      );
    }
    if (noteError) return noteError;

    const decidedCase = await CaCertificationService.submitCheckerDecision({
      caseId,
      checkerUserId: BigInt(authUserId),
      decision,
      notes,
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'Bankscart-Ops',
    });

    return NextResponse.json({
      success: true,
      message: `CA Certificate ${decision.toLowerCase()} by independent Checker.`,
      case: serializeWithBigInt(decidedCase),
    });
  } catch (err: any) {
    const isCollision = err.message?.includes('MAKER_CHECKER_COLLISION');
    const isSelfReview = err.message?.includes('CHECKER_SELF_REVIEW_PROHIBITED');
    const isStateError = err.message?.includes('INVALID_STATE') || err.message?.includes('MAKER_RECOMMENDATION_REQUIRED');
    const isExpired = err.message?.includes('EXPIRED_CA_CERTIFICATE');

    let status = 500;
    let code = 'CHECKER_DECISION_FAILED';

    if (isCollision || isSelfReview) {
      status = 403;
      code = isCollision ? 'MAKER_CHECKER_COLLISION' : 'SELF_REVIEW_PROHIBITED';
    } else if (isStateError || isExpired) {
      status = 400;
      code = isExpired ? 'EXPIRED_CERTIFICATE' : 'INVALID_STATE';
    }

    return NextResponse.json(
      {
        success: false,
        code,
        error: redactInternal(err.message) || 'Failed to record checker decision.',
      },
      { status }
    );
  }
}
