// =============================================================================
// Bankscart Borrower Loan Request & Application Lifecycle Service
// Phase 20: Comprehensive Borrower Loan Request Workflow, Eligibility Gates,
//           Operations Review Queue, Maker-Checker Dual Control & Audit Trail
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 30: Borrower Self-Certification
//                      Model A: Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import { getDb, DatabaseClient } from '../../db/client';
import { UnderwritingRuleEngine } from '../underwriting/rule-engine';
import { Money } from '../financial/money';
import {
  BorrowerLoanRequest,
  LoanRequestStatus,
  MakerRecommendation,
  CheckerDecision,
  EligibilityGateResult,
  LoanRequestLifecycleEvent,
  CreateLoanRequestParams,
  UpdateLoanRequestParams,
  SubmitLoanRequestParams,
  RespondInformationParams,
  ResubmitLoanRequestParams,
  MakerReviewParams,
  CheckerDecisionParams,
} from './types';

export class BorrowerLoanRequestService {
  /**
   * Statutory Aggregate Cap for P2P Borrower across all platforms: Max ₹10,00,000 (100,000,000 paise)
   * (RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27)
   */
  public static readonly STATUTORY_MAX_BORROWER_CAP_PAISE =
    UnderwritingRuleEngine.STATUTORY_AGGREGATE_BORROWER_CAP_PAISE; // 100000000n

  /**
   * Maximum Permissible P2P Tenure: 36 Months
   * (RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 29)
   */
  public static readonly MAX_PERMISSIBLE_TENURE_MONTHS = 36;

  /**
   * Generates a unique business reference number: BLR-YYYYMMDD-XXXXXX
   */
  public static generateReferenceNumber(): string {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(100000 + Math.random() * 900000);
    return `BLR-${today}-${rand}`;
  }

