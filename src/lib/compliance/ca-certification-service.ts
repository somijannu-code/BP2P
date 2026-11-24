// =============================================================================
// CA Net-Worth Certification Verification Service
// Dual-Control Maker-Checker Gate & Fail-Safe Exposure Limit Enforcement
// Phase 22.1: Independent Commitment Integrity & CA Certification Audit
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Cap across all P2P platforms
//                   (Mandatory CA Net-Worth Certificate certifying net worth >= ₹50,00,000)
//   - Paragraph 30: Limit adherence certification
//   - Paragraph 32(1): Board-approved participant eligibility criteria
//   - Internal Governance: Maker-Checker Dual-Control segregation of duties under Board-approved policies
//
// Fail-Safe Invariant:
//   A database boolean alone must NOT be considered proof of certification.
//   Higher cap is unavailable unless authentic, non-expired, verified certificate exists.
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';

export interface CaCertificateInput {
  lenderId: bigint;
  authUserId: bigint;
  caMembershipNumber: string;
  caFirmRegistrationNumber?: string;
  caUdin: string;
  caCertifiedNetWorthPaise: bigint;
  issueDate: string; // YYYY-MM-DD
  documentId?: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface CaVerificationCaseRecord {
  id: bigint;
  caseUuid: string;
  lenderId: bigint;
  authUserId: bigint;
  caMembershipNumber: string;
  caFirmRegistrationNumber: string | null;
  caUdin: string;
  caCertifiedNetWorthPaise: bigint;
  caCertIssueDate: string;
  caCertExpiryDate: string;
  documentId: string | null;
  status: 'PENDING_MAKER' | 'PENDING_CHECKER' | 'VERIFIED' | 'REJECTED' | 'REVOKED';
  makerUserId: bigint | null;
  makerRecommendation: string | null;
  makerNotes: string | null;
  makerEvaluatedAt: string | null;
  checkerUserId: bigint | null;
  checkerDecision: string | null;
  checkerNotes: string | null;
  checkerEvaluatedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export class CaCertificationService {
  public static readonly MINIMUM_CERTIFIED_NET_WORTH_PAISE = 500000000n; // ₹50,00,000 (Paragraph 26)

  /**
   * Submit a CA Net-Worth Certificate for Operations Maker-Checker Verification.
   * Format validation alone does NOT grant certification; case starts in PENDING_MAKER.
   * Lender profile has_valid_ca_net_worth_cert remains FALSE until Checker approves.
   */
  public static async submitCertificateForVerification(
    input: CaCertificateInput,
    clientDb?: DatabaseClient
  ): Promise<CaVerificationCaseRecord> {
    const db = clientDb || (await PostgresConnectionManager.getClient());

    // 1. Strict Statutory & Format Validation
    const memClean = input.caMembershipNumber.trim();
    if (!/^\d{5,7}$/.test(memClean)) {
      throw new Error(
        'INVALID_CA_MEMBERSHIP: Chartered Accountant membership number must be between 5 and 7 numeric digits.'
      );
    }

    const udinClean = input.caUdin.trim();
    if (!/^[0-9]{2}[0-9]{6}[A-Za-z0-9]{10}$/.test(udinClean)) {
      throw new Error(
        'INVALID_UDIN: ICAI Unique Document Identification Number (UDIN) must be an 18-character alphanumeric string (2-digit year + 6-digit membership + 10 alphanumeric security code).'
      );
    }

    if (input.caCertifiedNetWorthPaise < this.MINIMUM_CERTIFIED_NET_WORTH_PAISE) {
      throw new Error(
        `INSUFFICIENT_CERTIFIED_NET_WORTH: Under RBI NBFC-P2P Directions 2025 Paragraph 26, the CA certificate must certify a minimum net worth of ₹50,00,000 (500000000 paise). Provided: ${input.caCertifiedNetWorthPaise} paise.`
      );
    }

    const issue = new Date(input.issueDate);
    if (isNaN(issue.getTime())) {
      throw new Error('INVALID_CERTIFICATE_DATE: Malformed CA certificate issue date.');
    }

    const now = new Date();
    if (issue > now) {
      throw new Error('FUTURE_CERTIFICATE_DATE: CA certificate issue date cannot be in the future.');
    }

    // Expiry: 365 days from issuance
    const expiry = new Date(issue.getTime() + 365 * 24 * 3600 * 1000);
    if (now > expiry) {
      throw new Error(
        `EXPIRED_CA_CERTIFICATE: The CA Net-Worth certificate expired on ${expiry.toISOString().slice(0, 10)}. Certificates must be re-certified every 12 months.`
      );
    }

    // 2. Insert into ca_certification_verification_cases in PENDING_MAKER
    const res = await db.query(
      `INSERT INTO ca_certification_verification_cases (
         lender_id, auth_user_id, ca_membership_number, ca_firm_registration_number,
         ca_udin, ca_certified_net_worth_paise, ca_cert_issue_date, ca_cert_expiry_date,
         document_id, status
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING_MAKER')
       RETURNING *;`,
      [
        input.lenderId.toString(),
        input.authUserId.toString(),
        memClean,
        input.caFirmRegistrationNumber?.trim() || null,
        udinClean,
        input.caCertifiedNetWorthPaise.toString(),
        input.issueDate,
        expiry.toISOString().slice(0, 10),
        input.documentId || null,
      ]
    );

    const row = res.rows[0];

    // 3. Update lender_profiles to PENDING_REVIEW (preserve has_valid_ca_net_worth_cert = FALSE)
    await db.query(
      `UPDATE lender_profiles
       SET ca_cert_verification_status = 'PENDING_REVIEW',
           ca_udin = $1,
           ca_membership_number = $2,
           ca_firm_registration_number = $3,
           ca_certified_net_worth_paise = $4,
           ca_cert_issue_date = $5,
           ca_cert_expiry_date = $6,
           ca_cert_document_id = $7
       WHERE participant_id = $8;`,
      [
        udinClean,
        memClean,
        input.caFirmRegistrationNumber?.trim() || null,
        input.caCertifiedNetWorthPaise.toString(),
        input.issueDate,
        expiry.toISOString().slice(0, 10),
        input.documentId || null,
        input.lenderId.toString(),
      ]
    );

    // 4. Audit Log
    await db.query(
      `INSERT INTO audit_events (
         actor_id, actor_role, action_type, target_entity_type, target_entity_id,
         ip_address, user_agent, details
       ) VALUES ($1, 'LENDER', 'CA_CERTIFICATE_SUBMITTED', 'CA_VERIFICATION_CASE', $2, $3, $4, $5);`,
      [
        input.authUserId.toString(),
        row.id.toString(),
        input.ipAddress || '127.0.0.1',
        input.userAgent || 'Bankscart-Client',
        JSON.stringify({
          lenderId: input.lenderId.toString(),
          udin: udinClean,
          certifiedNetWorthPaise: input.caCertifiedNetWorthPaise.toString(),
          status: 'PENDING_MAKER',
        }),
      ]
    );

    return this.mapCaseRow(row);
  }

  /**
   * Maker Review: Operations Maker records recommendation.
   * Fulfills Maker-Checker segregation of duties.
   */
  public static async submitMakerReview(
    params: {
      caseId: bigint;
      makerUserId: bigint;
      recommendation: 'RECOMMEND_APPROVE' | 'RECOMMEND_REJECT';
      notes: string;
      ipAddress?: string;
      userAgent?: string;
    },
    clientDb?: DatabaseClient
  ): Promise<CaVerificationCaseRecord> {
    const db = clientDb || (await PostgresConnectionManager.getClient());

    // Row-lock the case
    const caseRes = await db.query(
      `SELECT * FROM ca_certification_verification_cases WHERE id = $1 FOR UPDATE;`,
      [params.caseId.toString()]
    );

    if (caseRes.rows.length === 0) {
      throw new Error(`CA verification case ${params.caseId} not found.`);
    }

    const currentCase = caseRes.rows[0];

    if (currentCase.status !== 'PENDING_MAKER') {
      throw new Error(
        `INVALID_STATE: Only cases in PENDING_MAKER status can receive maker review. Current status is '${currentCase.status}'.`
      );
    }

    // Anti-Self-Review: Maker cannot review their own lender account
    if (BigInt(currentCase.auth_user_id) === params.makerUserId) {
      throw new Error(
        'MAKER_SELF_REVIEW_PROHIBITED: Operations Maker cannot review their own CA net-worth certification.'
      );
    }

    const updateRes = await db.query(
      `UPDATE ca_certification_verification_cases
       SET status = 'PENDING_CHECKER',
           maker_user_id = $1,
           maker_recommendation = $2,
           maker_notes = $3,
           maker_evaluated_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING *;`,
      [
        params.makerUserId.toString(),
        params.recommendation,
        params.notes.trim(),
        params.caseId.toString(),
      ]
    );

    await db.query(
      `INSERT INTO audit_events (
         actor_id, actor_role, action_type, target_entity_type, target_entity_id,
         ip_address, user_agent, details
       ) VALUES ($1, 'OPERATIONS_MAKER', 'CA_CERT_MAKER_RECOMMENDED', 'CA_VERIFICATION_CASE', $2, $3, $4, $5);`,
      [
        params.makerUserId.toString(),
        params.caseId.toString(),
        params.ipAddress || '127.0.0.1',
        params.userAgent || 'Bankscart-Ops',
        JSON.stringify({
          recommendation: params.recommendation,
          notes: params.notes,
        }),
      ]
    );

    return this.mapCaseRow(updateRes.rows[0]);
  }

  /**
   * Checker Decision: Independent Operations/Admin Checker reviews Maker recommendation.
   * Enforces Checker != Maker segregation of duties.
   */
  public static async submitCheckerDecision(
    params: {
      caseId: bigint;
      checkerUserId: bigint;
      decision: 'APPROVED' | 'REJECTED';
      notes: string;
      ipAddress?: string;
      userAgent?: string;
    },
    clientDb?: DatabaseClient
  ): Promise<CaVerificationCaseRecord> {
    const db = clientDb || (await PostgresConnectionManager.getClient());

    // Row-lock the case
    const caseRes = await db.query(
      `SELECT * FROM ca_certification_verification_cases WHERE id = $1 FOR UPDATE;`,
      [params.caseId.toString()]
    );

    if (caseRes.rows.length === 0) {
      throw new Error(`CA verification case ${params.caseId} not found.`);
    }

    const currentCase = caseRes.rows[0];

    if (currentCase.status !== 'PENDING_CHECKER') {
      throw new Error(
        `INVALID_STATE: Only cases in PENDING_CHECKER status can receive checker decision. Current status is '${currentCase.status}'.`
      );
    }

    if (!currentCase.maker_user_id) {
      throw new Error(
        'MAKER_RECOMMENDATION_REQUIRED: A Maker recommendation must be recorded before Checker decision can be made.'
      );
    }

    // Segregation of Duties: Checker cannot be the same user as Maker
    if (BigInt(currentCase.maker_user_id) === params.checkerUserId) {
      throw new Error(
        'MAKER_CHECKER_COLLISION: Checker cannot be the same user as the Maker who submitted the recommendation.'
      );
    }

    // Anti-Self-Review: Checker cannot review their own lender account
    if (BigInt(currentCase.auth_user_id) === params.checkerUserId) {
      throw new Error(
        'CHECKER_SELF_REVIEW_PROHIBITED: Operations Checker cannot decide on their own CA net-worth certification.'
      );
    }

    const isApproved = params.decision === 'APPROVED';
    const newStatus = isApproved ? 'VERIFIED' : 'REJECTED';

    // Verify expiry date hasn't lapsed in the meantime
    if (isApproved) {
      const expiry = new Date(currentCase.ca_cert_expiry_date);
      if (new Date() > expiry) {
        throw new Error(
          `EXPIRED_CA_CERTIFICATE: The certificate has expired on ${currentCase.ca_cert_expiry_date} and cannot be approved.`
        );
      }
    }

    const updateRes = await db.query(
      `UPDATE ca_certification_verification_cases
       SET status = $1,
           checker_user_id = $2,
           checker_decision = $3,
           checker_notes = $4,
           checker_evaluated_at = CURRENT_TIMESTAMP,
           decision_reason = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING *;`,
      [
        newStatus,
        params.checkerUserId.toString(),
        params.decision,
        params.notes.trim(),
        params.notes.trim(),
        params.caseId.toString(),
      ]
    );

    // Update lender_profiles
    if (isApproved) {
      await db.query(
        `UPDATE lender_profiles
         SET has_valid_ca_net_worth_cert = TRUE,
             ca_cert_verified_at = CURRENT_TIMESTAMP,
             ca_cert_verified_by = $1,
             ca_cert_verification_status = 'VERIFIED',
             ca_udin = $2,
             ca_membership_number = $3,
             ca_firm_registration_number = $4,
             ca_certified_net_worth_paise = $5,
             ca_cert_issue_date = $6,
             ca_cert_expiry_date = $7,
             ca_cert_document_id = $8,
             ca_cert_rejection_reason = NULL,
             ca_cert_revocation_reason = NULL,
             ca_cert_revoked_at = NULL
         WHERE participant_id = $9;`,
        [
          params.checkerUserId.toString(),
          currentCase.ca_udin,
          currentCase.ca_membership_number,
          currentCase.ca_firm_registration_number,
          currentCase.ca_certified_net_worth_paise,
          currentCase.ca_cert_issue_date,
          currentCase.ca_cert_expiry_date,
          currentCase.document_id,
          currentCase.lender_id.toString(),
        ]
      );
    } else {
      await db.query(
        `UPDATE lender_profiles
         SET has_valid_ca_net_worth_cert = FALSE,
             ca_cert_verification_status = 'REJECTED',
             ca_cert_rejection_reason = $1
         WHERE participant_id = $2;`,
        [params.notes.trim(), currentCase.lender_id.toString()]
      );
    }

    await db.query(
      `INSERT INTO audit_events (
         actor_id, actor_role, action_type, target_entity_type, target_entity_id,
         ip_address, user_agent, details
       ) VALUES ($1, 'OPERATIONS_CHECKER', 'CA_CERT_CHECKER_DECIDED', 'CA_VERIFICATION_CASE', $2, $3, $4, $5);`,
      [
        params.checkerUserId.toString(),
        params.caseId.toString(),
        params.ipAddress || '127.0.0.1',
        params.userAgent || 'Bankscart-Ops',
        JSON.stringify({
          decision: params.decision,
          status: newStatus,
          notes: params.notes,
          checkerUserId: params.checkerUserId.toString(),
        }),
      ]
    );

    return this.mapCaseRow(updateRes.rows[0]);
  }

  /**
   * Revoke an active CA Net-Worth Certificate.
   * Immediately resets has_valid_ca_net_worth_cert to FALSE and recalculates exposure.
   */
  public static async revokeCertificate(
    params: {
      caseId: bigint;
      actorUserId: bigint;
      reason: string;
      ipAddress?: string;
      userAgent?: string;
    },
    clientDb?: DatabaseClient
  ): Promise<CaVerificationCaseRecord> {
    const db = clientDb || (await PostgresConnectionManager.getClient());

    const caseRes = await db.query(
      `SELECT * FROM ca_certification_verification_cases WHERE id = $1 FOR UPDATE;`,
      [params.caseId.toString()]
    );

    if (caseRes.rows.length === 0) {
      throw new Error(`CA verification case ${params.caseId} not found.`);
    }

    const currentCase = caseRes.rows[0];

    const updateRes = await db.query(
      `UPDATE ca_certification_verification_cases
       SET status = 'REVOKED',
           decision_reason = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *;`,
      [params.reason.trim(), params.caseId.toString()]
    );

    await db.query(
      `UPDATE lender_profiles
       SET has_valid_ca_net_worth_cert = FALSE,
           ca_cert_verification_status = 'REVOKED',
           ca_cert_revocation_reason = $1,
           ca_cert_revoked_at = CURRENT_TIMESTAMP
       WHERE participant_id = $2;`,
      [params.reason.trim(), currentCase.lender_id.toString()]
    );

    await db.query(
      `INSERT INTO audit_events (
         actor_id, actor_role, action_type, target_entity_type, target_entity_id,
         ip_address, user_agent, details
       ) VALUES ($1, 'OPERATIONS', 'CA_CERT_REVOKED', 'CA_VERIFICATION_CASE', $2, $3, $4, $5);`,
      [
        params.actorUserId.toString(),
        params.caseId.toString(),
        params.ipAddress || '127.0.0.1',
        params.userAgent || 'Bankscart-Ops',
        JSON.stringify({
          reason: params.reason,
          lenderId: currentCase.lender_id.toString(),
        }),
      ]
    );

    return this.mapCaseRow(updateRes.rows[0]);
  }

  public static async getCaseById(caseId: bigint): Promise<CaVerificationCaseRecord | null> {
    const db = await PostgresConnectionManager.getClient();
    const res = await db.query(
      `SELECT * FROM ca_certification_verification_cases WHERE id = $1;`,
      [caseId.toString()]
    );
    return res.rows.length > 0 ? this.mapCaseRow(res.rows[0]) : null;
  }

  public static async getLatestCaseForLender(
    lenderId: bigint
  ): Promise<CaVerificationCaseRecord | null> {
    const db = await PostgresConnectionManager.getClient();
    const res = await db.query(
      `SELECT * FROM ca_certification_verification_cases 
       WHERE lender_id = $1 
       ORDER BY created_at DESC LIMIT 1;`,
      [lenderId.toString()]
    );
    return res.rows.length > 0 ? this.mapCaseRow(res.rows[0]) : null;
  }

  private static mapCaseRow(r: any): CaVerificationCaseRecord {
    return {
      id: BigInt(r.id),
      caseUuid: r.case_uuid,
      lenderId: BigInt(r.lender_id),
      authUserId: BigInt(r.auth_user_id),
      caMembershipNumber: r.ca_membership_number,
      caFirmRegistrationNumber: r.ca_firm_registration_number || null,
      caUdin: r.ca_udin,
      caCertifiedNetWorthPaise: BigInt(r.ca_certified_net_worth_paise),
      caCertIssueDate: r.ca_cert_issue_date,
      caCertExpiryDate: r.ca_cert_expiry_date,
      documentId: r.document_id || null,
      status: r.status,
      makerUserId: r.maker_user_id ? BigInt(r.maker_user_id) : null,
      makerRecommendation: r.maker_recommendation || null,
      makerNotes: r.maker_notes || null,
      makerEvaluatedAt: r.maker_evaluated_at ? new Date(r.maker_evaluated_at).toISOString() : null,
      checkerUserId: r.checker_user_id ? BigInt(r.checker_user_id) : null,
      checkerDecision: r.checker_decision || null,
      checkerNotes: r.checker_notes || null,
      checkerEvaluatedAt: r.checker_evaluated_at
        ? new Date(r.checker_evaluated_at).toISOString()
        : null,
      decisionReason: r.decision_reason || null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  }
}
