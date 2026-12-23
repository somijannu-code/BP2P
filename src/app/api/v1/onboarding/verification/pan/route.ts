// =============================================================================
// Bankscart PAN Verification Endpoint
// POST /api/v1/onboarding/verification/pan -> Initiates simulated PAN verification
// GET  /api/v1/onboarding/verification/pan -> Retrieves current PAN case status
// Phase 18: Synthetic PAN Verification with Data Minimization & Consent Guard
// =============================================================================

import { internalErrorMessage, redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { SecurityCrypto } from '@/lib/security/crypto';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to initiate PAN verification.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { pan, declaredName, dateOfBirth } = body;

    if (!pan || typeof pan !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'PAN is required.' },
        { status: 400 }
      );
    }

    if (!declaredName || typeof declaredName !== 'string' || declaredName.trim().length < 2) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Declared name is required and must be at least 2 characters.' },
        { status: 400 }
      );
    }

    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';

    const verificationCase = await VerificationService.initiatePANVerification({
      authUserId,
      participantId,
      pan,
      declaredName,
      dateOfBirth,
      ipAddress,
    });

    return NextResponse.json({
      success: true,
      case: verificationCase,
      disclaimer: verificationCase?.isSimulated === false ? 'Checked live with the verification provider (sandbox pilot).' : 'SIMULATED — NOT A REAL VERIFICATION',
    });
  } catch (err: any) {
    const isConsentErr = err.message?.includes('CONSENT_REQUIRED');
    const isRetryErr = err.message?.includes('MAX_RETRIES_EXCEEDED');
    const isAadhaarErr = err.message?.includes('AADHAAR_STORAGE_PROHIBITED');
    const status = isConsentErr ? 403 : isRetryErr ? 429 : 400;

    return NextResponse.json(
      {
        success: false,
        code: isAadhaarErr ? 'AADHAAR_STORAGE_PROHIBITED' : isConsentErr ? 'CONSENT_REQUIRED' : isRetryErr ? 'MAX_RETRIES_EXCEEDED' : 'VERIFICATION_ERROR',
        error: redactInternal(err.message) || 'PAN verification failed.',
      },
      { status }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required.' },
        { status: 401 }
      );
    }

    const overview = await VerificationService.getVerificationOverview(authUserId);
    const panCase = overview.cases.find((c) => c.verificationType === 'PAN');

    if (!panCase) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'No PAN verification case found for user.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      case: panCase,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err) },
      { status: 500 }
    );
  }
}
