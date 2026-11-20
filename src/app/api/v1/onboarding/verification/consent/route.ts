// =============================================================================
// Bankscart Verification Consent Endpoint
// POST /api/v1/onboarding/verification/consent
// Phase 18: DPDP Act 2023 Explicit Affirmative Verification Consent Capture
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId) || !participantId) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to record verification consent.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const { purposeCode, consentText, affirmative } = body;

    if (!purposeCode || typeof purposeCode !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Missing or invalid purposeCode.' },
        { status: 400 }
      );
    }

    if (affirmative !== true) {
      return NextResponse.json(
        {
          success: false,
          code: 'AFFIRMATIVE_ACTION_REQUIRED',
          error: 'Affirmative opt-in required. Pre-checked boxes or inferred consent are prohibited under DPDP Act §6.',
        },
        { status: 400 }
      );
    }

    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'Bankscart-Client';

    const result = await VerificationService.recordConsent({
      authUserId,
      participantId,
      purposeCode,
      consentText: consentText || `Consent granted for purpose ${purposeCode} on Bankscart sandbox.`,
      ipAddress,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      consentRecordId: result.consentRecordId,
      message: `Consent recorded successfully for ${purposeCode}.`,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'CONSENT_ERROR', error: err.message || 'Failed to record consent.' },
      { status: 400 }
    );
  }
}
