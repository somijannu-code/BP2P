// =============================================================================
// Privacy & Data Governance Service (DPDP Act 2023 & PMLA 2002)
// Implements: Data Subject Rights (DSAR Data Export, Data Correction, Right to Erasure)
//             and enforces mandatory statutory record retention exceptions (PMLA Sec 12).
// Compliance: DPDP Act 2023 §11, §12 & Prevention of Money-laundering Act §12(1)
// Phase 24 Hardening:
//   - Covers canonical P2P tables (borrower_loan_requests, lender_commitments,
//     p2p_loan_agreements, p2p_loan_agreement_lender_participations, record_retention_entries)
//     in addition to legacy loans/loan_allocations.
//   - Persists DSAR/Erasure tickets with SHA-256 export digest, Maker-Checker dual control,
//     Legal Hold enforcement, and immutable audit_events logging.
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../../db/client';
import { StatutoryRetentionEngine } from './retention-engine';
import { sanitizeAuditDetails } from '../admin/audit-logger';

export interface DataExportPayload {
  participantId: number;
  exportedAt: string;
  exportSha256?: string;
  basicProfile: Record<string, any>;
  identityMasked?: Record<string, any> | null;
  addresses: Record<string, any>[];
  consents: Record<string, any>[];
  documentsMetadata: Record<string, any>[];
  repaymentHistoryCount: number;
  canonicalActivitySummary?: {
    loanRequestsCount: number;
    lenderCommitmentsCount: number;
    agreementsCount: number;
    retentionEntriesCount: number;
  };
}

export interface ErasureEvaluationResult {
  isPermitted: boolean;
  statutoryRetentionObligation: boolean;
  blockerCode?: 'NONE' | 'ACTIVE_CONTRACT' | 'STATUTORY_RETENTION' | 'LEGAL_HOLD';
  reason: string;
  mandatoryRetentionUntil?: string;
}

export type DpdpRequestType = 'DSAR_EXPORT' | 'DATA_CORRECTION' | 'ERASURE_REQUEST';

export class PrivacyGovernanceService {
  private static async writePrivacyAudit(params: {
    db: any;
    actorId: number | null;
    actorRole: string;
    actionType: string;
    targetEntityType: string;
    targetEntityId: string;
    ipAddress?: string;
    userAgent?: string;
    details?: Record<string, any>;
  }): Promise<void> {
    const safeDetails = sanitizeAuditDetails(params.details || {});
    await params.db.query(
      `INSERT INTO audit_events (
         actor_id, actor_role, action_type, target_entity_type,
         target_entity_id, ip_address, user_agent, details
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb);`,
      [
        params.actorId,
        params.actorRole,
        params.actionType,
        params.targetEntityType,
        params.targetEntityId,
        params.ipAddress || '127.0.0.1',
        params.userAgent || null,
        JSON.stringify(safeDetails),
      ]
    );
  }

  /**
   * Data Subject Access Request (DSAR): Exports customer data in portable masked format
   */
  public static async exportCustomerData(
    participantId: number,
    dbClient?: any
  ): Promise<DataExportPayload> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const [participant, profile, identity, addresses, consents, docs, loans] = await Promise.all([
      db.query(
        'SELECT id, participant_type, mobile_number, email, status, registered_at FROM participants WHERE id = $1',
        [participantId]
      ),
      db.query(
        'SELECT first_name, last_name, date_of_birth, occupation_type, source_of_funds FROM customer_profiles WHERE participant_id = $1',
        [participantId]
      ),
      db.query(
        'SELECT pan_masked, aadhaar_masked, full_legal_name, date_of_birth, verified_at FROM identity_records WHERE participant_id = $1',
        [participantId]
      ),
      db.query(
        'SELECT address_type, city, state, pincode, country FROM customer_addresses WHERE participant_id = $1',
        [participantId]
      ),
      db.query(
        'SELECT purpose_code, consent_version, status, granted_at FROM customer_consent_records WHERE participant_id = $1',
        [participantId]
      ),
      db.query(
        'SELECT document_type, file_name, file_size_bytes, verification_status, created_at FROM kyc_documents WHERE participant_id = $1',
        [participantId]
      ),
      db.query(
        'SELECT COUNT(*) as count FROM repayments WHERE loan_id IN (SELECT id FROM loans WHERE borrower_id = $1)',
        [participantId]
      ),
    ]);

