// =============================================================================
// Bankscart Marketplace Listing Eligibility Check API Route
// GET /api/v1/marketplace/listings/eligibility?loanRequestId=<uuid>
// Evaluates 6 mandatory gates for listing publication
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { MarketplaceService } from '@/lib/marketplace/service';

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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to check listing eligibility.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const loanRequestId = searchParams.get('loanRequestId');

    if (!loanRequestId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'loanRequestId query parameter is required.' },
        { status: 400 }
      );
    }

    const eligibility = await MarketplaceService.evaluateListingEligibility(loanRequestId);

    // IDOR / BOLA check: Borrowers may only inspect their own loan requests.
    // Lenders and other non-operations roles are strictly forbidden from inspecting borrower listing underwriting and internal gates.
    if (auth.isBorrower) {
      if (eligibility.authUserId !== 0 && eligibility.authUserId !== authUserId) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', error: 'Borrowers may only check eligibility for their own loan requests.' },
          { status: 403 }
        );
      }
    } else if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only the loan applicant or authorized operations personnel may inspect listing eligibility.' },
        { status: 403 }
      );
    }

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(eligibility),
      eligible: eligibility.eligible,
      gateResults: eligibility.gateResults,
      failureReasons: eligibility.failureReasons,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to evaluate listing eligibility' },
      { status: 500 }
    );
  }
}
