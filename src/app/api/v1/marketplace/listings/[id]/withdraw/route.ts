// =============================================================================
// Bankscart Marketplace Listing Borrower Withdrawal API Route
// POST /api/v1/marketplace/listings/[id]/withdraw
// Borrower action to voluntarily withdraw listing prior to funding
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const reason = body.reason || 'Borrower voluntary withdrawal';

    await MarketplaceService.withdrawListingById(params.id, authUserId, reason);

    return NextResponse.json({
      success: true,
      message: `Listing ${params.id} has been withdrawn by borrower.`,
      status: 'WITHDRAWN',
    });
  } catch (err: any) {
    const isForbidden = err.message?.includes('Forbidden');
    const isClientError = isForbidden || err.message?.includes('not found') || err.message?.includes('status');
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to withdraw listing' },
      { status: isForbidden ? 403 : isClientError ? 400 : 500 }
    );
  }
}
