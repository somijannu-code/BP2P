// =============================================================================
// Operations CA Net-Worth Certification Maker Review API Route
// POST /api/v1/operations/ca-certifications/[id]/maker-review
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

    // Role check: the maker permission (ADMIN, OPERATIONS, OPERATIONS_MAKER) — a checker cannot act as maker.
    if (!AdminRbacService.hasPermission(auth, 'SUBMIT_CA_CERT_MAKER')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Operations Maker role required to submit review recommendation.' },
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
    const recommendation = body.recommendation;
    const notes = reviewNoteText(body.notes);
    const noteError = missingReviewNoteResponse(notes, 'what you checked (UDIN, certificate, net worth)');

    if (recommendation !== 'RECOMMEND_APPROVE' && recommendation !== 'RECOMMEND_REJECT') {
      return NextResponse.json(
        {
          success: false,
          code: 'INVALID_INPUT',
          error: "recommendation must be 'RECOMMEND_APPROVE' or 'RECOMMEND_REJECT'.",
        },
        { status: 400 }
      );
    }
    if (noteError) return noteError;

    const updatedCase = await CaCertificationService.submitMakerReview({
      caseId,
      makerUserId: BigInt(authUserId),
      recommendation,
      notes,
      ipAddress: req.headers.get('x-forwarded-for') || '127.0.0.1',
      userAgent: req.headers.get('user-agent') || 'Bankscart-Ops',
    });

    return NextResponse.json({
      success: true,
      message: 'Maker review recorded. Case is now pending Checker decision.',
      case: serializeWithBigInt(updatedCase),
    });
  } catch (err: any) {
    const isConflict = err.message?.includes('MAKER_SELF_REVIEW_PROHIBITED');
    const isStateError = err.message?.includes('INVALID_STATE');

    let status = 500;
    let code = 'MAKER_REVIEW_FAILED';

    if (isConflict) {
      status = 403;
      code = 'SELF_REVIEW_PROHIBITED';
    } else if (isStateError) {
      status = 400;
      code = 'INVALID_STATE';
    }

    return NextResponse.json(
      {
        success: false,
        code,
        error: redactInternal(err.message) || 'Failed to record maker review.',
      },
      { status }
    );
  }
}
