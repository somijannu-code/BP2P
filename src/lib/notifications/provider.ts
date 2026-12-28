// =============================================================================
// External Notification Provider Adapter (Email, SMS & OTP Delivery)
// Phase 13.2 Section 7:
//   - Real HTTP Email / SMS / OTP delivery with retry & exponential backoff
//   - Idempotency-key duplicate prevention backed by PostgreSQL unique index
//   - Per-recipient rate limiting (Redis-backed with in-memory fallback)
//   - HMAC-SHA256 signed delivery-status callback verification & audit update
//   - NEVER claims an internal DB notification equals delivered Email/SMS
//   - NEVER logs raw OTPs, passwords, or unmasked recipient PII
//   - Explicitly reports NOT_CONFIGURED when provider credentials are absent
// =============================================================================

import { sandboxOutboxAllowed, storeSandboxEmail } from './sandbox-outbox';
import crypto from 'crypto';
import { smsRegistration, type SmsLang } from './sms-templates';
import type { DatabaseClient } from '@/db/client';
import { StructuredLogger } from '../infra/structured-logger';
import { RedisService } from '../infra/redis';

export type NotificationChannel = 'EMAIL' | 'SMS' | 'OTP_SMS' | 'OTP_EMAIL';
export type DeliveryStatus =
  | 'QUEUED'
  | 'DELIVERED'
  | 'FAILED'
  | 'RETRYING'
  | 'NOT_CONFIGURED'
  | 'RATE_LIMITED';

export interface NotificationDeliveryResult {
  deliveryUuid: string;
  channel: NotificationChannel;
  provider: string;
  status: DeliveryStatus;
  attempts: number;
  deduplicated?: boolean;
  providerMessageId?: string;
  failureReason?: string;
  /** Phase 82: sandbox only — a copy was kept in the staff-readable sandbox email outbox. */
  sandboxOutbox?: boolean;
}

export interface NotificationProviderStatus {
  email: { configured: boolean; status: 'CONFIGURED' | 'NOT_CONFIGURED'; provider: string };
  sms: { configured: boolean; status: 'CONFIGURED' | 'NOT_CONFIGURED'; provider: string };
  otp: { configured: boolean; status: 'CONFIGURED' | 'NOT_CONFIGURED'; provider: string };
  webhookSecretConfigured: boolean;
}

const localRateWindow = new Map<string, { count: number; resetAt: number }>();

const RESEND_DEFAULT_URL = 'https://api.resend.com/emails';
const PROVIDER_TIMEOUT_MS = 10_000;

/**
 * Email transport settings (Phase 71). Two shapes are supported:
 *  - Resend: EMAIL_PROVIDER_NAME=resend, EMAIL_PROVIDER_API_KEY, EMAIL_FROM_ADDRESS
 *    (EMAIL_PROVIDER_API_URL optional; defaults to Resend's API).
 *  - Generic HTTPS gateway: EMAIL_PROVIDER_API_URL + EMAIL_PROVIDER_API_KEY
 *    (EMAIL_FROM_ADDRESS optional), JSON body {channel,to,from,subject,text,templateCode}.
 */
