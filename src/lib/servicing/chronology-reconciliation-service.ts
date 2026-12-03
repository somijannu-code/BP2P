// =============================================================================
// Chronology Reconciliation Governance Service
// Phase 26.1.3.2: Maker-Checker Dual Control & Event-Specific Evidence Binding
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import {
  ChronologyReconciliationCaseRecord,
  ChronologyReconciliationEventRecord,
  ProposedEventMapping,
  ChronologyReconciliationCaseStatus,
  computeEventSetHash,
} from './types';
import { ServicingEvidenceStorage } from './evidence-storage';

export function computeReconciliationMappingHash(
  caseId: bigint,
  installmentId: bigint,
  events: Array<{
    paymentEventId: bigint;
    proposedSequenceNumber: number;
    evidenceReference: string;
    evidenceSha256?: string;
    evidenceSourceType: string;
  }>
): string {
  const sorted = [...events].sort((a, b) => a.proposedSequenceNumber - b.proposedSequenceNumber);
  let payload = `${caseId}:${installmentId}|`;
  for (const ev of sorted) {
    const sha = ev.evidenceSha256 || '0000000000000000000000000000000000000000000000000000000000000000';
    payload += `${ev.paymentEventId}#${ev.proposedSequenceNumber}#${ev.evidenceReference}#${sha}#${ev.evidenceSourceType};`;
  }
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex');
}

