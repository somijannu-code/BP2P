// =============================================================================
// External OIDC RP-Initiated Logout & Local Session Revocation Route
// POST /api/v1/auth/oidc/logout
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { SessionManager } from '@/lib/auth/session';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';
import { OidcProviderAdapter } from '@/lib/auth/oidc-adapter';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const db = await getDb();
    const authService = new StagingAuthService(db);
    if (auth.sessionId) {
      await authService.logoutSession(auth.sessionId, 'OIDC_RP_LOGOUT');
    }

    let idpLogoutUrl: string | null = null;
    const cfg = OidcProviderAdapter.getConfig();
    if (cfg) {
      try {
        const discovery = await OidcProviderAdapter.fetchDiscovery(cfg.issuerUrl);
        if (discovery.end_session_endpoint) {
          idpLogoutUrl = OidcProviderAdapter.buildLogoutUrl(
            discovery.end_session_endpoint,
            undefined,
            cfg.postLogoutRedirectUri
          );
        }
      } catch {
        // Local session is already revoked even if external discovery probe fails
      }
    }

    const res = NextResponse.json({
      success: true,
      sessionRevoked: true,
      idpLogoutUrl,
    });
    SessionManager.clearSessionCookies(res);
    return res;
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}
