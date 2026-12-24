// =============================================================================
// CSRF Protection for Cookie-Authenticated State-Changing Requests
// Phase 13: Double-Submit Token + Session Hash Binding + Origin Verification
// =============================================================================

import crypto from 'crypto';
import type { SessionPayload } from './session';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function getHeader(req: any, name: string): string | null {
  if (!req?.headers) return null;
  if (typeof req.headers.get === 'function') {
    return req.headers.get(name) || req.headers.get(name.toLowerCase()) || null;
  }
  return req.headers[name] || req.headers[name.toLowerCase()] || null;
}

function getCookie(req: any, name: string): string | null {
  if (req?.cookies && typeof req.cookies.get === 'function') {
    return req.cookies.get(name)?.value || null;
  }
  const cookieHeader = getHeader(req, 'cookie');
  if (!cookieHeader) return null;
  const regex = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`);
  const match = cookieHeader.match(regex);
  return match ? match[1].trim() : null;
}

export class CsrfProtection {
  /**
   * Verifies CSRF protection for cookie-authenticated mutating requests.
   * Requests authenticated exclusively via `Authorization: Bearer <jwt>` are exempt from cookie CSRF.
   */
  public static verifyRequest(
    req: any,
    options?: {
      authTransport?: 'bearer' | 'cookie';
      sessionPayload?: SessionPayload;
      allowedOrigins?: string[];
    }
  ): { valid: boolean; error?: string } {
    const method = (req?.method || 'GET').toUpperCase();
    if (!MUTATING_METHODS.has(method)) {
      return { valid: true };
    }

    // Pure Bearer-token API clients are not vulnerable to ambient browser cookie CSRF
    if (options?.authTransport === 'bearer') {
      return { valid: true };
    }

    // 1. Check Sec-Fetch-Site if provided by browser
    const fetchSite = (getHeader(req, 'sec-fetch-site') || '').toLowerCase();
    if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
      return {
        valid: false,
        error: `CSRF_ORIGIN_BLOCKED: Cross-site request rejected (Sec-Fetch-Site: ${fetchSite}).`,
      };
    }

    // 2. Check Origin vs Host when Origin header is present
    const origin = getHeader(req, 'origin');
    const host = getHeader(req, 'host');
    if (origin && host) {
      try {
        const originHost = new URL(origin).host;
        const allowed = options?.allowedOrigins || [];
        if (originHost !== host && !allowed.includes(origin)) {
          return {
            valid: false,
            error: `CSRF_ORIGIN_MISMATCH: Request Origin '${originHost}' does not match Host '${host}'.`,
          };
        }
      } catch {
        return { valid: false, error: 'CSRF_INVALID_ORIGIN: Malformed Origin header.' };
      }
    }

    // 3. Double-submit CSRF cookie + x-csrf-token header + session payload binding
    const csrfCookie = getCookie(req, 'bankscart_csrf') || getCookie(req, 'ldc_csrf');
    const csrfHeader = getHeader(req, 'x-csrf-token');

    if (!csrfCookie || !csrfHeader) {
      return {
        valid: false,
        error: 'CSRF_TOKEN_MISSING: Cookie-authenticated state-changing requests require matching bankscart_csrf cookie and x-csrf-token header.',
      };
    }

    const cookieBuf = Buffer.from(csrfCookie);
    const headerBuf = Buffer.from(csrfHeader);
    if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
      return {
        valid: false,
        error: 'CSRF_TOKEN_MISMATCH: x-csrf-token header does not match bankscart_csrf cookie.',
      };
    }

    // 4. Verify binding to cryptographic session payload if csrfTokenHash is present
    if (options?.sessionPayload?.csrfTokenHash) {
      const computedHash = crypto.createHash('sha256').update(csrfHeader).digest('hex');
      const expectedHashBuf = Buffer.from(options.sessionPayload.csrfTokenHash);
      const computedHashBuf = Buffer.from(computedHash);
      if (
        expectedHashBuf.length !== computedHashBuf.length ||
        !crypto.timingSafeEqual(expectedHashBuf, computedHashBuf)
      ) {
        return {
          valid: false,
          error: 'CSRF_SESSION_BINDING_FAILED: CSRF token is not bound to the active session.',
        };
      }
    }

    return { valid: true };
  }
}
