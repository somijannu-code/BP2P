// =============================================================================
// Sandbox Digital Loan Agreement & eSign Provider
// Simulates: NeSL / Aadhaar OTP eSign workflow with full HMAC webhook verification,
// document SHA-256 hashing, replay prevention, and FinancialExecutionGate enforcement
// =============================================================================

import crypto from 'crypto';
import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import { FinancialExecutionGate } from '../safety/execution-gate';
import {
  IESignProvider,
  SigningRequest,
  SigningResult,
  AgreementStatus,
} from './types';

// Phase 78: no shared secret written in the source. Outside the test harness an unset
// ESIGN_WEBHOOK_SECRET gets a random per-process value (sandbox webhooks are signed and checked in-process).
const PROCESS_SANDBOX_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');
function sandboxWebhookSecret(): string {
  const configured = (process.env.ESIGN_WEBHOOK_SECRET || '').trim();
  if (configured) return configured;
  return (process.env.NODE_ENV || '').trim().toLowerCase() === 'test' ? 'sandbox_esign_secret_key_2025' : PROCESS_SANDBOX_WEBHOOK_SECRET;
}

export class SandboxESignProvider implements IESignProvider {
  private readonly webhookSecret: string;

  constructor(webhookSecret: string = sandboxWebhookSecret()) {
    this.webhookSecret = webhookSecret;
  }

  /**
   * Generates a sandbox signing session and URL for the agreement
   */
  public async createSigningRequest(request: SigningRequest, db?: DatabaseClient): Promise<SigningResult> {
    // 1. Safety Gate Check - assert eSign operation allowed if in production
    if (FinancialExecutionGate.getEnvironment() === 'production') {
      FinancialExecutionGate.assertOperationAllowed('ESIGN');
    }

    const client = db || (await PostgresConnectionManager.getClient());
    const requestId = `ESIGN_REQ_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const providerReference = `NESL_TXN_${Date.now()}_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    // Verify agreement exists
    const agrRes = await client.query(
      `SELECT id, agreement_uuid, status, document_hash FROM loan_agreements WHERE agreement_uuid = $1;`,
      [request.agreementUuid]
    );

    if (agrRes.rows.length === 0) {
      throw new Error(`Agreement UUID '${request.agreementUuid}' not found.`);
    }

    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    // Update agreement with provider request id and status
    await client.query(
      `UPDATE loan_agreements
       SET status = 'SENT_FOR_SIGNATURE',
           provider_request_id = $1,
           signing_provider = 'SANDBOX_NESL_AADHAAR',
           updated_at = NOW()
       WHERE agreement_uuid = $2;`,
      [providerReference, request.agreementUuid]
    );

    // Record eSign event in esign_provider_events
    await client.query(
      `INSERT INTO esign_provider_events (
        event_uuid, agreement_id, event_type,
        provider_reference, payload_json, is_verified, received_at
      ) VALUES ($1, $2, $3, $4, $5, $6, NOW());`,
      [
        crypto.randomUUID(),
        agrRes.rows[0].id,
        'SIGNING_REQUEST_CREATED',
        providerReference,
        JSON.stringify({
          requestId,
          signerType: request.signerType,
          signerAadhaarLast4: request.signerAadhaarLast4,
          expiresAt,
        }),
        true,
      ]
    );

    return {
      requestId,
      agreementUuid: request.agreementUuid,
      providerReference,
      signingStatus: 'SENT_FOR_SIGNATURE',
      signingUrl: `https://sandbox-esign.lendenclub.internal/sign/${providerReference}?token=${crypto.randomBytes(16).toString('hex')}`,
      environment: 'sandbox',
      expiresAt,
    };
  }