export class ChronologyReconciliationService {
  private static async withTransaction<T>(
    operation: (client: DatabaseClient) => Promise<T>,
    externalClient?: DatabaseClient
  ): Promise<T> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    if (client.withTransaction) {
      return client.withTransaction(operation);
    }
    await client.query('BEGIN;');
    try {
      const result = await operation(client);
      await client.query('COMMIT;');
      return result;
    } catch (err) {
      await client.query('ROLLBACK;');
      throw err;
    }
  }

  /**
   * Maker: Create a draft chronology reconciliation case with event-specific evidence.
   */
  public static async createDraftCase(
    params: {
      installmentId: bigint;
      agreementId: bigint;
      reconciliationReason: string;
      events: ProposedEventMapping[];
      actorUserId: bigint;
      actorRole: string;
    },
    externalClient?: DatabaseClient
  ): Promise<{
    caseRecord: ChronologyReconciliationCaseRecord;
    events: ChronologyReconciliationEventRecord[];
  }> {
    const makerRoles = ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN', 'SERVICING_MAKER', 'SYSTEM'];
    if (!makerRoles.includes(params.actorRole)) {
      throw new Error(
        `UNAUTHORIZED_MAKER_ROLE: Role '${params.actorRole}' is not authorized to draft reconciliation cases.`
      );
    }

    if (!params.reconciliationReason || params.reconciliationReason.trim().length < 10) {
      throw new Error(
        'INVALID_RECONCILIATION_REASON: A substantive reconciliation reason of at least 10 characters is required.'
      );
    }

    if (!params.events || params.events.length === 0) {
      throw new Error('NO_EVENTS_PROVIDED: At least one payment event mapping must be provided.');
    }

    return await this.withTransaction(async (client) => {
      // 1. Verify installment exists
      const instRes = await client.query<any>(
        `SELECT id, agreement_id FROM p2p_repayment_installments WHERE id = $1;`,
        [params.installmentId.toString()]
      );
      if (instRes.rows.length === 0) {
        throw new Error(`INSTALLMENT_NOT_FOUND: Installment ID ${params.installmentId} does not exist.`);
      }

      // 2. Fetch all active payment events on this installment
      const activeEventsRes = await client.query<any>(
        `SELECT id, payment_sequence_number, amount_paise FROM p2p_simulated_payment_events
         WHERE installment_id = $1 AND status = 'RECORDED'
         ORDER BY payment_sequence_number ASC, id ASC;`,
        [params.installmentId.toString()]
      );
      const activeEvents = activeEventsRes.rows;

      if (activeEvents.length === 0) {
        throw new Error(`NO_ACTIVE_PAYMENTS: Installment ${params.installmentId} has no active payments to reconcile.`);
      }

      // Completeness check: all active events must be mapped
      const mappedIds = new Set(params.events.map((e) => e.paymentEventId.toString()));
      for (const ev of activeEvents) {
        if (!mappedIds.has(ev.id.toString())) {
          throw new Error(
            `INCOMPLETE_RECONCILIATION_MAPPING: Active payment event ${ev.id} on installment ${params.installmentId} is missing from proposed reconciliation.`
          );
        }
      }

      // Validate sequence numbers: strictly 1 to N without gaps or duplicates
      const sortedEvents = [...params.events].sort(
        (a, b) => a.proposedSequenceNumber - b.proposedSequenceNumber
      );
      const seqSet = new Set<number>();
      for (let i = 0; i < sortedEvents.length; i++) {
        const item = sortedEvents[i];
        if (item.proposedSequenceNumber !== i + 1) {
          throw new Error(
            `SEQUENCE_GAP_DETECTED: Proposed sequence numbers must be contiguous from 1 to ${sortedEvents.length}. Expected ${i + 1}, found ${item.proposedSequenceNumber}.`
          );
        }
        if (seqSet.has(item.proposedSequenceNumber)) {
          throw new Error(
            `DUPLICATE_SEQUENCE_NUMBER: Duplicate proposed sequence number ${item.proposedSequenceNumber} detected.`
          );
        }
        seqSet.add(item.proposedSequenceNumber);

        // Validate event-specific evidence
        if (!item.evidenceReference || item.evidenceReference.trim().length < 5) {
          throw new Error(
            `INVALID_EVIDENCE_REFERENCE: Payment event ${item.paymentEventId} requires an external evidence reference of at least 5 characters.`
          );
        }
        if (!item.isReferenceOnly && (!item.evidenceSha256 || item.evidenceSha256.trim().length < 16)) {
          throw new Error(
            `INVALID_EVIDENCE_SHA256: Payment event ${item.paymentEventId} requires a valid evidence SHA-256 digest.`
          );
        }
      }

      // 3. Create case record with placeholder mapping hash
      const caseRes = await client.query<any>(
        `INSERT INTO p2p_chronology_reconciliation_cases (
          installment_id, agreement_id, status, reconciliation_reason,
          mapping_hash, submitted_by_user_id, submitted_by_role, submitted_at
        ) VALUES ($1, $2, 'DRAFT', $3, 'INITIAL_HASH_CALCULATING', $4, $5, CURRENT_TIMESTAMP)
        RETURNING *;`,
        [
          params.installmentId.toString(),
          params.agreementId.toString(),
          params.reconciliationReason,
          params.actorUserId.toString(),
          params.actorRole,
        ]
      );
      const caseId = BigInt(caseRes.rows[0].id);

      // 4. Insert reconciliation events with authentic evidence tracking
      const insertedEvents: ChronologyReconciliationEventRecord[] = [];
      for (const ev of sortedEvents) {
        const isRefOnly = Boolean(ev.isReferenceOnly);
        const verifStatus = isRefOnly ? 'REFERENCE_ONLY' : 'PENDING_VERIFICATION';
        const docUri = ev.evidenceDocumentUri || null;
        const rawSha = ev.evidenceRawBytesSha256 || (isRefOnly ? null : ev.evidenceSha256);

        const evRes = await client.query<any>(
          `INSERT INTO p2p_chronology_reconciliation_events (
            case_id, payment_event_id, reconstructed_sequence_number,
            proposed_sequence_number, evidence_reference, evidence_sha256,
            evidence_source_type, evidence_notes, evidence_verification_status,
            evidence_document_uri, evidence_raw_bytes_sha256, is_reference_only,
            evidence_version
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 1)
          RETURNING *;`,
          [
            caseId.toString(),
            ev.paymentEventId.toString(),
            ev.reconstructedSequenceNumber,
            ev.proposedSequenceNumber,
            ev.evidenceReference,
            ev.evidenceSha256 || '0000000000000000000000000000000000000000000000000000000000000000',
            ev.evidenceSourceType,
            ev.evidenceNotes || null,
            verifStatus,
            docUri,
            rawSha,
            isRefOnly,
          ]
        );
        insertedEvents.push(this.mapEventRow(evRes.rows[0]));
      }

      // 5. Compute canonical mapping hash and update case
      const mappingHash = computeReconciliationMappingHash(
        caseId,
        params.installmentId,
        sortedEvents
      );

      const updatedCaseRes = await client.query<any>(
        `UPDATE p2p_chronology_reconciliation_cases
         SET mapping_hash = $1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *;`,
        [mappingHash, caseId.toString()]
      );

      // 6. Emit audit event
      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_CASE_DRAFTED', $3, $4, 'NONE', 'DRAFT', $5, $6);`,
        [
          params.agreementId.toString(),
          params.installmentId.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          `Chronology reconciliation case drafted: ${params.reconciliationReason}`,
          JSON.stringify({
            caseId: caseId.toString(),
            eventsCount: sortedEvents.length,
            mappingHash,
          }),
        ]
      );

      return {
        caseRecord: this.mapCaseRow(updatedCaseRes.rows[0]),
        events: insertedEvents,
      };
    }, externalClient);
  }

  /**
   * Maker: Submit draft case for Checker review.
   */
  public static async submitCase(
    params: {
      caseId: bigint;
      actorUserId: bigint;
      actorRole: string;
    },
    externalClient?: DatabaseClient
  ): Promise<ChronologyReconciliationCaseRecord> {
    return await this.withTransaction(async (client) => {
      const caseRes = await client.query<any>(
        `SELECT * FROM p2p_chronology_reconciliation_cases WHERE id = $1 FOR UPDATE;`,
        [params.caseId.toString()]
      );
      if (caseRes.rows.length === 0) {
        throw new Error(`CASE_NOT_FOUND: Reconciliation case ${params.caseId} does not exist.`);
      }
      const caseRow = caseRes.rows[0];

      if (caseRow.status !== 'DRAFT') {
        throw new Error(`INVALID_STATUS_TRANSITION: Case is in status '${caseRow.status}', expected 'DRAFT'.`);
      }

      // Only drafting user can submit
      if (BigInt(caseRow.submitted_by_user_id) !== params.actorUserId) {
        throw new Error('UNAUTHORIZED_MAKER: Only the user who drafted the case can submit it.');
      }

      // Re-verify mapping hash against stored events
      const eventsRes = await client.query<any>(
        `SELECT payment_event_id, proposed_sequence_number, evidence_reference, evidence_sha256, evidence_source_type
         FROM p2p_chronology_reconciliation_events
         WHERE case_id = $1
         ORDER BY proposed_sequence_number ASC;`,
        [params.caseId.toString()]
      );

      const events = eventsRes.rows.map((r: any) => ({
        paymentEventId: BigInt(r.payment_event_id),
        proposedSequenceNumber: Number(r.proposed_sequence_number),
        evidenceReference: r.evidence_reference,
        evidenceSha256: r.evidence_sha256,
        evidenceSourceType: r.evidence_source_type,
      }));

      const computedHash = computeReconciliationMappingHash(
        params.caseId,
        BigInt(caseRow.installment_id),
        events
      );

      const updRes = await client.query<any>(
        `UPDATE p2p_chronology_reconciliation_cases
         SET status = 'SUBMITTED',
             mapping_hash = $1,
             submitted_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP,
             case_version = case_version + 1
         WHERE id = $2
         RETURNING *;`,
        [computedHash, params.caseId.toString()]
      );

      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_CASE_SUBMITTED', $3, $4, 'DRAFT', 'SUBMITTED', $5, $6);`,
        [
          caseRow.agreement_id.toString(),
          caseRow.installment_id.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          `Chronology reconciliation case submitted for Checker review`,
          JSON.stringify({ caseId: params.caseId.toString(), mappingHash: computedHash }),
        ]
      );

      return this.mapCaseRow(updRes.rows[0]);
    }, externalClient);
  }

  /**
   * Maker: Create and submit reconciliation case in one workflow.
   */
  public static async createAndSubmitCase(
    params: {
      installmentId: bigint;
      agreementId: bigint;
      reconciliationReason: string;
      events: ProposedEventMapping[];
      actorUserId: bigint;
      actorRole: string;
    },
    externalClient?: DatabaseClient
  ): Promise<{
    caseRecord: ChronologyReconciliationCaseRecord;
    events: ChronologyReconciliationEventRecord[];
  }> {
    const draft = await this.createDraftCase(params, externalClient);
    const submittedCase = await this.submitCase(
      {
        caseId: draft.caseRecord.id,
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
      },
      externalClient
    );
    return { caseRecord: submittedCase, events: draft.events };
  }

  /**
   * Checker: Verify or reject event-specific evidence under Maker-Checker dual control.
   */
  public static async verifyEventEvidence(
    params: {
      caseId: bigint;
      eventId: bigint;
      decision: 'VERIFY' | 'REJECT';
      verificationReason: string;
      evidenceDocumentUri?: string;
      evidenceRawBytesSha256?: string;
      actorUserId: bigint;
      actorRole: string;
    },
    externalClient?: DatabaseClient
  ): Promise<ChronologyReconciliationEventRecord> {
    const checkerRoles = ['OPERATIONS_CHECKER', 'ADMIN', 'SERVICING_CHECKER'];
    if (!checkerRoles.includes(params.actorRole)) {
      throw new Error(
        `UNAUTHORIZED_CHECKER_ROLE: Role '${params.actorRole}' is not authorized to verify event evidence. Checker role required.`
      );
    }

    if (!params.verificationReason || params.verificationReason.trim().length < 5) {
      throw new Error(
        'INVALID_VERIFICATION_REASON: Substantive verification reason of at least 5 characters is required.'
      );
    }

    return await this.withTransaction(async (client) => {
      // 1. Lock case FOR UPDATE
      const caseRes = await client.query<any>(
        `SELECT * FROM p2p_chronology_reconciliation_cases WHERE id = $1 FOR UPDATE;`,
        [params.caseId.toString()]
      );
      if (caseRes.rows.length === 0) {
        throw new Error(`CASE_NOT_FOUND: Reconciliation case ${params.caseId} does not exist.`);
      }
      const caseRow = caseRes.rows[0];

      if (caseRow.status !== 'DRAFT' && caseRow.status !== 'SUBMITTED') {
        throw new Error(
          `INVALID_CASE_STATUS: Cannot verify evidence for case in status '${caseRow.status}'. Expected DRAFT or SUBMITTED.`
        );
      }

      // Maker-Checker dual control: Submitter cannot verify evidence on their own case!
      if (BigInt(caseRow.submitted_by_user_id) === params.actorUserId) {
        throw new Error(
          `MAKER_CHECKER_VIOLATION: Submitter (user ${caseRow.submitted_by_user_id}) cannot verify event evidence for their own reconciliation case. Independent Checker verification required.`
        );
      }

      // 2. Lock event row FOR UPDATE
      const eventRes = await client.query<any>(
        `SELECT * FROM p2p_chronology_reconciliation_events WHERE id = $1 AND case_id = $2 FOR UPDATE;`,
        [params.eventId.toString(), params.caseId.toString()]
      );
      if (eventRes.rows.length === 0) {
        throw new Error(`EVENT_NOT_FOUND: Event ${params.eventId} not found in case ${params.caseId}.`);
      }
      const eventRow = eventRes.rows[0];

      if (params.decision === 'VERIFY') {
        if (eventRow.is_reference_only || eventRow.evidence_verification_status === 'REFERENCE_ONLY') {
          throw new Error(
            'ERR_CANNOT_VERIFY_REFERENCE_ONLY: Reference-only evidence cannot be verified as authoritative evidence. Substantive inspectable evidence bytes and document URI required.'
          );
        }
        const effectiveSha = params.evidenceRawBytesSha256 || eventRow.evidence_raw_bytes_sha256;
        if (!effectiveSha || effectiveSha.length < 16) {
          throw new Error(
            'ERR_INVALID_EVIDENCE_SHA256: Authoritative evidence requires a valid raw bytes SHA-256 digest.'
          );
        }

        const effectiveUri = params.evidenceDocumentUri || eventRow.evidence_document_uri;
        if (effectiveUri && effectiveUri.startsWith('vault://')) {
          const integrity = await ServicingEvidenceStorage.verifyEvidenceIntegrity(effectiveUri, effectiveSha, client);
          if (!integrity.isValid) {
            throw new Error(`ERR_EVIDENCE_INTEGRITY_FAILED: ${integrity.error || 'Document bytes failed integrity check'}`);
          }
        }

        const updRes = await client.query<any>(
          `UPDATE p2p_chronology_reconciliation_events
           SET evidence_verification_status = 'VERIFIED',
               verified_by_user_id = $1,
               verified_at = CURRENT_TIMESTAMP,
               verification_reason = $2,
               evidence_document_uri = COALESCE($3, evidence_document_uri),
               evidence_raw_bytes_sha256 = COALESCE($4, evidence_raw_bytes_sha256),
               evidence_version = evidence_version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $5
           RETURNING *;`,
          [
            params.actorUserId.toString(),
            params.verificationReason,
            params.evidenceDocumentUri || null,
            params.evidenceRawBytesSha256 || null,
            params.eventId.toString(),
          ]
        );

        await client.query(
          `INSERT INTO p2p_repayment_audit_events (
            agreement_id, installment_id, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
          ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_EVENT_EVIDENCE_VERIFIED', $3, $4, $5, 'VERIFIED', $6, $7);`,
          [
            caseRow.agreement_id.toString(),
            caseRow.installment_id.toString(),
            params.actorUserId.toString(),
            params.actorRole,
            eventRow.evidence_verification_status,
            `Event ${params.eventId} evidence verified: ${params.verificationReason}`,
            JSON.stringify({
              caseId: params.caseId.toString(),
              eventId: params.eventId.toString(),
              evidenceReference: eventRow.evidence_reference,
              evidenceRawBytesSha256: eventRow.evidence_raw_bytes_sha256,
            }),
          ]
        );

        return this.mapEventRow(updRes.rows[0]);
      } else {
        const updRes = await client.query<any>(
          `UPDATE p2p_chronology_reconciliation_events
           SET evidence_verification_status = 'REJECTED',
               verified_by_user_id = $1,
               verified_at = CURRENT_TIMESTAMP,
               verification_reason = $2,
               evidence_version = evidence_version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3
           RETURNING *;`,
          [params.actorUserId.toString(), params.verificationReason, params.eventId.toString()]
        );

        await client.query(
          `INSERT INTO p2p_repayment_audit_events (
            agreement_id, installment_id, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
          ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_EVENT_EVIDENCE_REJECTED', $3, $4, $5, 'REJECTED', $6, $7);`,
          [
            caseRow.agreement_id.toString(),
            caseRow.installment_id.toString(),
            params.actorUserId.toString(),
            params.actorRole,
            eventRow.evidence_verification_status,
            `Event ${params.eventId} evidence rejected: ${params.verificationReason}`,
            JSON.stringify({
              caseId: params.caseId.toString(),
              eventId: params.eventId.toString(),
              reason: params.verificationReason,
            }),
          ]
        );

        return this.mapEventRow(updRes.rows[0]);
      }
    }, externalClient);
  }

  /**
   * Checker: Review and approve/reject reconciliation case.
   */
  public static async reviewCase(
    params: {
      caseId: bigint;
      decision: 'APPROVE' | 'REJECT';
      reviewNotes: string;
      rejectionReason?: string;
      actorUserId: bigint;
      actorRole: string;
    },
    externalClient?: DatabaseClient
  ): Promise<ChronologyReconciliationCaseRecord> {
    const checkerRoles = ['OPERATIONS_CHECKER', 'ADMIN', 'SERVICING_CHECKER'];
    if (!checkerRoles.includes(params.actorRole)) {
      throw new Error(
        `UNAUTHORIZED_CHECKER_ROLE: Role '${params.actorRole}' is not authorized to review reconciliation cases. Checker role required.`
      );
    }

    if (!params.reviewNotes || params.reviewNotes.trim().length < 5) {
      throw new Error(
        'INVALID_REVIEW_NOTES: Substantive review notes of at least 5 characters are required.'
      );
    }

    if (params.decision === 'REJECT' && (!params.rejectionReason || params.rejectionReason.trim().length < 5)) {
      throw new Error(
        'INVALID_REJECTION_REASON: A rejection reason of at least 5 characters is required when rejecting a case.'
      );
    }

    return await this.withTransaction(async (client) => {
      // 1. Initial lookup to get installment_id
      const preCaseRes = await client.query<any>(
        `SELECT id, installment_id, submitted_by_user_id, status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`,
        [params.caseId.toString()]
      );
      if (preCaseRes.rows.length === 0) {
        throw new Error(`CASE_NOT_FOUND: Reconciliation case ${params.caseId} does not exist.`);
      }
      const preCase = preCaseRes.rows[0];

      // 2. Lock installment FIRST (Tier 1 Lock - serializes against concurrent payments/reversals)
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments WHERE id = $1 FOR UPDATE;`,
        [preCase.installment_id.toString()]
      );
      if (instRes.rows.length === 0) {
        throw new Error(`INSTALLMENT_NOT_FOUND: Installment ID ${preCase.installment_id} does not exist.`);
      }
      const installmentRow = instRes.rows[0];

      // 3. Lock case FOR UPDATE (Tier 5 Lock - conditionally acquired for reconciliation governance; preserves non-descending tier order Tier 1 < Tier 5)
      const caseRes = await client.query<any>(
        `SELECT * FROM p2p_chronology_reconciliation_cases WHERE id = $1 FOR UPDATE;`,
        [params.caseId.toString()]
      );
      const caseRow = caseRes.rows[0];

      if (caseRow.status !== 'SUBMITTED') {
        throw new Error(`INVALID_STATUS_TRANSITION: Case is in status '${caseRow.status}', expected 'SUBMITTED'.`);
      }

      // MAKER-CHECKER DUAL CONTROL INVARIANT:
      // Submitter cannot approve their own case!
      if (BigInt(caseRow.submitted_by_user_id) === params.actorUserId) {
        throw new Error(
          `MAKER_CHECKER_VIOLATION: Submitter (user ${caseRow.submitted_by_user_id}) cannot approve their own reconciliation case. Independent Checker review required.`
        );
      }

      // 4. Fetch event mappings and verify hash integrity
      const eventsRes = await client.query<any>(
        `SELECT payment_event_id, proposed_sequence_number, evidence_reference, evidence_sha256, evidence_source_type,
                evidence_verification_status, is_reference_only
         FROM p2p_chronology_reconciliation_events
         WHERE case_id = $1
         ORDER BY proposed_sequence_number ASC;`,
        [params.caseId.toString()]
      );

      const events = eventsRes.rows.map((r: any) => ({
        paymentEventId: BigInt(r.payment_event_id),
        proposedSequenceNumber: Number(r.proposed_sequence_number),
        evidenceReference: r.evidence_reference,
        evidenceSha256: r.evidence_sha256,
        evidenceSourceType: r.evidence_source_type,
        evidenceVerificationStatus: r.evidence_verification_status,
        isReferenceOnly: Boolean(r.is_reference_only),
      }));

      const computedHash = computeReconciliationMappingHash(
        params.caseId,
        BigInt(caseRow.installment_id),
        events
      );

      if (computedHash !== caseRow.mapping_hash) {
        throw new Error(
          `MAPPING_HASH_MISMATCH: Computed hash (${computedHash}) does not match submitted mapping hash (${caseRow.mapping_hash}). Case mapping has been corrupted.`
        );
      }

      if (params.decision === 'REJECT') {
        // Mark case REJECTED
        const updRes = await client.query<any>(
          `UPDATE p2p_chronology_reconciliation_cases
           SET status = 'REJECTED',
               reviewed_by_user_id = $1,
               reviewed_by_role = $2,
               reviewed_at = CURRENT_TIMESTAMP,
               review_notes = $3,
               rejection_reason = $4,
               updated_at = CURRENT_TIMESTAMP,
               case_version = case_version + 1
           WHERE id = $5
           RETURNING *;`,
          [
            params.actorUserId.toString(),
            params.actorRole,
            params.reviewNotes,
            params.rejectionReason,
            params.caseId.toString(),
          ]
        );

        await client.query(
          `INSERT INTO p2p_repayment_audit_events (
            agreement_id, installment_id, event_type, actor_user_id, actor_role,
            from_status, to_status, notes, payload
          ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_CASE_REJECTED', $3, $4, 'SUBMITTED', 'REJECTED', $5, $6);`,
          [
            caseRow.agreement_id.toString(),
            caseRow.installment_id.toString(),
            params.actorUserId.toString(),
            params.actorRole,
            `Reconciliation case rejected: ${params.rejectionReason}`,
            JSON.stringify({ caseId: params.caseId.toString(), reason: params.rejectionReason }),
          ]
        );

        return this.mapCaseRow(updRes.rows[0]);
      }

      // APPROVAL FLOW:
      // 5. Genuine Evidence Verification Invariant:
      // ALL events in the case MUST be VERIFIED and must NOT be REFERENCE_ONLY!
      for (const ev of events) {
        if (ev.isReferenceOnly || ev.evidenceVerificationStatus === 'REFERENCE_ONLY') {
          throw new Error(
            'ERR_REFERENCE_ONLY_CANNOT_AUTHORIZE_RECONCILIATION: Reference-only evidence cannot authorize historical reconciliation approval.'
          );
        }
        if (ev.evidenceVerificationStatus !== 'VERIFIED') {
          throw new Error(
            `ERR_UNVERIFIED_EVIDENCE: Event ${ev.paymentEventId} has verification status '${ev.evidenceVerificationStatus}'. All events must be in status 'VERIFIED' before case approval.`
          );
        }
        const docUri = (ev as any).evidenceDocumentUri || ev.evidenceReference;
        const rawSha256 = (ev as any).evidenceRawBytesSha256 || ev.evidenceSha256;
        if (docUri && docUri.startsWith('vault://')) {
          const integrity = await ServicingEvidenceStorage.verifyEvidenceIntegrity(
            docUri,
            rawSha256,
            client
          );
          if (!integrity.isValid) {
            throw new Error(
              `ERR_EVIDENCE_INTEGRITY_FAILED: Event ${ev.paymentEventId} evidence failed integrity verification: ${integrity.error}`
            );
          }
        }
      }

      // 6. Increment installment ledger_version to stamp snapshot
      const instVerRes = await client.query<any>(
        `UPDATE p2p_repayment_installments
         SET ledger_version = ledger_version + 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ledger_version;`,
        [caseRow.installment_id.toString()]
      );
      const approvedInstallmentVersion = Number(instVerRes.rows[0].ledger_version);

      // Compute canonical approved event set hash covering all material state
      const eventIds = events.map((e) => e.paymentEventId.toString());
      const pmtEventsRes = await client.query<any>(
        `SELECT id, amount_paise, status, payment_date, installment_id, payment_sequence_number
         FROM p2p_simulated_payment_events
         WHERE id = ANY($1::bigint[]);`,
        [eventIds]
      );
      const eventDetailsMap = new Map<string, any>(
        pmtEventsRes.rows.map((r: any) => [r.id.toString(), r])
      );

      const approvedEventSetHash = computeEventSetHash(
        events.map((e) => {
          const detail = eventDetailsMap.get(e.paymentEventId.toString());
          return {
            id: e.paymentEventId,
            payment_sequence_number: e.proposedSequenceNumber,
            amount_paise: detail ? BigInt(detail.amount_paise || 0) : 0n,
            status: detail?.status || 'RECORDED',
            payment_date: detail?.payment_date,
            installment_id: detail ? BigInt(detail.installment_id) : caseRow.installment_id,
          };
        })
      );

      const verificationSummary = {
        totalEventsCount: events.length,
        verifiedEventsCount: events.length,
        approvedByUserId: params.actorUserId.toString(),
        approvedAt: new Date().toISOString(),
        installmentLedgerVersion: approvedInstallmentVersion,
      };

      // 7. Mark any prior active APPROVED case for the same installment as SUPERSEDED
      await client.query(
        `UPDATE p2p_chronology_reconciliation_cases
         SET status = 'SUPERSEDED',
             updated_at = CURRENT_TIMESTAMP,
             case_version = case_version + 1
         WHERE installment_id = $1 AND status = 'APPROVED' AND id <> $2;`,
        [caseRow.installment_id.toString(), params.caseId.toString()]
      );

      // 8. Update case status to APPROVED with snapshot hashes
      const updRes = await client.query<any>(
        `UPDATE p2p_chronology_reconciliation_cases
         SET status = 'APPROVED',
             reviewed_by_user_id = $1,
             reviewed_by_role = $2,
             reviewed_at = CURRENT_TIMESTAMP,
             review_notes = $3,
             approved_installment_version = $4,
             approved_event_set_hash = $5,
             evidence_verification_summary = $6,
             updated_at = CURRENT_TIMESTAMP,
             case_version = case_version + 1
         WHERE id = $7
         RETURNING *;`,
        [
          params.actorUserId.toString(),
          params.actorRole,
          params.reviewNotes,
          approvedInstallmentVersion,
          approvedEventSetHash,
          JSON.stringify(verificationSummary),
          params.caseId.toString(),
        ]
      );

      // 9. Apply approved sequence and evidence to p2p_simulated_payment_events
      // Temporarily offset sequence numbers by 1000000 to avoid unique constraint collisions
      // during renumbering/swapping (uq_p2p_installment_payment_seq: installment_id, payment_sequence_number)
      await client.query(
        `UPDATE p2p_simulated_payment_events
         SET payment_sequence_number = payment_sequence_number + 1000000
         WHERE installment_id = $1;`,
        [caseRow.installment_id.toString()]
      );

      for (const ev of events) {
        await client.query(
          `UPDATE p2p_simulated_payment_events
           SET payment_sequence_number = $1,
               chronology_classification = 'MANUALLY_RECONCILED',
               external_settlement_reference = $2
           WHERE id = $3 AND installment_id = $4;`,
          [
            ev.proposedSequenceNumber,
            ev.evidenceReference,
            ev.paymentEventId.toString(),
            caseRow.installment_id.toString(),
          ]
        );
      }

      // 10. Mark open reconciliation exception as RESOLVED
      await client.query(
        `UPDATE p2p_reconciliation_exceptions
         SET status = 'RESOLVED',
             resolved_by_user_id = $1,
             resolution_notes = $2,
             resolved_at = CURRENT_TIMESTAMP
         WHERE installment_id = $3 AND exception_type = 'HISTORICAL_CHRONOLOGY_RECONCILIATION';`,
        [
          params.actorUserId.toString(),
          `Reconciliation case ${params.caseId} approved with verified external evidence: ${params.reviewNotes}`,
          caseRow.installment_id.toString(),
        ]
      );

      // 11. Emit audit event
      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_CASE_APPROVED', $3, $4, 'SUBMITTED', 'APPROVED', $5, $6);`,
        [
          caseRow.agreement_id.toString(),
          caseRow.installment_id.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          `Chronology reconciliation case approved: ${params.reviewNotes}`,
          JSON.stringify({
            caseId: params.caseId.toString(),
            mappingHash: computedHash,
            approvedEventsCount: events.length,
            approvedInstallmentVersion,
            approvedEventSetHash,
          }),
        ]
      );

      return this.mapCaseRow(updRes.rows[0]);
    }, externalClient);
  }

  /**
   * Invalidate an approved reconciliation case.
   */
  public static async invalidateCase(
    params: {
      caseId: bigint;
      invalidationReason: string;
      actorUserId: bigint;
      actorRole: string;
    },
    externalClient?: DatabaseClient
  ): Promise<ChronologyReconciliationCaseRecord> {
    return await this.withTransaction(async (client) => {
      const caseRes = await client.query<any>(
        `SELECT * FROM p2p_chronology_reconciliation_cases WHERE id = $1 FOR UPDATE;`,
        [params.caseId.toString()]
      );
      if (caseRes.rows.length === 0) {
        throw new Error(`CASE_NOT_FOUND: Reconciliation case ${params.caseId} does not exist.`);
      }
      const caseRow = caseRes.rows[0];

      if (caseRow.status === 'EXECUTED') {
        throw new Error(`CANNOT_INVALIDATE_EXECUTED_CASE: Case ${params.caseId} has already been executed.`);
      }

      const updRes = await client.query<any>(
        `UPDATE p2p_chronology_reconciliation_cases
         SET status = 'INVALIDATED',
             invalidation_reason = $1,
             invalidated_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP,
             case_version = case_version + 1
         WHERE id = $2
         RETURNING *;`,
        [params.invalidationReason, params.caseId.toString()]
      );

      // Demote events back to DETERMINISTIC_RECONSTRUCTED_ORDER
      await client.query(
        `UPDATE p2p_simulated_payment_events
         SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER'
         WHERE installment_id = $1;`,
        [caseRow.installment_id.toString()]
      );

      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES ($1, $2, 'CHRONOLOGY_RECONCILIATION_CASE_INVALIDATED', $3, $4, $5, 'INVALIDATED', $6, $7);`,
        [
          caseRow.agreement_id.toString(),
          caseRow.installment_id.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          caseRow.status,
          `Chronology reconciliation case invalidated: ${params.invalidationReason}`,
          JSON.stringify({ caseId: params.caseId.toString(), reason: params.invalidationReason }),
        ]
      );

      return this.mapCaseRow(updRes.rows[0]);
    }, externalClient);
  }

  /**
   * Get active approved reconciliation case for an installment.
   */
  public static async getApprovedCaseForInstallment(
    installmentId: bigint,
    externalClient?: DatabaseClient
  ): Promise<ChronologyReconciliationCaseRecord | null> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    const res = await client.query<any>(
      `SELECT * FROM p2p_chronology_reconciliation_cases
       WHERE installment_id = $1 AND status = 'APPROVED'
       ORDER BY id DESC LIMIT 1;`,
      [installmentId.toString()]
    );
    if (res.rows.length === 0) return null;
    return this.mapCaseRow(res.rows[0]);
  }

  /**
   * Get case with its event mappings.
   */
  public static async getCaseWithEvents(
    caseId: bigint,
    externalClient?: DatabaseClient
  ): Promise<{
    caseRecord: ChronologyReconciliationCaseRecord;
    events: ChronologyReconciliationEventRecord[];
  } | null> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    const caseRes = await client.query<any>(
      `SELECT * FROM p2p_chronology_reconciliation_cases WHERE id = $1;`,
      [caseId.toString()]
    );
    if (caseRes.rows.length === 0) return null;

    const eventsRes = await client.query<any>(
      `SELECT * FROM p2p_chronology_reconciliation_events
       WHERE case_id = $1
       ORDER BY proposed_sequence_number ASC;`,
      [caseId.toString()]
    );

    return {
      caseRecord: this.mapCaseRow(caseRes.rows[0]),
      events: eventsRes.rows.map((r: any) => this.mapEventRow(r)),
    };
  }

  public static mapCaseRow(row: any): ChronologyReconciliationCaseRecord {
    return {
      id: BigInt(row.id),
      case_uuid: row.case_uuid,
      installment_id: BigInt(row.installment_id),
      agreement_id: BigInt(row.agreement_id),
      status: row.status as ChronologyReconciliationCaseStatus,
      reconciliation_reason: row.reconciliation_reason,
      mapping_hash: row.mapping_hash,
      case_version: Number(row.case_version),
      submitted_by_user_id: BigInt(row.submitted_by_user_id),
      submitted_by_role: row.submitted_by_role,
      submitted_at: row.submitted_at ? new Date(row.submitted_at) : null,
      reviewed_by_user_id: row.reviewed_by_user_id ? BigInt(row.reviewed_by_user_id) : null,
      reviewed_by_role: row.reviewed_by_role || null,
      reviewed_at: row.reviewed_at ? new Date(row.reviewed_at) : null,
      review_notes: row.review_notes || null,
      rejection_reason: row.rejection_reason || null,
      executed_at: row.executed_at ? new Date(row.executed_at) : null,
      reversal_execution_id: row.reversal_execution_id ? BigInt(row.reversal_execution_id) : null,
      invalidated_at: row.invalidated_at ? new Date(row.invalidated_at) : null,
      invalidation_reason: row.invalidation_reason || null,
      approved_installment_version:
        row.approved_installment_version !== null && row.approved_installment_version !== undefined
          ? Number(row.approved_installment_version)
          : null,
      approved_event_set_hash: row.approved_event_set_hash || null,
      evidence_verification_summary:
        typeof row.evidence_verification_summary === 'string'
          ? JSON.parse(row.evidence_verification_summary)
          : row.evidence_verification_summary || null,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  }

  public static mapEventRow(row: any): ChronologyReconciliationEventRecord {
    return {
      id: BigInt(row.id),
      case_id: BigInt(row.case_id),
      payment_event_id: BigInt(row.payment_event_id),
      reconstructed_sequence_number: Number(row.reconstructed_sequence_number),
      proposed_sequence_number: Number(row.proposed_sequence_number),
      evidence_reference: row.evidence_reference,
      evidence_sha256: row.evidence_sha256,
      evidence_source_type: row.evidence_source_type,
      evidence_submission_timestamp: new Date(row.evidence_submission_timestamp),
      evidence_notes: row.evidence_notes || null,
      evidence_verification_status: row.evidence_verification_status || 'PENDING_VERIFICATION',
      evidence_document_uri: row.evidence_document_uri || null,
      evidence_raw_bytes_sha256: row.evidence_raw_bytes_sha256 || null,
      verified_by_user_id: row.verified_by_user_id ? BigInt(row.verified_by_user_id) : null,
      verified_at: row.verified_at ? new Date(row.verified_at) : null,
      verification_reason: row.verification_reason || null,
      is_reference_only: Boolean(row.is_reference_only),
      evidence_version: Number(row.evidence_version || 1),
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  }
}
