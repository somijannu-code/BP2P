// =============================================================================
// Bankscart Marketplace Single Listing Details API Route
// GET /api/v1/marketplace/listings/[id]
// Status-Aware IDOR Protected: ACTIVE listings are public; non-ACTIVE listings
//                              are restricted to owner borrower and operations.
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

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    const listingId = params.id;
    const details = await MarketplaceService.getOpportunityDetails(
      listingId,
      authUserId || null,
      auth.role || null
    );

    if (!details) {
      return NextResponse.json(
        { success: false, error: 'Listing not found or access restricted' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: serializeWithBigInt(details),
      // Aliases for backward compatibility with existing tests
      listing: serializeWithBigInt(details.opportunity),
      opportunity: serializeWithBigInt(details.opportunity),
      pricing: serializeWithBigInt(details.pricing),
      kfs: serializeWithBigInt(details.kfs),
      statutoryWarnings: details.statutoryRiskWarnings,
      operationsReviewDetails: serializeWithBigInt(details.operationsReviewDetails || null),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to fetch listing details' },
      { status: 400 }
    );
  }
}
