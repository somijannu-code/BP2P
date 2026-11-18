// =============================================================================
// Next.js Edge Middleware: Security Headers, Request Correlation IDs, & Cookie CSRF
// Phase 13 Workstream D & F: Hardened HTTP response posture & traceability
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Public unauthenticated auth entry points exempt from pre-existing CSRF cookie check
const CSRF_EXEMPT_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/recovery',
]);

const MAX_API_BODY_BYTES = 1_048_576; // 1 MiB request-size limit

export function middleware(req: NextRequest) {
  const correlationId =
    req.headers.get('x-request-id') ||
    req.headers.get('x-correlation-id') ||
    `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const method = req.method.toUpperCase();
  const pathname = req.nextUrl.pathname;

  // Enforce request-size limit on API endpoints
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

  // Enforce Origin + Double-Submit CSRF protection for cookie-authenticated API mutations
  if (
    pathname.startsWith('/api/') &&
    MUTATING_METHODS.has(method) &&
    !CSRF_EXEMPT_PATHS.has(pathname)
  ) {
    const authHeader = req.headers.get('authorization');
    const hasSessionCookie = Boolean(req.cookies.get('ldc_session')?.value);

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

      const origin = req.headers.get('origin');
      const host = req.headers.get('host');
      if (origin && host) {
        try {
          if (new URL(origin).host !== host) {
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

      const csrfCookie = req.cookies.get('ldc_csrf')?.value;
      const csrfHeader = req.headers.get('x-csrf-token');
      if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
        return NextResponse.json(
          {
            success: false,
            code: 'CSRF_TOKEN_INVALID',
            error: 'Missing or mismatched CSRF protection token (ldc_csrf cookie vs x-csrf-token header).',
            correlationId,
          },
          { status: 403, headers: { 'X-Request-Id': correlationId } }
        );
      }
    }
  }

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-request-id', correlationId);

  const res = NextResponse.next({
    request: { headers: requestHeaders },
  });

  // Security & Observability Headers
  res.headers.set('X-Request-Id', correlationId);
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.headers.set('X-XSS-Protection', '0');
  res.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );

  if (process.env.APP_ENV === 'staging' || process.env.APP_ENV === 'production') {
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
