// =============================================================================
// Bankscart Manual Verification Review Endpoint (Maker-Checker Architecture)
// POST /api/v1/onboarding/verification/review
// Phase 18: Segregation of Duties (Maker != Checker) for Compliance & Operations
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { SecurityCrypto } from '@/lib/security/crypto';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required for verification review.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { action, caseId, recommendation, decision, notes } = body;

    if (!caseId || typeof caseId !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'caseId is required.' },
        { status: 400 }
      );
    }

    if (action === 'MAKER_RECOMMEND') {
      // Must have OPERATIONS, COMPLIANCE, or ADMIN role
      if (!auth.isOperations && !auth.isCompliance && auth.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', error: 'Only Operations or Compliance personnel may submit maker recommendations.' },
          { status: 403 }
        );
      }

      if (!recommendation || !['APPROVE', 'REJECT', 'ESCALATE'].includes(recommendation)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: 'Valid recommendation required (APPROVE, REJECT, ESCALATE).' },
          { status: 400 }
        );
      }

      const makerNote = reviewNoteText(notes);
      const makerNoteError = missingReviewNoteResponse(makerNote);
      if (makerNoteError) return makerNoteError;
      const res = await VerificationService.submitMakerReview({
        caseId,
        makerUserId: authUserId,
        recommendation,
        notes: makerNote,
      });

      return NextResponse.json({
        success: true,
        case: res.case,
        message: 'Maker recommendation recorded successfully.',
      });
    }

    if (action === 'CHECKER_DECIDE') {
      // Must have COMPLIANCE or ADMIN role
      if (!auth.isCompliance && auth.role !== 'ADMIN') {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', error: 'Only Compliance officers or Administrators may make checker decisions.' },
          { status: 403 }
        );
      }

      if (!decision || !['APPROVED', 'REJECTED'].includes(decision)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: 'Valid decision required (APPROVED, REJECTED).' },
          { status: 400 }
        );
      }

      const checkerNote = reviewNoteText(notes);
      const checkerNoteError = missingReviewNoteResponse(checkerNote);
      if (checkerNoteError) return checkerNoteError;
      const res = await VerificationService.submitCheckerDecision({
        caseId,
        checkerUserId: authUserId,
        decision,
        notes: checkerNote,
      });

      return NextResponse.json({
        success: true,
        case: res.case,
        message: `Checker decision recorded: ${decision}.`,
      });
    }

    return NextResponse.json(
      { success: false, code: 'INVALID_ACTION', error: "Action must be 'MAKER_RECOMMEND' or 'CHECKER_DECIDE'." },
      { status: 400 }
    );
  } catch (err: any) {
    const isSegregation = err.message?.includes('MAKER_CHECKER_COLLISION') || err.message?.includes('SEGREGATION_OF_DUTIES_VIOLATION');
    const isAlreadyDecided = err.message?.includes('ALREADY_DECIDED');
    const isMakerRequired = err.message?.includes('MAKER_RECOMMENDATION_REQUIRED');
    const isConcurrent = err.message?.includes('CONCURRENT_MODIFICATION');
    const isAadhaarErr = err.message?.includes('AADHAAR_STORAGE_PROHIBITED');
    const status = isSegregation ? 403 : isAlreadyDecided || isMakerRequired || isConcurrent || isAadhaarErr ? 400 : 400;

    return NextResponse.json(
      {
        success: false,
        code: isAadhaarErr
          ? 'AADHAAR_STORAGE_PROHIBITED'
          : isSegregation
          ? 'SEGREGATION_OF_DUTIES_VIOLATION'
          : isAlreadyDecided
          ? 'ALREADY_DECIDED'
          : isMakerRequired
          ? 'MAKER_RECOMMENDATION_REQUIRED'
          : isConcurrent
          ? 'CONCURRENT_MODIFICATION'
          : 'REVIEW_ERROR',
        error: redactInternal(err.message) || 'Review action failed.',
      },
      { status }
    );
  }
}
