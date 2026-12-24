import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { SessionManager } from '@/lib/auth/session';
import { alertIfNewDevice } from '@/lib/auth/account-security';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const db = await getDb();
    const authService = new StagingAuthService(db);

    const ipAddress =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip') ||
      '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'unknown';

    const result = await authService.login({
      email: body.email,
      password: body.password,
      totpCode: body.totpCode,
      recoveryCode: typeof body.recoveryCode === 'string' ? body.recoveryCode : undefined,
      ipAddress,
      userAgent,
    });

    if (!result.success) {
      const status =
        result.code === 'ACCOUNT_RATE_LIMITED' || result.code === 'ACCOUNT_LOCKED'
          ? 429
          : result.code === 'ACCOUNT_ACCESS_PAUSED'
          ? 403
          : 401;
      return NextResponse.json(
        {
          success: false,
          code: result.code,
          requiresMfa: Boolean(result.requiresMfa),
          error: result.error,
        },
        { status }
      );
    }

    // Phase 84: security alert when a customer signs in from a device not used in 90 days (never blocks).
    if (result.user && result.sessionId) {
      await alertIfNewDevice(db, { authUserId: result.user.authUserId, sessionId: result.sessionId, role: result.user.role, userAgent });
    }

    const res = NextResponse.json({
      success: true,
      user: result.user,
      sessionId: result.sessionId,
      csrfToken: result.csrfToken,
      expiresInSeconds: result.expiresInSeconds,
    });

    SessionManager.setSessionCookies(
      res,
      result.token!,
      result.csrfToken,
      result.expiresInSeconds || 3600
    );

    return res;
  } catch {
    return NextResponse.json({ success: false, error: 'Authentication failed.' }, { status: 500 });
  }
}
