import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { SessionManager } from '@/lib/auth/session';
import { dropSignedOutBrowsers } from '@/lib/notifications/web-push/service';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const db = await getDb();
    const authService = new StagingAuthService(db);

    if (auth.sessionId) {
      await authService.logoutSession(auth.sessionId, 'USER_LOGOUT');
      // Phase 94: phone alerts stop on a browser its owner signs out of (the table is missing before migration 081).
      if (auth.authUserId) await dropSignedOutBrowsers(db, auth.authUserId).catch(() => undefined);
    }

    const res = NextResponse.json({
      success: true,
      message: 'Session revoked and cleared.',
    });
    SessionManager.clearSessionCookies(res);
    return res;
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}
