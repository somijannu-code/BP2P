// =============================================================================
// External OIDC Callback Route (PKCE Token Exchange + JWKS Verification + Account Linking)
// GET /api/v1/auth/oidc/callback?code=...&state=...
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db/client';
import { OidcProviderAdapter } from '@/lib/auth/oidc-adapter';
import { SessionManager } from '@/lib/auth/session';
import { StagingAuthService } from '@/lib/auth/staging-auth-service';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const cfg = OidcProviderAdapter.getConfig();
  if (!cfg) {
    return NextResponse.json(
      {
        success: false,
        status: 'NOT_CONFIGURED',
        error: 'External OIDC identity provider is not configured.',
      },
      { status: 503 }
    );
  }

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const providerError = req.nextUrl.searchParams.get('error');

  if (providerError) {
    return NextResponse.json(
      { success: false, code: 'OIDC_PROVIDER_ERROR', error: `Identity provider returned error: ${providerError}` },
      { status: 401 }
    );
  }

  if (!code || !state) {
    return NextResponse.json(
      { success: false, code: 'OIDC_MISSING_PARAMS', error: 'Missing required code or state parameter.' },
      { status: 400 }
    );
  }

  try {
    const db = await getDb();

    // Atomically consume single-use state row (blocks replay & expired transactions)
    const txRes = await db.query<any>(
      `UPDATE oidc_auth_transactions
       SET consumed_at = CURRENT_TIMESTAMP
       WHERE state = $1
         AND consumed_at IS NULL
         AND expires_at > CURRENT_TIMESTAMP
       RETURNING state, nonce, code_verifier_encrypted, redirect_uri, post_login_redirect;`,
      [state]
    );

    if (txRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'OIDC_INVALID_STATE', error: 'Invalid, expired, or already-used OIDC state.' },
        { status: 400 }
      );
    }

    const tx = txRes.rows[0];
    if (!tx.code_verifier_encrypted) {
      return NextResponse.json(
        { success: false, code: 'OIDC_MISSING_VERIFIER', error: 'Missing PKCE verifier for state transaction.' },
        { status: 400 }
      );
    }

    const codeVerifier = OidcProviderAdapter.decryptPkceVerifier(
      tx.code_verifier_encrypted,
      SessionManager.getActiveSecret()
    );

    const discovery = await OidcProviderAdapter.fetchDiscovery(cfg.issuerUrl);
    const tokenResponse = await OidcProviderAdapter.exchangeAuthorizationCode({
      tokenEndpoint: discovery.token_endpoint,
      config: cfg,
      code,
      codeVerifier,
    });

    const jwks = await OidcProviderAdapter.fetchJwks(discovery.jwks_uri);
    const verification = OidcProviderAdapter.verifyIdTokenWithJwks({
      idToken: tokenResponse.id_token,
      jwks,
      expectedIssuer: discovery.issuer,
      expectedAudience: cfg.clientId,
      expectedNonce: tx.nonce,
    });

    if (!verification.valid || !verification.claims) {
      return NextResponse.json(
        { success: false, code: 'OIDC_TOKEN_INVALID', error: verification.error || 'ID token verification failed.' },
        { status: 401 }
      );
    }

    const claims = verification.claims;
    const ipAddress = req.headers.get('x-client-ip') || req.headers.get('x-real-ip') || '127.0.0.1';
    const userAgent = req.headers.get('user-agent') || 'unknown';

    const authService = new StagingAuthService(db);
    const loginResult = await authService.completeOidcLogin({
      issuer: claims.iss,
      subject: claims.sub,
      email: claims.email,
      emailVerified: claims.email_verified,
      amr: claims.amr,
      ipAddress,
      userAgent,
    });

    if (!loginResult.success) {
      return NextResponse.json(
        {
          success: false,
          code: loginResult.code,
          requiresMfa: Boolean(loginResult.requiresMfa),
          error: loginResult.error,
        },
        { status: 403 }
      );
    }

    const res = NextResponse.json({
      success: true,
      authMethod: 'oidc',
      user: loginResult.user,
      sessionId: loginResult.sessionId,
      csrfToken: loginResult.csrfToken,
      expiresInSeconds: loginResult.expiresInSeconds,
      redirectTo: tx.post_login_redirect || '/',
    });

    SessionManager.setSessionCookies(
      res,
      loginResult.token!,
      loginResult.csrfToken,
      loginResult.expiresInSeconds || 3600
    );

    return res;
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        code: 'OIDC_CALLBACK_ERROR',
        error: err?.message || 'OIDC callback processing failed.',
      },
      { status: 502 }
    );
  }
}
