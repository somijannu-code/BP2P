// =============================================================================
// External OIDC Authorization Code + PKCE Login Initiation Route
// GET /api/v1/auth/oidc/login
// Returns 503 NOT_CONFIGURED when external OIDC provider credentials are absent.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { OidcProviderAdapter } from '@/lib/auth/oidc-adapter';
import { SessionManager } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cfg = OidcProviderAdapter.getConfig();
  if (!cfg) {
    return NextResponse.json(
      {
        success: false,
        status: 'NOT_CONFIGURED',
        error:
          'External OIDC identity provider is not configured (OIDC_ISSUER_URL, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_REDIRECT_URI required).',
      },
      { status: 503 }
    );
  }

  try {
    const discovery = await OidcProviderAdapter.fetchDiscovery(cfg.issuerUrl);
    const authReq = OidcProviderAdapter.buildAuthorizationRequest(discovery.authorization_endpoint, cfg);
    const secretMaterial = SessionManager.getActiveSecret();
    const encryptedVerifier = OidcProviderAdapter.encryptPkceVerifier(authReq.codeVerifier, secretMaterial);

    const requestedReturn = req.nextUrl.searchParams.get('returnTo') || '/';
    const safeReturn =
      requestedReturn.startsWith('/') && !requestedReturn.startsWith('//') ? requestedReturn : '/';

    const db = await getDb();
    await db.query(
      `INSERT INTO oidc_auth_transactions (
        state, nonce, code_verifier_hash, code_verifier_encrypted, redirect_uri, post_login_redirect, expires_at
      ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + interval '10 minutes');`,
      [
        authReq.state,
        authReq.nonce,
        authReq.codeVerifierHash,
        encryptedVerifier,
        cfg.redirectUri,
        safeReturn,
      ]
    );

    if (req.nextUrl.searchParams.get('mode') === 'json') {
      return NextResponse.json({
        success: true,
        authorizationUrl: authReq.url,
        state: authReq.state,
        codeChallengeMethod: 'S256',
      });
    }

    return NextResponse.redirect(authReq.url, { status: 302 });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        code: 'OIDC_INITIATION_FAILED',
        error: err?.message || 'Failed to initiate external OIDC authentication.',
      },
      { status: 502 }
    );
  }
}
