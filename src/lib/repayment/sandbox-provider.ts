// =============================================================================
// Sandbox Repayment & Mandate Collection Provider
// Simulates: NPCI NACH / eNACH presentation, clearing, debit returns & settlements
// Enforces: Server-Side Financial Execution Gate & Webhook Signature Verification
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import { FinancialExecutionGate } from '../safety/execution-gate';
import { CollectionRequestInstruction, CollectionResult, PaymentWebhookPayload } from './types';
import crypto from 'crypto';

// Phase 78: no shared secret written in the source. Outside the test harness an unset
// PAYMENT_WEBHOOK_SECRET gets a random per-process value (sandbox webhooks are signed and checked in-process).
const PROCESS_SANDBOX_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');
function sandboxWebhookSecret(): string {
  const configured = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
  if (configured) return configured;
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'test' ? 'sandbox_payment_webhook_secret_2025' : PROCESS_SANDBOX_WEBHOOK_SECRET;
}

export class SandboxCollectionProvider {
  private readonly webhookSecret: string;

  constructor(webhookSecret: string = sandboxWebhookSecret()) {
    this.webhookSecret = webhookSecret;
  }

  /**
   * Simulates presenting an EMI debit against an active borrower mandate
   */
  public async presentCollection(
    instruction: CollectionRequestInstruction,
    db?: DatabaseClient
  ): Promise<CollectionResult> {
    // 1. Strict Server-Side Financial Safety Gate
    if (FinancialExecutionGate.getEnvironment() === 'production') {
      FinancialExecutionGate.assertOperationAllowed('COLLECTION');
    }

    const client = db || (await PostgresConnectionManager.getClient());
    const requestUuid = crypto.randomUUID();
    const providerTransactionId = `NPCI_COLL_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    // Verify Mandate exists and is ACTIVE
    const mandateRes = await client.query(
      `SELECT * FROM collection_mandates WHERE id = $1;`,
      [instruction.mandateId.toString()]
    );

    if (mandateRes.rows.length === 0) {
      throw new Error(`Mandate ID '${instruction.mandateId}' not found.`);
    }

    const mandate = mandateRes.rows[0];
    if (mandate.status !== 'ACTIVE') {
      throw new Error(`Cannot present collection on mandate with status '${mandate.status}'. Must be ACTIVE.`);
    }

    if (instruction.amountPaise > BigInt(mandate.max_amount_paise)) {
      throw new Error(
        `Collection amount ₹${Number(instruction.amountPaise) / 100} exceeds mandate max cap ₹${Number(mandate.max_amount_paise) / 100}.`
      );
    }

    // Verify Schedule item exists
    const scheduleRes = await client.query(
      `SELECT * FROM repayment_schedules WHERE id = $1;`,
      [instruction.scheduleId.toString()]
    );

    if (scheduleRes.rows.length === 0) {
      throw new Error(`Repayment schedule ID '${instruction.scheduleId}' not found.`);
    }

    const now = new Date().toISOString();

    // Insert collection request
    await client.query(
      `INSERT INTO collection_requests (
        request_uuid, mandate_id, loan_id, schedule_id,
        amount_paise, attempt_number, status, provider_transaction_id,
        gateway_name, executed_at, settled_at
      ) VALUES ($1, $2, $3, $4, $5, $6, 'SUCCESS', $7, 'SANDBOX_NPCI_ENACH', NOW(), NOW());`,
      [
        requestUuid,
        instruction.mandateId.toString(),
        instruction.loanId.toString(),
        instruction.scheduleId.toString(),
        instruction.amountPaise.toString(),
        instruction.attemptNumber || 1,
        providerTransactionId,
      ]
    );

    // Update schedule item to PAID
    await client.query(
      `UPDATE repayment_schedules
       SET status = 'PAID',
           principal_paid_paise = principal_due_paise,
           interest_paid_paise = interest_due_paise,
           paid_date = CURRENT_DATE
       WHERE id = $1;`,
      [instruction.scheduleId.toString()]
    );

    return {
      requestUuid,
      status: 'SUCCESS',
      providerTransactionId,
      gatewayName: 'SANDBOX_NPCI_ENACH',
      executedAt: now,
      settledAt: now,
    };
  }

  /**
   * Simulates a debit failure (e.g. bounce, insufficient funds)
   */
  public async simulateDebitFailure(
    instruction: CollectionRequestInstruction,
    errorCode: string = 'R01_INSUFFICIENT_FUNDS',
    errorMessage: string = 'Customer account balance insufficient for debit',
    db?: DatabaseClient
  ): Promise<CollectionResult> {
    if (FinancialExecutionGate.getEnvironment() === 'production') {
      FinancialExecutionGate.assertOperationAllowed('COLLECTION');
    }

    const client = db || (await PostgresConnectionManager.getClient());
    const requestUuid = crypto.randomUUID();
    const providerTransactionId = `NPCI_COLL_FAIL_${Date.now()}`;
    const now = new Date().toISOString();

    await client.query(
      `INSERT INTO collection_requests (
        request_uuid, mandate_id, loan_id, schedule_id,
        amount_paise, attempt_number, status, provider_transaction_id,
        gateway_name, error_code, error_message, executed_at
      ) VALUES ($1, $2, $3, $4, $5, $6, 'FAILED', $7, 'SANDBOX_NPCI_ENACH', $8, $9, NOW());`,
      [
        requestUuid,
        instruction.mandateId.toString(),
        instruction.loanId.toString(),
        instruction.scheduleId.toString(),
        instruction.amountPaise.toString(),
        instruction.attemptNumber || 1,
        providerTransactionId,
        errorCode,
        errorMessage,
      ]
    );

    // Mark schedule as OVERDUE
    await client.query(
      `UPDATE repayment_schedules
       SET status = 'OVERDUE'
       WHERE id = $1;`,
      [instruction.scheduleId.toString()]
    );

    return {
      requestUuid,
      status: 'FAILED',
      providerTransactionId,
      gatewayName: 'SANDBOX_NPCI_ENACH',
      errorCode,
      errorMessage,
      executedAt: now,
    };
  }

  /**
   * Verifies incoming webhook HMAC SHA-256 signature and timestamp freshness
   */
  public verifyWebhookSignature(payload: string, signature: string, timestamp: string): boolean {
    if (!signature || !timestamp || !payload) {
      return false;
    }

    const eventTime = parseInt(timestamp, 10);
    const now = Date.now();
    if (isNaN(eventTime) || Math.abs(now - eventTime) > 5 * 60 * 1000) {
      return false; // Replay prevention: timestamp outside 5-minute window
    }

    const hmac = crypto.createHmac('sha256', this.webhookSecret);
    hmac.update(`${timestamp}.${payload}`);
    const expected = hmac.digest('hex');

    if (signature.length !== expected.length) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
  }

  /**
   * Generates a signed webhook payload for testing / simulation
   */
  public generateSignedWebhook(payloadObj: PaymentWebhookPayload): { payload: string; signature: string; timestamp: string } {
    const timestamp = Date.now().toString();
    const payload = JSON.stringify(payloadObj);
    const hmac = crypto.createHmac('sha256', this.webhookSecret);
    hmac.update(`${timestamp}.${payload}`);
    const signature = hmac.digest('hex');
    return { payload, signature, timestamp };
  }
}
