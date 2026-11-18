// =============================================================================
// External Notification Provider Adapter (Email, SMS & OTP Delivery)
// Phase 13.1 Section 10:
//   - Supports real HTTP Email (e.g. Resend/SendGrid/Webhook) & SMS/OTP providers
//   - Retries with backoff, persists delivery audit logs in PostgreSQL
//   - NEVER claims an internal DB notification equals delivered Email/SMS
//   - NEVER logs raw OTPs, passwords, or unmasked recipient PII
//   - Explicitly reports NOT_CONFIGURED when provider credentials are absent
// =============================================================================

import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { StructuredLogger } from '../infra/structured-logger';

export type NotificationChannel = 'EMAIL' | 'SMS' | 'OTP_SMS' | 'OTP_EMAIL';
export type DeliveryStatus = 'QUEUED' | 'DELIVERED' | 'FAILED' | 'RETRYING' | 'NOT_CONFIGURED';

export interface NotificationDeliveryResult {
  deliveryUuid: string;
  channel: NotificationChannel;
  provider: string;
  status: DeliveryStatus;
  attempts: number;
  providerMessageId?: string;
  failureReason?: string;
}

export interface NotificationProviderStatus {
  email: { configured: boolean; status: 'CONFIGURED' | 'NOT_CONFIGURED'; provider: string };
  sms: { configured: boolean; status: 'CONFIGURED' | 'NOT_CONFIGURED'; provider: string };
  otp: { configured: boolean; status: 'CONFIGURED' | 'NOT_CONFIGURED'; provider: string };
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

export class NotificationProviderService {
  private db: DatabaseClient;

  constructor(db: DatabaseClient) {
    this.db = db;
  }

  public static getProviderStatus(env: NodeJS.ProcessEnv = process.env): NotificationProviderStatus {
    const emailConfigured = Boolean((env.EMAIL_PROVIDER_API_URL || '').trim() && (env.EMAIL_PROVIDER_API_KEY || '').trim());
    const smsConfigured = Boolean((env.SMS_PROVIDER_API_URL || '').trim() && (env.SMS_PROVIDER_API_KEY || '').trim());
    return {
      email: {
        configured: emailConfigured,
        status: emailConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        provider: emailConfigured ? (env.EMAIL_PROVIDER_NAME || 'http_email_gateway') : 'NONE',
      },
      sms: {
        configured: smsConfigured,
        status: smsConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        provider: smsConfigured ? (env.SMS_PROVIDER_NAME || 'http_sms_gateway') : 'NONE',
      },
      otp: {
        configured: smsConfigured || emailConfigured,
        status: smsConfigured || emailConfigured ? 'CONFIGURED' : 'NOT_CONFIGURED',
        provider: smsConfigured
          ? (env.SMS_PROVIDER_NAME || 'http_sms_gateway')
          : emailConfigured
          ? (env.EMAIL_PROVIDER_NAME || 'http_email_gateway')
          : 'NONE',
      },
    };
  }

  /**
   * Dispatches an external Email, SMS, or OTP notification with retry handling and audit logging.
   * When credentials are unconfigured, records status = 'NOT_CONFIGURED' honestly (never fakes DELIVERED).
   */
  public async send(params: {
    participantId?: number | null;
    channel: NotificationChannel;
    recipient: string;
    templateCode: string;
    subject?: string;
    bodyText: string;
    containsOtp?: boolean;
    correlationId?: string;
    maxAttempts?: number;
  }): Promise<NotificationDeliveryResult> {
    const deliveryUuid = `ntf_${crypto.randomBytes(12).toString('hex')}`;
    const isEmail = params.channel === 'EMAIL' || params.channel === 'OTP_EMAIL';
    const recipientMasked = isEmail ? maskEmail(params.recipient) : maskPhone(params.recipient);
    const maxAttempts = Math.min(3, Math.max(1, params.maxAttempts || 3));

    const apiUrl = isEmail
      ? (process.env.EMAIL_PROVIDER_API_URL || '').trim()
      : (process.env.SMS_PROVIDER_API_URL || '').trim();
    const apiKey = isEmail
      ? (process.env.EMAIL_PROVIDER_API_KEY || '').trim()
      : (process.env.SMS_PROVIDER_API_KEY || '').trim();
    const providerName = isEmail
      ? (process.env.EMAIL_PROVIDER_NAME || 'email_provider_unconfigured')
      : (process.env.SMS_PROVIDER_NAME || 'sms_provider_unconfigured');

    if (!apiUrl || !apiKey) {
      const reason = isEmail
        ? 'EMAIL_PROVIDER_NOT_CONFIGURED: Missing EMAIL_PROVIDER_API_URL / EMAIL_PROVIDER_API_KEY.'
        : 'SMS_PROVIDER_NOT_CONFIGURED: Missing SMS_PROVIDER_API_URL / SMS_PROVIDER_API_KEY.';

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
      });

      StructuredLogger.warn('External notification provider not configured; delivery skipped', {
        correlationId: params.correlationId,
        channel: params.channel,
        templateCode: params.templateCode,
        recipientMasked,
        status: 'NOT_CONFIGURED',
      });

      return {
        deliveryUuid,
        channel: params.channel,
        provider: providerName,
        status: 'NOT_CONFIGURED',
        attempts: 0,
        failureReason: reason,
      };
    }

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
            'Idempotency-Key': deliveryUuid,
          },
          body: JSON.stringify({
            channel: params.channel,
            to: params.recipient,
            subject: params.subject,
            text: params.bodyText,
            templateCode: params.templateCode,
          }),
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
          });

          // Never log bodyText or OTP values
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
        await new Promise((r) => setTimeout(r, 150 * attempts));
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

  private async persistAuditLog(row: {
    deliveryUuid: string;
    participantId: number | null;
    channel: NotificationChannel;
    providerName: string;
    recipientMasked: string;
    templateCode: string;
    status: DeliveryStatus;
    attempts: number;
    maxAttempts: number;
    providerMessageId?: string;
    failureReason?: string;
    correlationId?: string;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO notification_delivery_logs (
        delivery_uuid, participant_id, channel, provider_name, recipient_masked,
        template_code, delivery_status, attempt_count, max_attempts,
        provider_message_id, failure_reason, correlation_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);`,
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
      ]
    );
  }
}
