import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const lenderId = BigInt(req.headers.get('x-participant-id') || body.lenderId || '2');
    const listingId = BigInt(body.listingId);
    const amountPaise = BigInt(body.amountPaise);

    const preview = await MarketplaceService.previewInvestment(
      listingId,
      lenderId,
      amountPaise
    );

    return NextResponse.json({
      success: true,
      preview: {
        ...preview,
        listingId: preview.listingId.toString(),
        lenderId: preview.lenderId.toString(),
        proposedAmountPaise: preview.proposedAmountPaise.toString(),
        estimatedMonthlyPayoutPaise: preview.estimatedMonthlyPayoutPaise.toString(),
        remainingListingCapacityPaise: preview.remainingListingCapacityPaise.toString(),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
