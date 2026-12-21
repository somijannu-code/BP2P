// =============================================================================
// Cryptographically Signed Server-Side Session Manager
// Phase 13: Secret Rotation, Revocation Registry, CSRF Binding, Fail-Closed
// Staging Secrets, Secure Cookie Flags, & Dev-Only Persona Switch Guard
// =============================================================================

import crypto from 'crypto';
import type { NextResponse } from 'next/server';
import { UserRole } from './rbac';
import { getAppConfig } from '../../config/environment';
import { PUBLISHED_EXAMPLE_SECRETS } from '../security/vault-keys';

export interface SessionPayload {
  userId: string;
  authUserId?: number;
  role: UserRole;
  sessionId: string;
  csrfTokenHash?: string;
  mfaVerified?: boolean;
  authMethod?: 'staging_credentials' | 'oidc' | 'dev_persona';
  iat: number;
  exp: number;
}

// Ephemeral CSPRNG fallback strictly for local dev/test when SESSION_SECRET is unset.
// Never hardcoded; fails closed in staging/production if SESSION_SECRET is missing or weak.
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

// In-process revoked session registry synchronized with PostgreSQL auth_sessions.revoked_at
const revokedSessions = new Map<string, number>();

function base64UrlEncode(str: string): string {
  return Buffer.from(str)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): string {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) {
    s += '=';
  }
  return Buffer.from(s, 'base64').toString('utf8');
}

