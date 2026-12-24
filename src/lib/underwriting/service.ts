// =============================================================================
// Bankscart Borrower Underwriting & Credit Assessment Core Service
// Phase 19.1: Hardened Cross-Platform Statutory Caps, Separation of Regulatory
// Mandates from Internal Credit Policies, Algorithmic Fairness & Maker-Checker Dual Control
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
//                      RBI Master Direction - Know Your Customer (KYC) Direction, 2016;
//                      Responsible Lending Conduct & Fair Practices Code
// =============================================================================

import { getDb, DatabaseClient } from '../../db/client';
import { VerificationService } from '../kyc/verification-service';
import { AffordabilityCalculator } from './affordability';
import { UnderwritingRuleEngine } from './rule-engine';
import { loadIncomeState } from '../income/income-state';
import {
  BorrowerFinancialProfile,
  BorrowerIncomeSource,
  BorrowerLiability,
  UnderwritingApplication,
  UnderwritingAssessment,
  UnderwritingPolicy,
  UnderwritingReviewEvent,
  UnderwritingApplicationStatus,
  UnderwritingRecommendation,
  P2pBorrowingDeclarationStatus,
} from './types';

export class UnderwritingService {
  public static readonly DEFAULT_POLICY_ID = 'UW_POL_2025_V1';

  // ---------------------------------------------------------------------------
  // 1. FINANCIAL PROFILE MANAGEMENT
  // ---------------------------------------------------------------------------

  /**
   * Retrieves the borrower financial profile including income sources, liabilities,
   * and statutory cross-platform borrowing declarations.
   */
  public static async getFinancialProfile(
    authUserId: number,
    dbClient?: DatabaseClient
  ): Promise<BorrowerFinancialProfile | null> {
    const db = dbClient || (await getDb());

    const profileRes = await db.query<any>(
      'SELECT * FROM borrower_financial_profiles WHERE auth_user_id = $1',
      [authUserId]
    );

    if (profileRes.rows.length === 0) {
      return null;
    }

    const row = profileRes.rows[0];
    const profileId = row.id;

    // Fetch income sources
    const incomeRes = await db.query<any>(
      'SELECT * FROM borrower_income_sources WHERE financial_profile_id = $1 ORDER BY created_at ASC',
      [profileId]
    );

    // Fetch liabilities
    const liabilitiesRes = await db.query<any>(
      'SELECT * FROM borrower_liabilities WHERE financial_profile_id = $1 ORDER BY created_at ASC',
      [profileId]
    );

    // Phase 90: "checked" comes from a confirmed two-person income check, never from the stored status alone.
    const participantId = row.participant_id
      ?? (await db.query<any>('SELECT participant_id FROM auth_users WHERE id = $1', [authUserId])).rows[0]?.participant_id;
    const income = await loadIncomeState(db, participantId);

    return {
      id: row.id,
      authUserId: Number(row.auth_user_id),
      participantId: row.participant_id ? Number(row.participant_id) : undefined,
      employmentType: row.employment_type,
      employerName: row.employer_name || undefined,
      employmentDurationMonths: Number(row.employment_duration_months || 0),
      occupationCategory: row.occupation_category || undefined,
      incomeFrequency: row.income_frequency,
      grossMonthlyIncomePaise: BigInt(row.gross_monthly_income_paise || 0),
      netMonthlyIncomePaise: BigInt(row.net_monthly_income_paise || 0),
      otherMonthlyIncomePaise: BigInt(row.other_monthly_income_paise || 0),
      monthlyHouseholdExpensesPaise: BigInt(row.monthly_household_expenses_paise || 0),
      monthlyRentOrMortgagePaise: BigInt(row.monthly_rent_or_mortgage_paise || 0),
      monthlyOtherExpensesPaise: BigInt(row.monthly_other_expenses_paise || 0),
      dependentsCount: Number(row.dependents_count || 0),
      incomeVerificationStatus: income?.verified ? income.verificationStatus : row.income_verification_status === 'REJECTED' ? 'REJECTED' : 'SELF_DECLARED',
      verifiedNetMonthlyIncomePaise: income?.verifiedPaise ?? undefined,
      declaredOtherP2pOutstandingPaise: row.declared_other_p2p_outstanding_paise
        ? BigInt(row.declared_other_p2p_outstanding_paise)
        : 0n,
      p2pBorrowingDeclarationStatus:
        (row.p2p_borrowing_declaration_status as P2pBorrowingDeclarationStatus) || 'PENDING_DECLARATION',
      p2pBorrowingDeclarationText: row.p2p_borrowing_declaration_text || undefined,
      p2pBorrowingDeclarationDate: row.p2p_borrowing_declaration_date
        ? new Date(row.p2p_borrowing_declaration_date)
        : undefined,
      incomeSources: incomeRes.rows.map((r: any) => ({
        id: r.id,
        sourceName: r.source_name,
        incomeType: r.income_type,
        monthlyAmountPaise: BigInt(r.monthly_amount_paise),
        verificationStatus: r.verification_status,
        createdAt: new Date(r.created_at),
      })),
      liabilities: liabilitiesRes.rows.map((r: any) => ({
        id: r.id,
        lenderName: r.lender_name,
        liabilityType: r.liability_type,
        outstandingPrincipalPaise: BigInt(r.outstanding_principal_paise || 0),
        monthlyEmiPaise: BigInt(r.monthly_emi_paise || 0),
        remainingTenureMonths: Number(r.remaining_tenure_months || 0),
        verificationStatus: r.verification_status,
        createdAt: new Date(r.created_at),
      })),
      version: Number(row.version || 1),
      createdAt: new Date(row.created_at),
      updatedAt: new Date(row.updated_at),
    };
  }

