// =============================================================================
// Bankscart Foundational Profile Completion Endpoint
// POST /api/v1/onboarding/profile
// Phase 17: Validates Full Name, Mobile, Communication Preferences & Risk Acknowledgement
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { OnboardingService } from '@/lib/onboarding/onboarding-service';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to complete profile.' },
        { status: 401 }
      );
    }

    const body = await req.json();

    const progress = await OnboardingService.saveBasicProfile(authUserId, {
      fullName: body.fullName,
      mobileNumber: body.mobileNumber,
      preferredCommunication: body.preferredCommunication,
      riskAcknowledged: body.riskAcknowledged,
    });

    return NextResponse.json({
      success: true,
      message: 'Foundational profile completed successfully.',
      progress,
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to complete profile';
    if (msg.includes('VALIDATION_ERROR') || msg.includes('RISK_ACKNOWLEDGEMENT_REQUIRED')) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: redactInternal(msg) },
        { status: 400 }
      );
    }
    if (msg.includes('INVALID_STATE_TRANSITION') || msg.includes('FORBIDDEN_TRANSITION')) {
      return NextResponse.json(
        { success: false, code: 'FORBIDDEN_TRANSITION', error: redactInternal(msg) },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: redactInternal(msg) },
      { status: 500 }
    );
  }
}
