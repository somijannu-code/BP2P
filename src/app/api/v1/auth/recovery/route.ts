import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { getDb } from '@/db/client';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';

/**
 * POST /api/v1/auth/recovery
 * action: 'REQUEST' | 'COMPLETE'
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = (body.action || '').toUpperCase();
    const db = await getDb();
    const authService = new StagingAuthService(db);

    if (action === 'REQUEST') {
      await authService.requestPasswordRecovery(body.email);
      // Always return a generic response to avoid email enumeration
      return NextResponse.json({
        success: true,
        message: 'If an active account matches that email, a single-use recovery token has been issued.',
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
