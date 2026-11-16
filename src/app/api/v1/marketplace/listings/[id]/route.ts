import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const listingId = BigInt(params.id);
    const details = await MarketplaceService.getListingDetails(listingId);
    if (!details) {
      return NextResponse.json({ success: false, error: 'Listing not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      listing: {
        ...details.listing,
        id: details.listing.id.toString(),
        loanId: details.listing.loanId.toString(),
        applicationId: details.listing.applicationId.toString(),
        targetPrincipalPaise: details.listing.targetPrincipalPaise.toString(),
        fundedPrincipalPaise: details.listing.fundedPrincipalPaise.toString(),
        remainingPrincipalPaise: details.listing.remainingPrincipalPaise.toString(),
        minInvestmentSlicePaise: details.listing.minInvestmentSlicePaise.toString(),
        maxInvestmentSlicePaise: details.listing.maxInvestmentSlicePaise.toString(),
      },
      pricing: {
        ...details.pricing,
        principalAmountPaise: details.pricing.principalAmountPaise.toString(),
        monthlyEmiPaise: details.pricing.monthlyEmiPaise.toString(),
        totalInterestPaise: details.pricing.totalInterestPaise.toString(),
        totalRepaymentPaise: details.pricing.totalRepaymentPaise.toString(),
        upfrontPlatformFeePaise: details.pricing.upfrontPlatformFeePaise.toString(),
        netDisbursementPaise: details.pricing.netDisbursementPaise.toString(),
      },
      kfs: details.kfs,
      statutoryWarnings: details.statutoryWarnings,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
