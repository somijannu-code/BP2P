import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { OnboardingLifecycleManager, ApplicationType, OnboardingStage } from '@/lib/onboarding/lifecycle';
import { PostgresConnectionManager } from '@/db/client';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const participantId = Number(auth.userId) || 1;

    const db = await PostgresConnectionManager.getClient();
    const app = await db.query(
      `SELECT * FROM customer_onboarding_applications
       WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`,
      [participantId]
    );

    if (app.rows.length === 0) {
      return NextResponse.json({
        success: true,
        hasApplication: false,
        application: null,
      });
    }

    return NextResponse.json({
      success: true,
      hasApplication: true,
      application: app.rows[0],
    });
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const participantId = Number(auth.userId) || 1;
    const body = await req.json();

    const action = body.action || 'INITIATE';

    if (action === 'SAVE_DRAFT') {
      const applicationId = Number(body.applicationId);
      const stage = (body.stage || 'PERSONAL_PROFILE') as OnboardingStage;
      const payloadDelta = body.payloadDelta || {};

      const updated = await OnboardingLifecycleManager.saveDraft(applicationId, stage, payloadDelta);
      return NextResponse.json({
        success: true,
        message: 'Draft saved successfully.',
        application: updated,
      });
    }

    // Default: INITIATE
    const applicationType = (body.applicationType || 'BORROWER_INDIVIDUAL') as ApplicationType;
    const initialPayload = body.initialPayload || {};

    const app = await OnboardingLifecycleManager.initiateApplication(
      participantId,
      applicationType,
      initialPayload
    );

    return NextResponse.json({
      success: true,
      message: 'Onboarding application initiated.',
      application: app,
    });
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}