  /**
   * Saves or updates a borrower financial profile with strict server-side validation
   * and cross-platform P2P borrowing declarations.
   */
  public static async saveFinancialProfile(
    params: {
      authUserId: number;
      participantId?: number;
      employmentType: string;
      employerName?: string;
      employmentDurationMonths: number;
      occupationCategory?: string;
      incomeFrequency?: string;
      grossMonthlyIncomePaise: bigint;
      netMonthlyIncomePaise: bigint;
      otherMonthlyIncomePaise?: bigint;
      monthlyHouseholdExpensesPaise?: bigint;
      monthlyRentOrMortgagePaise?: bigint;
      monthlyOtherExpensesPaise?: bigint;
      dependentsCount?: number;
      declaredOtherP2pOutstandingPaise?: bigint;
      p2pBorrowingDeclarationStatus?: P2pBorrowingDeclarationStatus;
      p2pBorrowingDeclarationText?: string;
      incomeSources?: Array<{
        sourceName: string;
        incomeType: string;
        monthlyAmountPaise: bigint;
      }>;
      liabilities?: Array<{
        lenderName: string;
        liabilityType: string;
        outstandingPrincipalPaise: bigint;
        monthlyEmiPaise: bigint;
        remainingTenureMonths: number;
      }>;
    },
    dbClient?: DatabaseClient
  ): Promise<BorrowerFinancialProfile> {
    const db = dbClient || (await getDb());

    // 1. Strict Validation
    const validEmploymentTypes = ['SALARIED', 'SELF_EMPLOYED', 'BUSINESS_OWNER', 'FREELANCER', 'OTHER'];
    if (!validEmploymentTypes.includes(params.employmentType)) {
      throw new Error(`Invalid employmentType '${params.employmentType}'. Permitted: ${validEmploymentTypes.join(', ')}`);
    }

    if (params.netMonthlyIncomePaise < 0n || params.grossMonthlyIncomePaise < 0n) {
      throw new Error('Monetary Error: Income amounts cannot be negative.');
    }

    if (params.employmentDurationMonths < 0 || !Number.isInteger(params.employmentDurationMonths)) {
      throw new Error('Validation Error: employmentDurationMonths must be a non-negative integer.');
    }

    const otherIncomePaise = params.otherMonthlyIncomePaise || 0n;
    const householdExpensesPaise = params.monthlyHouseholdExpensesPaise || 0n;
    const rentPaise = params.monthlyRentOrMortgagePaise || 0n;
    const otherExpensesPaise = params.monthlyOtherExpensesPaise || 0n;
    const dependents = params.dependentsCount || 0;
    const declaredOtherP2pPaise = params.declaredOtherP2pOutstandingPaise || 0n;

    if (
      otherIncomePaise < 0n ||
      householdExpensesPaise < 0n ||
      rentPaise < 0n ||
      otherExpensesPaise < 0n ||
      dependents < 0 ||
      declaredOtherP2pPaise < 0n
    ) {
      throw new Error('Validation Error: Expenses, additional income, dependents, and declared borrowings cannot be negative.');
    }

    if (params.liabilities) {
      for (const liab of params.liabilities) {
        if (liab.monthlyEmiPaise < 0n || liab.outstandingPrincipalPaise < 0n || liab.remainingTenureMonths < 0) {
          throw new Error('Validation Error: Liability amounts and tenure cannot be negative.');
        }
      }
    }

    // F65-37: re-saving the financial profile must not silently clear the cross-platform P2P
    // declaration. If the caller does not supply a declared figure (the borrower profile route never
    // does) or supplies the same figure without a new declaration, the existing declaration is kept.
    // If the figure changes without a fresh declaration, it reverts to PENDING_DECLARATION so the
    // borrower must re-declare at loan-request submission.
    const existingRes = await db.query<any>(
      `SELECT declared_other_p2p_outstanding_paise, p2p_borrowing_declaration_status,
              p2p_borrowing_declaration_text, p2p_borrowing_declaration_date
         FROM borrower_financial_profiles WHERE auth_user_id = $1;`,
      [params.authUserId]
    );
    const existing = existingRes.rows[0];
    let effectiveDeclaredPaise = declaredOtherP2pPaise;
    let declarationStatus: P2pBorrowingDeclarationStatus =
      params.p2pBorrowingDeclarationStatus || 'PENDING_DECLARATION';
    let declarationText: string | null = params.p2pBorrowingDeclarationText || null;
    let declarationDate: Date | null = declarationStatus === 'CERTIFIED_BY_BORROWER' ? new Date() : null;
    if (existing && params.p2pBorrowingDeclarationStatus === undefined) {
      const existingPaise = BigInt(existing.declared_other_p2p_outstanding_paise || 0);
      const figureUnchanged =
        params.declaredOtherP2pOutstandingPaise === undefined || params.declaredOtherP2pOutstandingPaise === existingPaise;
      if (figureUnchanged) {
        effectiveDeclaredPaise = existingPaise;
        declarationStatus = existing.p2p_borrowing_declaration_status || 'PENDING_DECLARATION';
        declarationText = existing.p2p_borrowing_declaration_text || null;
        declarationDate = existing.p2p_borrowing_declaration_date || null;
      }
    }

    // 2. Upsert Borrower Financial Profile
    const profileRes = await db.query<any>(
      `INSERT INTO borrower_financial_profiles (
        auth_user_id, participant_id, employment_type, employer_name,
        employment_duration_months, occupation_category, income_frequency,
        gross_monthly_income_paise, net_monthly_income_paise, other_monthly_income_paise,
        monthly_household_expenses_paise, monthly_rent_or_mortgage_paise, monthly_other_expenses_paise,
        dependents_count, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text, p2p_borrowing_declaration_date,
        income_verification_status, version, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, 'SELF_DECLARED', 1, CURRENT_TIMESTAMP)
      ON CONFLICT (auth_user_id) DO UPDATE SET
        employment_type = EXCLUDED.employment_type,
        employer_name = EXCLUDED.employer_name,
        employment_duration_months = EXCLUDED.employment_duration_months,
        occupation_category = EXCLUDED.occupation_category,
        income_frequency = EXCLUDED.income_frequency,
        gross_monthly_income_paise = EXCLUDED.gross_monthly_income_paise,
        net_monthly_income_paise = EXCLUDED.net_monthly_income_paise,
        other_monthly_income_paise = EXCLUDED.other_monthly_income_paise,
        monthly_household_expenses_paise = EXCLUDED.monthly_household_expenses_paise,
        monthly_rent_or_mortgage_paise = EXCLUDED.monthly_rent_or_mortgage_paise,
        monthly_other_expenses_paise = EXCLUDED.monthly_other_expenses_paise,
        dependents_count = EXCLUDED.dependents_count,
        -- Phase 90: a changed income or employer is a new declaration; the old check no longer covers it.
        income_verification_status = CASE
          WHEN borrower_financial_profiles.net_monthly_income_paise = EXCLUDED.net_monthly_income_paise
           AND borrower_financial_profiles.employment_type = EXCLUDED.employment_type
           AND LOWER(BTRIM(COALESCE(borrower_financial_profiles.employer_name, ''))) = LOWER(BTRIM(COALESCE(EXCLUDED.employer_name, '')))
          THEN borrower_financial_profiles.income_verification_status ELSE 'SELF_DECLARED' END,
        declared_other_p2p_outstanding_paise = EXCLUDED.declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status = EXCLUDED.p2p_borrowing_declaration_status,
        p2p_borrowing_declaration_text = EXCLUDED.p2p_borrowing_declaration_text,
        p2p_borrowing_declaration_date = EXCLUDED.p2p_borrowing_declaration_date,
        version = borrower_financial_profiles.version + 1,
        updated_at = CURRENT_TIMESTAMP
      RETURNING *;`,
      [
        params.authUserId,
        params.participantId || null,
        params.employmentType,
        params.employerName || null,
        params.employmentDurationMonths,
        params.occupationCategory || null,
        params.incomeFrequency || 'MONTHLY',
        params.grossMonthlyIncomePaise.toString(),
        params.netMonthlyIncomePaise.toString(),
        otherIncomePaise.toString(),
        householdExpensesPaise.toString(),
        rentPaise.toString(),
        otherExpensesPaise.toString(),
        dependents,
        effectiveDeclaredPaise.toString(),
        declarationStatus,
        declarationText,
        declarationDate,
      ]
    );

    const savedProfileId = profileRes.rows[0].id;

    // 3. Sync Income Sources if provided
    if (params.incomeSources) {
      await db.query('DELETE FROM borrower_income_sources WHERE financial_profile_id = $1', [savedProfileId]);
      for (const src of params.incomeSources) {
        if (src.monthlyAmountPaise > 0n) {
          await db.query(
            `INSERT INTO borrower_income_sources (
              financial_profile_id, source_name, income_type, monthly_amount_paise, verification_status
            ) VALUES ($1, $2, $3, $4, 'UNVERIFIED');`,
            [savedProfileId, src.sourceName, src.incomeType, src.monthlyAmountPaise.toString()]
          );
        }
      }
    }

    // 4. Sync Liabilities if provided
    if (params.liabilities) {
      await db.query('DELETE FROM borrower_liabilities WHERE financial_profile_id = $1', [savedProfileId]);
      for (const liab of params.liabilities) {
        if (liab.monthlyEmiPaise < 0n || liab.outstandingPrincipalPaise < 0n || liab.remainingTenureMonths < 0) {
          throw new Error('Validation Error: Liability amounts and tenure cannot be negative.');
        }
        await db.query(
          `INSERT INTO borrower_liabilities (
            financial_profile_id, lender_name, liability_type,
            outstanding_principal_paise, monthly_emi_paise, remaining_tenure_months, verification_status
          ) VALUES ($1, $2, $3, $4, $5, $6, 'SELF_DECLARED');`,
          [
            savedProfileId,
            liab.lenderName,
            liab.liabilityType,
            liab.outstandingPrincipalPaise.toString(),
            liab.monthlyEmiPaise.toString(),
            liab.remainingTenureMonths,
          ]
        );
      }
    }

    // F65-37: link the borrower's own DRAFT loan requests that were created before the profile
    // existed. Only DRAFT rows of this auth user with no profile link are touched.
    await db.query(
      `UPDATE borrower_loan_requests
          SET financial_profile_id = $1, updated_at = CURRENT_TIMESTAMP
        WHERE auth_user_id = $2 AND status = 'DRAFT' AND financial_profile_id IS NULL;`,
      [savedProfileId, params.authUserId]
    );

    const refreshed = await this.getFinancialProfile(params.authUserId, db);
    return refreshed!;
  }

