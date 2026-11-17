import { NextRequest, NextResponse } from 'next/server';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const auth = RBACGuard.extractAuth(req);
    const lenderId = RBACGuard.assertLenderInvestmentAuthority(auth);
    const listingId = BigInt(params.id);

    const ipAddress = req.headers.get('x-forwarded-for') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'NextJS-Client';

    const identity = await MarketplaceService.getDisclosedBorrowerIdentity(
      listingId,
      lenderId,
      { ipAddress, userAgent }
    );

    return NextResponse.json({
      success: true,
      borrowerIdentity: identity,
    });
  } catch (err: any) {
    if (
      err.message?.includes('Unauthorized') ||
      err.message?.includes('Authentication Required') ||
      err.message?.includes('Access Denied') ||
      err.message?.includes('BOLA_IDOR_VIOLATION')
    ) {
      return NextResponse.json(
        { success: false, error: err.message, code: 'IDENTITY_ACCESS_DENIED' },
        { status: 403 }
      );
    }
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
