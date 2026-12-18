// =============================================================================
// Phase 71: account emails (sign-up verification, password reset).
// - Sent through NotificationProviderService (masked audit log, idempotency, rate limits).
// - Links are built ONLY from the configured app base URL (APP_BASE_URL / environment default),
//   never from the request's Host header, so a forged request cannot point a reset link elsewhere.
// - Never logs tokens or full addresses. Never throws: callers learn the outcome and stay honest.
// =============================================================================

import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { getAppConfig } from '@/config/environment';
import { NotificationProviderService, resolveEmailTransport } from '@/lib/notifications/provider';
import { StructuredLogger } from '@/lib/infra/structured-logger';

/** What happened to the email, in terms the caller can show truthfully. */
export type EmailDelivery = 'SENT' | 'NOT_CONFIGURED' | 'FAILED' | 'RATE_LIMITED';

export function isEmailDeliveryConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return resolveEmailTransport(env).configured;
}

function appBaseUrl(): string {
  return getAppConfig().appBaseUrl.replace(/\/$/, '');
}

export function verificationLinkPath(rawToken: string): string {
  return `/verify-email?token=${encodeURIComponent(rawToken)}`;
}

export function resetLinkPath(rawToken: string): string {
  return `/reset-password?token=${encodeURIComponent(rawToken)}`;
}

function idemKey(kind: string, rawToken: string): string {
  return `${kind}:${crypto.createHash('sha256').update(rawToken).digest('hex').slice(0, 32)}`;
}

async function deliver(db: DatabaseClient, p: {
  kind: 'verify' | 'reset';
  email: string;
  participantId?: number | null;
  subject: string;
  bodyText: string;
  rawToken: string;
  templateCode: string;
}): Promise<EmailDelivery> {
  try {
    const result = await new NotificationProviderService(db).send({
      participantId: p.participantId ?? null,
      channel: 'EMAIL',
      recipient: p.email,
      templateCode: p.templateCode,
      subject: p.subject,
      bodyText: p.bodyText,
      idempotencyKey: idemKey(p.kind, p.rawToken),
      maxAttempts: 2,
    });
    if (result.status === 'DELIVERED' || result.status === 'QUEUED') return 'SENT';
    if (result.status === 'NOT_CONFIGURED') return 'NOT_CONFIGURED';
    if (result.status === 'RATE_LIMITED') return 'RATE_LIMITED';
    return 'FAILED';
  } catch (err: any) {
    StructuredLogger.warn('Account email could not be dispatched', {
      kind: p.kind,
      templateCode: p.templateCode,
      reason: String(err?.message || err).slice(0, 120),
    });
    return isEmailDeliveryConfigured() ? 'FAILED' : 'NOT_CONFIGURED';
  }
}

export async function sendVerificationEmail(
  db: DatabaseClient,
  p: { email: string; rawToken: string; participantId?: number | null }
): Promise<EmailDelivery> {
  const link = `${appBaseUrl()}${verificationLinkPath(p.rawToken)}`;
  return deliver(db, {
    kind: 'verify',
    email: p.email,
    participantId: p.participantId,
    templateCode: 'AUTH_EMAIL_VERIFICATION',
    subject: 'Confirm your email for Bankscart',
    rawToken: p.rawToken,
    bodyText: [
      'Welcome to Bankscart.',
      '',
      'Confirm your email address by opening this link (valid for 24 hours):',
      link,
      '',
      "If you didn't create a Bankscart account, you can ignore this email.",
    ].join('\n'),
  });
}

export async function sendPasswordResetEmail(
  db: DatabaseClient,
  p: { email: string; rawToken: string; participantId?: number | null }
): Promise<EmailDelivery> {
  const link = `${appBaseUrl()}${resetLinkPath(p.rawToken)}`;
  return deliver(db, {
    kind: 'reset',
    email: p.email,
    participantId: p.participantId,
    templateCode: 'AUTH_PASSWORD_RESET',
    subject: 'Reset your Bankscart password',
    rawToken: p.rawToken,
    bodyText: [
      'We received a request to reset your Bankscart password.',
      '',
      'Choose a new password by opening this link (valid for 15 minutes, single use):',
      link,
      '',
      "If you didn't ask for this, ignore this email; your password stays the same.",
    ].join('\n'),
  });
}
