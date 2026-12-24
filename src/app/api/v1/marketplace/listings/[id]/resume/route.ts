// =============================================================================
// Bankscart Marketplace Listing Resume API Route
// POST /api/v1/marketplace/listings/[id]/resume
// Operations action to resume a paused listing
// =============================================================================

import { pausedResponse } from '@/lib/compliance/account-block-http';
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
        { success: false, code: 'FORBIDDEN', error: 'Only Operations and Admin roles may resume marketplace listings.' },
        { status: 403 }
      );
    }

    await MarketplaceService.resumeListingById(params.id, authUserId, auth.role);

    return NextResponse.json({
      success: true,
      message: `Listing ${params.id} has been resumed.`,
      status: 'ACTIVE',
    });
  } catch (err: any) {
    const paused = pausedResponse(err);
    if (paused) return paused;
    const isClientError = err.message?.includes('not found') || err.message?.includes('status');
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to resume listing' },
      { status: isClientError ? 400 : 500 }
    );
  }
}
