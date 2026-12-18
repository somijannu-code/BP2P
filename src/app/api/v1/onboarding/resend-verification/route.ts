// =============================================================================
// Bankscart Email Verification Resend Endpoint
// POST /api/v1/onboarding/resend-verification
// Phase 17: Rate-Limited Resend of Verification Email with CSPRNG Token Regeneration
// =============================================================================

import { internalErrorMessage } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { EmailVerificationService } from '@/lib/onboarding/email-verification';
import { isDevVerificationSimulationAllowed } from '@/config/environment';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    const body = await req.json().catch(() => ({}));

    // Enforce rate limiting by email or authenticated user
    const rateKey = (body.email || (auth.authUserId ? String(auth.authUserId) : ''))?.trim().toLowerCase();
    if (rateKey) {
      const withinLimits = EmailVerificationService.checkAndRecordRateLimit(rateKey);
      if (!withinLimits) {
        return NextResponse.json(
          {
            success: false,
            code: 'RATE_LIMITED',
            error: 'Maximum 3 verification resends allowed per 15 minutes. Please wait before retrying.',
          },
          { status: 429 }
        );
      }
    }

    const db = await getDb();

    let authUserId: number | null = auth.authUserId || null;
    let email: string = '';

    // If authenticated, look up user from session
    if (authUserId) {
      const userRes = await db.query<any>('SELECT id, email, email_verified FROM auth_users WHERE id = $1', [
        authUserId,
      ]);
      if (userRes.rows.length > 0) {
        if (userRes.rows[0].email_verified) {
          return NextResponse.json(
            { success: false, code: 'ALREADY_VERIFIED', error: 'Email address is already verified.' },
            { status: 400 }
          );
        }
        email = userRes.rows[0].email;
      }
    } else if (body.email) {
      // Unauthenticated resend with explicit email address
      const normalizedEmail = String(body.email).trim().toLowerCase();
      const userRes = await db.query<any>(
        'SELECT id, email, email_verified FROM auth_users WHERE email = $1',
        [normalizedEmail]
      );
      if (userRes.rows.length === 0) {
        // Generic response to mitigate account enumeration
        return NextResponse.json({
          success: true,
          message: 'If an account exists with this email and email is set up, a verification link has been sent.',
        });
      }
      if (userRes.rows[0].email_verified) {
        return NextResponse.json(
          { success: false, code: 'ALREADY_VERIFIED', error: 'Email address is already verified.' },
          { status: 400 }
        );
      }
      authUserId = Number(userRes.rows[0].id);
      email = userRes.rows[0].email;
    }

    if (!authUserId || !email) {
      return NextResponse.json(
        { success: false, code: 'AUTH_REQUIRED', error: 'Authentication or valid email required.' },
        { status: 400 }
      );
    }

    const ipAddress = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'BrowserClient';

    const tokenResult = await EmailVerificationService.resendVerificationToken(
      authUserId,
      email,
      { ipAddress, userAgent },
      db
    );

    // Phase 71: the sandbox link is only shown to the signed-in account owner (never to someone
    // who merely typed an email address), and only when the email wasn't actually sent.
    const showSandboxLink = Boolean(auth.authUserId) && Boolean(tokenResult.sandboxVerificationLink);
    return NextResponse.json({
      success: true,
      message:
        tokenResult.emailDelivery === 'SENT'
          ? 'We sent you a new verification link.'
          : tokenResult.emailDelivery === 'NOT_CONFIGURED'
          ? "We couldn't send the verification email because email isn't set up yet."
          : "We couldn't send the verification email right now. Please try again in a few minutes.",
      emailDelivery: tokenResult.emailDelivery || 'NOT_CONFIGURED',
      ...(showSandboxLink
        ? {
            sandboxVerificationLink: tokenResult.sandboxVerificationLink,
            sandboxNotice: 'Sandbox only: email is not set up, so you can confirm your address with this link.',
          }
        : {}),
      ...(tokenResult.devVerificationLink && isDevVerificationSimulationAllowed()
        ? {
            devNotice: 'DEVELOPMENT SIMULATION: Real email delivery is disabled in sandbox mode.',
            devVerificationLink: tokenResult.devVerificationLink,
            devToken: tokenResult.rawToken,
          }
        : {}),
    });
  } catch (err: any) {
    if (err.code === 'RATE_LIMITED' || err.message?.includes('RATE_LIMITED')) {
      return NextResponse.json(
        {
          success: false,
          code: 'RATE_LIMITED',
          error: 'Too many resend attempts. Please wait 15 minutes before requesting another link.',
        },
        { status: 429 }
      );
    }
    return NextResponse.json(
      { success: false, code: 'INTERNAL_ERROR', error: internalErrorMessage(err, 'Resend failed.') },
      { status: 500 }
    );
  }
}
