// =============================================================================
// Bankscart Marketplace Listing Pause API Route
// POST /api/v1/marketplace/listings/[id]/pause
// Operations action to temporarily halt lender commitments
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

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations and Admin roles may pause marketplace listings.' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const reason = body.reason || 'Operations pause';

    await MarketplaceService.pauseListingById(params.id, authUserId, auth.role, reason);

    return NextResponse.json({
      success: true,
      message: `Listing ${params.id} has been paused.`,
      status: 'PAUSED',
    });
  } catch (err: any) {
    const isClientError = err.message?.includes('not found') || err.message?.includes('status');
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to pause listing' },
      { status: isClientError ? 400 : 500 }
    );
  }
}
