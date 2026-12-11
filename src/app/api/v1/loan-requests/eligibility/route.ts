// =============================================================================
// Bankscart Borrower Eligibility Gates API Route
// GET /api/v1/loan-requests/eligibility -> Evaluates server-side prerequisites
// Phase 20: Pre-flight Verification, Financial Profile, and Underwriting Gates
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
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

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to check eligibility.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const queryUserId = searchParams.get('userId');
    const queryRequestId = searchParams.get('requestId') || undefined;

    let targetUserId = authUserId;
    if ((auth.isOperations || auth.role === 'ADMIN') && queryUserId) {
      targetUserId = parseInt(queryUserId, 10);
    }

    const eligibility = await BorrowerLoanRequestService.evaluateBorrowerEligibility(
      targetUserId,
      undefined,
      queryRequestId
    );

    return NextResponse.json({
      success: true,
      eligibility: serializeWithBigInt(eligibility),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to evaluate eligibility.') },
      { status: 500 }
    );
  }
}
