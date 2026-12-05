// =============================================================================
// Bankscart Verification Consent Endpoint
// POST   /api/v1/onboarding/verification/consent -> Affirmative consent grant
// DELETE /api/v1/onboarding/verification/consent -> Consent withdrawal
// Phase 18 / 18.1: DPDP Act 2023 Explicit Affirmative Verification Consent Lifecycle
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { ConsentManagementService } from '@/lib/consent/manager';
import { SecurityCrypto } from '@/lib/security/crypto';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId) || !participantId) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to record verification consent.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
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
    const isAadhaarErr = err.message?.includes('AADHAAR_STORAGE_PROHIBITED');
    return NextResponse.json(
      {
        success: false,
        code: isAadhaarErr ? 'AADHAAR_STORAGE_PROHIBITED' : 'CONSENT_ERROR',
        error: err.message || 'Failed to record consent.',
      },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId) || !participantId) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to withdraw consent.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { purposeCode } = body;

    if (!purposeCode || typeof purposeCode !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Missing or invalid purposeCode.' },
        { status: 400 }
      );
    }

    const result = await ConsentManagementService.withdrawConsent(
      participantId,
      purposeCode
    );

    return NextResponse.json({
      success: true,
      message: result.message,
      withdrawnAt: result.withdrawnAt,
      idempotent: result.idempotent,
    });
  } catch (err: any) {
    const isStatutoryRequired = err.message?.includes('Processing Required by Law') || err.message?.includes('Mandatory Purpose Block');
    return NextResponse.json(
      {
        success: false,
        code: isStatutoryRequired ? 'STATUTORY_OBLIGATION_NON_WITHDRAWABLE' : 'WITHDRAWAL_ERROR',
        error: err.message || 'Failed to withdraw consent.',
      },
      { status: 400 }
    );
  }
}
