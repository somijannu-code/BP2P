// =============================================================================
// RBI Certificate of Registration (CoR) & Regulatory Governance Engine
// Fulfills: Hardened multi-key dual-control regulatory authority under RBI Act §45-IA
//           and Paragraph 12 of RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)
// Anti-Bypass Rules:
//   1. Environment variables alone CANNOT grant live regulated production operation.
//   2. Authoritative CoR status requires an independently verified database record.
//   3. Strict maker-checker dual-control (maker_user_id != checker_user_id).
//   4. Immutable audit history for all regulatory license state transitions.
//   5. Fail-closed: Missing, unverified, expired, or non-active CoR strictly blocks live execution.
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type RbiVerificationStatus =
  | 'PENDING_VERIFICATION'
  | 'INDEPENDENTLY_VERIFIED'
  | 'REVOKED'
  | 'SUSPENDED'
  | 'EXPIRED';

export type RbiApprovalStatus =
  | 'PENDING_DUAL_CONTROL'
  | 'MAKER_SUBMITTED'
  | 'CHECKER_APPROVED'
  | 'REJECTED';

export interface RbiRegistrationRecord {
  id: string;
  legalEntityName: string;
  cin: string;
  corNumber: string;
  registrationCategory: string;
  issuingRegionalOffice: string;
  issueDate: string;
  effectiveDate: string;
  expiryDate?: string | null;
  verificationStatus: RbiVerificationStatus;
  makerUserId: number;
  checkerUserId?: number | null;
  approvalStatus: RbiApprovalStatus;
  boardResolutionReference?: string | null;
  boardResolutionDate?: string | null;
  rbiCommencementLetterRef?: string | null;
  rbiCommencementLetterDate?: string | null;
  independentVerificationEvidence: Record<string, any>;
  isActiveOperatingLicense: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RbiGovernanceEvaluation {
  isApprovedForProduction: boolean;
  status: 'GRANTED' | 'APPLICATION_PENDING' | 'PRE_REGISTRATION_SANDBOX' | 'UNKNOWN';
  verificationStatus: RbiVerificationStatus;
  approvalStatus: RbiApprovalStatus;
  corNumber?: string;
  cin?: string;
  legalEntityName?: string;
  rejectionReason?: string;
  isDualControlVerified: boolean;
  hasIndependentEvidence: boolean;
  evaluatedAt: string;
}

export class RbiRegistrationGovernance {
  // In-memory cache for high-throughput execution gates (short TTL)
  private static cachedEvaluation: { eval: RbiGovernanceEvaluation; cachedAt: number } | null = null;
  private static readonly CACHE_TTL_MS = 5000; // 5 seconds

  /**
   * Clears the in-memory cache to force an authoritative database re-evaluation
   */
  public static clearCache(): void {
    this.cachedEvaluation = null;
  }

  /**
   * Evaluates the authoritative RBI Certificate of Registration state from the database.
   * Fails closed if database is unavailable, record is missing, unverified, unapproved, or expired.
   */
  public static async evaluateRegistration(dbClient?: any): Promise<RbiGovernanceEvaluation> {
    const now = Date.now();
    if (!dbClient && this.cachedEvaluation && now - this.cachedEvaluation.cachedAt < this.CACHE_TTL_MS) {
      return this.cachedEvaluation.eval;
    }

    try {
      const db = dbClient || (await PostgresConnectionManager.getClient());
      const res = await db.query(
        `SELECT * FROM rbi_registration_records
         ORDER BY is_active_operating_license DESC, updated_at DESC
         LIMIT 1;`
      );

      if (res.rows.length === 0) {
        const fallback: RbiGovernanceEvaluation = {
          isApprovedForProduction: false,
          status: 'PRE_REGISTRATION_SANDBOX',
          verificationStatus: 'PENDING_VERIFICATION',
          approvalStatus: 'PENDING_DUAL_CONTROL',
          rejectionReason: 'NO_RBI_REGISTRATION_RECORD_FOUND',
          isDualControlVerified: false,
          hasIndependentEvidence: false,
          evaluatedAt: new Date().toISOString(),
        };
        this.cachedEvaluation = { eval: fallback, cachedAt: now };
        return fallback;
      }

      const row = res.rows[0];
      const evaluation = this.validateRecordIntegrity(row);
      this.cachedEvaluation = { eval: evaluation, cachedAt: now };
      return evaluation;
    } catch (err: any) {
      // Fail closed on database error
      return {
        isApprovedForProduction: false,
        status: 'PRE_REGISTRATION_SANDBOX',
        verificationStatus: 'PENDING_VERIFICATION',
        approvalStatus: 'PENDING_DUAL_CONTROL',
        rejectionReason: `DATABASE_EVALUATION_ERROR: ${err.message}`,
        isDualControlVerified: false,
        hasIndependentEvidence: false,
        evaluatedAt: new Date().toISOString(),
      };
    }
  }

