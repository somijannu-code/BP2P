import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    const body = await req.json();

    // Strict Server-Side Identity Derivation & BOLA/IDOR Protection
    const lenderId = RBACGuard.assertLenderInvestmentAuthority(auth, body.lenderId);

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
    if (
      err.message?.includes('Unauthorized') ||
      err.message?.includes('Authentication Required') ||
      err.message?.includes('BOLA_IDOR_VIOLATION')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
