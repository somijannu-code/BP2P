// =============================================================================
// Bankscart Admin Marketplace Listing Maker-Checker Review API Route
// POST /api/v1/admin/marketplace/listings/[id]/review
// Enforces Segregation of Duties: Maker != Checker
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { IdentityDisclosureConsentService } from '@/lib/consent/identity-disclosure-consent';
import { MarketplaceService } from '@/lib/marketplace/service';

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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required for listing review.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations and Admin roles may perform listing reviews.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { action, recommendation, decision, rejectionReason } = body;
    const notes = String(body.notes || '').trim();
    const listingId = params.id;

    // Maker and checker write their own reason (no canned notes).
    if (notes.length < 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: Write the reason for your decision in your own words (at least 10 characters).' },
        { status: 400 }
      );
    }

    if (action === 'RECOMMEND' || recommendation) {
      const rec = (recommendation || body.action).toUpperCase();
      if (rec !== 'APPROVE' && rec !== 'DECLINE') {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: "Recommendation must be 'APPROVE' or 'DECLINE'." },
          { status: 400 }
        );
      }

      const result = await MarketplaceService.submitListingMakerReview({
        listingId,
        makerUserId: authUserId,
        makerRole: auth.role,
        recommendation: rec,
        notes,
      });

      return NextResponse.json({
        success: true,
        message: `Maker review submitted successfully (${rec}).`,
        data: serializeWithBigInt(result),
      });
    } else if (action === 'DECIDE' || decision) {
      const dec = (decision || body.action).toUpperCase();
      if (dec !== 'PUBLISH' && dec !== 'REJECT') {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: "Decision must be 'PUBLISH' or 'REJECT'." },
          { status: 400 }
        );
      }

      // F65-27: publication is refused while the borrower has not granted identity-disclosure consent.
      if (dec === 'PUBLISH') {
        try {
          await IdentityDisclosureConsentService.assertListingAllowedForListing(String(listingId));
        } catch (consentErr: any) {
          return NextResponse.json({ success: false, code: 'BORROWER_DISCLOSURE_CONSENT_REQUIRED', error: consentErr.message }, { status: 409 });
        }
      }

      const result = await MarketplaceService.submitListingCheckerDecision({
        listingId,
        checkerUserId: authUserId,
        checkerRole: auth.role,
        decision: dec,
        notes,
        rejectionReason,
      });

      return NextResponse.json({
        success: true,
        message: `Checker decision submitted successfully (${dec}).`,
        data: serializeWithBigInt(result),
      });
    } else {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: "Must specify action as 'RECOMMEND' or 'DECIDE'." },
        { status: 400 }
      );
    }
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const isSegregationViolation = err.message?.includes('Segregation of Duties Violation');
    const isClientError =
      isSegregationViolation ||
      err.message?.includes('not found') ||
      err.message?.includes('status') ||
      err.message?.includes('Unauthorized');

    return NextResponse.json(
      {
        success: false,
        code: isSegregationViolation ? 'SEGREGATION_OF_DUTIES_VIOLATION' : 'REVIEW_FAILED',
        error: redactInternal(err.message) || 'Listing review action failed',
      },
      { status: isSegregationViolation ? 403 : isClientError ? 400 : 500 }
    );
  }
}