  // ---------------------------------------------------------------------------
  // 2. UNDERWRITING APPLICATION MANAGEMENT
  // ---------------------------------------------------------------------------

  /**
   * Submits a borrower loan application for underwriting assessment,
   * computing aggregate cross-platform P2P exposure.
   */
  public static async createApplication(
    params: {
      authUserId: number;
      participantId?: number;
      requestedAmountPaise: bigint;
      requestedTenureMonths: number;
      loanPurpose: string;
      policyVersionId?: string;
    },
    dbClient?: DatabaseClient
  ): Promise<{ application: UnderwritingApplication; assessment: UnderwritingAssessment }> {
    const db = dbClient || (await getDb());

    // 1. Verify Statutory Bounds
    if (params.requestedAmountPaise <= 0n) {
      throw new Error('Validation Error: Requested amount must be greater than zero.');
    }
    if (params.requestedAmountPaise > 100000000n) {
      throw new Error(
        'Statutory Limit Breach: Requested loan amount exceeds statutory aggregate borrower cap of ₹10,00,000 under RBI NBFC-P2P Directions, 2025 Paragraph 27.'
      );
    }
    if (params.requestedTenureMonths < 1 || params.requestedTenureMonths > 36) {
      throw new Error(
        'Statutory Limit Breach: Requested tenure must be between 1 and 36 months under RBI NBFC-P2P Directions, 2025 Paragraph 29.'
      );
    }

    // 2. Ensure Borrower has a Financial Profile
    const profile = await this.getFinancialProfile(params.authUserId, db);
    if (!profile) {
      throw new Error(
        'PROFILE_REQUIRED: Please complete your borrower financial profile before submitting an underwriting application.'
      );
    }

    const policyId = params.policyVersionId || this.DEFAULT_POLICY_ID;

    // 3. Compute Aggregate Cross-Platform P2P Exposure
    let existingP2pOutstandingPaise = 0n;
    if (params.participantId) {
      try {
        const loansRes = await db.query<any>(
          `SELECT COALESCE(SUM(principal_amount_paise), 0) as total
           FROM loans
           WHERE borrower_id = $1 AND status IN ('LISTED', 'FULLY_FUNDED', 'COOLING_OFF', 'DISBURSED', 'ACTIVE', 'DELINQUENT_SMA', 'NPA')`,
          [params.participantId]
        );
        if (loansRes.rows.length > 0 && loansRes.rows[0].total) {
          existingP2pOutstandingPaise = BigInt(loansRes.rows[0].total);
        }
      } catch {
        existingP2pOutstandingPaise = 0n;
      }
    }

    const declaredOtherP2pOutstandingPaise = profile.declaredOtherP2pOutstandingPaise || 0n;
    const totalProjectedP2pExposurePaise =
      existingP2pOutstandingPaise + declaredOtherP2pOutstandingPaise + params.requestedAmountPaise;
    const p2pDeclarationStatus = profile.p2pBorrowingDeclarationStatus || 'PENDING_DECLARATION';
    const isP2pCrossPlatformVerified = p2pDeclarationStatus === 'CERTIFIED_BY_BORROWER';

    // 4. Insert Application with Aggregate Exposure Audit Data
    const appRes = await db.query<any>(
      `INSERT INTO underwriting_applications (
        auth_user_id, participant_id, financial_profile_id,
        requested_amount_paise, requested_tenure_months, loan_purpose,
        status, policy_version_id,
        existing_p2p_outstanding_paise, declared_other_p2p_outstanding_paise,
        total_projected_p2p_exposure_paise, p2p_cross_platform_verified, p2p_declaration_status
      ) VALUES ($1, $2, $3, $4, $5, $6, 'SUBMITTED', $7, $8, $9, $10, $11, $12)
      RETURNING *;`,
      [
        params.authUserId,
        params.participantId || null,
        profile.id,
        params.requestedAmountPaise.toString(),
        params.requestedTenureMonths,
        params.loanPurpose.trim(),
        policyId,
        existingP2pOutstandingPaise.toString(),
        declaredOtherP2pOutstandingPaise.toString(),
        totalProjectedP2pExposurePaise.toString(),
        isP2pCrossPlatformVerified,
        p2pDeclarationStatus,
      ]
    );

    const appRow = appRes.rows[0];

    // Record review event
    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, action_payload
      ) VALUES ($1, 'APPLICATION_SUBMITTED', $2, 'BORROWER', 'DRAFT', 'SUBMITTED', 'Borrower submitted underwriting application', $3);`,
      [
        appRow.id,
        params.authUserId,
        JSON.stringify({
          requestedAmountPaise: params.requestedAmountPaise.toString(),
          requestedTenureMonths: params.requestedTenureMonths,
          loanPurpose: params.loanPurpose,
          totalProjectedP2pExposurePaise: totalProjectedP2pExposurePaise.toString(),
        }),
      ]
    );

    // 5. Automatically trigger initial assessment
    const assessment = await this.executeAssessment(appRow.id, params.authUserId, db);

    const refreshedApp = await this.getApplication(appRow.id, db);

    return { application: refreshedApp!, assessment };
  }

  /**
   * Retrieves an application by ID
   */
  public static async getApplication(
    applicationId: string,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingApplication | null> {
    const db = dbClient || (await getDb());

    const res = await db.query<any>(
      'SELECT * FROM underwriting_applications WHERE id = $1',
      [applicationId]
    );

    if (res.rows.length === 0) return null;
    return this.mapRowToApplication(res.rows[0]);
  }

  // ---------------------------------------------------------------------------
  // 3. UNDERWRITING ASSESSMENT ENGINE
  // ---------------------------------------------------------------------------

  /**
   * Retrieves an active policy version by ID
   */
  public static async getPolicy(
    policyId: string = this.DEFAULT_POLICY_ID,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingPolicy> {
    const db = dbClient || (await getDb());

    const res = await db.query<any>(
      'SELECT * FROM underwriting_policy_versions WHERE id = $1 AND is_active = TRUE',
      [policyId]
    );

    if (res.rows.length === 0) {
      throw new Error(`Underwriting policy '${policyId}' not found or inactive.`);
    }

    const r = res.rows[0];
    return {
      id: r.id,
      versionCode: r.version_code,
      title: r.title,
      description: r.description || undefined,
      effectiveFrom: new Date(r.effective_from),
      isActive: Boolean(r.is_active),
      minNetMonthlyIncomePaise: BigInt(r.min_net_monthly_income_paise),
      maxDtiRatioBps: Number(r.max_dti_ratio_bps),
      minDisposableIncomePaise: BigInt(r.min_disposable_income_paise),
      maxRequestedAmountPaise: BigInt(r.max_requested_amount_paise),
      maxTenureMonths: Number(r.max_tenure_months),
      minEmploymentMonths: Number(r.min_employment_months),
      rulesConfig: r.rules_config || {},
    };
  }

  /**
   * Executes deterministic underwriting assessment for an application
   */
  public static async executeAssessment(
    applicationId: string,
    callerUserId: number,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingAssessment> {
    const db = dbClient || (await getDb());

    // 1. Fetch Application
    const app = await this.getApplication(applicationId, db);
    if (!app) {
      throw new Error('Application not found.');
    }

    // 2. Fetch Borrower Financial Profile and Liabilities
    const declaredProfile = await this.getFinancialProfile(app.authUserId, db);
    if (!declaredProfile) {
      throw new Error('Financial profile not found for this applicant.');
    }
    // Phase 90: once staff have checked the income, every rule uses the checked figure, not the declared one.
    const profile: BorrowerFinancialProfile = declaredProfile.verifiedNetMonthlyIncomePaise
      ? { ...declaredProfile, netMonthlyIncomePaise: declaredProfile.verifiedNetMonthlyIncomePaise }
      : declaredProfile;

    // 3. Fetch Verification States from Phase 18 Foundation
    let kycVerified = false;
    let bankVerified = false;

    try {
      const overview = await VerificationService.getVerificationOverview(app.authUserId, db);
      const panCase = overview.cases.find((c: any) => c.verificationType === 'PAN');
      const bankCase = overview.cases.find((c: any) => c.verificationType === 'BANK_ACCOUNT');

      kycVerified = panCase?.status === 'VERIFIED';
      bankVerified = bankCase?.status === 'VERIFIED';
    } catch {
      // In sandbox unit tests where verification cases may not have been seeded, fallback to profile status
      kycVerified = false;
      bankVerified = false;
    }

    // 4. Fetch Active Policy
    const policy = await this.getPolicy(app.policyVersionId || this.DEFAULT_POLICY_ID, db);

    // 5. Compute Affordability
    const affordability = AffordabilityCalculator.calculateAffordability({
      profile,
      liabilities: profile.liabilities || [],
      requestedAmountPaise: app.requestedAmountPaise,
      requestedTenureMonths: app.requestedTenureMonths,
    });

    // 6. Evaluate Rule Engine with Aggregate P2P Exposure
    const existingP2pOutstandingPaise = app.existingP2pOutstandingPaise || 0n;
    const declaredOtherP2pOutstandingPaise =
      app.declaredOtherP2pOutstandingPaise ?? profile.declaredOtherP2pOutstandingPaise ?? 0n;
    const p2pBorrowingDeclarationStatus: P2pBorrowingDeclarationStatus =
      app.p2pDeclarationStatus || profile.p2pBorrowingDeclarationStatus || 'PENDING_DECLARATION';

    const ruleEvaluation = UnderwritingRuleEngine.evaluate({
      profile,
      affordability,
      policy,
      requestedAmountPaise: app.requestedAmountPaise,
      requestedTenureMonths: app.requestedTenureMonths,
      kycVerified,
      bankVerified,
      existingP2pOutstandingPaise,
      declaredOtherP2pOutstandingPaise,
      p2pBorrowingDeclarationStatus,
    });

    // 7. Determine Next Application Status based on recommendation
    let nextAppStatus: UnderwritingApplicationStatus = 'ASSESSMENT_COMPLETED';
    if (ruleEvaluation.knockoutTriggered) {
      nextAppStatus = 'DECISION_RECORDED';
    } else if (
      ruleEvaluation.riskClassification === 'MANUAL_REVIEW_REQUIRED' ||
      ruleEvaluation.recommendation === 'MANUAL_REVIEW_REQUIRED'
    ) {
      nextAppStatus = 'MANUAL_REVIEW';
    } else if (
      ruleEvaluation.recommendation === 'REQUEST_MORE_INFORMATION' ||
      ruleEvaluation.recommendation === 'ASSESSMENT_INCOMPLETE'
    ) {
      nextAppStatus = 'DATA_COLLECTION';
    }

    // 8. Determine Assessment Version & Mark Prior Latest as False
    const priorAssessments = await db.query<any>(
      'SELECT count(*) as count FROM underwriting_assessments WHERE application_id = $1',
      [applicationId]
    );
    const assessmentVersion = Number(priorAssessments.rows[0].count) + 1;

    await db.query(
      'UPDATE underwriting_assessments SET is_latest = FALSE WHERE application_id = $1 AND is_latest = TRUE',
      [applicationId]
    );

    // 9. Persist Assessment
    const insertRes = await db.query<any>(
      `INSERT INTO underwriting_assessments (
        application_id, auth_user_id, policy_version_id, assessment_version,
        total_verified_monthly_income_paise, total_other_income_paise,
        total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
        indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
        current_disposable_income_paise, post_loan_disposable_income_paise,
        risk_classification, internal_score, score_label,
        rule_results, positive_factors, negative_factors, missing_information,
        recommendation, is_latest
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, TRUE
      ) RETURNING *;`,
      [
        applicationId,
        app.authUserId,
        policy.id,
        assessmentVersion,
        affordability.totalVerifiedMonthlyIncomePaise.toString(),
        affordability.totalOtherMonthlyIncomePaise.toString(),
        affordability.totalMonthlyExpensesPaise.toString(),
        affordability.existingMonthlyDebtObligationsPaise.toString(),
        affordability.indicativeProposedMonthlyEmiPaise.toString(),
        affordability.dtiRatioBps,
        affordability.postLoanDtiRatioBps,
        affordability.currentDisposableIncomePaise.toString(),
        affordability.postLoanDisposableIncomePaise.toString(),
        ruleEvaluation.riskClassification,
        ruleEvaluation.internalScore,
        ruleEvaluation.scoreLabel,
        JSON.stringify(ruleEvaluation.ruleResults),
        JSON.stringify(ruleEvaluation.positiveFactors),
        JSON.stringify(ruleEvaluation.negativeFactors),
        JSON.stringify(ruleEvaluation.missingInformation),
        ruleEvaluation.recommendation,
      ]
    );

    const assessmentRow = insertRes.rows[0];

    // 10. Update Application Status, Decision Outcome, and Aggregate Exposure
    await db.query(
      `UPDATE underwriting_applications
       SET status = $1, decision_outcome = $2,
           total_projected_p2p_exposure_paise = $3,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4;`,
      [nextAppStatus, ruleEvaluation.recommendation, ruleEvaluation.totalProjectedP2pExposurePaise.toString(), applicationId]
    );

    // 11. Record Review Event
    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, assessment_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, action_payload
      ) VALUES ($1, $2, 'ASSESSMENT_EXECUTED', $3, 'SYSTEM', $4, $5, $6, $7);`,
      [
        applicationId,
        assessmentRow.id,
        callerUserId,
        app.status,
        nextAppStatus,
        `Assessment v${assessmentVersion} completed: ${ruleEvaluation.recommendation}`,
        JSON.stringify({
          score: ruleEvaluation.internalScore,
          risk: ruleEvaluation.riskClassification,
          dti: affordability.postLoanDtiRatioBps,
          totalProjectedP2pExposurePaise: ruleEvaluation.totalProjectedP2pExposurePaise.toString(),
        }),
      ]
    );

    return this.mapRowToAssessment(assessmentRow);
  }

  /**
   * Retrieves the latest assessment for an application
   */
  public static async getLatestAssessment(
    applicationId: string,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingAssessment | null> {
    const db = dbClient || (await getDb());

    const res = await db.query<any>(
      'SELECT * FROM underwriting_assessments WHERE application_id = $1 AND is_latest = TRUE',
      [applicationId]
    );

    if (res.rows.length === 0) return null;
    return this.mapRowToAssessment(res.rows[0]);
  }

  /**
   * Retrieves the complete historical lineage of all assessments executed for an application.
   */
  public static async getAssessmentHistory(
    applicationId: string,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingAssessment[]> {
    const db = dbClient || (await getDb());

    const res = await db.query<any>(
      'SELECT * FROM underwriting_assessments WHERE application_id = $1 ORDER BY assessment_version ASC',
      [applicationId]
    );

    return res.rows.map(this.mapRowToAssessment);
  }

  // ---------------------------------------------------------------------------
  // 4. MAKER-CHECKER PRIVILEGED WORKFLOW
  // ---------------------------------------------------------------------------

  /**
   * Maker Review: Operations Underwriter submits a formal recommendation
   */
  public static async submitMakerRecommendation(
    params: {
      applicationId: string;
      makerUserId: number;
      recommendation: 'APPROVE_RECOMMENDATION' | 'DECLINE_RECOMMENDATION' | 'REQUEST_MORE_INFORMATION';
      notes: string;
    },
    dbClient?: DatabaseClient
  ): Promise<{ success: boolean; application: UnderwritingApplication }> {
    const db = dbClient || (await getDb());

    const app = await this.getApplication(params.applicationId, db);
    if (!app) {
      throw new Error('NOT_FOUND: Application not found.');
    }

    // Anti-Self-Review: Maker cannot review their own loan application
    if (app.authUserId === params.makerUserId) {
      throw new Error('SEGREGATION_OF_DUTIES_VIOLATION: Underwriters cannot review their own application.');
    }

    // Status Validation: Must be in reviewable state
    const reviewableStatuses: UnderwritingApplicationStatus[] = [
      'SUBMITTED',
      'ASSESSMENT_COMPLETED',
      'MANUAL_REVIEW',
      'DATA_COLLECTION',
    ];
    if (!reviewableStatuses.includes(app.status)) {
      throw new Error(
        `INVALID_STATE: Application in status '${app.status}' cannot receive a Maker recommendation.`
      );
    }

    const previousStatus = app.status;
    const newStatus: UnderwritingApplicationStatus =
      params.recommendation === 'REQUEST_MORE_INFORMATION'
        ? 'DATA_COLLECTION'
        : 'UNDERWRITER_RECOMMENDED';

    // Atomic Update
    const updateRes = await db.query<any>(
      `UPDATE underwriting_applications
       SET status = $1, decision_outcome = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND (status = 'SUBMITTED' OR status = 'ASSESSMENT_COMPLETED' OR status = 'MANUAL_REVIEW' OR status = 'DATA_COLLECTION')
       RETURNING *;`,
      [newStatus, params.recommendation, params.applicationId]
    );

    if (updateRes.rows.length === 0) {
      throw new Error('CONCURRENT_MODIFICATION: Application status changed concurrently.');
    }

    // Record Event
    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, notes, action_payload
      ) VALUES ($1, 'MAKER_RECOMMENDED', $2, 'OPERATIONS_MAKER', $3, $4, $5, $6, $7);`,
      [
        params.applicationId,
        params.makerUserId,
        previousStatus,
        newStatus,
        `Maker submitted recommendation: ${params.recommendation}`,
        params.notes,
        JSON.stringify({ recommendation: params.recommendation }),
      ]
    );

    const refreshed = await this.getApplication(params.applicationId, db);
    return { success: true, application: refreshed! };
  }

  /**
   * Checker Decision: Compliance Officer reviews and finalizes decision
   * Strictly enforces Maker != Checker dual control and decision immutability.
   */
  public static async submitCheckerDecision(
    params: {
      applicationId: string;
      checkerUserId: number;
      decision: 'APPROVE_RECOMMENDATION' | 'DECLINE_RECOMMENDATION';
      notes: string;
    },
    dbClient?: DatabaseClient
  ): Promise<{ success: boolean; application: UnderwritingApplication }> {
    const db = dbClient || (await getDb());

    const app = await this.getApplication(params.applicationId, db);
    if (!app) {
      throw new Error('NOT_FOUND: Application not found.');
    }

    // Overwrite Protection: Never allow overwriting a finalized decision
    if (app.status === 'DECISION_RECORDED') {
      throw new Error('ALREADY_DECIDED: Underwriting decision has already been recorded and cannot be overwritten.');
    }

    // Anti-Self-Review: Checker cannot review their own loan application
    if (app.authUserId === params.checkerUserId) {
      throw new Error('SEGREGATION_OF_DUTIES_VIOLATION: Reviewers cannot decide on their own application.');
    }

    // Dual Control: Must have prior Maker recommendation
    if (app.status !== 'UNDERWRITER_RECOMMENDED') {
      throw new Error(
        `DUAL_CONTROL_VIOLATION: A Maker recommendation must be recorded before Checker decision. Current status is '${app.status}'.`
      );
    }

    // Segregation of Duties: Checker cannot be the Maker who submitted the recommendation
    const lastMakerEvent = await db.query<any>(
      `SELECT actor_user_id FROM underwriting_review_events
       WHERE application_id = $1 AND action_type = 'MAKER_RECOMMENDED'
       ORDER BY created_at DESC LIMIT 1;`,
      [params.applicationId]
    );

    if (
      lastMakerEvent.rows.length > 0 &&
      Number(lastMakerEvent.rows[0].actor_user_id) === params.checkerUserId
    ) {
      throw new Error('MAKER_CHECKER_COLLISION: Checker cannot be the same user who submitted the Maker recommendation.');
    }

    const previousStatus = app.status;
    const newStatus: UnderwritingApplicationStatus = 'DECISION_RECORDED';

    // Atomic conditional update
    const updateRes = await db.query<any>(
      `UPDATE underwriting_applications
       SET status = $1, decision_outcome = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND status = 'UNDERWRITER_RECOMMENDED'
       RETURNING *;`,
      [newStatus, params.decision, params.applicationId]
    );

    if (updateRes.rows.length === 0) {
      throw new Error('CONCURRENT_MODIFICATION: Decision was already recorded concurrently.');
    }

    // Record Event
    const actionType =
      params.decision === 'APPROVE_RECOMMENDATION' ? 'CHECKER_APPROVED' : 'CHECKER_REJECTED';

    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, notes, action_payload
      ) VALUES ($1, $2, $3, 'COMPLIANCE', $4, $5, $6, $7, $8);`,
      [
        params.applicationId,
        actionType,
        params.checkerUserId,
        previousStatus,
        newStatus,
        `Checker finalized decision: ${params.decision}`,
        params.notes,
        JSON.stringify({ decision: params.decision }),
      ]
    );

    const refreshed = await this.getApplication(params.applicationId, db);
    return { success: true, application: refreshed! };
  }

  /**
   * Lists applications optionally filtered by applicant or status
   */
  public static async listApplications(
    filter?: {
      authUserId?: number;
      status?: UnderwritingApplicationStatus;
    },
    dbClient?: DatabaseClient
  ): Promise<UnderwritingApplication[]> {
    const db = dbClient || (await getDb());
    let query = 'SELECT * FROM underwriting_applications WHERE 1=1';
    const params: any[] = [];
    let pIdx = 1;

    if (filter?.authUserId !== undefined) {
      query += ` AND auth_user_id = $${pIdx++}`;
      params.push(filter.authUserId);
    }
    if (filter?.status !== undefined) {
      query += ` AND status = $${pIdx++}`;
      params.push(filter.status);
    }

    query += ' ORDER BY created_at DESC';
    const res = await db.query<any>(query, params);
    return res.rows.map(this.mapRowToApplication);
  }

  /**
   * Retrieves review audit history for an application.
   * If `options?.redactNotes` is true, internal reviewer deliberations are redacted.
   */
  public static async getReviewHistory(
    applicationId: string,
    optionsOrDb?: { redactNotes?: boolean } | DatabaseClient,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingReviewEvent[]> {
    let options: { redactNotes?: boolean } | undefined;
    let client: DatabaseClient | undefined;

    if (optionsOrDb && typeof (optionsOrDb as any).query === 'function') {
      client = optionsOrDb as DatabaseClient;
    } else {
      options = optionsOrDb as { redactNotes?: boolean };
      client = dbClient;
    }

    const db = client || (await getDb());
    const res = await db.query<any>(
      'SELECT * FROM underwriting_review_events WHERE application_id = $1 ORDER BY created_at ASC',
      [applicationId]
    );
    return res.rows.map((r: any) => ({
      id: r.id,
      applicationId: r.application_id,
      assessmentId: r.assessment_id || undefined,
      actionType: r.action_type,
      actorUserId: Number(r.actor_user_id),
      actorRole: r.actor_role,
      previousStatus: r.previous_status || undefined,
      newStatus: r.new_status || undefined,
      reason: r.reason,
      notes: options?.redactNotes ? undefined : (r.notes || undefined),
      actionPayload: typeof r.action_payload === 'string' ? JSON.parse(r.action_payload) : r.action_payload,
      createdAt: new Date(r.created_at),
    }));
  }

  /**
   * Reassesses an existing application when financial or verification state changes
   */
  public static async reassessApplication(
    applicationId: string,
    actorUserId: number,
    reason: string,
    dbClient?: DatabaseClient
  ): Promise<UnderwritingAssessment> {
    const db = dbClient || (await getDb());
    const app = await this.getApplication(applicationId, db);
    if (!app) {
      throw new Error('Application not found.');
    }

    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason
      ) VALUES ($1, 'REASSESSMENT_TRIGGERED', $2, 'SYSTEM', $3, 'EVALUATING', $4);`,
      [applicationId, actorUserId, app.status, reason]
    );

    return this.executeAssessment(applicationId, actorUserId, db);
  }

  /**
   * Requests more information from the borrower
   */
  public static async requestMoreInformation(
    params: {
      applicationId: string;
      reviewerUserId: number;
      reviewerRole: string;
      requestedItems: string[];
      notes: string;
    },
    dbClient?: DatabaseClient
  ): Promise<{ success: boolean; application: UnderwritingApplication }> {
    const db = dbClient || (await getDb());
    const app = await this.getApplication(params.applicationId, db);
    if (!app) {
      throw new Error('Application not found.');
    }
    const previousStatus = app.status;
    const newStatus: UnderwritingApplicationStatus = 'DATA_COLLECTION';

    await db.query(
      `UPDATE underwriting_applications
       SET status = $1, decision_outcome = 'REQUEST_MORE_INFORMATION', updated_at = CURRENT_TIMESTAMP
       WHERE id = $2;`,
      [newStatus, params.applicationId]
    );

    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, notes, action_payload
      ) VALUES ($1, 'MORE_INFO_REQUESTED', $2, $3, $4, $5, 'Underwriter requested additional information', $6, $7);`,
      [
        params.applicationId,
        params.reviewerUserId,
        params.reviewerRole,
        previousStatus,
        newStatus,
        params.notes,
        JSON.stringify({ requestedItems: params.requestedItems }),
      ]
    );

    const refreshed = await this.getApplication(params.applicationId, db);
    return { success: true, application: refreshed! };
  }

  /**
   * Overrides an underwriting assessment outcome with mandatory audit logging,
   * segregation-of-duties enforcement, and protection against overriding finalized decisions.
   */
  public static async overrideAssessment(
    params: {
      applicationId: string;
      authorizedUserId: number;
      authorizedRole: string;
      overrideReason: string;
      newRecommendation: string;
      notes: string;
    },
    dbClient?: DatabaseClient
  ): Promise<{ success: boolean; application: UnderwritingApplication }> {
    const db = dbClient || (await getDb());
    const app = await this.getApplication(params.applicationId, db);
    if (!app) {
      throw new Error('Application not found.');
    }

    // Segregation of Duties: Underwriters cannot override their own loan application
    if (app.authUserId === params.authorizedUserId) {
      throw new Error('SEGREGATION_OF_DUTIES_VIOLATION: Underwriters cannot override their own loan application.');
    }

    // Overwrite Protection: Finalized decisions cannot be overridden without a new assessment cycle
    if (app.status === 'DECISION_RECORDED') {
      throw new Error('ALREADY_DECIDED: Underwriting decision has already been recorded and finalized. Overrides require a new assessment cycle.');
    }

    if (!params.overrideReason || params.overrideReason.trim().length < 10) {
      throw new Error('A substantive overrideReason (minimum 10 chars) is mandatory.');
    }

    const previousStatus = app.status;
    const previousOutcome = app.decisionOutcome || 'NONE';
    const newStatus: UnderwritingApplicationStatus =
      params.newRecommendation === 'APPROVE_RECOMMENDATION' || params.newRecommendation === 'DECLINE_RECOMMENDATION'
        ? 'UNDERWRITER_RECOMMENDED'
        : 'MANUAL_REVIEW';

    await db.query(
      `UPDATE underwriting_applications
       SET status = $1, decision_outcome = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3;`,
      [newStatus, params.newRecommendation, params.applicationId]
    );

    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, notes, action_payload
      ) VALUES ($1, 'OVERRIDE_RECORDED', $2, $3, $4, $5, $6, $7, $8);`,
      [
        params.applicationId,
        params.authorizedUserId,
        params.authorizedRole,
        previousStatus,
        newStatus,
        params.overrideReason,
        params.notes,
        JSON.stringify({
          originalOutcome: previousOutcome,
          overrideOutcome: params.newRecommendation,
        }),
      ]
    );

    const refreshed = await this.getApplication(params.applicationId, db);
    return { success: true, application: refreshed! };
  }

  /**
   * Records an explicit override with mandatory structured reason
   */
  public static async recordOverride(
    params: {
      applicationId: string;
      actorUserId: number;
      actorRole: string;
      originalOutcome: string;
      overriddenOutcome: string;
      reason: string;
      notes?: string;
    },
    dbClient?: DatabaseClient
  ): Promise<void> {
    const db = dbClient || (await getDb());

    const app = await this.getApplication(params.applicationId, db);
    if (app && app.authUserId === params.actorUserId) {
      throw new Error('SEGREGATION_OF_DUTIES_VIOLATION: Underwriters cannot override their own loan application.');
    }
    if (app && app.status === 'DECISION_RECORDED') {
      throw new Error('ALREADY_DECIDED: Underwriting decision has already been recorded and finalized.');
    }

    if (!params.reason || params.reason.trim().length < 10) {
      throw new Error('Validation Error: A substantive reason (minimum 10 characters) is required for underwriting overrides.');
    }

    await db.query(
      `INSERT INTO underwriting_review_events (
        application_id, action_type, actor_user_id, actor_role,
        previous_status, new_status, reason, notes, action_payload
      ) VALUES ($1, 'OVERRIDE_RECORDED', $2, $3, $4, $5, $6, $7, $8);`,
      [
        params.applicationId,
        params.actorUserId,
        params.actorRole,
        params.originalOutcome,
        params.overriddenOutcome,
        params.reason,
        params.notes || null,
        JSON.stringify({
          original: params.originalOutcome,
          override: params.overriddenOutcome,
        }),
      ]
    );
  }

  // ---------------------------------------------------------------------------
  // 5. HELPER MAPPERS
  // ---------------------------------------------------------------------------

  private static mapRowToApplication(r: any): UnderwritingApplication {
    return {
      id: r.id,
      authUserId: Number(r.auth_user_id),
      participantId: r.participant_id ? Number(r.participant_id) : undefined,
      financialProfileId: r.financial_profile_id || undefined,
      requestedAmountPaise: BigInt(r.requested_amount_paise),
      requestedTenureMonths: Number(r.requested_tenure_months),
      loanPurpose: r.loan_purpose,
      status: r.status,
      decisionOutcome: r.decision_outcome || undefined,
      policyVersionId: r.policy_version_id || undefined,
      existingP2pOutstandingPaise: r.existing_p2p_outstanding_paise ? BigInt(r.existing_p2p_outstanding_paise) : 0n,
      declaredOtherP2pOutstandingPaise: r.declared_other_p2p_outstanding_paise ? BigInt(r.declared_other_p2p_outstanding_paise) : 0n,
      totalProjectedP2pExposurePaise: r.total_projected_p2p_exposure_paise ? BigInt(r.total_projected_p2p_exposure_paise) : 0n,
      p2pCrossPlatformVerified: Boolean(r.p2p_cross_platform_verified),
      p2pDeclarationStatus: (r.p2p_declaration_status as P2pBorrowingDeclarationStatus) || 'PENDING_DECLARATION',
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    };
  }

  private static mapRowToAssessment(r: any): UnderwritingAssessment {
    return {
      id: r.id,
      applicationId: r.application_id,
      authUserId: Number(r.auth_user_id),
      policyVersionId: r.policy_version_id,
      assessmentVersion: Number(r.assessment_version),
      affordability: {
        totalVerifiedMonthlyIncomePaise: BigInt(r.total_verified_monthly_income_paise),
        totalOtherMonthlyIncomePaise: BigInt(r.total_other_income_paise),
        totalNetMonthlyIncomePaise:
          BigInt(r.total_verified_monthly_income_paise) + BigInt(r.total_other_income_paise),
        totalMonthlyExpensesPaise: BigInt(r.total_monthly_expenses_paise),
        existingMonthlyDebtObligationsPaise: BigInt(r.existing_monthly_debt_obligations_paise),
        currentDisposableIncomePaise: BigInt(r.current_disposable_income_paise),
        dtiRatioBps: Number(r.dti_ratio_bps),
        indicativeProposedMonthlyEmiPaise: BigInt(r.indicative_proposed_monthly_emi_paise),
        postLoanDtiRatioBps: Number(r.post_loan_dti_ratio_bps),
        postLoanDisposableIncomePaise: BigInt(r.post_loan_disposable_income_paise),
        isAffordable: BigInt(r.post_loan_disposable_income_paise) >= 0n && Number(r.post_loan_dti_ratio_bps) <= 6000,
        notes: [],
      },
      riskClassification: r.risk_classification,
      internalScore: r.internal_score ? Number(r.internal_score) : undefined,
      scoreLabel: r.score_label,
      ruleResults: typeof r.rule_results === 'string' ? JSON.parse(r.rule_results) : r.rule_results,
      positiveFactors: typeof r.positive_factors === 'string' ? JSON.parse(r.positive_factors) : r.positive_factors,
      negativeFactors: typeof r.negative_factors === 'string' ? JSON.parse(r.negative_factors) : r.negative_factors,
      missingInformation: typeof r.missing_information === 'string' ? JSON.parse(r.missing_information) : r.missing_information,
      recommendation: r.recommendation,
      isLatest: Boolean(r.is_latest),
      createdAt: new Date(r.created_at),
    };
  }
}