  // ---------------------------------------------------------------------------
  // 1. ELIGIBILITY GATES EVALUATION
  // ---------------------------------------------------------------------------
  public static async evaluateBorrowerEligibility(
    authUserId: number,
    dbClient?: DatabaseClient
  ): Promise<EligibilityGateResult> {
    const db = dbClient || (await getDb());
    const gates: EligibilityGateResult['gates'] = [];
    const blockingReasons: string[] = [];

    // 1. Authenticated User & Role Check
    const userRes = await db.query(
      `SELECT id, role, email_verified FROM auth_users WHERE id = $1;`,
      [authUserId]
    );
    const user = userRes.rows[0];
    const userExists = !!user;
    const isRoleEligible = userExists && (user.role === 'BORROWER' || user.role === 'ADMIN');
    gates.push({
      id: 'GATE-AUTH-001',
      name: 'Account & Role Authorization',
      passed: isRoleEligible,
      message: isRoleEligible
        ? 'Account identity and borrower role authorized.'
        : 'Must have an active account with BORROWER role.',
      actionableStep: !isRoleEligible ? 'Register or select BORROWER role in account setup.' : undefined,
    });
    if (!isRoleEligible) blockingReasons.push('Borrower role authorization required.');

    // 2. KYC & Bank Account Verification Status
    const casesRes = await db.query(
      `SELECT verification_type, status FROM verification_cases WHERE auth_user_id = $1;`,
      [authUserId]
    );
    const panVerified = casesRes.rows.some(
      (r: any) => (r.verification_type === 'PAN' || r.verification_type === 'CKYC' || r.verification_type === 'AADHAAR_OFFLINE') && r.status === 'VERIFIED'
    );
    const bankVerified = casesRes.rows.some(
      (r: any) => r.verification_type === 'BANK_ACCOUNT' && r.status === 'VERIFIED'
    );

    // Also check onboarding_progress if present
    const onbRes = await db.query(
      `SELECT state FROM onboarding_progress WHERE auth_user_id = $1;`,
      [authUserId]
    );
    const onbState = onbRes.rows[0]?.state;
    const kycVerified = panVerified || onbState === 'KYC_VERIFIED' || onbState === 'BANK_VERIFIED' || onbState === 'UNDERWRITING_PENDING' || onbState === 'APPROVED';
    const effectiveBankVerified = bankVerified || onbState === 'BANK_VERIFIED' || onbState === 'UNDERWRITING_PENDING' || onbState === 'APPROVED';

    gates.push({
      id: 'GATE-KYC-001',
      name: 'Identity & KYC Verification',
      passed: kycVerified,
      message: kycVerified
        ? 'Identity documents and KYC checks verified.'
        : 'KYC identity verification must be complete.',
      actionableStep: !kycVerified ? 'Complete KYC verification in onboarding portal.' : undefined,
    });
    if (!kycVerified) blockingReasons.push('KYC identity verification incomplete.');

    gates.push({
      id: 'GATE-BNK-001',
      name: 'Bank Account Ownership Verification',
      passed: effectiveBankVerified,
      message: effectiveBankVerified
        ? 'Bank account verified via penny-drop validation.'
        : 'Bank account ownership verification must be completed for disbursement servicing.',
      actionableStep: !effectiveBankVerified ? 'Verify bank account via penny-drop verification.' : undefined,
    });
    if (!effectiveBankVerified) blockingReasons.push('Bank account ownership unverified.');

    // 3. Borrower Financial Profile
    const profRes = await db.query(
      `SELECT * FROM borrower_financial_profiles WHERE auth_user_id = $1;`,
      [authUserId]
    );
    const profile = profRes.rows[0];
    const profileExists = !!profile;
    const incomePositive = profileExists && BigInt(profile.net_monthly_income_paise || 0) > 0n;
    const p2pCertified =
      profileExists && profile.p2p_borrowing_declaration_status === 'CERTIFIED_BY_BORROWER';

    gates.push({
      id: 'GATE-FIN-001',
      name: 'Borrower Financial Profile Completion',
      passed: profileExists && incomePositive,
      message: profileExists && incomePositive
        ? 'Financial profile, income sources, and living expenses completed.'
        : 'Complete financial profile with verified net income.',
      actionableStep: !(profileExists && incomePositive)
        ? 'Fill and save financial profile in Borrower portal.'
        : undefined,
    });
    if (!(profileExists && incomePositive)) blockingReasons.push('Financial profile incomplete or net income zero.');

    gates.push({
      id: 'GATE-REG-001',
      name: 'Cross-Platform P2P Exposure Declaration',
      passed: p2pCertified,
      message: p2pCertified
        ? 'Statutory declaration of cross-platform P2P borrowings certified.'
        : 'Mandatory statutory self-certification under RBI NBFC-P2P Directions, 2025 Paragraph 30 required.',
      actionableStep: !p2pCertified
        ? 'Complete statutory declaration checkbox in financial profile.'
        : undefined,
    });
    if (!p2pCertified) blockingReasons.push('Statutory cross-platform borrowing certification missing.');

    // 4. Underwriting Assessment Eligibility
    const uwRes = await db.query(
      `SELECT a.*, ua.decision_outcome, ua.status as app_status
       FROM underwriting_assessments a
       JOIN underwriting_applications ua ON ua.id = a.application_id
       WHERE a.auth_user_id = $1 AND a.is_latest = true
       ORDER BY a.created_at DESC LIMIT 1;`,
      [authUserId]
    );
    const latestAssessment = uwRes.rows[0];
    const isAssessed = !!latestAssessment;
    const hasKnockout = isAssessed && Array.isArray(latestAssessment.rule_results)
      ? latestAssessment.rule_results.some((r: any) => r.is_knockout && r.triggered)
      : false;
    const isUnderwritingEligible =
      isAssessed &&
      !hasKnockout &&
      latestAssessment.recommendation !== 'DECLINE_RECOMMENDATION' &&
      latestAssessment.recommendation !== 'INELIGIBLE' &&
      latestAssessment.recommendation !== 'ASSESSMENT_INCOMPLETE' &&
      latestAssessment.risk_classification !== 'HIGH_RISK';

    gates.push({
      id: 'GATE-UW-001',
      name: 'Underwriting Credit Assessment Eligibility',
      passed: isUnderwritingEligible,
      message: isUnderwritingEligible
        ? `Assessment completed with recommendation '${latestAssessment.recommendation}'. Score: ${latestAssessment.internal_score}`
        : isAssessed
        ? `Underwriting assessment result '${latestAssessment.recommendation}' requires manual review or is ineligible.`
        : 'Borrower underwriting evaluation required prior to loan request submission.',
      actionableStep: !isAssessed
        ? 'Run credit assessment on financial profile.'
        : !isUnderwritingEligible
        ? 'Review adverse factors in assessment view or contact support.'
        : undefined,
    });
    if (!isAssessed) {
      blockingReasons.push('Underwriting assessment not yet performed.');
    } else if (!isUnderwritingEligible) {
      blockingReasons.push(`Underwriting recommendation is '${latestAssessment.recommendation}'.`);
    }

    const isEligible = blockingReasons.length === 0;
    const canCreateDraft = userExists && isRoleEligible;
    const canSubmit = isEligible;

    return {
      isEligible,
      canCreateDraft,
      canSubmit,
      gates,
      verificationStatus: {
        kycVerified,
        bankVerified: effectiveBankVerified,
        panVerified,
      },
      financialProfile: profileExists
        ? {
            isComplete: incomePositive,
            netIncomePaise: BigInt(profile.net_monthly_income_paise || 0),
            monthlyExpensesPaise: BigInt(profile.monthly_household_expenses_paise || 0),
            p2pCertified,
          }
        : undefined,
      underwriting: isAssessed
        ? {
            assessed: true,
            assessmentId: latestAssessment.id,
            recommendation: latestAssessment.recommendation,
            riskClassification: latestAssessment.risk_classification,
            score: latestAssessment.internal_score,
            scoreLabel: latestAssessment.score_label,
          }
        : undefined,
      blockingReasons,
    };
  }

