// =============================================================================
// Next.js Edge Middleware: Security Headers, CORS Restrictions, Trusted Client IP,
// Request Correlation IDs, Payload Limits & Cookie CSRF Protection
// Phase 13.2: Hardened external HTTPS & reverse-proxy posture
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { isProtectedPagePath, isSafeNextPath, SESSION_COOKIE_NAMES } from '@/lib/auth/portal-routing';
import { buildContentSecurityPolicy, generateCspNonce } from '@/lib/security/csp';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Public unauthenticated auth entry points & HMAC-signed external webhooks
// exempt from ambient session-cookie CSRF check (webhooks enforce HMAC-SHA256).
const CSRF_EXEMPT_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/recovery',
  '/api/v1/auth/oidc/login',
  '/api/v1/auth/oidc/callback',
  '/api/v1/notifications/webhook',
  '/api/v1/onboarding/register',
  '/api/v1/onboarding/verify-email',
  '/api/v1/onboarding/resend-verification',
  '/api/role/switch',
]);

const MAX_API_BODY_BYTES = 1_048_576; // 1 MiB request-size limit

function getAllowedCorsOrigins(req: NextRequest): Set<string> {
  const allowed = new Set<string>();
  const raw = (process.env.CORS_ALLOWED_ORIGINS || '').trim();
  if (raw) {
    for (const entry of raw.split(',')) {
      const normalized = entry.trim().replace(/\/$/, '');
      if (normalized && normalized !== '*') {
        allowed.add(normalized);
      }
    }
  }
  const baseUrl = (process.env.STAGING_BASE_URL || '').trim().replace(/\/$/, '');
  if (baseUrl) allowed.add(baseUrl);

  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '') || 'https';
  if (host) {
    allowed.add(`${proto}://${host}`);
  }
  return allowed;
}

function extractTrustedClientIp(req: NextRequest): string {
  const realIp = (req.headers.get('x-real-ip') || '').trim();
  if (realIp) return realIp;

  const xff = (req.headers.get('x-forwarded-for') || '').trim();
  if (xff) {
    const hops = xff.split(',').map((s) => s.trim()).filter(Boolean);
    if (hops.length > 0) return hops[0];
  }

  return '127.0.0.1';
}