    if (participant.rows.length === 0) {
      throw new Error(`Participant ${participantId} not found.`);
    }

    const [reqCount, commitCount, agCount, retCount] = await Promise.all([
      db.query('SELECT COUNT(*)::int AS cnt FROM borrower_loan_requests WHERE borrower_id = $1;', [participantId]),
      db.query('SELECT COUNT(*)::int AS cnt FROM lender_commitments WHERE lender_id = $1;', [participantId]),
      db.query(
        `SELECT COUNT(DISTINCT a.id)::int AS cnt
         FROM p2p_loan_agreements a
         LEFT JOIN p2p_loan_agreement_lender_participations lp ON lp.agreement_id = a.id
         WHERE a.borrower_id = $1 OR lp.lender_id = $1;`,
        [participantId]
      ),
      db.query('SELECT COUNT(*)::int AS cnt FROM record_retention_entries WHERE participant_id = $1;', [participantId]),
    ]);

    const corePayload: Omit<DataExportPayload, 'exportSha256'> = {
      participantId,
      exportedAt: new Date().toISOString(),
      basicProfile: {
        ...participant.rows[0],
        ...(profile.rows[0] || {}),
      },
      identityMasked: identity.rows[0] || null,
      addresses: addresses.rows,
      consents: consents.rows,
      documentsMetadata: docs.rows,
      repaymentHistoryCount: Number(loans.rows[0]?.count || 0),
      canonicalActivitySummary: {
        loanRequestsCount: Number(reqCount.rows[0]?.cnt || 0),
        lenderCommitmentsCount: Number(commitCount.rows[0]?.cnt || 0),
        agreementsCount: Number(agCount.rows[0]?.cnt || 0),
        retentionEntriesCount: Number(retCount.rows[0]?.cnt || 0),
      },
    };

    const exportSha256 = crypto
      .createHash('sha256')
      .update(JSON.stringify(corePayload))
      .digest('hex');

