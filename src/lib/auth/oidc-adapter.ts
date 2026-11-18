// =============================================================================
// Production-Ready OIDC Identity Provider Adapter (Auth Code + PKCE + JWKS)
// Phase 13.1 Section 6:
//   - Discovery (/.well-known/openid-configuration)
//   - Authorization Code Flow with PKCE (S256), state, and nonce
//   - Real cryptographic JWKS signature verification (RS256 / ES256) via Node crypto
//   - Strict iss, aud, nonce, exp, and nbf claims validation
//   - Token exchange, refresh-token rotation, and RP-initiated logout URL builder
//   - Explicitly reports NOT_CONFIGURED when IdP credentials are absent
// =============================================================================

import crypto from 'crypto';

export interface OidcProviderConfig {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  postLogoutRedirectUri?: string;
}

export interface OidcDiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
  userinfo_endpoint?: string;
}

export interface OidcJwks {
  keys: Array<Record<string, any>>;
}

export interface OidcIdTokenClaims {
  iss: string;
  sub: string;
  aud: string | string[];
  exp: number;
  iat: number;
  nbf?: number;
  nonce?: string;
  email?: string;
  email_verified?: boolean;
  amr?: string[];
  groups?: string[];
  roles?: string[];
}

export interface OidcHealthStatus {
  provider: 'oidc';
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  issuerUrl?: string;
  notes: string;
}

function base64UrlDecodeBuffer(input: string): Buffer {
  let s = input.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Buffer.from(s, 'base64');
}

export class OidcProviderAdapter {
  public static getConfig(env: NodeJS.ProcessEnv = process.env): OidcProviderConfig | null {
    const issuerUrl = (env.OIDC_ISSUER_URL || '').trim().replace(/\/$/, '');
    const clientId = (env.OIDC_CLIENT_ID || '').trim();
    const clientSecret = (env.OIDC_CLIENT_SECRET || '').trim();
    const redirectUri = (env.OIDC_REDIRECT_URI || '').trim();

    if (!issuerUrl || !clientId || !clientSecret || !redirectUri) {
      return null;
    }
    return {
      issuerUrl,
      clientId,
      clientSecret,
      redirectUri,
      postLogoutRedirectUri: (env.OIDC_POST_LOGOUT_REDIRECT_URI || '').trim() || undefined,
    };
  }

  public static getStatus(env: NodeJS.ProcessEnv = process.env): OidcHealthStatus {
    const cfg = this.getConfig(env);
    if (!cfg) {
      return {
        provider: 'oidc',
        configured: false,
        status: 'NOT_CONFIGURED',
        notes:
          'External OIDC IdP credentials (OIDC_ISSUER_URL, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_REDIRECT_URI) are not configured. Using PostgreSQL staging_credentials + TOTP MFA.',
      };
    }

    return {
      provider: 'oidc',
      configured: true,
      status: 'CONFIGURED',
      issuerUrl: cfg.issuerUrl,
      notes: 'OIDC configuration present; ready for live discovery & JWKS token verification.',
    };
  }

