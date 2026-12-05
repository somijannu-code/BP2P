import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { SessionManager } from '@/lib/auth/session';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/auth/session — Validates active session against signature AND server-side DB revocation store.
 */
export async function GET(req: NextRequest) {
  try {
    const parsed = SessionManager.parseSessionFromRequest(req);
    if (!parsed.valid || !parsed.rawToken) {
      return NextResponse.json(
        { success: false, authenticated: false, code: 'AUTHENTICATION_REQUIRED', error: parsed.error },
        { status: 401 }
      );
    }

    const db = await getDb();
    const authService = new StagingAuthService(db);
    const dbCheck = await authService.verifySessionInDatabase(parsed.rawToken);

    if (!dbCheck.valid || !dbCheck.payload) {
      return NextResponse.json(
        { success: false, authenticated: false, code: 'SESSION_REVOKED_OR_EXPIRED', error: dbCheck.error },
        { status: 401 }
      );
    }

    return NextResponse.json({
      success: true,
      authenticated: true,
      session: {
        userId: dbCheck.payload.userId,
        authUserId: dbCheck.payload.authUserId,
        role: dbCheck.payload.role,
        sessionId: dbCheck.payload.sessionId,
        mfaVerified: Boolean(dbCheck.payload.mfaVerified),
        expiresAt: new Date(dbCheck.payload.exp * 1000).toISOString(),
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Session verification error.' }, { status: 500 });
  }
}

/**
 * POST /api/v1/auth/session — Rotates the active session (revokes old sessionId, mints fresh sessionId + CSRF token).
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const parsed = SessionManager.parseSessionFromRequest(req);
    if (!parsed.valid || !parsed.rawToken) {
      return NextResponse.json({ success: false, error: 'Invalid session' }, { status: 401 });
    }

    const db = await getDb();
    const authService = new StagingAuthService(db);
    const rotated = await authService.rotateSession(parsed.rawToken);

    const res = NextResponse.json({
      success: true,
      sessionId: rotated.sessionId,
      previousSessionId: rotated.previousSessionId,
      csrfToken: rotated.csrfToken,
    });
    SessionManager.setSessionCookies(res, rotated.token, rotated.csrfToken, 3600);
    return res;
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}