  /**
   * Performs exhaustive multi-key structural and governance validation on a registration row
   */
  public static validateRecordIntegrity(row: any): RbiGovernanceEvaluation {
    const evaluatedAt = new Date().toISOString();
    const currentDate = new Date();

    // 1. Operating license must be explicitly flagged active
    if (!row.is_active_operating_license) {
      return {
        isApprovedForProduction: false,
        status: 'PRE_REGISTRATION_SANDBOX',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: 'OPERATING_LICENSE_NOT_ACTIVE',
        isDualControlVerified: false,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    // 2. Must be independently verified (not merely declared or self-certified)
    if (row.verification_status !== 'INDEPENDENTLY_VERIFIED') {
      return {
        isApprovedForProduction: false,
        status: 'PRE_REGISTRATION_SANDBOX',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: `VERIFICATION_STATUS_NOT_INDEPENDENTLY_VERIFIED: ${row.verification_status}`,
        isDualControlVerified: false,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    // 3. Must be checker approved
    if (row.approval_status !== 'CHECKER_APPROVED') {
      return {
        isApprovedForProduction: false,
        status: 'APPLICATION_PENDING',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: `APPROVAL_STATUS_NOT_CHECKER_APPROVED: ${row.approval_status}`,
        isDualControlVerified: false,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    // 4. Dual control: maker and checker must be distinct non-null users
    if (!row.maker_user_id || !row.checker_user_id || row.maker_user_id === row.checker_user_id) {
      return {
        isApprovedForProduction: false,
        status: 'APPLICATION_PENDING',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: 'DUAL_CONTROL_BREACH: Maker and checker user IDs must be distinct and non-null',
        isDualControlVerified: false,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    // 5. Date boundaries: effective date must have passed, expiry date (if set) must not have passed
    const effective = new Date(row.effective_date);
    if (currentDate < effective) {
      return {
        isApprovedForProduction: false,
        status: 'PRE_REGISTRATION_SANDBOX',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: `LICENSE_NOT_YET_EFFECTIVE: Effective date is ${row.effective_date}`,
        isDualControlVerified: true,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    if (row.expiry_date) {
      const expiry = new Date(row.expiry_date);
      if (currentDate > expiry) {
        return {
          isApprovedForProduction: false,
          status: 'PRE_REGISTRATION_SANDBOX',
          verificationStatus: 'EXPIRED',
          approvalStatus: row.approval_status,
          corNumber: row.cor_number,
          cin: row.cin,
          legalEntityName: row.legal_entity_name,
          rejectionReason: `LICENSE_EXPIRED: Expired on ${row.expiry_date}`,
          isDualControlVerified: true,
          hasIndependentEvidence: false,
          evaluatedAt,
        };
      }
    }

    // 6. Must have documented Board Resolution and RBI Commencement Letter
    if (
      !row.board_resolution_reference ||
      !row.board_resolution_date ||
      !row.rbi_commencement_letter_ref ||
      !row.rbi_commencement_letter_date
    ) {
      return {
        isApprovedForProduction: false,
        status: 'APPLICATION_PENDING',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: 'MISSING_STATUTORY_DOCUMENTATION: Board resolution or RBI commencement letter missing',
        isDualControlVerified: true,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    // 7. Independent verification evidence check
    const evidence = typeof row.independent_verification_evidence === 'string'
      ? JSON.parse(row.independent_verification_evidence)
      : (row.independent_verification_evidence || {});

    if (!evidence.audit_verified || evidence.audit_verified !== true) {
      return {
        isApprovedForProduction: false,
        status: 'APPLICATION_PENDING',
        verificationStatus: row.verification_status,
        approvalStatus: row.approval_status,
        corNumber: row.cor_number,
        cin: row.cin,
        legalEntityName: row.legal_entity_name,
        rejectionReason: 'INDEPENDENT_EVIDENCE_UNVERIFIED: Evidence must indicate audit_verified === true',
        isDualControlVerified: true,
        hasIndependentEvidence: false,
        evaluatedAt,
      };
    }

    // All conditions satisfied
    return {
      isApprovedForProduction: true,
      status: 'GRANTED',
      verificationStatus: 'INDEPENDENTLY_VERIFIED',
      approvalStatus: 'CHECKER_APPROVED',
      corNumber: row.cor_number,
      cin: row.cin,
      legalEntityName: row.legal_entity_name,
      isDualControlVerified: true,
      hasIndependentEvidence: true,
      evaluatedAt,
    };
  }

  /**
   * Synchronous check for hot code paths.
   * Anti-bypass invariant: Does NOT trust environment variables alone.
   * If cached database evaluation indicates unapproved, returns false.
   */
  public static isGrantedSync(): boolean {
    if (!this.cachedEvaluation) {
      // In absence of verified cache, fail closed
      return false;
    }
    return this.cachedEvaluation.eval.isApprovedForProduction;
  }
}
