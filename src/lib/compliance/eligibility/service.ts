// =============================================================================
// Participant Eligibility & Due Diligence Service
// Phase 24: Participant Due Diligence, KYC & Eligibility Enforcement
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 23(1): Mandatory Due Diligence of All Participants (Borrowers and Lenders)
//   - Paragraph 4(11): Customer Due Diligence (RBI KYC Master Direction, 2016)
//   - Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//   - Paragraph 26: Lender Aggregate Cap (₹10L without CA cert, ₹50L with CA cert)
//   - Paragraph 27: Borrower Aggregate Cap (₹10L across platforms)
//   - Paragraph 28: Single Lender-to-Same-Borrower Cap (₹50,000)
//   - Paragraph 29: Loan Tenure Cap (36 Months)
//   - Paragraph 34: Affirmative Lender Selection & Loan Formation Prerequisites
//
// Invariants:
//   - Eliminates status-only trust model (participants.status = 'ACTIVE' alone is insufficient).
//   - Inspects authoritative underlying records: customer_onboarding_applications, verification_cases,
//     identity_records, bank_accounts, borrower_profiles, and lender_profiles.
//   - Fail-closed decision model with explicit outcomes and versioned Board policies.
// =============================================================================

import { DatabaseClient, getDb } from '../../../db/client';
import { isProduction } from '../../../config/environment';
import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';
import { loadIncomeException, loadIncomeState } from '../../income/income-state';
import { EligibilityPolicyEngine } from './policy-engine';
import {
  EligibilityActionContext,
  EligibilityDecisionOutcome,
  EligibilityEvidenceSnapshot,
  EligibilityRuleEvaluation,
  ParticipantEligibilityResult,
} from './types';
import crypto from 'crypto';