export function middleware(req: NextRequest) {
  const correlationId =
    req.headers.get('x-request-id') ||
    req.headers.get('x-correlation-id') ||
    `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const method = req.method.toUpperCase();
  const pathname = req.nextUrl.pathname;
  const origin = req.headers.get('origin')?.trim().replace(/\/$/, '') || null;
  const clientIp = extractTrustedClientIp(req);

  // 0. Phase 57.3: Signed-out visitors to portal pages are redirected to /login.
  //    This is a UX guard only (cookie presence); every portal API still verifies the
  //    session signature and server-side revocation store.
  if ((method === 'GET' || method === 'HEAD') && !pathname.startsWith('/api/') && isProtectedPagePath(pathname)) {
    const hasSessionCookieForPage = SESSION_COOKIE_NAMES.some((name) => Boolean(req.cookies.get(name)?.value));
    if (!hasSessionCookieForPage) {
      const loginUrl = req.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.search = '';
      const next = `${pathname}${req.nextUrl.search}`;
      if (isSafeNextPath(next)) loginUrl.searchParams.set('next', next);
      const redirect = NextResponse.redirect(loginUrl, 307);
      redirect.headers.set('X-Request-Id', correlationId);
      redirect.headers.set('Cache-Control', 'no-store');
      return redirect;
    }
  }

  // 1. Strict CORS Policy on /api/* endpoints (never allow '*' with credentials)
  if (pathname.startsWith('/api/') && origin) {
    const allowedOrigins = getAllowedCorsOrigins(req);
    const isOriginAllowed = allowedOrigins.has(origin);

    if (method === 'OPTIONS') {
      if (!isOriginAllowed) {
        return NextResponse.json(
          {
            success: false,
            code: 'CORS_ORIGIN_REJECTED',
            error: 'Cross-origin API preflight rejected by strict CORS policy.',
            correlationId,
          },
          {
            status: 403,
            headers: {
              'X-Request-Id': correlationId,
              Vary: 'Origin',
            },
          }
        );
      }
      return new NextResponse(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-CSRF-Token, X-Request-Id, Idempotency-Key',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin',
          'X-Request-Id': correlationId,
        },
      });
    }

    if (!isOriginAllowed) {
      return NextResponse.json(
        {
          success: false,
          code: 'CORS_ORIGIN_REJECTED',
          error: 'Cross-origin API request rejected by strict CORS policy.',
          correlationId,
        },
        {
          status: 403,
          headers: {
            'X-Request-Id': correlationId,
            Vary: 'Origin',
          },
        }
      );
    }
  }

  // 2. Enforce request-size limit on API endpoints
  if (pathname.startsWith('/api/') && MUTATING_METHODS.has(method)) {
    const contentLength = Number(req.headers.get('content-length') || '0');
    if (contentLength > MAX_API_BODY_BYTES) {
      return NextResponse.json(
        {
          success: false,
          code: 'PAYLOAD_TOO_LARGE',
          error: `Request body exceeds maximum allowed size (${MAX_API_BODY_BYTES} bytes).`,
          correlationId,
        },
        { status: 413, headers: { 'X-Request-Id': correlationId } }
      );
    }
  }

  // 3. Enforce Origin + Double-Submit CSRF protection for cookie-authenticated API mutations
  if (
    pathname.startsWith('/api/') &&
    MUTATING_METHODS.has(method) &&
    !CSRF_EXEMPT_PATHS.has(pathname)
  ) {
    const authHeader = req.headers.get('authorization');
    const hasSessionCookie = Boolean(
      req.cookies.get('bankscart_session')?.value || req.cookies.get('ldc_session')?.value
    );

    // Only enforce cookie-CSRF when request relies on ambient session cookie (not Bearer token)
    if (hasSessionCookie && (!authHeader || !authHeader.startsWith('Bearer '))) {
      const fetchSite = (req.headers.get('sec-fetch-site') || '').toLowerCase();
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
        return NextResponse.json(
          {
            success: false,
            code: 'CSRF_ORIGIN_BLOCKED',
            error: `Cross-site mutation rejected (Sec-Fetch-Site: ${fetchSite}).`,
            correlationId,
          },
          { status: 403, headers: { 'X-Request-Id': correlationId } }
        );
      }

      const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          const allowedOrigins = getAllowedCorsOrigins(req);
          const isOriginAllowed = originHost === host || allowedOrigins.has(origin);
          if (!isOriginAllowed) {
            return NextResponse.json(
              {
                success: false,
                code: 'CSRF_ORIGIN_MISMATCH',
                error: 'Cross-origin cookie mutation rejected.',
                correlationId,
              },
              { status: 403, headers: { 'X-Request-Id': correlationId } }
            );
          }
        } catch {
          return NextResponse.json(
            { success: false, code: 'CSRF_INVALID_ORIGIN', error: 'Invalid Origin header.', correlationId },
            { status: 403, headers: { 'X-Request-Id': correlationId } }
          );
        }
      }

      const csrfCookie =
        req.cookies.get('bankscart_csrf')?.value || req.cookies.get('ldc_csrf')?.value;
      const csrfHeader = req.headers.get('x-csrf-token');
      if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
        return NextResponse.json(
          {
            success: false,
            code: 'CSRF_TOKEN_INVALID',
            error: 'Missing or mismatched CSRF protection token (CSRF cookie vs x-csrf-token header).',
            correlationId,
          },
          { status: 403, headers: { 'X-Request-Id': correlationId } }
        );
      }
    }
  }

  // Phase 63: per-request CSP nonce. Next.js reads the request-side CSP header to put the nonce
  // on its own scripts; the root layout reads x-nonce for its inline theme script.
  const cspNonce = generateCspNonce();
  const contentSecurityPolicy = buildContentSecurityPolicy(cspNonce, {
    isDevelopment: process.env.NODE_ENV === 'development',
  });

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-request-id', correlationId);
  requestHeaders.set('x-client-ip', clientIp);
  requestHeaders.set('x-nonce', cspNonce);
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicy);

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });

  // 4. Security & Observability Headers
  res.headers.set('X-Request-Id', correlationId);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  // Phase 58.6: the live-photo KYC step needs the camera, for this origin only, on the onboarding pages.
  const cameraAllowed = pathname === '/lender/onboarding' || pathname === '/borrower/onboarding';
  res.headers.set(
    'Permissions-Policy',
    `camera=${cameraAllowed ? '(self)' : '()'}, microphone=(), geolocation=(), payment=()`
  );
  res.headers.set('X-XSS-Protection', '0');
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  res.headers.set('Content-Security-Policy', contentSecurityPolicy);

  if (pathname.startsWith('/api/') && origin) {
    res.headers.set('Access-Control-Allow-Origin', origin);
    res.headers.set('Access-Control-Allow-Credentials', 'true');
    res.headers.set('Vary', 'Origin');
  }

  const effectiveProto = (
    req.headers.get('x-forwarded-proto') ||
    req.nextUrl.protocol.replace(':', '') ||
    'http'
  )
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (
    effectiveProto === 'https' &&
    (process.env.APP_ENV === 'staging' || process.env.APP_ENV === 'production')
  ) {
    res.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (pathname.startsWith('/api/')) {
    res.headers.set('Cache-Control', 'no-store, max-age=0');
  }

  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