  // ---------------------------------------------------------------------------
  // 2. CREATE DRAFT LOAN REQUEST
  // ---------------------------------------------------------------------------
  public static async createDraft(
    params: CreateLoanRequestParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());

    // 1. Statutory Bounds Validation
    if (params.requestedAmountPaise <= 0n) {
      throw new Error('Requested loan amount must be greater than zero.');
    }
    if (params.requestedAmountPaise > this.STATUTORY_MAX_BORROWER_CAP_PAISE) {
      throw new Error(
        `Statutory Limit Breach: Requested loan amount of ${Money.toRupeesString(params.requestedAmountPaise)} exceeds statutory aggregate borrower cap of ₹10,00,000 under RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 27.`
      );
    }
    if (params.requestedTenureMonths < 1 || params.requestedTenureMonths > this.MAX_PERMISSIBLE_TENURE_MONTHS) {
      throw new Error(
        `Statutory Limit Breach: Requested loan tenure of ${params.requestedTenureMonths} months must be between 1 and 36 months under RBI Master Direction – NBFC-P2P Directions, 2025 Paragraph 29.`
      );
    }
    if (!params.loanPurpose || params.loanPurpose.trim().length === 0) {
      throw new Error('Loan purpose is required.');
    }

    // 2. Fetch Latest Lineage Links
    const profRes = await db.query(
      `SELECT id FROM borrower_financial_profiles WHERE auth_user_id = $1;`,
      [params.authUserId]
    );
    const financialProfileId = profRes.rows[0]?.id || null;

    const uwRes = await db.query(
      `SELECT a.id as assessment_id, a.application_id
       FROM underwriting_assessments a
       WHERE a.auth_user_id = $1 AND a.is_latest = true
       ORDER BY a.created_at DESC LIMIT 1;`,
      [params.authUserId]
    );
    const underwritingAssessmentId = uwRes.rows[0]?.assessment_id || null;
    const underwritingApplicationId = uwRes.rows[0]?.application_id || null;

    const verRes = await db.query(
      `SELECT id FROM verification_cases WHERE auth_user_id = $1 ORDER BY updated_at DESC LIMIT 1;`,
      [params.authUserId]
    );
    const verificationCaseId = verRes.rows[0]?.id || null;

    const borrowerProfRes = await db.query(
      `SELECT participant_id FROM borrower_profiles WHERE participant_id = $1;`,
      [params.authUserId]
    );
    const borrowerId = borrowerProfRes.rows[0]?.participant_id || null;

    const referenceNumber = this.generateReferenceNumber();

    const insertRes = await db.query(
      `INSERT INTO borrower_loan_requests (
        reference_number,
        auth_user_id,
        borrower_id,
        requested_amount_paise,
        requested_tenure_months,
        loan_purpose,
        loan_description,
        supporting_documents,
        financial_profile_id,
        underwriting_application_id,
        underwriting_assessment_id,
        verification_case_id,
        status,
        version
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'DRAFT', 1)
      RETURNING *;`,
      [
        referenceNumber,
        params.authUserId,
        borrowerId,
        params.requestedAmountPaise.toString(),
        params.requestedTenureMonths,
        params.loanPurpose.trim(),
        params.loanDescription?.trim() || null,
        JSON.stringify(params.supportingDocuments || []),
        financialProfileId,
        underwritingApplicationId,
        underwritingAssessmentId,
        verificationCaseId,
      ]
    );

    const record = this.mapRow(insertRes.rows[0]);