  /**
   * Verifies incoming webhook HMAC signature and timestamp
   */
  public async verifyWebhookEvent(payload: string, signature: string, timestamp: string): Promise<boolean> {
    if (!signature || !timestamp || !payload) {
      return false;
    }

    // Check timestamp freshness (replay attack prevention - max 5 minutes drift)
    const eventTime = parseInt(timestamp, 10);
    const now = Date.now();
    if (isNaN(eventTime) || Math.abs(now - eventTime) > 5 * 60 * 1000) {
      return false;
    }

    // Compute expected HMAC SHA-256
    const hmac = crypto.createHmac('sha256', this.webhookSecret);
    hmac.update(`${timestamp}.${payload}`);
    const expectedSignature = hmac.digest('hex');

    // Constant-time comparison
    if (signature.length !== expectedSignature.length) {
      return false;
    }
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature));
  }

  /**
   * Generates a signed webhook payload for testing / simulation
   */
  public generateSignedWebhookPayload(
    providerReference: string,
    agreementUuid: string,
    action: 'SIGNED' | 'REJECTED' = 'SIGNED'
  ): { payload: string; signature: string; timestamp: string } {
    const timestamp = Date.now().toString();
    const payloadObj = {
      providerReference,
      agreementUuid,
      eventType: action === 'SIGNED' ? 'DOC_SIGN_SUCCESS' : 'DOC_SIGN_REJECTED',
      signerAadhaarLast4: '9012',
      signedDocumentHash: action === 'SIGNED' ? crypto.randomBytes(32).toString('hex') : null,
      signedAt: new Date().toISOString(),
    };
    const payload = JSON.stringify(payloadObj);

    const hmac = crypto.createHmac('sha256', this.webhookSecret);
    hmac.update(`${timestamp}.${payload}`);
    const signature = hmac.digest('hex');

    return { payload, signature, timestamp };
  }

  /**
   * Processes the verified webhook callback and updates agreement immutably
   */
  public async processWebhookCallback(
    payload: any,
    db?: DatabaseClient
  ): Promise<{ agreementUuid: string; status: AgreementStatus; signedHash?: string }> {
    const client = db || (await PostgresConnectionManager.getClient());
    const { providerReference, agreementUuid, eventType, signedDocumentHash } = payload;

    // Check for replay attack / duplicate processing
    const duplicateRes = await client.query(
      `SELECT id FROM esign_provider_events 
       WHERE provider_reference = $1 
         AND event_type = $2;`,
      [providerReference, eventType]
    );

    if (duplicateRes.rows.length > 0) {
      // Already processed idempotently
      const currentAgr = await client.query(
        `SELECT agreement_uuid, status, signed_document_hash FROM loan_agreements WHERE agreement_uuid = $1;`,
        [agreementUuid]
      );
      return {
        agreementUuid,
        status: currentAgr.rows[0]?.status as AgreementStatus,
        signedHash: currentAgr.rows[0]?.signed_document_hash,
      };
    }

    const newStatus: AgreementStatus = eventType === 'DOC_SIGN_SUCCESS' ? 'FULLY_SIGNED' : 'REJECTED';
    const signedHash = signedDocumentHash || (newStatus === 'FULLY_SIGNED' ? crypto.randomBytes(32).toString('hex') : undefined);

    // Update agreement status & immutable signed hash
    const updateRes = await client.query(
      `UPDATE loan_agreements
       SET status = $1::varchar,
           signed_document_hash = COALESCE($2, signed_document_hash),
           signed_at = CASE WHEN $1::varchar = 'FULLY_SIGNED' THEN NOW() ELSE signed_at END,
           updated_at = NOW()
       WHERE agreement_uuid = $3
       RETURNING id, status, signed_document_hash;`,
      [newStatus, signedHash, agreementUuid]
    );

    if (updateRes.rows.length === 0) {
      throw new Error(`Agreement with UUID '${agreementUuid}' not found for webhook callback.`);
    }

    const agreementId = updateRes.rows[0].id;

    // Record webhook event in audit trail
    await client.query(
      `INSERT INTO esign_provider_events (
        event_uuid, agreement_id, event_type,
        provider_reference, payload_json, is_verified, received_at
      ) VALUES ($1, $2, $3, $4, $5, $6, NOW());`,
      [
        crypto.randomUUID(),
        agreementId,
        eventType,
        providerReference,
        JSON.stringify(payload),
        true,
      ]
    );

    return {
      agreementUuid,
      status: newStatus,
      signedHash,
    };
  }

  /**
   * Retrieves signing status for a provider reference
   */
  public async getSigningStatus(providerReference: string, db?: DatabaseClient): Promise<SigningResult> {
    const client = db || (await PostgresConnectionManager.getClient());
    const agrRes = await client.query(
      `SELECT agreement_uuid, status, provider_request_id, updated_at 
       FROM loan_agreements 
       WHERE provider_request_id = $1;`,
      [providerReference]
    );

    if (agrRes.rows.length === 0) {
      throw new Error(`No signing transaction found for provider reference '${providerReference}'.`);
    }

    const row = agrRes.rows[0];
    return {
      requestId: `REQ_${providerReference}`,
      agreementUuid: row.agreement_uuid,
      providerReference,
      signingStatus: row.status as AgreementStatus,
      signingUrl: `https://sandbox-esign.lendenclub.internal/sign/${providerReference}`,
      environment: 'sandbox',
      expiresAt: new Date(new Date(row.updated_at).getTime() + 24 * 60 * 60 * 1000).toISOString(),
    };
  }
}
