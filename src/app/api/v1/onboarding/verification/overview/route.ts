// =============================================================================
// Bankscart Verification Overview Endpoint
// GET /api/v1/onboarding/verification/overview
// Phase 18: Aggregated verification statuses, consent requirements & next steps
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { PostgresConnectionManager } from '@/db/client';
import { liveKycActive, participantEmailFor } from '@/lib/kyc/providers/live-checks';

export const dynamic = 'force-dynamic';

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

    // Phase 71: tell the screen whether PAN/bank checks run live (Deepvue) or simulated, so sandbox
    // test presets are only offered when nothing real is called.
    const db = await PostgresConnectionManager.getClient();
    const liveChecksActive = liveKycActive(await participantEmailFor(db, { authUserId }));

    return NextResponse.json({
      success: true,
      overview,
      liveChecksActive,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to fetch verification overview.') },
      { status: 500 }
    );
  }
}