function signHmac(data: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export class SessionManager {
  /**
   * Returns active environment profile: 'production' | 'staging' | 'test' | 'development'
   */
  public static getAppEnv(env: NodeJS.ProcessEnv = process.env): string {
    const appEnv = (env.APP_ENV || '').trim().toLowerCase();
    if (appEnv) return appEnv;
    return (env.NODE_ENV || 'development').trim().toLowerCase();
  }

  /**
   * Strict guard for sandbox persona switching.
   * Disabled in staging, production, and by default in test/development.
   * Requires BOTH NODE_ENV === 'development' AND ENABLE_DEV_PERSONA_SWITCH === 'true'
   * AND APP_ENV not in ('staging', 'production').
   */
  public static isDevPersonaSwitchAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
    const nodeEnv = (env.NODE_ENV || '').trim().toLowerCase();
    const appEnv = (env.APP_ENV || '').trim().toLowerCase();
    const devFlag = (env.ENABLE_DEV_PERSONA_SWITCH || '').trim().toLowerCase();

    if (appEnv === 'staging' || appEnv === 'production') return false;
    if (nodeEnv !== 'development') return false;
    return devFlag === 'true';
  }

  /**
   * Resolves the active session signing secret.
   * In staging or production, fails closed if SESSION_SECRET is missing, < 32 chars, or insecure.
   */
  public static getActiveSecret(env: NodeJS.ProcessEnv = process.env): string {
    const configured = (env.SESSION_SECRET || '').trim();
    const appEnv = this.getAppEnv(env);
    const isStrictEnv = appEnv === 'staging' || appEnv === 'production';

    if (configured) {
      if (
        isStrictEnv &&
        (configured.length < 32 ||
          configured.includes('REPLACE_WITH') ||
          configured.includes('dev_insecure') ||
          PUBLISHED_EXAMPLE_SECRETS.includes(configured))
      ) {
        throw new Error(
          'FATAL_SESSION_SECRET_CONFIG: SESSION_SECRET must be >= 32 cryptographically random characters in staging/production.'
        );
      }
      return configured;
    }

    if (isStrictEnv) {
      throw new Error(
        'FATAL_SESSION_SECRET_MISSING: SESSION_SECRET environment variable must be configured in staging/production.'
      );
    }

    return EPHEMERAL_DEV_SECRET;
  }

  /**
   * Returns valid secrets for verification (active + optional previous secret during zero-downtime rotation).
   */
  public static getVerificationSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
    const secrets = [this.getActiveSecret(env)];
    const previous = (env.SESSION_SECRET_PREVIOUS || '').trim();
    if (previous && previous.length >= 32) {
      secrets.push(previous);
    }
    return secrets;
  }

  /**
   * Determines whether cookies must carry the `Secure` attribute.
   */
  public static shouldUseSecureCookies(env: NodeJS.ProcessEnv = process.env): boolean {
    const explicit = (env.SESSION_COOKIE_SECURE || '').trim().toLowerCase();
    if (explicit === 'true') return true;
    if (explicit === 'false') return false;
    const appEnv = this.getAppEnv(env);
    return appEnv === 'staging' || appEnv === 'production';
  }

  /**
   * Generates a random CSRF token and its SHA-256 binding digest.
   */
  public static generateCsrfToken(): { csrfToken: string; csrfTokenHash: string } {
    const csrfToken = crypto.randomBytes(32).toString('hex');
    const csrfTokenHash = crypto.createHash('sha256').update(csrfToken).digest('hex');
    return { csrfToken, csrfTokenHash };
  }

  /**
   * Marks a sessionId as revoked immediately in memory (synchronized with DB auth_sessions.revoked_at).
   */
  public static revokeSessionSync(sessionId: string, expiresAtEpochSec?: number): void {
    if (!sessionId) return;
    revokedSessions.set(sessionId, expiresAtEpochSec || Math.floor(Date.now() / 1000) + 86400);
  }

  public static isSessionRevokedSync(sessionId: string): boolean {
    if (!sessionId) return false;
    return revokedSessions.has(sessionId);
  }

  public static clearRevocationCacheForTests(): void {
    revokedSessions.clear();
  }

  /**
   * Generates a cryptographically signed HMAC-SHA256 session token.
   */
  public static createSessionToken(
    userId: string | number,
    role: UserRole,
    expiresInSeconds = 86400,
    options?: {
      sessionId?: string;
      authUserId?: number;
      csrfTokenHash?: string;
      mfaVerified?: boolean;
      authMethod?: 'staging_credentials' | 'oidc' | 'dev_persona';
    }
  ): string {
    const secret = this.getActiveSecret();
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = {
      userId: String(userId),
      authUserId: options?.authUserId,
      role,
      sessionId: options?.sessionId || crypto.randomBytes(16).toString('hex'),
      csrfTokenHash: options?.csrfTokenHash,
      mfaVerified: options?.mfaVerified ?? false,
      authMethod: options?.authMethod ?? 'staging_credentials',
      iat: now,
      exp: now + expiresInSeconds,
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const dataToSign = `${encodedHeader}.${encodedPayload}`;
    const signature = signHmac(dataToSign, secret);

    return `${dataToSign}.${signature}`;
  }

  /**
   * Cryptographically verifies an HMAC-SHA256 session token.
   * Performs constant-time signature comparison across active & previous secrets,
   * validates expiration, and checks the session revocation registry.
   */
  public static verifySessionToken(
    token: string,
    env: NodeJS.ProcessEnv = process.env
  ): {
    valid: boolean;
    payload?: SessionPayload;
    error?: string;
  } {
    if (!token || typeof token !== 'string') {
      return { valid: false, error: 'Token missing or invalid type' };
    }

    const parts = token.trim().split('.');
    if (parts.length !== 3) {
      return { valid: false, error: 'Malformed token structure (expected 3 parts)' };
    }

    const [encodedHeader, encodedPayload, signature] = parts;
    const dataToSign = `${encodedHeader}.${encodedPayload}`;

    let secrets: string[];
    try {
      secrets = this.getVerificationSecrets(env);
    } catch (err: any) {
      return { valid: false, error: err.message };
    }

    const sigBuf = Buffer.from(signature);
    let signatureValid = false;

    for (const secret of secrets) {
      const expectedSignature = signHmac(dataToSign, secret);
      const expectedBuf = Buffer.from(expectedSignature);
      if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
        signatureValid = true;
        break;
      }
    }

    if (!signatureValid) {
      return { valid: false, error: 'Invalid cryptographic signature' };
    }

    try {
      const payload: SessionPayload = JSON.parse(base64UrlDecode(encodedPayload));
      const now = Math.floor(Date.now() / 1000);
      if (payload.exp && payload.exp < now) {
        return { valid: false, error: 'Session token expired' };
      }
      if (payload.sessionId && this.isSessionRevokedSync(payload.sessionId)) {
        return { valid: false, error: 'Session has been revoked' };
      }
      return { valid: true, payload };
    } catch {
      return { valid: false, error: 'Invalid JSON payload encoding' };
    }
  }

  /**
   * Extracts and verifies session token from NextRequest or standard Request.
   * Priority:
   * 1. Authorization: Bearer <token>
   * 2. Cookie: ldc_session=<token>
   */
  public static parseSessionFromRequest(req: any): {
    valid: boolean;
    payload?: SessionPayload;
    authTransport?: 'bearer' | 'cookie';
    rawToken?: string;
    error?: string;
  } {
    if (!req) {
      return { valid: false, error: 'No request object provided' };
    }

    let token: string | undefined;
    let authTransport: 'bearer' | 'cookie' | undefined;

    // 1. Check Authorization: Bearer <token>
    let authHeader: string | null = null;
    if (typeof req.headers?.get === 'function') {
      authHeader = req.headers.get('authorization');
    } else if (req.headers && typeof req.headers === 'object') {
      authHeader = req.headers['authorization'] || req.headers['Authorization'] || null;
    }

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
      authTransport = 'bearer';
    }

    // 2. Check Cookie: bankscart_session=<token> (or legacy ldc_session)
    if (!token) {
      if (req.cookies && typeof req.cookies.get === 'function') {
        const cookie = req.cookies.get('bankscart_session') || req.cookies.get('ldc_session');
        token = cookie?.value;
        if (token) authTransport = 'cookie';
      } else {
        let cookieHeader: string | null = null;
        if (typeof req.headers?.get === 'function') {
          cookieHeader = req.headers.get('cookie');
        } else if (req.headers && typeof req.headers === 'object') {
          cookieHeader = req.headers['cookie'] || req.headers['Cookie'] || null;
        }

        if (cookieHeader) {
          const match =
            cookieHeader.match(/(?:^|;\s*)bankscart_session=([^;]+)/) ||
            cookieHeader.match(/(?:^|;\s*)ldc_session=([^;]+)/);
          if (match) {
            token = match[1].trim();
            authTransport = 'cookie';
          }
        }
      }
    }

    if (!token) {
      return { valid: false, error: 'No session token found in cookie or authorization header' };
    }

    const verified = this.verifySessionToken(token);
    return {
      ...verified,
      authTransport,
      rawToken: token,
    };
  }

  /**
   * Attaches hardened HttpOnly session cookie and bound double-submit CSRF cookie.
   */
  public static setSessionCookies(
    res: NextResponse,
    token: string,
    csrfToken?: string,
    maxAgeSeconds = 3600
  ): void {
    const secure = this.shouldUseSecureCookies();
    const domain = getAppConfig().cookieDomain;

    const sessionCookieOpts: any = {
      httpOnly: true,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: maxAgeSeconds,
    };
    if (domain) sessionCookieOpts.domain = domain;

    // Primary Bankscart session cookie
    res.cookies.set('bankscart_session', token, sessionCookieOpts);

    // Backward-compatible legacy session cookie
    res.cookies.set('ldc_session', token, sessionCookieOpts);

    if (csrfToken) {
      const csrfCookieOpts: any = {
        httpOnly: false, // Readable by same-origin client to echo in x-csrf-token header
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: maxAgeSeconds,
      };
      if (domain) csrfCookieOpts.domain = domain;

      res.cookies.set('bankscart_csrf', csrfToken, csrfCookieOpts);
      res.cookies.set('ldc_csrf', csrfToken, csrfCookieOpts);
    }
  }

  /**
   * Clears session and CSRF cookies on logout/revocation.
   */
  public static clearSessionCookies(res: NextResponse): void {
    const secure = this.shouldUseSecureCookies();
    const domain = getAppConfig().cookieDomain;
    const cookieNames = ['bankscart_session', 'ldc_session', 'bankscart_csrf', 'ldc_csrf'];
    for (const name of cookieNames) {
      const clearOpts: any = {
        httpOnly: name.includes('session'),
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: 0,
      };
      if (domain) clearOpts.domain = domain;
      res.cookies.set(name, '', clearOpts);
    }
  }
}
