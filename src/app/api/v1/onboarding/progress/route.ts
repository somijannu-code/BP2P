// =============================================================================
// Bankscart Onboarding Progress & Resume Endpoint
// GET  /api/v1/onboarding/progress  -> Retrieves saved progress
// POST /api/v1/onboarding/progress  -> Persists step progress & resume data
// Phase 17: Multi-Step Persistence, Ownership Enforcement & Tenant Isolation
// =============================================================================

import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { OnboardingService } from '@/lib/onboarding/onboarding-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to inspect onboarding progress.' },
        { status: 401 }
      );
    }

    const progress = await OnboardingService.getProgress(authUserId);
    if (!progress) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'No onboarding session found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      progress,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Failed to fetch progress.') },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to update onboarding progress.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const progress = await OnboardingService.saveProgress(authUserId, {
      currentStep: body.currentStep || body.step,
      targetState: body.targetState || body.state,
      stepData: body.stepData,
      completedStep: body.completedStep,
    });

    return NextResponse.json({
      success: true,
      message: 'Onboarding progress saved successfully.',
      progress,
    });
  } catch (err: any) {
    const msg = err.message || 'Failed to save progress';
    if (msg.includes('FORBIDDEN_TRANSITION') || msg.includes('INVALID_STATE_TRANSITION')) {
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
