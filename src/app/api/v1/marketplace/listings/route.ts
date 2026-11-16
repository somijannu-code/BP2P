import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const riskGrade = searchParams.get('riskGrade') || undefined;
    const minInterestBps = searchParams.get('minInterestBps') ? Number(searchParams.get('minInterestBps')) : undefined;
    const maxTenureMonths = searchParams.get('maxTenureMonths') ? Number(searchParams.get('maxTenureMonths')) : undefined;
    const search = searchParams.get('search') || undefined;

    const listings = await MarketplaceService.getActiveListings({
      riskGrade,
      minInterestBps,
      maxTenureMonths,
      search,
    });

    return NextResponse.json({
      success: true,
      count: listings.length,
      listings: listings.map(l => ({
        ...l,
        id: l.id.toString(),
        loanId: l.loanId.toString(),
        applicationId: l.applicationId.toString(),
        targetPrincipalPaise: l.targetPrincipalPaise.toString(),
        fundedPrincipalPaise: l.fundedPrincipalPaise.toString(),
        remainingPrincipalPaise: l.remainingPrincipalPaise.toString(),
        minInvestmentSlicePaise: l.minInvestmentSlicePaise.toString(),
        maxInvestmentSlicePaise: l.maxInvestmentSlicePaise.toString(),
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
