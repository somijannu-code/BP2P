import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { MarketplaceService } from '@/lib/marketplace/service';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_CHECKER']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const id = BigInt(params.id);
    const body = await req.json();
    const action = body.action || 'PUBLISH'; // 'PUBLISH' | 'PAUSE' | 'RESUME'
    const adminId = String(auth.userId);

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
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized') || err.message?.includes('CSRF_')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