export class ParticipantEligibilityService {
  /**
   * Helper to calculate age from birth date string or Date object.
   */
  public static calculateAge(birthDate: string | Date): number {
    const dob = new Date(birthDate);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age--;
    }
    return age;
  }

  /**
   * Evaluates comprehensive borrower due diligence, KYC, and Board-approved eligibility criteria.
   * Authoritative source for borrower eligibility across loan request, marketplace, and readiness gates.
   */
  public static async evaluateBorrowerEligibility(
    borrowerId: bigint,
    actionContext: EligibilityActionContext = 'GENERAL_ELIGIBILITY',
    dbClient?: DatabaseClient,
    options: { loanRequestId?: string | null } = {}
  ): Promise<ParticipantEligibilityResult> {
    const db = dbClient || (await getDb());
    const ruleEvaluations: EligibilityRuleEvaluation[] = [];
    const reasonCodes: string[] = [];
    const blockers: string[] = [];
    const auditCorrelationId = crypto.randomUUID();

    // 1. Fetch Participant Base Record (Acquires row lock to serialize concurrent evaluations and invalidations)
    const partRes = await db.query(
      `SELECT id, participant_type, status, mobile_number, email
       FROM participants
       WHERE id = $1::bigint
       FOR UPDATE;`,
      [borrowerId.toString()]
    );

    if (partRes.rows.length === 0) {
      return {
        participantId: borrowerId,
        participantRole: 'BORROWER',
        actionContext,
        decisionOutcome: 'INSUFFICIENT_EVIDENCE',
        isEligible: false,
        policyVersion: EligibilityPolicyEngine.DEFAULT_POLICY_VERSION,
        evaluatedAt: new Date().toISOString(),
        evidenceSnapshot: { participantStatus: 'NOT_FOUND' },
        ruleEvaluations: [
          {
            ruleId: 'RULE-PART-EXISTS',
            name: 'Participant Existence & Account Integrity',
            category: 'TECHNICAL_SECURITY',
            passed: false,
            reason: `Participant record ${borrowerId} does not exist in platform database.`,
          },
        ],
        reasonCodes: ['PARTICIPANT_NOT_FOUND'],
        blockers: [`Participant ${borrowerId} not found.`],
        auditCorrelationId,
      };
    }

    const participant = partRes.rows[0];
    const isBorrowerType = participant.participant_type === 'BORROWER';
    const isStatusActive = participant.status === 'ACTIVE';
    const isStatusRestricted = ['SUSPENDED', 'BLOCKED', 'DEACTIVATED'].includes(participant.status);

    ruleEvaluations.push({
      ruleId: 'RULE-PART-ROLE',
      name: 'Borrower Role Integrity',
      category: 'OPERATIONAL_CONTROL',
      passed: isBorrowerType,
      reason: isBorrowerType
        ? `Participant type '${participant.participant_type}' is valid.`
        : `Participant type '${participant.participant_type}' is not a valid Borrower.`,
    });
    if (!isBorrowerType) {
      reasonCodes.push('INVALID_ROLE');
      blockers.push(`Participant is not a borrower (role: ${participant.participant_type}).`);
    }

    ruleEvaluations.push({
      ruleId: 'RULE-PART-STATUS',
      name: 'Participant Operational State',
      category: 'OPERATIONAL_CONTROL',
      passed: !isStatusRestricted,
      reason: isStatusRestricted
        ? `Participant account is restricted (${participant.status}).`
        : `Participant account is in operational state (${participant.status}).`,
    });
    if (isStatusRestricted) {
      reasonCodes.push('PARTICIPANT_RESTRICTED');
      blockers.push(`Participant account is restricted (${participant.status}).`);
    }

    // 2. Fetch Onboarding Application Records
    const onbRes = await db.query(
      `SELECT id, status, current_stage, kyc_risk_category, completed_at
       FROM customer_onboarding_applications
       WHERE participant_id = $1::bigint
       ORDER BY created_at DESC LIMIT 1;`,
      [borrowerId.toString()]
    );
    const onboardingApp = onbRes.rows[0] || null;
    const hasOnboardingApp = !!onboardingApp;
    const isOnboardingVerified = hasOnboardingApp && onboardingApp.status === 'KYC_VERIFIED';
    const isOnboardingPending = hasOnboardingApp && ['KYC_PENDING', 'KYC_IN_PROGRESS', 'CONTACT_VERIFIED', 'REGISTRATION_STARTED'].includes(onboardingApp.status);
    const isOnboardingReviewRequired = hasOnboardingApp && ['KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS'].includes(onboardingApp.status);
    const isOnboardingRejected = hasOnboardingApp && onboardingApp.status === 'KYC_REJECTED';

    ruleEvaluations.push({
      ruleId: 'RULE-ONB-KYC',
      name: 'Customer Onboarding & CDD Application Completion',
      category: 'STATUTORY_REQUIREMENT',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 23(1) & Paragraph 4(11) (RBI KYC Master Direction 2016)',
      passed: isOnboardingVerified,
      reason: isOnboardingVerified
        ? `Customer onboarding application (ID: ${onboardingApp.id}) is verified (status: KYC_VERIFIED).`
        : hasOnboardingApp
        ? `Customer onboarding application (ID: ${onboardingApp.id}) status is '${onboardingApp.status}' (expected KYC_VERIFIED).`
        : 'Zero onboarding applications found for participant.',
      evidenceRef: onboardingApp ? `app_id:${onboardingApp.id}` : undefined,
    });
    if (!isOnboardingVerified) {
      if (!hasOnboardingApp) reasonCodes.push('NO_ONBOARDING_APPLICATION');
      else if (isOnboardingPending) reasonCodes.push('ONBOARDING_PENDING');
      else if (isOnboardingReviewRequired) reasonCodes.push('ONBOARDING_MANUAL_REVIEW_REQUIRED');
      else if (isOnboardingRejected) reasonCodes.push('ONBOARDING_REJECTED');
      else reasonCodes.push('ONBOARDING_INCOMPLETE');
      blockers.push(`Onboarding KYC status is '${onboardingApp?.status || 'MISSING'}'.`);
    }

    // 3. Fetch Verification Cases (PAN, Bank, CKYC)
    const casesRes = await db.query(
      `SELECT id, verification_type, status, review_status, input_identifier_masked, is_simulated, provider_name, updated_at
       FROM verification_cases
       WHERE participant_id = $1::bigint
          OR (participant_id IS NULL AND auth_user_id IN (SELECT id FROM auth_users WHERE participant_id = $1::bigint))
       ORDER BY updated_at DESC;`,
      [borrowerId.toString()]
    );
    const panCase = casesRes.rows.find((c: any) => c.verification_type === 'PAN');
    const bankCase = casesRes.rows.find((c: any) => c.verification_type === 'BANK_ACCOUNT');
    const ckycCase = casesRes.rows.find((c: any) => c.verification_type === 'CKYC');

    const isPanVerified = panCase && panCase.status === 'VERIFIED';
    const isPanExpired = panCase && panCase.status === 'EXPIRED';
    const isPanRejected = panCase && panCase.status === 'REJECTED';

    const isSimulatedKyc = Boolean(panCase?.is_simulated || bankCase?.is_simulated || ckycCase?.is_simulated);
    const isProdMode = isProduction() || RegulatoryExecutionGate.getEnvironment() === 'production';

    if (isSimulatedKyc && isProdMode) {
      ruleEvaluations.push({
        ruleId: 'RULE-KYC-NON-SIMULATED',
        name: 'Live Non-Simulated KYC Provider Verification',
        category: 'STATUTORY_REQUIREMENT',
        statutoryCitation: 'RBI KYC Master Direction 2016 & Information Technology Act 2000',
        passed: false,
        reason: 'Simulated KYC verification records detected in production execution mode. Live provider required.',
      });
      reasonCodes.push('SIMULATED_KYC_PROHIBITED_IN_PRODUCTION');
      blockers.push('Simulated KYC verification records are strictly prohibited in production.');
    }

    ruleEvaluations.push({
      ruleId: 'RULE-PAN-VERIFIED',
      name: 'PAN Identity Coordinate Verification',
      category: 'STATUTORY_REQUIREMENT',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 4(11) & Income Tax Act Section 139A',
      passed: Boolean(isPanVerified),
      reason: isPanVerified
        ? `PAN verification verified with masked coordinate ${panCase.input_identifier_masked}.`
        : panCase
        ? `PAN verification case status is '${panCase.status}'.`
        : 'Zero PAN verification cases found for participant.',
      evidenceRef: panCase ? `case_id:${panCase.id}` : undefined,
    });
    if (!isPanVerified) {
      if (isPanExpired) reasonCodes.push('PAN_EXPIRED');
      else if (isPanRejected) reasonCodes.push('PAN_REJECTED');
      else reasonCodes.push('PAN_UNVERIFIED');
      blockers.push(`PAN verification status is '${panCase?.status || 'MISSING'}'.`);
    }

    // Bank Account Verification
    const bankAcctRes = await db.query(
      `SELECT id, account_number_masked, ifsc_code, is_penny_drop_verified, verification_match_score
       FROM bank_accounts
       WHERE participant_id = $1::bigint
       ORDER BY created_at DESC LIMIT 1;`,
      [borrowerId.toString()]
    );
    const bankAccount = bankAcctRes.rows[0] || null;
    const isBankVerified =
      (bankCase && bankCase.status === 'VERIFIED') ||
      (bankAccount && bankAccount.is_penny_drop_verified === true);

    ruleEvaluations.push({
      ruleId: 'RULE-BANK-VERIFIED',
      name: 'Bank Account Penny-Drop Ownership Verification',
      category: 'OPERATIONAL_CONTROL',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 19 (Dual Escrow Servicing Norms)',
      passed: Boolean(isBankVerified),
      reason: isBankVerified
        ? `Bank account verified via penny drop (Account: ${bankAccount?.account_number_masked || 'VERIFIED'}).`
        : 'Bank account penny-drop verification not completed.',
      evidenceRef: bankAccount ? `bank_id:${bankAccount.id}` : bankCase ? `case_id:${bankCase.id}` : undefined,
    });
    if (!isBankVerified) {
      reasonCodes.push('BANK_ACCOUNT_UNVERIFIED');
      blockers.push('Bank account penny-drop ownership verification missing.');
    }

    // 4. Fetch Identity Records (Age & Legal Name)
    const idRecRes = await db.query(
      `SELECT id, full_legal_name, date_of_birth, pan_masked
       FROM identity_records
       WHERE participant_id = $1::bigint
       ORDER BY verified_at DESC LIMIT 1;`,
      [borrowerId.toString()]
    );
    const identityRecord = idRecRes.rows[0] || null;
    const ageYears = identityRecord?.date_of_birth
      ? this.calculateAge(identityRecord.date_of_birth)
      : undefined;

    // 5. Fetch Borrower Profile (Income, Employment, FOIR)
    const profileRes = await db.query(
      `SELECT participant_id, employment_type, verified_monthly_income_paise, calculated_foir_bps, bureau_score
       FROM borrower_profiles
       WHERE participant_id = $1::bigint;`,
      [borrowerId.toString()]
    );
    const profile = profileRes.rows[0] || null;
    // Phase 90: only a confirmed income check counts. Before migration 077 the stored figure is used as it was.
    const income = await loadIncomeState(db, borrowerId);
    const verifiedIncomePaise = income?.schemaReady ? income.verifiedPaise : profile?.verified_monthly_income_paise;
    const incomeException = verifiedIncomePaise ? null : await loadIncomeException(db, options.loanRequestId);

    // 6. Fetch Active Board-Approved Eligibility Policy
    let activePolicy: any = null;
    let policyEnginePassed = false;
    let policyBlockers: string[] = [];

    try {
      activePolicy = await EligibilityPolicyEngine.getActivePolicy(
        EligibilityPolicyEngine.DEFAULT_POLICY_VERSION,
        db
      );
      const policyEval = EligibilityPolicyEngine.evaluateBorrowerRules(
        activePolicy.borrowerRules,
        {
          ageYears,
          employmentType: profile?.employment_type,
          verifiedMonthlyIncomePaise: verifiedIncomePaise ? BigInt(verifiedIncomePaise) : undefined,
          incomeException: incomeException ? { declaredPaise: incomeException.declaredPaise, on: incomeException.on } : undefined,
          calculatedFoirBps: profile?.calculated_foir_bps,
          bureauScore: profile?.bureau_score ? Number(profile.bureau_score) : undefined,
          onboardingStatus: onboardingApp?.status,
          hasVerifiedPan: isPanVerified,
          hasVerifiedBank: isBankVerified,
        },
        activePolicy
      );
      policyEnginePassed = policyEval.passed;
      ruleEvaluations.push(...policyEval.evaluations);
      policyBlockers = policyEval.blockers;
      blockers.push(...policyBlockers);
    } catch (err: any) {
      policyEnginePassed = false;
      const policyErr = err.message || 'Failed to load Board-approved eligibility policy';
      ruleEvaluations.push({
        ruleId: 'RULE-POLICY-ACTIVE',
        name: 'Board-Approved Eligibility Policy Version Integrity',
        category: 'BOARD_APPROVED_POLICY',
        passed: false,
        reason: policyErr,
      });
      reasonCodes.push('POLICY_UNAVAILABLE');
      blockers.push(policyErr);
    }

    // 7. Synthesize Evidence Snapshot (Redacted, Zero Raw Documents/Unmasked PII)
    const evidenceSnapshot: EligibilityEvidenceSnapshot = {
      participantStatus: participant.status,
      onboardingApplicationId: onboardingApp ? Number(onboardingApp.id) : undefined,
      onboardingStatus: onboardingApp?.status,
      panCaseId: panCase?.id,
      panStatus: panCase?.status,
      panMasked: identityRecord?.pan_masked || panCase?.input_identifier_masked,
      panIsSimulated: panCase?.is_simulated ?? false,
      panProviderName: panCase?.provider_name,
      bankCaseId: bankCase?.id,
      bankStatus: bankCase?.status,
      bankAccountId: bankAccount ? Number(bankAccount.id) : undefined,
      isPennyDropVerified: bankAccount?.is_penny_drop_verified,
      bankIsSimulated: bankCase?.is_simulated ?? false,
      bankProviderName: bankCase?.provider_name,
      identityRecordId: identityRecord ? Number(identityRecord.id) : undefined,
      hasIdentityRecord: !!identityRecord,
      ckycCaseId: ckycCase?.id,
      ckycStatus: ckycCase?.status,
      ckycIsSimulated: ckycCase?.is_simulated ?? false,
      ckycProviderName: ckycCase?.provider_name,
      isSimulatedVerification: isSimulatedKyc,
      verificationMode: isProdMode ? 'LIVE_PRODUCTION' : 'SANDBOX_SIMULATED',
      policyApprovalStatus: activePolicy?.approvalStatus,
      isBoardApprovedPolicy: activePolicy?.isBoardApproved,
      isProductionAuthorizedPolicy: activePolicy?.isProductionAuthorized,
      provisionalNotice: activePolicy?.provisionalNotice,
    };

    // 8. Determine Final Decision Outcome (Fail-Closed Hierarchy)
    let decisionOutcome: EligibilityDecisionOutcome = 'INELIGIBLE';

    if (!isBorrowerType) {
      decisionOutcome = 'INELIGIBLE';
    } else if (isStatusRestricted) {
      decisionOutcome = 'RESTRICTED';
    } else if (isSimulatedKyc && isProdMode) {
      decisionOutcome = 'INSUFFICIENT_EVIDENCE';
    } else if (isPanExpired) {
      decisionOutcome = 'VERIFICATION_EXPIRED';
    } else if (isPanRejected || isOnboardingRejected) {
      decisionOutcome = 'INELIGIBLE';
    } else if (isOnboardingReviewRequired) {
      decisionOutcome = 'MANUAL_REVIEW_REQUIRED';
    } else if (!hasOnboardingApp || !identityRecord || !profile) {
      decisionOutcome = 'INSUFFICIENT_EVIDENCE';
    } else if (isOnboardingPending || !isPanVerified || !isBankVerified) {
      decisionOutcome = 'PENDING_VERIFICATION';
    } else if (!policyEnginePassed) {
      decisionOutcome = 'INELIGIBLE';
    } else if (
      isBorrowerType &&
      isStatusActive &&
      isOnboardingVerified &&
      isPanVerified &&
      isBankVerified &&
      policyEnginePassed &&
      blockers.length === 0
    ) {
      decisionOutcome = 'ELIGIBLE';
    }

    const isEligible = decisionOutcome === 'ELIGIBLE';
    const policyVersion = activePolicy?.policyVersion || EligibilityPolicyEngine.DEFAULT_POLICY_VERSION;
    const evaluatedAt = new Date().toISOString();

    // 9. Persist Authoritative Decision in Database
    // Set previous decisions for this participant and action context to is_latest = FALSE
    await db.query(
      `UPDATE participant_eligibility_decisions
       SET is_latest = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE participant_id = $1::bigint AND action_context = $2 AND is_latest = TRUE;`,
      [borrowerId.toString(), actionContext]
    );

    const insertRes = await db.query(
      `INSERT INTO participant_eligibility_decisions (
         participant_id,
         participant_role,
         action_context,
         decision_outcome,
         is_eligible,
         policy_version,
         is_latest,
         evidence_snapshot,
         rule_evaluations,
         reason_codes,
         blockers,
         evaluated_at,
         audit_correlation_id
       ) VALUES ($1::bigint, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, $10, $11, $12)
       RETURNING id, decision_uuid;`,
      [
        borrowerId.toString(),
        'BORROWER',
        actionContext,
        decisionOutcome,
        isEligible,
        policyVersion,
        JSON.stringify(evidenceSnapshot),
        JSON.stringify(ruleEvaluations),
        JSON.stringify(reasonCodes),
        JSON.stringify(blockers),
        evaluatedAt,
        auditCorrelationId,
      ]
    );

    const decisionRecord = insertRes.rows[0];

    // 10. Record Immutable Audit Event
    await db.query(
      `INSERT INTO participant_eligibility_audit_events (
         decision_id,
         participant_id,
         event_type,
         actor_role,
         from_outcome,
         to_outcome,
         reason,
         metadata
       ) VALUES ($1::bigint, $2::bigint, $3, $4, $5, $6, $7, $8);`,
      [
        decisionRecord.id,
        borrowerId.toString(),
        'ELIGIBILITY_EVALUATED',
        'SYSTEM_POLICY_ENGINE',
        'NONE',
        decisionOutcome,
        `Evaluated borrower eligibility for action '${actionContext}': Outcome = ${decisionOutcome}.`,
        JSON.stringify({
          actionContext,
          isEligible,
          policyVersion,
          auditCorrelationId,
        }),
      ]
    );

    return {
      decisionUuid: decisionRecord.decision_uuid,
      participantId: borrowerId,
      participantRole: 'BORROWER',
      actionContext,
      decisionOutcome,
      isEligible,
      policyVersion,
      evaluatedAt,
      evidenceSnapshot,
      ruleEvaluations,
      reasonCodes,
      blockers,
      auditCorrelationId,
    };
  }

  /**
   * Evaluates comprehensive lender due diligence, KYC, and statutory exposure limits under Paragraph 26.
   * Authoritative source for lender commitment creation, confirmation, and aggregation eligibility.
   */
  public static async evaluateLenderEligibility(
    lenderId: bigint,
    actionContext: EligibilityActionContext = 'GENERAL_ELIGIBILITY',
    proposedCommitmentPaise: bigint = 0n,
    dbClient?: DatabaseClient
  ): Promise<ParticipantEligibilityResult> {
    const db = dbClient || (await getDb());
    const ruleEvaluations: EligibilityRuleEvaluation[] = [];
    const reasonCodes: string[] = [];
    const blockers: string[] = [];
    const auditCorrelationId = crypto.randomUUID();

    // 1. Fetch Participant Base Record (Acquires row lock to serialize concurrent evaluations and invalidations)
    const partRes = await db.query(
      `SELECT id, participant_type, status, mobile_number, email
       FROM participants
       WHERE id = $1::bigint
       FOR UPDATE;`,
      [lenderId.toString()]
    );

    if (partRes.rows.length === 0) {
      return {
        participantId: lenderId,
        participantRole: 'INDIVIDUAL_LENDER',
        actionContext,
        decisionOutcome: 'INSUFFICIENT_EVIDENCE',
        isEligible: false,
        policyVersion: EligibilityPolicyEngine.DEFAULT_POLICY_VERSION,
        evaluatedAt: new Date().toISOString(),
        evidenceSnapshot: { participantStatus: 'NOT_FOUND' },
        ruleEvaluations: [
          {
            ruleId: 'RULE-PART-EXISTS',
            name: 'Participant Existence & Account Integrity',
            category: 'TECHNICAL_SECURITY',
            passed: false,
            reason: `Participant record ${lenderId} does not exist in platform database.`,
          },
        ],
        reasonCodes: ['PARTICIPANT_NOT_FOUND'],
        blockers: [`Participant ${lenderId} not found.`],
        auditCorrelationId,
      };
    }

    const participant = partRes.rows[0];
    const isLenderType =
      participant.participant_type === 'INDIVIDUAL_LENDER' ||
      participant.participant_type === 'INSTITUTIONAL_LENDER';
    const isStatusActive = participant.status === 'ACTIVE';
    const isStatusRestricted = ['SUSPENDED', 'BLOCKED', 'DEACTIVATED'].includes(participant.status);

    ruleEvaluations.push({
      ruleId: 'RULE-PART-ROLE',
      name: 'Lender Role Integrity',
      category: 'OPERATIONAL_CONTROL',
      passed: isLenderType,
      reason: isLenderType
        ? `Participant type '${participant.participant_type}' is valid lender.`
        : `Participant type '${participant.participant_type}' is not a valid Lender.`,
    });
    if (!isLenderType) {
      reasonCodes.push('INVALID_ROLE');
      blockers.push(`Participant is not a lender (role: ${participant.participant_type}).`);
    }

    ruleEvaluations.push({
      ruleId: 'RULE-PART-STATUS',
      name: 'Participant Operational State',
      category: 'OPERATIONAL_CONTROL',
      passed: !isStatusRestricted,
      reason: isStatusRestricted
        ? `Participant account is restricted (${participant.status}).`
        : `Participant account is in operational state (${participant.status}).`,
    });
    if (isStatusRestricted) {
      reasonCodes.push('PARTICIPANT_RESTRICTED');
      blockers.push(`Participant account is restricted (${participant.status}).`);
    }

    // 2. Fetch Onboarding Application Records
    const onbRes = await db.query(
      `SELECT id, status, current_stage, kyc_risk_category, completed_at
       FROM customer_onboarding_applications
       WHERE participant_id = $1::bigint
       ORDER BY created_at DESC LIMIT 1;`,
      [lenderId.toString()]
    );
    const onboardingApp = onbRes.rows[0] || null;
    const hasOnboardingApp = !!onboardingApp;
    const isOnboardingVerified = hasOnboardingApp && onboardingApp.status === 'KYC_VERIFIED';
    const isOnboardingPending = hasOnboardingApp && ['KYC_PENDING', 'KYC_IN_PROGRESS', 'CONTACT_VERIFIED', 'REGISTRATION_STARTED'].includes(onboardingApp.status);
    const isOnboardingReviewRequired = hasOnboardingApp && ['KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS'].includes(onboardingApp.status);
    const isOnboardingRejected = hasOnboardingApp && onboardingApp.status === 'KYC_REJECTED';

    ruleEvaluations.push({
      ruleId: 'RULE-ONB-KYC',
      name: 'Customer Onboarding & CDD Application Completion',
      category: 'STATUTORY_REQUIREMENT',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 23(1) & Paragraph 4(11) (RBI KYC Master Direction 2016)',
      passed: isOnboardingVerified,
      reason: isOnboardingVerified
        ? `Lender customer onboarding application (ID: ${onboardingApp.id}) is verified (status: KYC_VERIFIED).`
        : hasOnboardingApp
        ? `Lender customer onboarding application (ID: ${onboardingApp.id}) status is '${onboardingApp.status}' (expected KYC_VERIFIED).`
        : 'Zero onboarding applications found for lender participant.',
      evidenceRef: onboardingApp ? `app_id:${onboardingApp.id}` : undefined,
    });
    if (!isOnboardingVerified) {
      if (!hasOnboardingApp) reasonCodes.push('NO_ONBOARDING_APPLICATION');
      else if (isOnboardingPending) reasonCodes.push('ONBOARDING_PENDING');
      else if (isOnboardingReviewRequired) reasonCodes.push('ONBOARDING_MANUAL_REVIEW_REQUIRED');
      else if (isOnboardingRejected) reasonCodes.push('ONBOARDING_REJECTED');
      else reasonCodes.push('ONBOARDING_INCOMPLETE');
      blockers.push(`Lender onboarding KYC status is '${onboardingApp?.status || 'MISSING'}'.`);
    }

    // 3. Fetch Verification Cases (PAN, Bank)
    const casesRes = await db.query(
      `SELECT id, verification_type, status, review_status, input_identifier_masked, is_simulated, provider_name, updated_at
       FROM verification_cases
       WHERE participant_id = $1::bigint
          OR (participant_id IS NULL AND auth_user_id IN (SELECT id FROM auth_users WHERE participant_id = $1::bigint))
       ORDER BY updated_at DESC;`,
      [lenderId.toString()]
    );
    const panCase = casesRes.rows.find((c: any) => c.verification_type === 'PAN');
    const bankCase = casesRes.rows.find((c: any) => c.verification_type === 'BANK_ACCOUNT');

    const isPanVerified = panCase && panCase.status === 'VERIFIED';
    const isPanExpired = panCase && panCase.status === 'EXPIRED';
    const isPanRejected = panCase && panCase.status === 'REJECTED';

    const isSimulatedKyc = Boolean(panCase?.is_simulated || bankCase?.is_simulated);
    const isProdMode = isProduction() || RegulatoryExecutionGate.getEnvironment() === 'production';

    if (isSimulatedKyc && isProdMode) {
      ruleEvaluations.push({
        ruleId: 'RULE-KYC-NON-SIMULATED',
        name: 'Live Non-Simulated KYC Provider Verification',
        category: 'STATUTORY_REQUIREMENT',
        statutoryCitation: 'RBI KYC Master Direction 2016 & Information Technology Act 2000',
        passed: false,
        reason: 'Simulated KYC verification records detected in production execution mode. Live provider required.',
      });
      reasonCodes.push('SIMULATED_KYC_PROHIBITED_IN_PRODUCTION');
      blockers.push('Simulated KYC verification records are strictly prohibited in production.');
    }

    ruleEvaluations.push({
      ruleId: 'RULE-PAN-VERIFIED',
      name: 'PAN Identity Coordinate Verification',
      category: 'STATUTORY_REQUIREMENT',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 4(11) & Income Tax Act Section 139A',
      passed: Boolean(isPanVerified),
      reason: isPanVerified
        ? `PAN verification verified with masked coordinate ${panCase.input_identifier_masked}.`
        : panCase
        ? `PAN verification case status is '${panCase.status}'.`
        : 'Zero PAN verification cases found for lender participant.',
      evidenceRef: panCase ? `case_id:${panCase.id}` : undefined,
    });
    if (!isPanVerified) {
      if (isPanExpired) reasonCodes.push('PAN_EXPIRED');
      else if (isPanRejected) reasonCodes.push('PAN_REJECTED');
      else reasonCodes.push('PAN_UNVERIFIED');
      blockers.push(`Lender PAN verification status is '${panCase?.status || 'MISSING'}'.`);
    }

    // Bank Account Verification
    const bankAcctRes = await db.query(
      `SELECT id, account_number_masked, ifsc_code, is_penny_drop_verified
       FROM bank_accounts
       WHERE participant_id = $1::bigint
       ORDER BY created_at DESC LIMIT 1;`,
      [lenderId.toString()]
    );
    const bankAccount = bankAcctRes.rows[0] || null;
    const isBankVerified =
      (bankCase && bankCase.status === 'VERIFIED') ||
      (bankAccount && bankAccount.is_penny_drop_verified === true);

    ruleEvaluations.push({
      ruleId: 'RULE-BANK-VERIFIED',
      name: 'Lender Bank Account Ownership Verification',
      category: 'OPERATIONAL_CONTROL',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 19 (Dual Escrow Servicing Norms)',
      passed: Boolean(isBankVerified),
      reason: isBankVerified
        ? `Bank account verified via penny drop (Account: ${bankAccount?.account_number_masked || 'VERIFIED'}).`
        : 'Lender bank account penny-drop verification not completed.',
      evidenceRef: bankAccount ? `bank_id:${bankAccount.id}` : bankCase ? `case_id:${bankCase.id}` : undefined,
    });
    if (!isBankVerified) {
      reasonCodes.push('BANK_ACCOUNT_UNVERIFIED');
      blockers.push('Lender bank account penny-drop ownership verification missing.');
    }

    // 4. Fetch Identity Records (Age & Legal Name)
    const idRecRes = await db.query(
      `SELECT id, full_legal_name, date_of_birth, pan_masked
       FROM identity_records
       WHERE participant_id = $1::bigint
       ORDER BY verified_at DESC LIMIT 1;`,
      [lenderId.toString()]
    );
    const identityRecord = idRecRes.rows[0] || null;
    const ageYears = identityRecord?.date_of_birth
      ? this.calculateAge(identityRecord.date_of_birth)
      : undefined;

    // 5. Fetch Lender Profile & Exposure
    const lenderProfileRes = await db.query(
      `SELECT 
         participant_id, 
         declared_outside_p2p_exposure_paise, 
         active_platform_investments_paise, 
         unallocated_escrow_float_paise, 
         has_valid_ca_net_worth_cert, 
         ca_cert_verification_status, 
         ca_cert_verified_at
       FROM lender_profiles
       WHERE participant_id = $1::bigint;`,
      [lenderId.toString()]
    );
    const lenderProfile = lenderProfileRes.rows[0] || null;

    // Check CA verification case (Dual-Control Maker-Checker Gate)
    const caCaseRes = await db.query(
      `SELECT id, case_uuid, ca_certified_net_worth_paise, status, checker_decision, ca_cert_expiry_date
       FROM ca_certification_verification_cases
       WHERE lender_id = $1::bigint
       ORDER BY created_at DESC LIMIT 1;`,
      [lenderId.toString()]
    );
    const caCase = caCaseRes.rows[0] || null;
    const isCaCertExpired = caCase?.ca_cert_expiry_date
      ? new Date(caCase.ca_cert_expiry_date) < new Date()
      : false;
    const isNetWorthSufficient = caCase?.ca_certified_net_worth_paise
      ? BigInt(caCase.ca_certified_net_worth_paise) >= 500000000n // ₹50,00,000 statutory minimum
      : false;
    const hasValidCaCert =
      caCase !== null &&
      caCase.status === 'VERIFIED' &&
      caCase.checker_decision === 'APPROVED' &&
      !isCaCertExpired &&
      isNetWorthSufficient;

    const activeInvestmentsPaise = BigInt(lenderProfile?.active_platform_investments_paise || 0);
    const floatPaise = BigInt(lenderProfile?.unallocated_escrow_float_paise || 0);
    const declaredOutsidePaise = BigInt(lenderProfile?.declared_outside_p2p_exposure_paise || 0);
    const totalProjectedExposurePaise =
      activeInvestmentsPaise + floatPaise + declaredOutsidePaise + proposedCommitmentPaise;

    // 6. Evaluate Policy Engine
    let activePolicy: any = null;
    let policyEnginePassed = false;
    let policyBlockers: string[] = [];

    try {
      activePolicy = await EligibilityPolicyEngine.getActivePolicy(
        EligibilityPolicyEngine.DEFAULT_POLICY_VERSION,
        db
      );
      const policyEval = EligibilityPolicyEngine.evaluateLenderRules(
        activePolicy.lenderRules,
        {
          ageYears,
          onboardingStatus: onboardingApp?.status,
          hasVerifiedPan: isPanVerified,
          hasVerifiedBank: isBankVerified,
          projectedP2pExposurePaise: totalProjectedExposurePaise,
          hasValidCaNetWorthCert: hasValidCaCert,
        },
        activePolicy
      );
      policyEnginePassed = policyEval.passed;
      ruleEvaluations.push(...policyEval.evaluations);
      policyBlockers = policyEval.blockers;
      blockers.push(...policyBlockers);
    } catch (err: any) {
      policyEnginePassed = false;
      const policyErr = err.message || 'Failed to load Board-approved eligibility policy';
      ruleEvaluations.push({
        ruleId: 'RULE-POLICY-ACTIVE',
        name: 'Board-Approved Eligibility Policy Version Integrity',
        category: 'BOARD_APPROVED_POLICY',
        passed: false,
        reason: policyErr,
      });
      reasonCodes.push('POLICY_UNAVAILABLE');
      blockers.push(policyErr);
    }

    // 7. Evidence Snapshot
    const evidenceSnapshot: EligibilityEvidenceSnapshot = {
      participantStatus: participant.status,
      onboardingApplicationId: onboardingApp ? Number(onboardingApp.id) : undefined,
      onboardingStatus: onboardingApp?.status,
      panCaseId: panCase?.id,
      panStatus: panCase?.status,
      panMasked: identityRecord?.pan_masked || panCase?.input_identifier_masked,
      panIsSimulated: panCase?.is_simulated ?? false,
      panProviderName: panCase?.provider_name,
      bankCaseId: bankCase?.id,
      bankStatus: bankCase?.status,
      bankAccountId: bankAccount ? Number(bankAccount.id) : undefined,
      isPennyDropVerified: bankAccount?.is_penny_drop_verified,
      bankIsSimulated: bankCase?.is_simulated ?? false,
      bankProviderName: bankCase?.provider_name,
      identityRecordId: identityRecord ? Number(identityRecord.id) : undefined,
      hasIdentityRecord: !!identityRecord,
      caCertificationCaseId: caCase ? Number(caCase.id) : undefined,
      caCertStatus: caCase?.status || lenderProfile?.ca_cert_verification_status,
      caCertifiedNetWorthPaise: caCase?.ca_certified_net_worth_paise
        ? caCase.ca_certified_net_worth_paise.toString()
        : undefined,
      isSimulatedVerification: isSimulatedKyc,
      verificationMode: isProdMode ? 'LIVE_PRODUCTION' : 'SANDBOX_SIMULATED',
      policyApprovalStatus: activePolicy?.approvalStatus,
      isBoardApprovedPolicy: activePolicy?.isBoardApproved,
      isProductionAuthorizedPolicy: activePolicy?.isProductionAuthorized,
      provisionalNotice: activePolicy?.provisionalNotice,
    };

    // 8. Outcome Determination
    let decisionOutcome: EligibilityDecisionOutcome = 'INELIGIBLE';

    if (!isLenderType) {
      decisionOutcome = 'INELIGIBLE';
    } else if (isStatusRestricted) {
      decisionOutcome = 'RESTRICTED';
    } else if (isSimulatedKyc && isProdMode) {
      decisionOutcome = 'INSUFFICIENT_EVIDENCE';
    } else if (isPanExpired || (caCase && isCaCertExpired && totalProjectedExposurePaise > 100000000n)) {
      decisionOutcome = 'VERIFICATION_EXPIRED';
    } else if (isPanRejected || isOnboardingRejected) {
      decisionOutcome = 'INELIGIBLE';
    } else if (isOnboardingReviewRequired) {
      decisionOutcome = 'MANUAL_REVIEW_REQUIRED';
    } else if (!hasOnboardingApp || !identityRecord || !lenderProfile) {
      decisionOutcome = 'INSUFFICIENT_EVIDENCE';
    } else if (isOnboardingPending || !isPanVerified || !isBankVerified) {
      decisionOutcome = 'PENDING_VERIFICATION';
    } else if (!policyEnginePassed) {
      decisionOutcome = 'INELIGIBLE';
    } else if (
      isLenderType &&
      isStatusActive &&
      isOnboardingVerified &&
      isPanVerified &&
      isBankVerified &&
      policyEnginePassed &&
      blockers.length === 0
    ) {
      decisionOutcome = 'ELIGIBLE';
    }

    const isEligible = decisionOutcome === 'ELIGIBLE';
    const policyVersion = activePolicy?.policyVersion || EligibilityPolicyEngine.DEFAULT_POLICY_VERSION;
    const evaluatedAt = new Date().toISOString();

    // 9. Persist Decision
    await db.query(
      `UPDATE participant_eligibility_decisions
       SET is_latest = FALSE, updated_at = CURRENT_TIMESTAMP
       WHERE participant_id = $1::bigint AND action_context = $2 AND is_latest = TRUE;`,
      [lenderId.toString(), actionContext]
    );

    const insertRes = await db.query(
      `INSERT INTO participant_eligibility_decisions (
         participant_id,
         participant_role,
         action_context,
         decision_outcome,
         is_eligible,
         policy_version,
         is_latest,
         evidence_snapshot,
         rule_evaluations,
         reason_codes,
         blockers,
         evaluated_at,
         audit_correlation_id
       ) VALUES ($1::bigint, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, $10, $11, $12)
       RETURNING id, decision_uuid;`,
      [
        lenderId.toString(),
        participant.participant_type,
        actionContext,
        decisionOutcome,
        isEligible,
        policyVersion,
        JSON.stringify(evidenceSnapshot),
        JSON.stringify(ruleEvaluations),
        JSON.stringify(reasonCodes),
        JSON.stringify(blockers),
        evaluatedAt,
        auditCorrelationId,
      ]
    );

    const decisionRecord = insertRes.rows[0];

    // 10. Audit Event
    await db.query(
      `INSERT INTO participant_eligibility_audit_events (
         decision_id,
         participant_id,
         event_type,
         actor_role,
         from_outcome,
         to_outcome,
         reason,
         metadata
       ) VALUES ($1::bigint, $2::bigint, $3, $4, $5, $6, $7, $8);`,
      [
        decisionRecord.id,
        lenderId.toString(),
        'ELIGIBILITY_EVALUATED',
        'SYSTEM_POLICY_ENGINE',
        'NONE',
        decisionOutcome,
        `Evaluated lender eligibility for action '${actionContext}': Outcome = ${decisionOutcome}.`,
        JSON.stringify({
          actionContext,
          isEligible,
          policyVersion,
          totalProjectedExposurePaise: totalProjectedExposurePaise.toString(),
          auditCorrelationId,
        }),
      ]
    );

    return {
      decisionUuid: decisionRecord.decision_uuid,
      participantId: lenderId,
      participantRole: participant.participant_type,
      actionContext,
      decisionOutcome,
      isEligible,
      policyVersion,
      evaluatedAt,
      evidenceSnapshot,
      ruleEvaluations,
      reasonCodes,
      blockers,
      auditCorrelationId,
    };
  }

  /**
   * Safely invalidates active eligibility decisions when material participant information changes
   * (e.g. KYC revoked, PAN expired, account suspended, consent withdrawn).
   * Automatically invalidates affected active readiness evaluations or commitment drafts.
   */
  public static async invalidateParticipantEligibility(
    participantId: bigint,
    reason: string,
    actorUserId?: bigint,
    dbClient?: DatabaseClient
  ): Promise<void> {
    const db = dbClient || (await getDb());

    // Acquire row-level lock on participant to serialize concurrent state transitions
    await db.query(
      `SELECT id, participant_type FROM participants WHERE id = $1::bigint FOR UPDATE;`,
      [participantId.toString()]
    );

    // 1. Mark latest eligibility decisions as revoked
    const updateDecRes = await db.query(
      `UPDATE participant_eligibility_decisions
       SET is_latest = FALSE,
           is_revoked = TRUE,
           revocation_reason = $2,
           revoked_at = CURRENT_TIMESTAMP,
           revoked_by_user_id = $3::bigint,
           updated_at = CURRENT_TIMESTAMP
       WHERE participant_id = $1::bigint AND is_latest = TRUE
       RETURNING id, action_context, participant_role;`,
      [participantId.toString(), reason, actorUserId ? actorUserId.toString() : null]
    );

    for (const dec of updateDecRes.rows) {
      await db.query(
        `INSERT INTO participant_eligibility_audit_events (
           decision_id,
           participant_id,
           event_type,
           actor_user_id,
           actor_role,
           from_outcome,
           to_outcome,
           reason,
           metadata
         ) VALUES ($1::bigint, $2::bigint, $3, $4::bigint, $5, $6, $7, $8, $9);`,
        [
          dec.id,
          participantId.toString(),
          'ELIGIBILITY_INVALIDATED',
          actorUserId ? actorUserId.toString() : null,
          actorUserId ? 'OPERATIONS_OFFICER' : 'SYSTEM',
          'ELIGIBLE',
          'VERIFICATION_REVOKED',
          reason,
          JSON.stringify({ actionContext: dec.action_context, participantRole: dec.participant_role }),
        ]
      );
    }

    // 2. Cascade invalidation: If participant is a borrower with active readiness evaluations
    const readinessRes = await db.query(
      `SELECT id, evaluation_uuid, readiness_status
       FROM loan_formation_readiness_evaluations
       WHERE borrower_id = $1::bigint AND readiness_status IN ('EVALUATING', 'FORMATION_READY');`,
      [participantId.toString()]
    );

    for (const evalRow of readinessRes.rows) {
      await db.query(
        `UPDATE loan_formation_readiness_evaluations
         SET readiness_status = 'REVOKED',
             is_formation_ready = FALSE,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1::bigint;`,
        [evalRow.id]
      );

      await db.query(
        `INSERT INTO loan_formation_readiness_audit_events (
           evaluation_id,
           evaluation_uuid,
           event_type,
           actor_user_id,
           actor_role,
           from_status,
           to_status,
           notes
         ) VALUES ($1::bigint, $2, $3, $4::bigint, $5, $6, $7, $8);`,
        [
          evalRow.id,
          evalRow.evaluation_uuid,
          'READINESS_REVOKED',
          actorUserId ? actorUserId.toString() : null,
          'SYSTEM_ELIGIBILITY_WATCHDOG',
          evalRow.readiness_status,
          'REVOKED',
          `Readiness revoked due to borrower eligibility invalidation: ${reason}`,
        ]
      );
    }

    // 3. Cascade invalidation: If participant is a lender with pending commitments
    const cancelReason = `Lender eligibility invalidated: ${reason}`;
    await db.query(
      `UPDATE lender_commitments
       SET status = 'WITHDRAWN',
           cancellation_reason = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE lender_id = $1::bigint AND status IN ('DRAFT', 'CONFIRMED');`,
      [participantId.toString(), cancelReason]
    );
  }

  /**
   * Retrieves the latest eligibility decision for a participant.
   */
  public static async getLatestEligibilityDecision(
    participantId: bigint,
    actionContext?: EligibilityActionContext,
    dbClient?: DatabaseClient
  ): Promise<ParticipantEligibilityResult | null> {
    const db = dbClient || (await getDb());
    let query = `
      SELECT 
        id, 
        decision_uuid, 
        participant_id, 
        participant_role, 
        action_context, 
        decision_outcome, 
        is_eligible, 
        policy_version, 
        evidence_snapshot, 
        rule_evaluations, 
        reason_codes, 
        blockers, 
        evaluated_at, 
        expires_at, 
        audit_correlation_id
      FROM participant_eligibility_decisions
      WHERE participant_id = $1::bigint AND is_latest = TRUE
    `;
    const params: any[] = [participantId.toString()];

    if (actionContext) {
      query += ` AND action_context = $2`;
      params.push(actionContext);
    }
    query += ` ORDER BY evaluated_at DESC LIMIT 1;`;

    const res = await db.query(query, params);
    if (res.rows.length === 0) return null;

    const row = res.rows[0];
    return {
      decisionUuid: row.decision_uuid,
      participantId: BigInt(row.participant_id),
      participantRole: row.participant_role,
      actionContext: row.action_context,
      decisionOutcome: row.decision_outcome,
      isEligible: row.is_eligible,
      policyVersion: row.policy_version,
      evaluatedAt: row.evaluated_at,
      expiresAt: row.expires_at,
      evidenceSnapshot: typeof row.evidence_snapshot === 'string' ? JSON.parse(row.evidence_snapshot) : row.evidence_snapshot,
      ruleEvaluations: typeof row.rule_evaluations === 'string' ? JSON.parse(row.rule_evaluations) : row.rule_evaluations,
      reasonCodes: typeof row.reason_codes === 'string' ? JSON.parse(row.reason_codes) : row.reason_codes,
      blockers: typeof row.blockers === 'string' ? JSON.parse(row.blockers) : row.blockers,
      auditCorrelationId: row.audit_correlation_id,
    };
  }
}
