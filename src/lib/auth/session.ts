// =============================================================================
// Cryptographically Signed Server-Side Session Manager
// Enforces: Tamper-Proof HMAC-SHA256 Sessions & Server-Derived Principal Isolation
// Baseline: Phase 12.1.1 Authentication Integrity & RBI Cyber Security Guidelines
// =============================================================================

import crypto from 'crypto';
import { UserRole } from './rbac';

export interface SessionPayload {
  userId: string;
  role: UserRole;
  sessionId: string;
  iat: number;
  exp: number;
}

// Server-side secret key; defaults to a hardened fallback for staging/sandbox
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  'lendenclub_institutional_p2p_hmac_secret_2026_rbi_p2p_secure_signing_key';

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

export class SessionManager {
  /**
   * Generates a cryptographically signed HMAC-SHA256 session token.
   */
  public static createSessionToken(
    userId: string | number,
    role: UserRole,
    expiresInSeconds = 86400
  ): string {
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const payload: SessionPayload = {
      userId: String(userId),
      role,
      sessionId: crypto.randomBytes(16).toString('hex'),
      iat: now,
      exp: now + expiresInSeconds,
    };

    const encodedHeader = base64UrlEncode(JSON.stringify(header));
    const encodedPayload = base64UrlEncode(JSON.stringify(payload));
    const dataToSign = `${encodedHeader}.${encodedPayload}`;

    const signature = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(dataToSign)
      .digest('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    return `${dataToSign}.${signature}`;
  }

  /**
   * Cryptographically verifies an HMAC-SHA256 session token.
   * Performs constant-time signature comparison and validates expiration.
   */
  public static verifySessionToken(token: string): {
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

    const expectedSignature = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(dataToSign)
      .digest('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');

    const sigBuf = Buffer.from(signature);
    const expectedBuf = Buffer.from(expectedSignature);

    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return { valid: false, error: 'Invalid cryptographic signature' };
    }

    try {
      const payload: SessionPayload = JSON.parse(base64UrlDecode(encodedPayload));
      const now = Math.floor(Date.now() / 1000);
      if (payload.exp && payload.exp < now) {
        return { valid: false, error: 'Session token expired' };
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
    error?: string;
  } {
    if (!req) {
      return { valid: false, error: 'No request object provided' };
    }

    let token: string | undefined;

    // 1. Check Authorization: Bearer <token>
    let authHeader: string | null = null;
    if (typeof req.headers?.get === 'function') {
      authHeader = req.headers.get('authorization');
    } else if (req.headers && typeof req.headers === 'object') {
      authHeader = req.headers['authorization'] || req.headers['Authorization'] || null;
    }

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7).trim();
    }

    // 2. Check Cookie: ldc_session=<token>
    if (!token) {
      if (req.cookies && typeof req.cookies.get === 'function') {
        const cookie = req.cookies.get('ldc_session');
        token = cookie?.value;
      } else {
        let cookieHeader: string | null = null;
        if (typeof req.headers?.get === 'function') {
          cookieHeader = req.headers.get('cookie');
        } else if (req.headers && typeof req.headers === 'object') {
          cookieHeader = req.headers['cookie'] || req.headers['Cookie'] || null;
        }

        if (cookieHeader) {
          const match = cookieHeader.match(/ldc_session=([^;]+)/);
          if (match) {
            token = match[1].trim();
          }
        }
      }
    }

    if (!token) {
      return { valid: false, error: 'No session token found in cookie or authorization header' };
    }

    return this.verifySessionToken(token);
  }
}
