// =============================================================================
// Bankscart Verification Retry Endpoint
// POST /api/v1/onboarding/verification/retry
// Phase 18: Controlled Retry Handling with Tenant Ownership Enforcement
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

    if (!auth.isAuthenticated || !authUserId || isNaN(authUserId)) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication required to retry verification.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    SecurityCrypto.assertNoRawAadhaar(body);
    const { caseId } = body;

    if (!caseId || typeof caseId !== 'string') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'caseId is required.' },
        { status: 400 }
      );
    }

    const updatedCase = await VerificationService.retryVerification({
      authUserId,
      caseId,
    });

    return NextResponse.json({
      success: true,
      case: updatedCase,
      message: 'Verification case reset for retry.',
    });
  } catch (err: any) {
    const isIdor = err.message?.includes('FORBIDDEN_IDOR');
    const isMaxRetries = err.message?.includes('MAX_RETRIES_EXCEEDED');
    const isCannotRetry = err.message?.includes('CANNOT_RETRY');
    const isAadhaarErr = err.message?.includes('AADHAAR_STORAGE_PROHIBITED');
    const status = isIdor ? 403 : isMaxRetries ? 429 : 400;

    return NextResponse.json(
      {
        success: false,
        code: isAadhaarErr
          ? 'AADHAAR_STORAGE_PROHIBITED'
          : isIdor
          ? 'FORBIDDEN_IDOR'
          : isMaxRetries
          ? 'MAX_RETRIES_EXCEEDED'
          : isCannotRetry
          ? 'CANNOT_RETRY'
          : 'RETRY_ERROR',
        error: redactInternal(err.message) || 'Retry failed.',
      },
      { status }
    );
  }
}
