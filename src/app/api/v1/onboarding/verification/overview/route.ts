// =============================================================================
// Bankscart Verification Overview Endpoint
// GET /api/v1/onboarding/verification/overview
// Phase 18: Aggregated verification statuses, consent requirements & next steps
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to inspect verification overview.' },
        { status: 401 }
      );
    }

    const overview = await VerificationService.getVerificationOverview(authUserId);

    return NextResponse.json({
      success: true,
      overview,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to fetch verification overview.') },
      { status: 500 }
    );
  }
}
