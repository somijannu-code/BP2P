// =============================================================================
// Bankscart Central KYC Registry (CKYCR) Search Endpoint
// POST /api/v1/onboarding/verification/ckyc
// Phase 18: Simulated CKYC Search with Consent Guard
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { VerificationService } from '@/lib/kyc/verification-service';
import { SecurityCrypto } from '@/lib/security/crypto';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const authUserId = auth.authUserId || (auth.userId ? parseInt(auth.userId, 10) : undefined);
    const participantId = auth.userId ? parseInt(auth.userId, 10) : authUserId;

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to search Central KYC Registry.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { identifier, identifierType, fullName } = body;

    if (!identifier || typeof identifier !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Identifier (PAN or Mobile) is required.' },
        { status: 400 }
      );
    }

    if (identifierType !== 'PAN' && identifierType !== 'MOBILE') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'identifierType must be either PAN or MOBILE.' },
        { status: 400 }
      );
    }

    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Full legal name is required.' },
        { status: 400 }
      );
    }

    const verificationCase = await VerificationService.initiateCKYCSearch({
      authUserId,
      participantId,
      identifier,
      identifierType,
      fullName,
    });

    return NextResponse.json({
      success: true,
      case: verificationCase,
      disclaimer: 'SIMULATED — no live CKYC registry is connected; this is a sandbox result.',
    });
  } catch (err: any) {
    const isConsentErr = err.message?.includes('CONSENT_REQUIRED');
    const isAadhaarErr = err.message?.includes('AADHAAR_STORAGE_PROHIBITED');
    return NextResponse.json(
      {
        success: false,
        code: isAadhaarErr ? 'AADHAAR_STORAGE_PROHIBITED' : isConsentErr ? 'CONSENT_REQUIRED' : 'VERIFICATION_ERROR',
        error: redactInternal(err.message) || 'CKYC search failed.',
      },
      { status: isConsentErr ? 403 : 400 }
    );
  }
}
