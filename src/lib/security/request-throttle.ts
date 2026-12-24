// =============================================================================
// Phase 77: per-client request throttle for public, pre-session endpoints (sign-up, password
// recovery, email verification, unsigned provider webhooks). Every request counts, not just
// failures, so these endpoints cannot be used to flood mailboxes or create accounts in bulk.
// Uses the shared Redis counter when available and the per-server in-memory limiter as well
// (the stricter of the two wins), like the login limiter in StagingAuthService.
// =============================================================================

import { NextResponse } from 'next/server';
import { RedisService } from '@/lib/infra/redis';
import { SecurityRateLimiter } from './rate-limiter';

export interface ThrottleRule {
  /** Short bucket name, e.g. 'signup'. */
  bucket: string;
  /** Requests allowed per window. */
  max: number;
  windowSeconds: number;
}

/** Same trusted-IP rule as the middleware: x-real-ip from the proxy first, then the first x-forwarded-for hop. */
export function clientIp(req: Request): string {
  const realIp = (req.headers.get('x-real-ip') || '').trim();
  if (realIp) return realIp;
  const first = (req.headers.get('x-forwarded-for') || '').split(',')[0]?.trim();
  return first || 'unknown';
}

/**
 * Counts this request against `rule` for `subject` (default: the client IP). Returns a 429
 * response when the limit is reached, otherwise null.
 */
export async function throttle(req: Request, rule: ThrottleRule, subject?: string): Promise<NextResponse | null> {
  const key = `throttle:${rule.bucket}:${(subject || clientIp(req)).toLowerCase().slice(0, 200)}`;
  const opts = { maxAttempts: rule.max, windowMs: rule.windowSeconds * 1000, lockoutMs: rule.windowSeconds * 1000 };
  const local = SecurityRateLimiter.checkLimit(key, opts);
  const shared = await RedisService.checkDistributedRateLimit(key, rule.max, rule.windowSeconds);
  if (!local.allowed || !shared.allowed) {
    return NextResponse.json(
      { success: false, code: 'RATE_LIMITED', error: 'Too many requests. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(Math.max(1, Math.ceil((local.resetMs || rule.windowSeconds * 1000) / 1000))) } }
    );
  }
  SecurityRateLimiter.recordFailure(key, opts);
  await RedisService.recordDistributedFailure(key, rule.max, rule.windowSeconds, rule.windowSeconds);
  return null;
}

/** Limits used by the public endpoints (documented in docs/security/ROUTE_AUTH_MATRIX.md). */
export const THROTTLE_RULES = {
  signup: { bucket: 'signup', max: 40, windowSeconds: 3600 },
  recoveryPerIp: { bucket: 'recovery-ip', max: 20, windowSeconds: 900 },
  recoveryPerEmail: { bucket: 'recovery-email', max: 5, windowSeconds: 3600 },
  verifyEmail: { bucket: 'verify-email', max: 60, windowSeconds: 900 },
  staffSetup: { bucket: 'staff-setup', max: 40, windowSeconds: 900 },
  screenProblem: { bucket: 'screen-problem', max: 20, windowSeconds: 900 },
  providerWebhook: { bucket: 'provider-webhook', max: 120, windowSeconds: 60 },
  grievanceWrite: { bucket: 'grievance-write', max: 20, windowSeconds: 3600 },
  grievanceReply: { bucket: 'grievance-reply', max: 30, windowSeconds: 3600 },
  privacyRequest: { bucket: 'privacy-request', max: 10, windowSeconds: 3600 },
  documentUpload: { bucket: 'document-upload', max: 20, windowSeconds: 3600 },
  profileUpdate: { bucket: 'profile-update', max: 30, windowSeconds: 3600 },
  paymentHelp: { bucket: 'payment-help', max: 20, windowSeconds: 3600 },
  phoneAlerts: { bucket: 'phone-alerts', max: 120, windowSeconds: 3600 },
  paymentAction: { bucket: 'payment-action', max: 20, windowSeconds: 3600 },
} as const satisfies Record<string, ThrottleRule>;