    return {
      ...corePayload,
      exportSha256,
    };
  }

  /**
   * Evaluates Right to Erasure against active contracts (legacy & canonical P2P),
   * active Legal Holds, and PMLA Section 12(1) 5-Year Mandatory Retention.
   */
  public static async evaluateErasureRequest(
    participantId: number,
    dbClient?: any
  ): Promise<ErasureEvaluationResult> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // 1. Check Active Borrower Loans (legacy loans + canonical requests + canonical agreements)
    const [activeLegacyLoans, activeLoanRequests, activeBorrowerAgreements] = await Promise.all([
      db.query(
        `SELECT COUNT(*)::int as count FROM loans
         WHERE borrower_id = $1 AND status NOT IN ('CLOSED', 'CANCELLED');`,
        [participantId]
      ),
      db.query(
        `SELECT COUNT(*)::int as count FROM borrower_loan_requests
         WHERE borrower_id = $1 AND status NOT IN ('REJECTED', 'WITHDRAWN');`,
        [participantId]
      ),
      db.query(
        `SELECT COUNT(*)::int as count FROM p2p_loan_agreements
         WHERE borrower_id = $1 AND status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED');`,
        [participantId]
      ),
    ]);

    if (
      Number(activeLegacyLoans.rows[0]?.count || 0) > 0 ||
      Number(activeLoanRequests.rows[0]?.count || 0) > 0 ||
      Number(activeBorrowerAgreements.rows[0]?.count || 0) > 0
    ) {
      return {
        isPermitted: false,
        statutoryRetentionObligation: true,
        blockerCode: 'ACTIVE_CONTRACT',
        reason:
          'Active Contract Invariant: Cannot erase personal data while an active borrower loan request, agreement, or loan contract is running.',
      };
    }

    // 2. Check Active Lender Investments (legacy allocations + canonical commitments + agreement participations)
    const [activeLegacyAllocations, activeCommitments, activeLenderAgreements] = await Promise.all([
      db.query(`SELECT COUNT(*)::int as count FROM loan_allocations WHERE lender_id = $1;`, [participantId]),
      db.query(
        `SELECT COUNT(*)::int as count FROM lender_commitments
         WHERE lender_id = $1 AND status NOT IN ('WITHDRAWN', 'CANCELLED', 'EXPIRED', 'CLOSED');`,
        [participantId]
      ),
      db.query(
        `SELECT COUNT(*)::int as count
         FROM p2p_loan_agreement_lender_participations lp
         JOIN p2p_loan_agreements a ON a.id = lp.agreement_id
         WHERE lp.lender_id = $1 AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED');`,
        [participantId]
      ),
    ]);

    if (
      Number(activeLegacyAllocations.rows[0]?.count || 0) > 0 ||
      Number(activeCommitments.rows[0]?.count || 0) > 0 ||
      Number(activeLenderAgreements.rows[0]?.count || 0) > 0
    ) {
      return {
        isPermitted: false,
        statutoryRetentionObligation: true,
        blockerCode: 'ACTIVE_CONTRACT',
        reason:
          'Active Syndicate Invariant: Lender holds active commitments or participations in borrower loans.',
      };
    }

    // 3. Check Legal Hold Flag on Statutory Retention Entries
    const legalHoldRes = await db.query(
      `SELECT id, legal_hold_reason, legal_hold_placed_at
       FROM record_retention_entries
       WHERE participant_id = $1 AND is_legal_hold = TRUE
       ORDER BY legal_hold_placed_at DESC NULLS LAST
       LIMIT 1;`,
      [participantId]
    );
    if (legalHoldRes.rows.length > 0) {
      const hold = legalHoldRes.rows[0];
      return {
        isPermitted: false,
        statutoryRetentionObligation: true,
        blockerCode: 'LEGAL_HOLD',
        reason: `Legal Hold Active: Erasure is frozen pending regulatory/legal investigation (${hold.legal_hold_reason || 'HOLD_ACTIVE'}).`,
      };
    }

    // 4. Check PMLA Section 12(1) 5-Year Clock across retention entries and closed loans
    const activeRetentionRes = await db.query(
      `SELECT MAX(retention_end_date) AS max_end_date
       FROM record_retention_entries
       WHERE participant_id = $1 AND retention_status IN ('RETENTION_ACTIVE', 'LEGAL_HOLD');`,
      [participantId]
    );
    if (activeRetentionRes.rows[0]?.max_end_date) {
      const retentionEnd = new Date(activeRetentionRes.rows[0].max_end_date);
      if (retentionEnd > new Date()) {
        return {
          isPermitted: false,
          statutoryRetentionObligation: true,
          blockerCode: 'STATUTORY_RETENTION',
          reason: `PMLA Section 12(1) Statutory Retention: Identity and financial records must be retained until ${retentionEnd.toISOString().slice(0, 10)}.`,
          mandatoryRetentionUntil: retentionEnd.toISOString(),
        };
      }
    }

    const recentClosed = await db.query(
      `SELECT MAX(disbursed_at) as last_date FROM loans WHERE borrower_id = $1;`,
      [participantId]
    );

    if (recentClosed.rows[0]?.last_date) {
      const closedDate = new Date(recentClosed.rows[0].last_date);
      const evalClock = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
        hasActiveLoansOrInvestments: false,
        accountClosedAt: closedDate,
        relationshipTerminatedAt: closedDate,
      });

      if (!evalClock.isEligibleForErasure) {
        return {
          isPermitted: false,
          statutoryRetentionObligation: true,
          blockerCode: 'STATUTORY_RETENTION',
          reason: `PMLA Section 12(1) Statutory Retention: Identity and financial records must be retained for 5 years after account closure. Permissible erasure after: ${evalClock.retentionEndDate.slice(0, 10)}.`,
          mandatoryRetentionUntil: evalClock.retentionEndDate,
        };
      }
    }

    return {
      isPermitted: true,
      statutoryRetentionObligation: false,
      blockerCode: 'NONE',
      reason: 'No active contracts, legal holds, or statutory retention blockers exist. Eligible for Maker-Checker anonymization.',
    };
  }

  /**
   * Submits a DPDP Data Subject Request (DSAR Export, Correction, or Erasure)
   * with immediate statutory evaluation and immutable audit logging.
   */
  public static async submitDataSubjectRequest(params: {
    participantId: number;
    authUserId: number;
    actorRole: string;
    requestType: DpdpRequestType;
    reason: string;
    requestedFields?: string[];
    ipAddress?: string;
    userAgent?: string;
    dbClient?: any;
  }): Promise<{
    request: Record<string, any>;
    exportPayload?: DataExportPayload;
    erasureEvaluation?: ErasureEvaluationResult;
  }> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());

    let status = 'SUBMITTED';
    let evaluationSnapshot: Record<string, any> = {};
    let exportSha256: string | null = null;
    let exportPayload: DataExportPayload | undefined;
    let erasureEvaluation: ErasureEvaluationResult | undefined;

    if (params.requestType === 'DSAR_EXPORT') {
      exportPayload = await this.exportCustomerData(params.participantId, db);
      exportSha256 = exportPayload.exportSha256 || null;
      status = 'COMPLETED';
      evaluationSnapshot = {
        exportedAt: exportPayload.exportedAt,
        exportSha256,
        canonicalActivitySummary: exportPayload.canonicalActivitySummary,
      };
    } else if (params.requestType === 'ERASURE_REQUEST') {
      erasureEvaluation = await this.evaluateErasureRequest(params.participantId, db);
      evaluationSnapshot = erasureEvaluation;
      if (erasureEvaluation.blockerCode === 'ACTIVE_CONTRACT') {
        status = 'DENIED_ACTIVE_CONTRACT';
      } else if (erasureEvaluation.blockerCode === 'LEGAL_HOLD') {
        status = 'DENIED_LEGAL_HOLD';
      } else if (erasureEvaluation.blockerCode === 'STATUTORY_RETENTION') {
        status = 'DENIED_STATUTORY_RETENTION';
      } else {
        status = 'UNDER_REVIEW';
      }
    } else {
      status = 'UNDER_REVIEW';
      evaluationSnapshot = {
        requestedFields: params.requestedFields || [],
        submittedAt: new Date().toISOString(),
      };
    }

    const insertRes = await db.query(
      `INSERT INTO dpdp_data_subject_requests (
         participant_id, requested_by_auth_user_id, actor_role,
         request_type, status, reason, requested_fields,
         evaluation_snapshot, export_sha256
       ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)
       RETURNING *;`,
      [
        params.participantId,
        params.authUserId,
        params.actorRole,
        params.requestType,
        status,
        params.reason.trim(),
        JSON.stringify(params.requestedFields || []),
        JSON.stringify(evaluationSnapshot),
        exportSha256,
      ]
    );

    const reqRow = insertRes.rows[0];
    await this.writePrivacyAudit({
      db,
      actorId: params.authUserId,
      actorRole: params.actorRole,
      actionType: `DPDP_${params.requestType}_SUBMITTED`,
      targetEntityType: 'DPDP_DATA_SUBJECT_REQUEST',
      targetEntityId: String(reqRow.request_uuid),
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      details: {
        participantId: params.participantId,
        status,
        exportSha256,
        blockerCode: erasureEvaluation?.blockerCode || null,
      },
    });

    return {
      request: reqRow,
      exportPayload,
      erasureEvaluation,
    };
  }

  public static async makerReviewRequest(params: {
    requestId: number;
    makerUserId: number;
    makerRole: string;
    recommendation:
      | 'APPROVE_ERASURE'
      | 'APPROVE_CORRECTION'
      | 'DENY_STATUTORY_RETENTION'
      | 'DENY_ACTIVE_CONTRACT'
      | 'DENY_LEGAL_HOLD'
      | 'REJECT';
    notes: string;
    ipAddress?: string;
    userAgent?: string;
    dbClient?: any;
  }): Promise<Record<string, any>> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());
    const curRes = await db.query(`SELECT * FROM dpdp_data_subject_requests WHERE id = $1;`, [params.requestId]);
    if (curRes.rows.length === 0) {
      throw new Error('NOT_FOUND: DPDP privacy request not found.');
    }
    const existing = curRes.rows[0];
    if (existing.status === 'COMPLETED' || existing.status === 'APPROVED_FOR_ANONYMIZATION') {
      throw new Error('INVALID_STATE: Request has already been finalized.');
    }

    const updRes = await db.query(
      `UPDATE dpdp_data_subject_requests
       SET status = 'MAKER_RECOMMENDED',
           maker_user_id = $1,
           maker_recommendation = $2,
           maker_notes = $3,
           maker_reviewed_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING *;`,
      [params.makerUserId, params.recommendation, params.notes.trim(), params.requestId]
    );

    await this.writePrivacyAudit({
      db,
      actorId: params.makerUserId,
      actorRole: params.makerRole,
      actionType: 'DPDP_REQUEST_MAKER_RECOMMENDED',
      targetEntityType: 'DPDP_DATA_SUBJECT_REQUEST',
      targetEntityId: String(existing.request_uuid),
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      details: {
        requestId: params.requestId,
        recommendation: params.recommendation,
      },
    });

    return updRes.rows[0];
  }

  public static async checkerDecideRequest(params: {
    requestId: number;
    checkerUserId: number;
    checkerRole: string;
    decision:
      | 'APPROVE'
      | 'DENY_STATUTORY_RETENTION'
      | 'DENY_ACTIVE_CONTRACT'
      | 'DENY_LEGAL_HOLD'
      | 'REJECT';
    notes: string;
    ipAddress?: string;
    userAgent?: string;
    dbClient?: any;
  }): Promise<Record<string, any>> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());
    const curRes = await db.query(`SELECT * FROM dpdp_data_subject_requests WHERE id = $1;`, [params.requestId]);
    if (curRes.rows.length === 0) {
      throw new Error('NOT_FOUND: DPDP privacy request not found.');
    }
    const existing = curRes.rows[0];

    if (existing.maker_user_id && Number(existing.maker_user_id) === Number(params.checkerUserId)) {
      throw new Error(
        'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED: Same staff member cannot perform both Maker review and Checker decision.'
      );
    }
    if (Number(existing.requested_by_auth_user_id) === Number(params.checkerUserId)) {
      throw new Error(
        'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED: Requester cannot approve their own DPDP request.'
      );
    }

    let finalStatus = existing.status;
    let evaluationSnapshot = existing.evaluation_snapshot || {};

    if (params.decision === 'APPROVE') {
      if (existing.request_type === 'ERASURE_REQUEST') {
        // Re-evaluate live statutory retention, active contracts, and legal holds before approving
        const liveEval = await this.evaluateErasureRequest(Number(existing.participant_id), db);
        evaluationSnapshot = liveEval;
        if (!liveEval.isPermitted) {
          throw new Error(`ERASURE_BLOCKED_${liveEval.blockerCode || 'STATUTORY'}: ${liveEval.reason}`);
        }
        finalStatus = 'APPROVED_FOR_ANONYMIZATION';
      } else {
        finalStatus = 'COMPLETED';
      }
    } else if (params.decision === 'DENY_STATUTORY_RETENTION') {
      finalStatus = 'DENIED_STATUTORY_RETENTION';
    } else if (params.decision === 'DENY_ACTIVE_CONTRACT') {
      finalStatus = 'DENIED_ACTIVE_CONTRACT';
    } else if (params.decision === 'DENY_LEGAL_HOLD') {
      finalStatus = 'DENIED_LEGAL_HOLD';
    } else {
      finalStatus = 'REJECTED';
    }

    const updRes = await db.query(
      `UPDATE dpdp_data_subject_requests
       SET status = $1,
           evaluation_snapshot = $2::jsonb,
           checker_user_id = $3,
           checker_decision = $4,
           checker_notes = $5,
           checker_decided_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING *;`,
      [
        finalStatus,
        JSON.stringify(evaluationSnapshot),
        params.checkerUserId,
        params.decision,
        params.notes.trim(),
        params.requestId,
      ]
    );

    await this.writePrivacyAudit({
      db,
      actorId: params.checkerUserId,
      actorRole: params.checkerRole,
      actionType: 'DPDP_REQUEST_CHECKER_DECIDED',
      targetEntityType: 'DPDP_DATA_SUBJECT_REQUEST',
      targetEntityId: String(existing.request_uuid),
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      details: {
        requestId: params.requestId,
        decision: params.decision,
        finalStatus,
      },
    });

    return updRes.rows[0];
  }

  public static async placeParticipantLegalHold(params: {
    participantId: number;
    reason: string;
    actorUserId: number;
    actorRole: string;
    ipAddress?: string;
    userAgent?: string;
    dbClient?: any;
  }): Promise<Record<string, any>> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());

    const partRes = await db.query(`SELECT id FROM participants WHERE id = $1;`, [params.participantId]);
    if (partRes.rows.length === 0) {
      throw new Error(`NOT_FOUND: Participant ${params.participantId} not found.`);
    }

    const existingEntry = await db.query(
      `SELECT id FROM record_retention_entries WHERE participant_id = $1 ORDER BY created_at DESC LIMIT 1;`,
      [params.participantId]
    );

    let entryId: string;
    if (existingEntry.rows.length === 0) {
      const now = new Date();
      const endDate = StatutoryRetentionEngine.calculateRetentionEndDate(now, 60);
      const inserted = await db.query(
        `INSERT INTO record_retention_entries (
           participant_id, record_category, entity_type, entity_id,
           trigger_type, trigger_date, retention_start_date, retention_end_date,
           retention_status, is_legal_hold, legal_hold_reason, legal_hold_placed_at, legal_hold_placed_by
         ) VALUES ($1, 'CUSTOMER_IDENTIFICATION', 'PARTICIPANT', $2, 'LATER_OF_TERMINATION_OR_CLOSURE', $3, $3, $4, 'LEGAL_HOLD', TRUE, $5, CURRENT_TIMESTAMP, $6)
         RETURNING id;`,
        [
          params.participantId,
          String(params.participantId),
          now.toISOString(),
          endDate.toISOString(),
          params.reason.trim(),
          params.actorUserId,
        ]
      );
      entryId = inserted.rows[0].id;
    } else {
      entryId = existingEntry.rows[0].id;
      await StatutoryRetentionEngine.placeLegalHold(entryId, params.reason.trim(), params.actorUserId, db);
    }

    const rowRes = await db.query(`SELECT * FROM record_retention_entries WHERE id = $1;`, [entryId]);
    await this.writePrivacyAudit({
      db,
      actorId: params.actorUserId,
      actorRole: params.actorRole,
      actionType: 'STATUTORY_LEGAL_HOLD_PLACED',
      targetEntityType: 'RECORD_RETENTION_ENTRY',
      targetEntityId: entryId,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      details: { participantId: params.participantId, reason: params.reason.trim() },
    });

    return rowRes.rows[0];
  }

  public static async releaseParticipantLegalHold(params: {
    entryId: string;
    releaseNote: string;
    actorUserId: number;
    actorRole: string;
    ipAddress?: string;
    userAgent?: string;
    dbClient?: any;
  }): Promise<Record<string, any>> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());
    await StatutoryRetentionEngine.releaseLegalHold(
      params.entryId,
      params.releaseNote.trim(),
      params.actorUserId,
      db
    );
    const rowRes = await db.query(`SELECT * FROM record_retention_entries WHERE id = $1;`, [params.entryId]);
    await this.writePrivacyAudit({
      db,
      actorId: params.actorUserId,
      actorRole: params.actorRole,
      actionType: 'STATUTORY_LEGAL_HOLD_RELEASED',
      targetEntityType: 'RECORD_RETENTION_ENTRY',
      targetEntityId: params.entryId,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      details: { participantId: rowRes.rows[0]?.participant_id, releaseNote: params.releaseNote.trim() },
    });
    return rowRes.rows[0];
  }
}