    // Record lifecycle event
    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'CREATED',
        actorUserId: params.authUserId,
        actorRole: 'BORROWER',
        fromStatus: null,
        toStatus: 'DRAFT',
        notes: 'Borrower initialized draft loan request.',
        isInternalNotes: false,
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 3. GET & LIST LOAN REQUESTS
  // ---------------------------------------------------------------------------
  public static async getLoanRequestById(
    loanRequestId: string,
    requestingAuthUserId: number,
    isOperations: boolean = false,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest | null> {
    const db = dbClient || (await getDb());
    const res = await db.query(
      `SELECT * FROM borrower_loan_requests WHERE id = $1;`,
      [loanRequestId]
    );
    if (res.rows.length === 0) return null;

    const row = res.rows[0];
    // IDOR / Tenant Ownership Protection
    if (!isOperations && Number(row.auth_user_id) !== requestingAuthUserId) {
      throw new Error('FORBIDDEN_IDOR: You do not have permission to access this loan request.');
    }

    const mapped = this.mapRow(row);
    // Redact internal notes for borrowers
    if (!isOperations) {
      mapped.makerNotes = null;
      mapped.checkerNotes = null;
    }
    return mapped;
  }

  public static async listLoanRequests(
    params: {
      authUserId?: number;
      status?: LoanRequestStatus;
      limit?: number;
      offset?: number;
    },
    requestingAuthUserId: number,
    isOperations: boolean = false,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest[]> {
    const db = dbClient || (await getDb());
    const conditions: string[] = ['is_active = true'];
    const values: any[] = [];

    // Borrowers strictly constrained to their own requests
    if (!isOperations) {
      values.push(requestingAuthUserId);
      conditions.push(`auth_user_id = $${values.length}`);
    } else if (params.authUserId) {
      values.push(params.authUserId);
      conditions.push(`auth_user_id = $${values.length}`);
    }

    if (params.status) {
      values.push(params.status);
      conditions.push(`status = $${values.length}`);
    }

    const limit = params.limit || 50;
    const offset = params.offset || 0;
    values.push(limit);
    const limitIdx = values.length;
    values.push(offset);
    const offsetIdx = values.length;

    const sql = `
      SELECT * FROM borrower_loan_requests
      WHERE ${conditions.join(' AND ')}
      ORDER BY created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx};
    `;

    const res = await db.query(sql, values);
    return res.rows.map((r) => {
      const mapped = this.mapRow(r);
      if (!isOperations) {
        mapped.makerNotes = null;
        mapped.checkerNotes = null;
      }
      return mapped;
    });
  }

  // ---------------------------------------------------------------------------
  // 4. UPDATE DRAFT
  // ---------------------------------------------------------------------------
  public static async updateDraft(
    params: UpdateLoanRequestParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(params.loanRequestId, params.authUserId, false, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'RETURNED_TO_BORROWER') {
      throw new Error(`Cannot modify loan request in '${existing.status}' status. Only DRAFT or RETURNED requests can be edited.`);
    }

    const newAmount = params.requestedAmountPaise ?? existing.requestedAmountPaise;
    const newTenure = params.requestedTenureMonths ?? existing.requestedTenureMonths;
    const newPurpose = params.loanPurpose ?? existing.loanPurpose;
    const newDesc = params.loanDescription !== undefined ? params.loanDescription : existing.loanDescription;
    const newDocs = params.supportingDocuments ?? existing.supportingDocuments;

    if (newAmount <= 0n || newAmount > this.STATUTORY_MAX_BORROWER_CAP_PAISE) {
      throw new Error(
        `Requested amount of ${Money.toRupeesString(newAmount)} violates statutory cap of ₹10,00,000 under Paragraph 27.`
      );
    }
    if (newTenure < 1 || newTenure > this.MAX_PERMISSIBLE_TENURE_MONTHS) {
      throw new Error(`Requested tenure of ${newTenure} months violates statutory cap of 36 months under Paragraph 29.`);
    }

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET requested_amount_paise = $1,
           requested_tenure_months = $2,
           loan_purpose = $3,
           loan_description = $4,
           supporting_documents = $5,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING *;`,
      [
        newAmount.toString(),
        newTenure,
        newPurpose.trim(),
        newDesc?.trim() || null,
        JSON.stringify(newDocs),
        params.loanRequestId,
      ]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'UPDATED',
        actorUserId: params.authUserId,
        actorRole: 'BORROWER',
        fromStatus: existing.status,
        toStatus: record.status,
        notes: 'Borrower updated loan request terms.',
        isInternalNotes: false,
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 5. SUBMIT LOAN REQUEST
  // ---------------------------------------------------------------------------
  public static async submitRequest(
    params: SubmitLoanRequestParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(params.loanRequestId, params.authUserId, false, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    if (existing.status !== 'DRAFT' && existing.status !== 'READY_FOR_SUBMISSION') {
      throw new Error(`Application already in '${existing.status}' status. Cannot re-submit.`);
    }

    if (!params.consentAccepted) {
      throw new Error('Mandatory applicant statutory consent declaration must be affirmatively accepted.');
    }

    // Server-Side Eligibility Gate Re-Evaluation
    const eligibility = await this.evaluateBorrowerEligibility(params.authUserId, db);
    if (!eligibility.canSubmit) {
      throw new Error(
        `Eligibility Gate Failure: Application cannot be submitted. Reasons: ${eligibility.blockingReasons.join('; ')}`
      );
    }

    const consentVersion = params.consentVersion || 'BANKSCART-LOAN-DISCLOSURE-V1';
    const consentText =
      params.consentText ||
      `I solemnly certify that all details submitted are accurate and that my total borrowings across all P2P platforms do not exceed ₹10,00,000 as prescribed under RBI NBFC-P2P Directions, 2025 Paragraph 27 & 30.`;

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET status = 'SUBMITTED',
           submitted_at = CURRENT_TIMESTAMP,
           borrower_consent_accepted = true,
           borrower_consent_timestamp = CURRENT_TIMESTAMP,
           borrower_consent_version = $1,
           borrower_consent_text = $2,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *;`,
      [consentVersion, consentText, params.loanRequestId]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'SUBMITTED',
        actorUserId: params.authUserId,
        actorRole: 'BORROWER',
        fromStatus: existing.status,
        toStatus: 'SUBMITTED',
        notes: 'Borrower affirmatively accepted statutory terms and submitted loan request.',
        isInternalNotes: false,
        metadata: {
          consentVersion,
          submittedAmountPaise: record.requestedAmountPaise.toString(),
          submittedTenureMonths: record.requestedTenureMonths,
        },
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 6. WITHDRAW REQUEST
  // ---------------------------------------------------------------------------
  public static async withdrawRequest(
    loanRequestId: string,
    authUserId: number,
    reason?: string,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(loanRequestId, authUserId, false, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    const nonWithdrawable: LoanRequestStatus[] = [
      'APPROVED_FOR_NEXT_STAGE',
      'REJECTED',
      'WITHDRAWN',
    ];
    if (nonWithdrawable.includes(existing.status)) {
      throw new Error(`Cannot withdraw loan request in '${existing.status}' terminal state.`);
    }

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET status = 'WITHDRAWN',
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *;`,
      [loanRequestId]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'WITHDRAWN',
        actorUserId: authUserId,
        actorRole: 'BORROWER',
        fromStatus: existing.status,
        toStatus: 'WITHDRAWN',
        notes: reason || 'Borrower voluntarily withdrew loan request.',
        isInternalNotes: false,
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 7. RESPOND TO INFORMATION REQUEST
  // ---------------------------------------------------------------------------
  public static async respondToInformationRequest(
    params: RespondInformationParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(params.loanRequestId, params.authUserId, false, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    if (existing.status !== 'ADDITIONAL_INFORMATION_REQUIRED') {
      throw new Error(
        `Cannot respond: application is in '${existing.status}' status (must be ADDITIONAL_INFORMATION_REQUIRED).`
      );
    }

    if (!params.responseNotes || params.responseNotes.trim().length < 5) {
      throw new Error('A comprehensive response note (minimum 5 characters) is required.');
    }

    const mergedDocs = [
      ...existing.supportingDocuments,
      ...(params.supplementaryDocuments || []),
    ];

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET status = 'RESUBMITTED',
           information_provided_response = $1,
           supporting_documents = $2,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *;`,
      [params.responseNotes.trim(), JSON.stringify(mergedDocs), params.loanRequestId]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'INFORMATION_SUBMITTED',
        actorUserId: params.authUserId,
        actorRole: 'BORROWER',
        fromStatus: 'ADDITIONAL_INFORMATION_REQUIRED',
        toStatus: 'RESUBMITTED',
        notes: params.responseNotes.trim(),
        isInternalNotes: false,
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 8. RESUBMIT RETURNED REQUEST
  // ---------------------------------------------------------------------------
  public static async resubmitReturnedRequest(
    params: ResubmitLoanRequestParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(params.loanRequestId, params.authUserId, false, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    if (existing.status !== 'RETURNED_TO_BORROWER') {
      throw new Error(
        `Cannot resubmit: application is in '${existing.status}' status (must be RETURNED_TO_BORROWER).`
      );
    }

    const newAmount = params.requestedAmountPaise ?? existing.requestedAmountPaise;
    const newTenure = params.requestedTenureMonths ?? existing.requestedTenureMonths;
    const newPurpose = params.loanPurpose ?? existing.loanPurpose;

    if (newAmount <= 0n || newAmount > this.STATUTORY_MAX_BORROWER_CAP_PAISE) {
      throw new Error(`Requested amount of ${Money.toRupeesString(newAmount)} violates statutory cap of ₹10,00,000 under Paragraph 27.`);
    }
    if (newTenure < 1 || newTenure > this.MAX_PERMISSIBLE_TENURE_MONTHS) {
      throw new Error(`Requested tenure of ${newTenure} months violates statutory cap of 36 months under Paragraph 29.`);
    }

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET status = 'RESUBMITTED',
           requested_amount_paise = $1,
           requested_tenure_months = $2,
           loan_purpose = $3,
           information_provided_response = $4,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $5
       RETURNING *;`,
      [
        newAmount.toString(),
        newTenure,
        newPurpose.trim(),
        params.correctionExplanation.trim(),
        params.loanRequestId,
      ]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'RESUBMITTED',
        actorUserId: params.authUserId,
        actorRole: 'BORROWER',
        fromStatus: 'RETURNED_TO_BORROWER',
        toStatus: 'RESUBMITTED',
        notes: params.correctionExplanation.trim(),
        isInternalNotes: false,
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 9. OPERATIONS REVIEW: START REVIEW
  // ---------------------------------------------------------------------------
  public static async startOperationsReview(
    loanRequestId: string,
    reviewerUserId: number,
    reviewerRole: string,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(loanRequestId, reviewerUserId, true, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    // Anti-Self-Review
    if (existing.authUserId === reviewerUserId) {
      throw new Error('ANTI_SELF_REVIEW_VIOLATION: Operations reviewer cannot review their own loan request.');
    }

    const reviewableStatuses: LoanRequestStatus[] = ['SUBMITTED', 'RESUBMITTED'];
    if (!reviewableStatuses.includes(existing.status)) {
      throw new Error(`Cannot start review on application in '${existing.status}' status (must be SUBMITTED or RESUBMITTED).`);
    }

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET status = 'UNDER_OPERATIONS_REVIEW',
           assigned_reviewer_id = $1,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *;`,
      [reviewerUserId, loanRequestId]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: 'REVIEW_STARTED',
        actorUserId: reviewerUserId,
        actorRole: reviewerRole,
        fromStatus: existing.status,
        toStatus: 'UNDER_OPERATIONS_REVIEW',
        notes: `Operations reviewer #${reviewerUserId} assigned and started review.`,
        isInternalNotes: true,
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 10. OPERATIONS REVIEW: MAKER RECOMMENDATION
  // ---------------------------------------------------------------------------
  public static async submitMakerRecommendation(
    params: MakerReviewParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(params.loanRequestId, params.makerUserId, true, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    // Anti-Self-Review
    if (existing.authUserId === params.makerUserId) {
      throw new Error('ANTI_SELF_REVIEW_VIOLATION: Maker cannot submit recommendation on own application.');
    }

    if (existing.status !== 'UNDER_OPERATIONS_REVIEW' && existing.status !== 'SUBMITTED' && existing.status !== 'RESUBMITTED') {
      throw new Error(`Cannot submit Maker recommendation on application in '${existing.status}' status.`);
    }

    if (!params.notes || params.notes.trim().length < 5) {
      throw new Error('Comprehensive Maker reviewer notes (minimum 5 characters) are required.');
    }

    let nextStatus: LoanRequestStatus = 'UNDER_OPERATIONS_REVIEW';
    if (params.recommendation === 'REQUEST_MORE_INFORMATION') {
      nextStatus = 'ADDITIONAL_INFORMATION_REQUIRED';
    } else if (params.recommendation === 'RETURN_TO_BORROWER') {
      nextStatus = 'RETURNED_TO_BORROWER';
    }

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET maker_user_id = $1,
           maker_recommendation = $2,
           maker_notes = $3,
           maker_submitted_at = CURRENT_TIMESTAMP,
           status = $4,
           return_reason = $5,
           information_requested_items = $6,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $7
       RETURNING *;`,
      [
        params.makerUserId,
        params.recommendation,
        params.notes.trim(),
        nextStatus,
        params.returnReason || null,
        JSON.stringify(params.requestedItems || []),
        params.loanRequestId,
      ]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: `MAKER_${params.recommendation}`,
        actorUserId: params.makerUserId,
        actorRole: params.makerRole,
        fromStatus: existing.status,
        toStatus: nextStatus,
        notes: params.notes.trim(),
        isInternalNotes: true,
        metadata: {
          recommendation: params.recommendation,
          requestedItems: params.requestedItems,
        },
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 11. OPERATIONS REVIEW: CHECKER DECISION (DUAL CONTROL)
  // ---------------------------------------------------------------------------
  public static async submitCheckerDecision(
    params: CheckerDecisionParams,
    dbClient?: DatabaseClient
  ): Promise<BorrowerLoanRequest> {
    const db = dbClient || (await getDb());
    const existing = await this.getLoanRequestById(params.loanRequestId, params.checkerUserId, true, db);
    if (!existing) {
      throw new Error('Loan request not found.');
    }

    // 1. Anti-Self-Review
    if (existing.authUserId === params.checkerUserId) {
      throw new Error('ANTI_SELF_REVIEW_VIOLATION: Checker cannot review or decide their own loan request.');
    }

    // 2. Segregation of Duties: Checker !== Maker
    if (existing.makerUserId && existing.makerUserId === params.checkerUserId) {
      throw new Error(
        'SEGREGATION_OF_DUTIES_VIOLATION: Checker cannot be the same user who submitted Maker recommendation.'
      );
    }

    // 3. Dual Control Precondition: Maker recommendation must exist
    if (!existing.makerRecommendation && params.checkerRole !== 'ADMIN') {
      throw new Error(
        'DUAL_CONTROL_VIOLATION: Checker decision requires prior Maker recommendation before finalization.'
      );
    }

    // 4. Overwrite Protection: Terminal states cannot be overwritten
    if (existing.status === 'APPROVED_FOR_NEXT_STAGE' || existing.status === 'REJECTED') {
      throw new Error(
        `ALREADY_DECIDED: Loan request decision has already been finalized as '${existing.status}' and cannot be overwritten.`
      );
    }

    if (!params.notes || params.notes.trim().length < 5) {
      throw new Error('Comprehensive Checker notes (minimum 5 characters) are required.');
    }

    if (!params.decisionReason || params.decisionReason.trim().length < 5) {
      throw new Error('A definitive decision reason (minimum 5 characters) is required.');
    }

    const nextStatus: LoanRequestStatus =
      params.decision === 'APPROVE_FOR_NEXT_STAGE' ? 'APPROVED_FOR_NEXT_STAGE' : 'REJECTED';

    const updateRes = await db.query(
      `UPDATE borrower_loan_requests
       SET checker_user_id = $1,
           checker_decision = $2,
           checker_notes = $3,
           checker_decided_at = CURRENT_TIMESTAMP,
           status = $4,
           decision_reason = $5,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $6
       RETURNING *;`,
      [
        params.checkerUserId,
        params.decision,
        params.notes.trim(),
        nextStatus,
        params.decisionReason.trim(),
        params.loanRequestId,
      ]
    );

    const record = this.mapRow(updateRes.rows[0]);

    await this.recordLifecycleEvent(
      {
        loanRequestId: record.id,
        eventType: `CHECKER_${params.decision}`,
        actorUserId: params.checkerUserId,
        actorRole: params.checkerRole,
        fromStatus: existing.status,
        toStatus: nextStatus,
        notes: params.notes.trim(),
        isInternalNotes: true,
        metadata: {
          decision: params.decision,
          decisionReason: params.decisionReason.trim(),
        },
      },
      db
    );

    return record;
  }

  // ---------------------------------------------------------------------------
  // 12. AUDIT TRAIL / TIMELINE EVENTS
  // ---------------------------------------------------------------------------
  public static async getLifecycleEvents(
    loanRequestId: string,
    requestingAuthUserId: number,
    isOperations: boolean = false,
    dbClient?: DatabaseClient
  ): Promise<LoanRequestLifecycleEvent[]> {
    const db = dbClient || (await getDb());
    // Verify ownership
    const req = await this.getLoanRequestById(loanRequestId, requestingAuthUserId, isOperations, db);
    if (!req) throw new Error('Loan request not found.');

    const res = await db.query(
      `SELECT * FROM loan_request_lifecycle_events
       WHERE loan_request_id = $1
       ORDER BY created_at ASC;`,
      [loanRequestId]
    );

    return res.rows
      .map((r) => ({
        id: r.id,
        loanRequestId: r.loan_request_id,
        eventType: r.event_type,
        actorUserId: Number(r.actor_user_id),
        actorRole: r.actor_role,
        fromStatus: r.from_status || null,
        toStatus: r.to_status,
        notes: isOperations || !r.is_internal_notes ? r.notes : 'Internal review note recorded.',
        isInternalNotes: r.is_internal_notes,
        metadata: r.metadata || {},
        createdAt: new Date(r.created_at),
      }))
      .filter((e) => isOperations || !e.isInternalNotes);
  }

  public static async recordLifecycleEvent(
    event: {
      loanRequestId: string;
      eventType: string;
      actorUserId: number;
      actorRole: string;
      fromStatus: LoanRequestStatus | null;
      toStatus: LoanRequestStatus;
      notes?: string | null;
      isInternalNotes: boolean;
      metadata?: Record<string, any>;
    },
    dbClient?: DatabaseClient
  ): Promise<void> {
    const db = dbClient || (await getDb());
    await db.query(
      `INSERT INTO loan_request_lifecycle_events (
        loan_request_id, event_type, actor_user_id, actor_role, from_status, to_status, notes, is_internal_notes, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        event.loanRequestId,
        event.eventType,
        event.actorUserId,
        event.actorRole,
        event.fromStatus,
        event.toStatus,
        event.notes || null,
        event.isInternalNotes,
        JSON.stringify(event.metadata || {}),
      ]
    );
  }

  // ---------------------------------------------------------------------------
  // HELPER: Map Database Row to Domain Object
  // ---------------------------------------------------------------------------
  private static mapRow(row: any): BorrowerLoanRequest {
    return {
      id: row.id,
      referenceNumber: row.reference_number,
      authUserId: Number(row.auth_user_id),
      borrowerId: row.borrower_id ? Number(row.borrower_id) : null,
      requestedAmountPaise: BigInt(row.requested_amount_paise),
      requestedTenureMonths: Number(row.requested_tenure_months),
      loanPurpose: row.loan_purpose,
      loanDescription: row.loan_description || null,
      supportingDocuments: Array.isArray(row.supporting_documents)
        ? row.supporting_documents
        : typeof row.supporting_documents === 'string'
        ? JSON.parse(row.supporting_documents)
        : [],
      financialProfileId: row.financial_profile_id || null,
      underwritingApplicationId: row.underwriting_application_id || null,
      underwritingAssessmentId: row.underwriting_assessment_id || null,
      verificationCaseId: row.verification_case_id || null,
      status: row.status,
      version: Number(row.version),
      submittedAt: row.submitted_at ? new Date(row.submitted_at) : null,
      assignedReviewerId: row.assigned_reviewer_id ? Number(row.assigned_reviewer_id) : null,
      makerUserId: row.maker_user_id ? Number(row.maker_user_id) : null,
      makerRecommendation: row.maker_recommendation || null,
      makerNotes: row.maker_notes || null,
      makerSubmittedAt: row.maker_submitted_at ? new Date(row.maker_submitted_at) : null,
      checkerUserId: row.checker_user_id ? Number(row.checker_user_id) : null,
      checkerDecision: row.checker_decision || null,
      checkerNotes: row.checker_notes || null,
      checkerDecidedAt: row.checker_decided_at ? new Date(row.checker_decided_at) : null,
      decisionReason: row.decision_reason || null,
      returnReason: row.return_reason || null,
      informationRequestedItems: Array.isArray(row.information_requested_items)
        ? row.information_requested_items
        : typeof row.information_requested_items === 'string'
        ? JSON.parse(row.information_requested_items)
        : [],
      informationProvidedResponse: row.information_provided_response || null,
      borrowerConsentAccepted: Boolean(row.borrower_consent_accepted),
      borrowerConsentTimestamp: row.borrower_consent_timestamp
        ? new Date(row.borrower_consent_timestamp)
        : null,
      borrowerConsentVersion: row.borrower_consent_version || null,
      borrowerConsentText: row.borrower_consent_text || null,
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
      isActive: Boolean(row.is_active),
    };
  }
}