export function resolveEmailTransport(env: NodeJS.ProcessEnv = process.env): {
  configured: boolean;
  kind: 'resend' | 'generic' | 'none';
  apiUrl: string;
  apiKey: string;
  from: string;
  providerName: string;
} {
  const name = (env.EMAIL_PROVIDER_NAME || '').trim().toLowerCase();
  const rawUrl = (env.EMAIL_PROVIDER_API_URL || '').trim();
  const apiKey = (env.EMAIL_PROVIDER_API_KEY || '').trim();
  const from = (env.EMAIL_FROM_ADDRESS || '').trim();
  const isResend = name === 'resend' || /(^|\.)resend\.com/i.test(rawUrl.replace(/^https?:\/\//, '').split('/')[0] || '');
  if (isResend) {
    const apiUrl = rawUrl || RESEND_DEFAULT_URL;
    return { configured: Boolean(apiKey && from), kind: 'resend', apiUrl, apiKey, from, providerName: 'resend' };
  }
  if (rawUrl && apiKey) {
    return { configured: true, kind: 'generic', apiUrl: rawUrl, apiKey, from, providerName: env.EMAIL_PROVIDER_NAME || 'http_email_gateway' };
  }
  return { configured: false, kind: 'none', apiUrl: '', apiKey: '', from: '', providerName: 'email_provider_unconfigured' };
}

function maskEmail(email: string): string {
  const [local, domain] = (email || '').split('@');
  if (!domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function maskPhone(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

function hashRecipientForRateLimit(channel: NotificationChannel, recipient: string): string {
  return crypto
    .createHash('sha256')
    .update(`${channel}:${recipient.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 24);
}

export class NotificationProviderService {
  private db: DatabaseClient;

  constructor(db: DatabaseClient) {
    this.db = db;
  }

  public static resetLocalRateLimiter(): void {
    localRateWindow.clear();
  }

  public static getProviderStatus(env: NodeJS.ProcessEnv = process.env): NotificationProviderStatus {
    const emailTransport = resolveEmailTransport(env);
    const emailConfigured = emailTransport.configured;
    // Phase 100: without the DLT registration, Indian networks drop the messages, so SMS does not count as set up.
    const smsConfigured = Boolean(
      (env.SMS_PROVIDER_API_URL || '').trim() && (env.SMS_PROVIDER_API_KEY || '').trim() && smsRegistration(env).missing.length === 0
    );
    const webhookSecretConfigured = Boolean((env.NOTIFICATION_WEBHOOK_SECRET || '').trim());
    return {
      email: {
        configured: emailConfigured,
        status: emailConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        provider: emailConfigured ? emailTransport.providerName : 'NONE',
      },
      sms: {
        configured: smsConfigured,
        status: smsConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        provider: smsConfigured ? env.SMS_PROVIDER_NAME || 'http_sms_gateway' : 'NONE',
      },
      otp: {
        configured: smsConfigured || emailConfigured,
        status: smsConfigured || emailConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        provider: smsConfigured
          ? env.SMS_PROVIDER_NAME || 'http_sms_gateway'
          : emailConfigured
          ? emailTransport.providerName
          : 'NONE',
      },
      webhookSecretConfigured,
    };
  }

  /**
   * Computes HMAC-SHA256 webhook signature over `${timestamp}.${rawBody}`.
   */
  public static signDeliveryCallback(rawBody: string, timestampSec: number, secret: string): string {
    return crypto
      .createHmac('sha256', secret)
      .update(`${timestampSec}.${rawBody}`)
      .digest('hex');
  }

  /**
   * Verifies HMAC-SHA256 delivery callback signature & freshness (±300s replay guard).
   */
  public static verifyDeliveryCallback(params: {
    rawBody: string;
    timestampHeader: string | null;
    signatureHeader: string | null;
    secret: string;
    maxSkewSeconds?: number;
  }): { valid: boolean; error?: string } {
    const ts = Number(params.timestampHeader || '');
    if (!Number.isFinite(ts) || ts <= 0) {
      return { valid: false, error: 'MISSING_OR_INVALID_TIMESTAMP' };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const maxSkew = params.maxSkewSeconds ?? 300;
    if (Math.abs(nowSec - ts) > maxSkew) {
      return { valid: false, error: 'STALE_WEBHOOK_TIMESTAMP' };
    }
    const sig = (params.signatureHeader || '').trim();
    if (!sig) {
      return { valid: false, error: 'MISSING_SIGNATURE' };
    }
    const expected = this.signDeliveryCallback(params.rawBody, ts, params.secret);
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, error: 'INVALID_HMAC_SIGNATURE' };
    }
    return { valid: true };
  }

  private async checkAndRecordRecipientRateLimit(
    channel: NotificationChannel,
    recipient: string
  ): Promise<{ allowed: boolean; retryAfterSec?: number }> {
    const isOtp = channel === 'OTP_SMS' || channel === 'OTP_EMAIL';
    const maxPerWindow = isOtp ? 5 : 15;
    const windowSec = 600; // 10 minutes
    const rateKey = `ntf:${hashRecipientForRateLimit(channel, recipient)}`;

    const redisRes = await RedisService.checkRateLimit(rateKey, maxPerWindow, windowSec);
    if (redisRes.mode === 'REAL_REDIS') {
      return {
        allowed: redisRes.allowed,
        retryAfterSec: redisRes.allowed ? undefined : windowSec,
      };
    }

    // In-memory fallback for single-instance / unconfigured Redis
    const now = Date.now();
    const existing = localRateWindow.get(rateKey);
    if (!existing || existing.resetAt <= now) {
      localRateWindow.set(rateKey, { count: 1, resetAt: now + windowSec * 1000 });
      return { allowed: true };
    }
    if (existing.count >= maxPerWindow) {
      return { allowed: false, retryAfterSec: Math.ceil((existing.resetAt - now) / 1000) };
    }
    existing.count += 1;
    return { allowed: true };
  }

  /**
   * Dispatches an external Email, SMS, or OTP notification with deduplication,
   * rate limiting, retry/backoff handling, and masked PostgreSQL audit logging.
   * When credentials are unconfigured, records status = 'NOT_CONFIGURED' honestly.
   */
  public async send(params: {
    participantId?: number | null;
    channel: NotificationChannel;
    recipient: string;
    templateCode: string;
    subject?: string;
    bodyText: string;
    containsOtp?: boolean;
    /** Text messages: the language of the registered template. English when left out. */
    language?: SmsLang;
    idempotencyKey?: string;
    correlationId?: string;
    maxAttempts?: number;
  }): Promise<NotificationDeliveryResult> {
    const isEmail = params.channel === 'EMAIL' || params.channel === 'OTP_EMAIL';
    const recipientMasked = isEmail ? maskEmail(params.recipient) : maskPhone(params.recipient);
    const maxAttempts = Math.min(3, Math.max(1, params.maxAttempts || 3));

    // 1. Idempotency-key duplicate prevention
    if (params.idempotencyKey) {
      const existing = await this.db.query<any>(
        `SELECT delivery_uuid, channel, provider_name, delivery_status, attempt_count, provider_message_id, failure_reason
         FROM notification_delivery_logs
         WHERE idempotency_key = $1
         LIMIT 1;`,
        [params.idempotencyKey]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        return {
          deliveryUuid: row.delivery_uuid,
          channel: row.channel as NotificationChannel,
          provider: row.provider_name,
          status: row.delivery_status as DeliveryStatus,
          attempts: Number(row.attempt_count || 0),
          deduplicated: true,
          providerMessageId: row.provider_message_id || undefined,
          failureReason: row.failure_reason || undefined,
        };
      }
    }

    const deliveryUuid = `ntf_${crypto.randomBytes(12).toString('hex')}`;

    const emailTransport = isEmail ? resolveEmailTransport() : null;
    const apiUrl = isEmail ? emailTransport!.apiUrl : (process.env.SMS_PROVIDER_API_URL || '').trim();
    const apiKey = isEmail ? emailTransport!.apiKey : (process.env.SMS_PROVIDER_API_KEY || '').trim();
    const providerName = isEmail
      ? emailTransport!.providerName
      : process.env.SMS_PROVIDER_NAME || (apiUrl ? 'http_sms_gateway' : 'sms_provider_unconfigured');

    // Phase 100: a text message goes out only with its registered entity ID, sender header and template ID.
    const registration = isEmail ? null : smsRegistration();
    const smsTemplateId = registration?.templates.get(`${params.templateCode}.${params.language || 'en'}`);
    const unregistered = registration !== null && (!smsTemplateId || registration.missing.some((m) => m === 'SMS_DLT_ENTITY_ID' || m === 'SMS_SENDER_ID'));

    // 2. Honest NOT_CONFIGURED check before attempting dispatch
    if (isEmail ? !emailTransport!.configured : !apiUrl || !apiKey || unregistered) {
      const reason = isEmail
        ? emailTransport!.kind === 'resend'
          ? 'EMAIL_PROVIDER_NOT_CONFIGURED: Resend needs EMAIL_PROVIDER_API_KEY and EMAIL_FROM_ADDRESS.'
          : 'EMAIL_PROVIDER_NOT_CONFIGURED: Missing EMAIL_PROVIDER_API_URL / EMAIL_PROVIDER_API_KEY.'
        : !apiUrl || !apiKey
        ? 'SMS_PROVIDER_NOT_CONFIGURED: Missing SMS_PROVIDER_API_URL / SMS_PROVIDER_API_KEY.'
        : 'SMS_TEMPLATE_NOT_REGISTERED: Missing SMS_DLT_ENTITY_ID, SMS_SENDER_ID or this message in SMS_DLT_TEMPLATES.';

      await this.persistAuditLog({
        deliveryUuid,
        participantId: params.participantId ?? null,
        channel: params.channel,
        providerName,
        recipientMasked,
        templateCode: params.templateCode,
        status: 'NOT_CONFIGURED',
        attempts: 0,
        maxAttempts,
        failureReason: reason,
        correlationId: params.correlationId,
        idempotencyKey: params.idempotencyKey,
      });

      StructuredLogger.warn('External notification provider not configured; delivery skipped', {
        correlationId: params.correlationId,
        channel: params.channel,
        templateCode: params.templateCode,
        recipientMasked,
        status: 'NOT_CONFIGURED',
      });

      // Phase 82: in the sandbox, keep a copy for staff instead of dropping the email (never in production).
      let sandboxOutbox = false;
      if (isEmail && sandboxOutboxAllowed()) {
        try {
          sandboxOutbox = await storeSandboxEmail(this.db as any, {
            deliveryUuid,
            participantId: params.participantId ?? null,
            recipient: params.recipient,
            recipientMasked,
            templateCode: params.templateCode,
            subject: params.subject,
            bodyText: params.bodyText,
            containsOtp: params.containsOtp,
          });
        } catch (err: any) {
          StructuredLogger.warn('Sandbox email outbox write failed', { templateCode: params.templateCode, error: String(err?.message || err).slice(0, 120) });
        }
      }

      return {
        deliveryUuid,
        channel: params.channel,
        provider: providerName,
        status: 'NOT_CONFIGURED',
        attempts: 0,
        failureReason: reason,
        ...(sandboxOutbox ? { sandboxOutbox: true } : {}),
      };
    }

    // 3. Per-recipient rate limiting (prevents OTP/SMS/Email flooding)
    const rateCheck = await this.checkAndRecordRecipientRateLimit(params.channel, params.recipient);
    if (!rateCheck.allowed) {
      const reason = `RECIPIENT_RATE_LIMITED: Retry after ${rateCheck.retryAfterSec || 60}s.`;
      await this.persistAuditLog({
        deliveryUuid,
        participantId: params.participantId ?? null,
        channel: params.channel,
        providerName,
        recipientMasked,
        templateCode: params.templateCode,
        status: 'FAILED',
        attempts: 0,
        maxAttempts,
        failureReason: reason,
        correlationId: params.correlationId,
        idempotencyKey: params.idempotencyKey,
      });
      return {
        deliveryUuid,
        channel: params.channel,
        provider: providerName,
        status: 'RATE_LIMITED',
        attempts: 0,
        failureReason: reason,
      };
    }

    // 4. External HTTP dispatch with exponential backoff retries
    let attempts = 0;
    let lastError = '';

    while (attempts < maxAttempts) {
      attempts++;
      try {
        const res = await fetch(apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            'Idempotency-Key': params.idempotencyKey || deliveryUuid,
          },
          body: JSON.stringify(
            emailTransport?.kind === 'resend'
              ? { from: emailTransport.from, to: [params.recipient], subject: params.subject || 'Bankscart', text: params.bodyText }
              : {
                  channel: params.channel,
                  to: params.recipient,
                  ...(emailTransport?.from ? { from: emailTransport.from } : {}),
                  subject: params.subject,
                  text: params.bodyText,
                  templateCode: params.templateCode,
                  ...(registration ? { senderId: registration.header, dltEntityId: registration.entityId, dltTemplateId: smsTemplateId } : {}),
                }
          ),
          signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
        });

        if (res.ok) {
          const json: any = await res.json().catch(() => ({}));
          const msgId = String(json.id || json.messageId || deliveryUuid);
          await this.persistAuditLog({
            deliveryUuid,
            participantId: params.participantId ?? null,
            channel: params.channel,
            providerName,
            recipientMasked,
            templateCode: params.templateCode,
            status: 'DELIVERED',
            attempts,
            maxAttempts,
            providerMessageId: msgId,
            correlationId: params.correlationId,
            idempotencyKey: params.idempotencyKey,
          });

          // Never log bodyText or raw OTP values
          StructuredLogger.info('External notification delivered', {
            correlationId: params.correlationId,
            deliveryUuid,
            channel: params.channel,
            provider: providerName,
            recipientMasked,
            attempts,
            containsOtp: Boolean(params.containsOtp),
          });

          return {
            deliveryUuid,
            channel: params.channel,
            provider: providerName,
            status: 'DELIVERED',
            attempts,
            providerMessageId: msgId,
          };
        }

        lastError = `HTTP_${res.status}`;
      } catch (err: any) {
        lastError = err?.message || 'NETWORK_ERROR';
      }

      if (attempts < maxAttempts) {
        await new Promise((r) => setTimeout(r, 150 * Math.pow(2, attempts - 1)));
      }
    }

    await this.persistAuditLog({
      deliveryUuid,
      participantId: params.participantId ?? null,
      channel: params.channel,
      providerName,
      recipientMasked,
      templateCode: params.templateCode,
      status: 'FAILED',
      attempts,
      maxAttempts,
      failureReason: lastError,
      correlationId: params.correlationId,
      idempotencyKey: params.idempotencyKey,
    });

    return {
      deliveryUuid,
      channel: params.channel,
      provider: providerName,
      status: 'FAILED',
      attempts,
      failureReason: lastError,
    };
  }

  /**
   * Records a verified external delivery-status callback (DELIVERED / BOUNCED / FAILED).
   */
  public async recordDeliveryCallback(params: {
    providerMessageId?: string;
    deliveryUuid?: string;
    callbackStatus: 'DELIVERED' | 'BOUNCED' | 'FAILED' | 'DROPPED' | 'DEFERRED';
    failureReason?: string;
  }): Promise<{ updated: boolean; deliveryUuid?: string }> {
    const normalizedStatus =
      params.callbackStatus === 'DELIVERED' ? 'DELIVERED' : 'FAILED';
    const res = await this.db.query<any>(
      `UPDATE notification_delivery_logs
       SET callback_status = $1,
           callback_received_at = CURRENT_TIMESTAMP,
           delivery_status = $2,
           failure_reason = COALESCE($3, failure_reason),
           updated_at = CURRENT_TIMESTAMP
       WHERE ($4::text IS NOT NULL AND provider_message_id = $4)
          OR ($5::text IS NOT NULL AND delivery_uuid = $5)
       RETURNING delivery_uuid;`,
      [
        params.callbackStatus,
        normalizedStatus,
        params.failureReason ?? null,
        params.providerMessageId ?? null,
        params.deliveryUuid ?? null,
      ]
    );
    if (res.rows.length === 0) {
      return { updated: false };
    }
    return { updated: true, deliveryUuid: res.rows[0].delivery_uuid };
  }

  private async persistAuditLog(row: {
    deliveryUuid: string;
    participantId: number | null;
    channel: NotificationChannel;
    providerName: string;
    recipientMasked: string;
    templateCode: string;
    status: Exclude<DeliveryStatus, 'RATE_LIMITED'>;
    attempts: number;
    maxAttempts: number;
    providerMessageId?: string;
    failureReason?: string;
    correlationId?: string;
    idempotencyKey?: string;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO notification_delivery_logs (
        delivery_uuid, participant_id, channel, provider_name, recipient_masked,
        template_code, delivery_status, attempt_count, max_attempts,
        provider_message_id, failure_reason, correlation_id, idempotency_key
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13);`,
      [
        row.deliveryUuid,
        row.participantId,
        row.channel,
        row.providerName,
        row.recipientMasked,
        row.templateCode,
        row.status,
        row.attempts,
        row.maxAttempts,
        row.providerMessageId ?? null,
        row.failureReason ?? null,
        row.correlationId ?? null,
        row.idempotencyKey ?? null,
      ]
    );
  }
}
