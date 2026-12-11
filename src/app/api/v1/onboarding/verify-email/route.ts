// =============================================================================
// Bankscart Email Verification Endpoint
// POST /api/v1/onboarding/verify-email
// Phase 17: Validates Single-Use Cryptographic Token, Updates User & Onboarding State
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { EmailVerificationService } from '@/lib/onboarding/email-verification';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = body.token;

    if (!token || typeof token !== 'string') {
      return NextResponse.json(
        {
          success: false,
          code: 'TOKEN_REQUIRED',
          error: 'Verification token is required.',
        },
        { status: 400 }
      );
    }

    const result = await EmailVerificationService.verifyToken(token);

    if (!result.success) {
      const status =
        result.code === 'TOKEN_EXPIRED'
          ? 410
          : result.code === 'TOKEN_ALREADY_USED'
          ? 409
          : 400;

      return NextResponse.json(
        {
          success: false,
          code: result.code,
          error: result.error,
        },
        { status }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Email address successfully verified.',
      email: result.email,
      state: 'EMAIL_VERIFIED',
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Verification failed.') },
      { status: 500 }
    );
  }
}
