// =============================================================================
// Bankscart Admin Marketplace Pending Review Queue API Route
// GET /api/v1/admin/marketplace/listings/pending
// Lists all listings awaiting Maker/Checker review
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { MarketplaceService } from '@/lib/marketplace/service';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) =>
      typeof value === 'bigint' ? value.toString() : value
    )
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);

    if (!auth.isAuthenticated) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (!auth.isOperations && auth.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN', error: 'Only Operations and Admin roles may access the pending listings queue.' },
        { status: 403 }
      );
    }

    const pending = await MarketplaceService.getPendingReviewListings();

    return NextResponse.json({
      success: true,
      count: pending.length,
      listings: serializeWithBigInt(pending),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: redactInternal(err.message) || 'Failed to fetch pending listings' },
      { status: 500 }
    );
  }
}
