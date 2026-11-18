// =============================================================================
// OIDC Identity Provider Adapter (Production / Staging External IdP Integration)
// Implements Authorization Code + PKCE (S256) request generation & configuration checks.
// In isolated staging without a live IdP, explicitly reports NOT_CONFIGURED / NOT_TESTED.
// =============================================================================

import crypto from 'crypto';

export interface OidcProviderConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface OidcHealthStatus {
  provider: 'oidc';
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  issuerUrl?: string;
  notes: string;
}

export class OidcProviderAdapter {
  public static getConfig(env: NodeJS.ProcessEnv = process.env): OidcProviderConfig | null {
    const issuerUrl = (env.OIDC_ISSUER_URL || '').trim();
    const clientId = (env.OIDC_CLIENT_ID || '').trim();
    const clientSecret = (env.OIDC_CLIENT_SECRET || '').trim();
    const redirectUri = (env.OIDC_REDIRECT_URI || '').trim();

    if (!issuerUrl || !clientId || !clientSecret || !redirectUri) {
      return null;
    }
    return { issuerUrl, clientId, clientSecret, redirectUri };
  }

  public static getStatus(env: NodeJS.ProcessEnv = process.env): OidcHealthStatus {
    const cfg = this.getConfig(env);
    if (!cfg) {
      return {
        provider: 'oidc',
        configured: false,
        status: 'NOT_CONFIGURED',
        notes:
          'External OIDC IdP is not configured in this isolated staging environment (NOT_TESTED). Using local staging_credentials provider with scrypt + TOTP MFA.',
      };
    }

    return {
      provider: 'oidc',
      configured: true,
      status: 'CONFIGURED',
      issuerUrl: cfg.issuerUrl,
      notes: 'OIDC configuration present; requires live discovery/JWKS endpoint verification.',
    };
  }

  /**
   * Generates a PKCE S256 verifier/challenge pair and authorization redirect URL.
   */
  public static buildAuthorizationRequest(
    authorizationEndpoint: string,
    config: OidcProviderConfig
  ): {
    url: string;
    state: string;
    nonce: string;
    codeVerifier: string;
    codeChallenge: string;
  } {
    const state = crypto.randomBytes(24).toString('hex');
    const nonce = crypto.randomBytes(24).toString('hex');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    const url = new URL(authorizationEndpoint);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('redirect_uri', config.redirectUri);
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');

    return {
      url: url.toString(),
      state,
      nonce,
      codeVerifier,
      codeChallenge,
    };
  }
}
