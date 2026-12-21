import { NextRequest, NextResponse } from 'next/server';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { redactInternal } from '@/lib/http/safe-error';
import { getDb } from '@/db/client';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from '@/lib/notifications/auth-emails';

/**
 * POST /api/v1/auth/recovery
 * action: 'REQUEST' | 'COMPLETE'
 */
export async function POST(req: NextRequest) {
  try {
    const limited = await throttle(req, THROTTLE_RULES.recoveryPerIp);
    if (limited) return limited;
    const body = await req.json();
    const action = (body.action || '').toUpperCase();
    if (action === 'REQUEST' && body.email) {
      const perEmail = await throttle(req, THROTTLE_RULES.recoveryPerEmail, String(body.email).trim());
      if (perEmail) return perEmail;
    }
    const db = await getDb();
    const authService = new StagingAuthService(db);

    if (action === 'REQUEST') {
      // Phase 71: the reset link only ever travels by email. It is never returned in a response.
      // Messages never reveal whether an account exists for the email.
      if (!isEmailDeliveryConfigured()) {
        return NextResponse.json({
          success: true,
          emailDelivery: 'NOT_CONFIGURED',
          message: "Password reset by email isn't available yet. Please contact support.",
        });
      }
      const issued = await authService.requestPasswordRecovery(String(body.email || ''));
      if (issued.issued && issued.recoveryToken) {
        await sendPasswordResetEmail(db, { email: String(body.email || '').trim().toLowerCase(), rawToken: issued.recoveryToken });
      }
      return NextResponse.json({
        success: true,
        message:
          "If an active account matches that email, we've sent a password reset link. It works once, for 15 minutes. If it doesn't arrive, try again or contact support.",
      });
    }

    if (action === 'COMPLETE') {
      await authService.completePasswordRecovery(body.recoveryToken, body.newPassword);
      return NextResponse.json({
        success: true,
        message: 'Password updated and all prior sessions revoked.',
      });
    }

    return NextResponse.json({ success: false, error: 'Invalid recovery action. Use REQUEST or COMPLETE.' }, { status: 400 });
  } catch (err: any) {
    const msg = err.message || 'Recovery failed';
    if (msg.includes('INVALID_RECOVERY_TOKEN') || msg.includes('EXPIRED_OR_USED') || msg.includes('WEAK_PASSWORD')) {
      return NextResponse.json({ success: false, error: redactInternal(msg) }, { status: 400 });
    }
    return NextResponse.json({ success: false, error: 'Recovery request failed.' }, { status: 500 });
  }
}