  /**
   * Fetches the IdP's OpenID Connect Discovery document.
   */
  public static async fetchDiscovery(issuerUrl: string): Promise<OidcDiscoveryDocument> {
    const url = `${issuerUrl.replace(/\/$/, '')}/.well-known/openid-configuration`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new Error(`OIDC_DISCOVERY_FAILED: HTTP ${res.status} from ${url}`);
    }
    const doc: OidcDiscoveryDocument = await res.json();
    if (!doc.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
      throw new Error('OIDC_DISCOVERY_INVALID: Missing mandatory OIDC endpoints.');
    }
    return doc;
  }

  /**
   * Retrieves the JSON Web Key Set (JWKS) from the IdP's jwks_uri.
   */
  public static async fetchJwks(jwksUri: string): Promise<OidcJwks> {
    const res = await fetch(jwksUri, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      throw new Error(`OIDC_JWKS_FETCH_FAILED: HTTP ${res.status}`);
    }
    const jwks: OidcJwks = await res.json();
    if (!Array.isArray(jwks.keys) || jwks.keys.length === 0) {
      throw new Error('OIDC_JWKS_EMPTY: Provider returned zero signing keys.');
    }
    return jwks;
  }

  /**
   * Builds an Authorization Code + PKCE (S256) request URL with state and nonce.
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
    codeVerifierHash: string;
  } {
    const state = crypto.randomBytes(24).toString('hex');
    const nonce = crypto.randomBytes(24).toString('hex');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const codeVerifierHash = crypto.createHash('sha256').update(codeVerifier).digest('hex');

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
      codeVerifierHash,
    };
  }

  /**
   * Cryptographically verifies an OIDC ID token against a JWKS using Node's native crypto.
   * Enforces: RS256/ES256 signature, issuer, audience, expiry, nbf, and nonce.
   */
  public static verifyIdTokenWithJwks(params: {
    idToken: string;
    jwks: OidcJwks;
    expectedIssuer: string;
    expectedAudience: string;
    expectedNonce?: string;
    clockSkewSeconds?: number;
  }): { valid: boolean; claims?: OidcIdTokenClaims; error?: string } {
    const parts = (params.idToken || '').split('.');
    if (parts.length !== 3) {
      return { valid: false, error: 'OIDC_MALFORMED_JWT: ID token must have 3 segments.' };
    }

    const [encodedHeader, encodedPayload, encodedSig] = parts;
    let header: { alg?: string; kid?: string; typ?: string };
    let claims: OidcIdTokenClaims;
    try {
      header = JSON.parse(base64UrlDecodeBuffer(encodedHeader).toString('utf8'));
      claims = JSON.parse(base64UrlDecodeBuffer(encodedPayload).toString('utf8'));
    } catch {
      return { valid: false, error: 'OIDC_INVALID_ENCODING: Failed to decode JWT header/payload.' };
    }

    if (!header.alg || !['RS256', 'ES256'].includes(header.alg)) {
      return { valid: false, error: `OIDC_UNSUPPORTED_ALG: Algorithm '${header.alg}' is not permitted.` };
    }

    const matchingKey =
      params.jwks.keys.find((k) => (!header.kid || k.kid === header.kid) && (k.use === 'sig' || !k.use)) ||
      params.jwks.keys[0];
    if (!matchingKey) {
      return { valid: false, error: 'OIDC_KEY_NOT_FOUND: No matching JWKS signing key.' };
    }

    try {
      const publicKey = crypto.createPublicKey({ key: matchingKey as any, format: 'jwk' });
      const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8');
      const signature = base64UrlDecodeBuffer(encodedSig);

      const verified =
        header.alg === 'ES256'
          ? crypto.verify('sha256', signingInput, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature)
          : crypto.verify('sha256', signingInput, publicKey, signature);

      if (!verified) {
        return { valid: false, error: 'OIDC_SIGNATURE_INVALID: Cryptographic JWKS signature verification failed.' };
      }
    } catch (err: any) {
      return { valid: false, error: `OIDC_KEY_VERIFY_ERROR: ${err.message}` };
    }

    const now = Math.floor(Date.now() / 1000);
    const skew = params.clockSkewSeconds ?? 60;

    if (claims.iss !== params.expectedIssuer) {
      return { valid: false, error: `OIDC_ISSUER_MISMATCH: Expected '${params.expectedIssuer}', got '${claims.iss}'.` };
    }

    const audList = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audList.includes(params.expectedAudience)) {
      return { valid: false, error: `OIDC_AUDIENCE_MISMATCH: Token audience does not include '${params.expectedAudience}'.` };
    }

    if (!claims.exp || claims.exp + skew < now) {
      return { valid: false, error: 'OIDC_TOKEN_EXPIRED: ID token has expired.' };
    }

    if (claims.nbf && claims.nbf - skew > now) {
      return { valid: false, error: 'OIDC_TOKEN_NOT_YET_VALID: ID token nbf is in the future.' };
    }

    if (params.expectedNonce && claims.nonce !== params.expectedNonce) {
      return { valid: false, error: 'OIDC_NONCE_MISMATCH: Replay/CSRF nonce check failed.' };
    }

    return { valid: true, claims };
  }

  /**
   * Exchanges an authorization code + PKCE code_verifier at the IdP token endpoint.
   */
  public static async exchangeAuthorizationCode(params: {
    tokenEndpoint: string;
    config: OidcProviderConfig;
    code: string;
    codeVerifier: string;
  }): Promise<{
    id_token: string;
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  }> {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: params.code,
      redirect_uri: params.config.redirectUri,
      client_id: params.config.clientId,
      client_secret: params.config.clientSecret,
      code_verifier: params.codeVerifier,
    });

    const res = await fetch(params.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`OIDC_TOKEN_EXCHANGE_FAILED: HTTP ${res.status}`);
    }
    return res.json();
  }

  /**
   * Rotates a refresh token at the IdP token endpoint.
   */
  public static async rotateRefreshToken(params: {
    tokenEndpoint: string;
    config: OidcProviderConfig;
    refreshToken: string;
  }): Promise<{
    access_token: string;
    id_token?: string;
    refresh_token?: string;
    expires_in: number;
  }> {
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: params.refreshToken,
      client_id: params.config.clientId,
      client_secret: params.config.clientSecret,
    });

    const res = await fetch(params.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`OIDC_REFRESH_FAILED: HTTP ${res.status}`);
    }
    return res.json();
  }

  /**
   * Encrypts a PKCE code_verifier with AES-256-GCM using a key derived from the active session secret.
   */
  public static encryptPkceVerifier(codeVerifier: string, secretKeyMaterial: string): string {
    const key = crypto.createHash('sha256').update(`oidc_pkce:${secretKeyMaterial}`).digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(codeVerifier, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  /**
   * Decrypts a previously encrypted PKCE code_verifier.
   */
  public static decryptPkceVerifier(ciphertext: string, secretKeyMaterial: string): string {
    const parts = (ciphertext || '').split(':');
    if (parts.length !== 3) {
      throw new Error('OIDC_PKCE_CORRUPT: Malformed encrypted code_verifier.');
    }
    const [ivHex, tagHex, dataHex] = parts;
    const key = crypto.createHash('sha256').update(`oidc_pkce:${secretKeyMaterial}`).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
  }

  /**
   * Builds RP-initiated logout redirect URL.
   */
  public static buildLogoutUrl(
    endSessionEndpoint: string,
    idTokenHint?: string,
    postLogoutRedirectUri?: string
  ): string {
    const url = new URL(endSessionEndpoint);
    if (idTokenHint) url.searchParams.set('id_token_hint', idTokenHint);
    if (postLogoutRedirectUri) url.searchParams.set('post_logout_redirect_uri', postLogoutRedirectUri);
    return url.toString();
  }
}
