// =============================================================================
// Bankscart Marketplace Listings API Route
// GET  /api/v1/marketplace/listings -> Public opportunity discovery with zero-PII
// POST /api/v1/marketplace/listings -> Create listing from approved loan request (Operations)
// Phase 21: Model A Manual Marketplace & Borrower Opportunity Discovery
// Regulatory Baseline: RBI NBFC-P2P Master Directions 2025 (Paragraphs 27, 28, 29, 40, 46)
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { MarketplaceService } from '@/lib/marketplace/service';
import { IdentityDisclosureConsentService } from '@/lib/consent/identity-disclosure-consent';
import { MarketplaceDiscoveryFilter } from '@/lib/marketplace/types';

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
    const { searchParams } = new URL(req.url);

    const minAmountPaiseStr = searchParams.get('minAmountPaise') || searchParams.get('minAmount');
    const maxAmountPaiseStr = searchParams.get('maxAmountPaise') || searchParams.get('maxAmount');
    const minInterestBpsStr = searchParams.get('minInterestBps') || searchParams.get('minInterestRateBps');
    const maxInterestBpsStr = searchParams.get('maxInterestBps') || searchParams.get('maxInterestRateBps');
    const minTenureMonthsStr = searchParams.get('minTenureMonths');
    const maxTenureMonthsStr = searchParams.get('maxTenureMonths');
    const riskGrade = searchParams.get('riskGrade') || undefined;
    const riskCategory = searchParams.get('riskCategory') || undefined;
    const purposeCategory = searchParams.get('purposeCategory') || undefined;
    const search = searchParams.get('search') || undefined;
    const incomeBracket = searchParams.get('incomeBracket') || undefined;
    const pctParam = (k: string) => {
      const v = searchParams.get(k);
      if (v === null || v === '') return undefined;
      const n = Number(v);
      return Number.isFinite(n) ? n : undefined;
    };
    const sortBy = (searchParams.get('sortBy') as any) || 'created_at';
    const sortOrder = (searchParams.get('sortOrder')?.toUpperCase() as any) || 'DESC';
    const page = searchParams.get('page') ? parseInt(searchParams.get('page')!, 10) : 1;
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 12;

    const filters: MarketplaceDiscoveryFilter = {
      minAmountPaise: minAmountPaiseStr ? BigInt(minAmountPaiseStr) : undefined,
      maxAmountPaise: maxAmountPaiseStr ? BigInt(maxAmountPaiseStr) : undefined,
      minInterestRateBps: minInterestBpsStr ? parseInt(minInterestBpsStr, 10) : undefined,
      maxInterestRateBps: maxInterestBpsStr ? parseInt(maxInterestBpsStr, 10) : undefined,
      minTenureMonths: minTenureMonthsStr ? parseInt(minTenureMonthsStr, 10) : undefined,
      maxTenureMonths: maxTenureMonthsStr ? parseInt(maxTenureMonthsStr, 10) : undefined,
      riskGrade,
      riskCategory,
      purposeCategory,
      search,
      incomeBracket,
      minFundingPct: pctParam('minFundingPct'),
      maxFundingPct: pctParam('maxFundingPct'),
      sortBy,
      sortOrder,
      page,
      limit,
    };

    const discovery = await MarketplaceService.getOpportunityDiscovery(filters);

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(discovery),
      // Top-level aliases for backward compatibility with existing tests and clients
      count: discovery.listings.length,
      listings: serializeWithBigInt(discovery.listings),
      total: discovery.total,
      page: discovery.page,
      limit: discovery.limit,
      totalPages: discovery.totalPages,
      statutoryRiskWarnings: discovery.statutoryRiskWarnings,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to fetch marketplace opportunities' },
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
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to create marketplace listings.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations and Admin roles may create marketplace listings.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { loanRequestId, borrowerCityTier, borrowerIndustry, notes } = body;

    if (!loanRequestId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'loanRequestId is required to create a marketplace listing.' },
        { status: 400 }
      );
    }

    // F65-27: no listing without the borrower's identity-disclosure consent (RBI Para 40(1)(i)).
    try {
      await IdentityDisclosureConsentService.assertListingAllowedForLoanRequest(String(loanRequestId));
    } catch (consentErr: any) {
      return NextResponse.json({ success: false, code: 'BORROWER_DISCLOSURE_CONSENT_REQUIRED', error: consentErr.message }, { status: 409 });
    }

    // Creating the listing is the maker step: the maker writes their own reason (no canned note).
    const makerNote = typeof notes === 'string' ? notes.trim() : '';
    if (makerNote.length < 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: Write why this loan can be listed, in your own words (at least 10 characters).' },
        { status: 400 }
      );
    }
    const listing = await MarketplaceService.createListingFromLoanRequest({
      loanRequestId,
      actorUserId: authUserId,
      actorRole: auth.role,
      options: {
        borrowerCityTier,
        borrowerIndustry,
        notes: makerNote,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Marketplace listing staged successfully in PENDING_LISTING_REVIEW status for Maker-Checker review.',
        listing: serializeWithBigInt(listing),
      },
      { status: 201 }
    );
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const isClientError =
      err.message?.includes('Eligibility checks failed') ||
      err.message?.includes('not found') ||
      err.message?.includes('already exists');
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to create marketplace listing' },
      { status: isClientError ? 400 : 500 }
    );
  }
}
