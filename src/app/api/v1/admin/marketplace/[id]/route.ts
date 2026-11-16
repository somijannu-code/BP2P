import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const id = BigInt(params.id);
    const body = await req.json();
    const action = body.action || 'PUBLISH'; // 'PUBLISH' | 'PAUSE' | 'RESUME'
    const adminId = req.headers.get('x-admin-id') || body.adminId || 'ops_manager_01';

    if (action === 'PUBLISH') {
      const listing = await MarketplaceService.publishListing(
        id, // loanId
        adminId,
        {
          borrowerCityTier: body.borrowerCityTier,
          borrowerIndustry: body.borrowerIndustry,
          borrowerIncomeBracket: body.borrowerIncomeBracket,
        }
      );
      return NextResponse.json({
        success: true,
        action: 'PUBLISH',
        listing: {
          ...listing,
          id: listing.id.toString(),
          loanId: listing.loanId.toString(),
          applicationId: listing.applicationId.toString(),
          targetPrincipalPaise: listing.targetPrincipalPaise.toString(),
          fundedPrincipalPaise: listing.fundedPrincipalPaise.toString(),
          remainingPrincipalPaise: listing.remainingPrincipalPaise.toString(),
        },
      });
    } else if (action === 'PAUSE') {
      await MarketplaceService.pauseListing(id, adminId, body.reason || 'Operations pause');
      return NextResponse.json({ success: true, action: 'PAUSE' });
    } else if (action === 'RESUME') {
      await MarketplaceService.resumeListing(id, adminId);
      return NextResponse.json({ success: true, action: 'RESUME' });
    } else {
      return NextResponse.json({ success: false, error: 'Invalid action. Must be PUBLISH, PAUSE, or RESUME' }, { status: 400 });
    }
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
