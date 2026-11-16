// =============================================================================
// Payment Webhook Handler & Replay Defense
// Conforms to: Strict Webhook Idempotency, HMAC SHA-256 Signatures & Outbox Events
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import { SandboxCollectionProvider } from './sandbox-provider';
import { PaymentWebhookPayload } from './types';
import crypto from 'crypto';

export class PaymentWebhookHandler {
  private provider: SandboxCollectionProvider;

  constructor(provider?: SandboxCollectionProvider) {
    this.provider = provider || new SandboxCollectionProvider();
  }

  /**
   * Processes incoming payment webhook securely
   */
  public async handleWebhook(
    payloadRaw: string,
    signature: string,
    timestamp: string,
    db?: DatabaseClient
  ): Promise<{ status: 'VERIFIED' | 'REJECTED' | 'DUPLICATE'; message: string }> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. HMAC Signature & Freshness Verification
    const isValid = this.provider.verifyWebhookSignature(payloadRaw, signature, timestamp);
    if (!isValid) {
      return { status: 'REJECTED', message: 'Invalid webhook signature or stale timestamp' };
    }

    const payload: PaymentWebhookPayload = JSON.parse(payloadRaw);
    const webhookUuid = crypto.createHash('sha256').update(`${signature}.${payloadRaw}`).digest('hex').substring(0, 36);

    // 2. Idempotency Check: Prevent Replay Attacks
    const existing = await client.query(
      `SELECT id, status FROM payment_webhooks WHERE webhook_uuid = $1;`,
      [webhookUuid]
    );

    if (existing.rows.length > 0) {
      return { status: 'DUPLICATE', message: 'Webhook event already processed idempotently' };
    }

    // 3. Record Webhook in payment_webhooks
    await client.query(
      `INSERT INTO payment_webhooks (
        webhook_uuid, gateway_name, event_type, signature, payload_json, status
      ) VALUES ($1, $2, $3, $4, $5, 'PROCESSED');`,
      [
        webhookUuid,
        payload.gatewayName,
        payload.eventType,
        signature,
        payloadRaw,
      ]
    );

    // 4. Update Business State
    if (payload.status === 'SUCCESS') {
      // Update collection request
      await client.query(
        `UPDATE collection_requests
         SET status = 'SUCCESS',
             provider_transaction_id = COALESCE($1, provider_transaction_id),
             settled_at = NOW()
         WHERE request_uuid = $2;`,
        [payload.providerTransactionId, payload.requestUuid]
      );

      // Update repayment schedule
      await client.query(
        `UPDATE repayment_schedules
         SET status = 'PAID',
             principal_paid_paise = principal_due_paise,
             interest_paid_paise = interest_due_paise,
             paid_date = CURRENT_DATE
         WHERE id = $1;`,
        [payload.scheduleId]
      );

      // Queue transactional outbox event for Fineract synchronization
      await client.query(
        `INSERT INTO transactional_outbox (
          event_id, aggregate_type, aggregate_id, event_type, payload
        ) VALUES ($1, $2, $3, $4, $5);`,
        [
          crypto.randomUUID(),
          'LOAN',
          payload.loanId,
          'REPAYMENT_COLLECTED',
          JSON.stringify({
            requestUuid: payload.requestUuid,
            loanId: payload.loanId,
            scheduleId: payload.scheduleId,
            amountPaise: payload.amountPaise,
            providerTransactionId: payload.providerTransactionId,
            settledAt: new Date().toISOString(),
          }),
        ]
      );
    } else if (payload.status === 'FAILED') {
      await client.query(
        `UPDATE collection_requests
         SET status = 'FAILED',
             error_code = $1,
             error_message = $2
         WHERE request_uuid = $3;`,
        [payload.errorCode || 'UNKNOWN_ERROR', payload.errorMessage || 'Debit failed', payload.requestUuid]
      );

      await client.query(
        `UPDATE repayment_schedules
         SET status = 'OVERDUE'
         WHERE id = $1;`,
        [payload.scheduleId]
      );
    }

    return { status: 'VERIFIED', message: 'Webhook processed and state updated successfully' };
  }
}
