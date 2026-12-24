// =============================================================================
// Board-Approved Eligibility Policy Engine
// Phase 24: Participant Due Diligence, KYC & Eligibility Enforcement
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//
// Invariants:
//   - Policy versioning is strictly enforced; decisions record the exact policy version used.
//   - Missing or inactive policy fails closed with INSUFFICIENT_EVIDENCE / INELIGIBLE.
//   - Clear distinction between Statutory Requirements (Category A) and
//     Board-Approved Policies (Category B).
// =============================================================================

import { DatabaseClient, getDb } from '../../../db/client';
import { isProduction } from '../../../config/environment';
import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';
import {
  BoardApprovedPolicyRecord,
  BorrowerPolicyRules,
  LenderPolicyRules,
  EligibilityRuleEvaluation,
  RuleCategory,
} from './types';

export class EligibilityPolicyEngine {
  public static readonly DEFAULT_POLICY_VERSION = 'BANKSCART_POLICY_2025_V1';

  /**
   * Retrieves the active Board-Approved Eligibility Policy or a specific version.
   * Fails closed if policy cannot be located or is inactive.
   */
  public static async getActivePolicy(
    policyVersion: string = this.DEFAULT_POLICY_VERSION,
    dbClient?: DatabaseClient
  ): Promise<BoardApprovedPolicyRecord> {
    const db = dbClient || (await getDb());
    const res = await db.query(
      `SELECT 
         id, 
         policy_uuid, 
         policy_version, 
         policy_name, 
         approval_status,
         is_board_approved,
         is_production_authorized,
         provisional_notice,
         approval_evidence_uri,
         borrower_rules, 
         lender_rules, 
         board_approval_reference, 
         board_approval_date, 
         effective_from, 
         effective_to, 
         is_active, 
         maker_user_id, 
         checker_user_id
       FROM participant_eligibility_policies
       WHERE policy_version = $1 AND is_active = TRUE;`,
      [policyVersion]
    );

    if (res.rows.length === 0) {
      throw new Error(
        `Board-approved eligibility policy version '${policyVersion}' is inactive or not found. Fail-closed: Cannot evaluate eligibility without valid policy.`
      );
    }

    const row = res.rows[0];
    return {
      id: Number(row.id),
      policyUuid: row.policy_uuid,
      policyVersion: row.policy_version,
      policyName: row.policy_name,
      approvalStatus: row.approval_status || 'PROVISIONAL',
      isBoardApproved: Boolean(row.is_board_approved),
      isProductionAuthorized: Boolean(row.is_production_authorized),
      provisionalNotice: row.provisional_notice || undefined,
      approvalEvidenceUri: row.approval_evidence_uri || undefined,
      borrowerRules: typeof row.borrower_rules === 'string' ? JSON.parse(row.borrower_rules) : row.borrower_rules,
      lenderRules: typeof row.lender_rules === 'string' ? JSON.parse(row.lender_rules) : row.lender_rules,
      boardApprovalReference: row.board_approval_reference,
      boardApprovalDate: row.board_approval_date,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      isActive: row.is_active,
      makerUserId: row.maker_user_id ? Number(row.maker_user_id) : undefined,
      checkerUserId: row.checker_user_id ? Number(row.checker_user_id) : undefined,
    };
  }

  /**
   * Evaluates Board-Approved Borrower Eligibility Rules (RBI Paragraph 32(1)).
   */
  public static evaluateBorrowerRules(
    rules: BorrowerPolicyRules,
    borrowerData: {
      ageYears?: number;
      employmentType?: string;
      verifiedMonthlyIncomePaise?: bigint;
      /** Phase 90: a checker approved this loan request without an income check and recorded why. */
      incomeException?: { declaredPaise: bigint | null; on: string };
      calculatedFoirBps?: number;
      bureauScore?: number;
      onboardingStatus?: string;
      hasVerifiedPan?: boolean;
      hasVerifiedBank?: boolean;
      hasP2pDeclaration?: boolean;
    },
    policyRecord?: Partial<BoardApprovedPolicyRecord>
  ): { passed: boolean; evaluations: EligibilityRuleEvaluation[]; blockers: string[] } {
    // Fail-closed in live production if policy is unapproved or provisional
    if (
      (isProduction() || RegulatoryExecutionGate.getEnvironment() === 'production') &&
      policyRecord &&
      (!policyRecord.isBoardApproved || !policyRecord.isProductionAuthorized)
    ) {
      throw new Error(
        `PROVISIONAL_POLICY_NOT_PERMITTED_IN_PRODUCTION: Policy '${policyRecord.policyVersion || 'PROVISIONAL'}' is provisional and not authorized for live production operations.`
      );
    }

    const isProvisional = policyRecord?.isBoardApproved === false;
    const policyCategory: RuleCategory = isProvisional ? 'PROVISIONAL_INTERNAL_POLICY' : 'BOARD_APPROVED_POLICY';
    const policyCitation = isProvisional
      ? 'RBI NBFC-P2P Directions 2025 Paragraph 32(1) (Provisional Sandbox Threshold — Pending Formal Board Approval)'
      : 'RBI NBFC-P2P Directions 2025 Paragraph 32(1) (Board-Approved Participant Eligibility Criteria)';

    const evaluations: EligibilityRuleEvaluation[] = [];
    const blockers: string[] = [];

    // Rule 1: Minimum Age
    const minAge = rules.min_age_years || 21;
    const isAgeValid = borrowerData.ageYears !== undefined && borrowerData.ageYears >= minAge;
    evaluations.push({
      ruleId: 'RULE-BRW-AGE',
      name: `Minimum Borrower Age (${isProvisional ? 'Provisional' : 'Board'} Policy: >= ${minAge} years)`,
      category: policyCategory,
      statutoryCitation: policyCitation,
      passed: isAgeValid,
      reason: isAgeValid
        ? `Borrower age (${borrowerData.ageYears} years) satisfies ${isProvisional ? 'provisional' : 'Board'} minimum of ${minAge} years.`
        : `Borrower age (${borrowerData.ageYears ?? 'UNKNOWN'}) does not meet ${isProvisional ? 'provisional' : 'Board'} minimum of ${minAge} years.`,
    });
    if (!isAgeValid) blockers.push(`RULE-BRW-AGE: Age under policy minimum of ${minAge} years.`);

    // Rule 2: Employment Type
    const allowedTypes = rules.allowed_employment_types || ['SALARIED', 'SELF_EMPLOYED_PROFESSIONAL', 'BUSINESS_OWNER'];
    const isEmpValid = !!borrowerData.employmentType && allowedTypes.includes(borrowerData.employmentType);
    evaluations.push({
      ruleId: 'RULE-BRW-EMP',
      name: 'Eligible Employment Category',
      category: policyCategory,
      statutoryCitation: policyCitation,
      passed: isEmpValid,
      reason: isEmpValid
        ? `Employment category '${borrowerData.employmentType}' is approved by ${isProvisional ? 'provisional' : 'Board'} policy.`
        : `Employment category '${borrowerData.employmentType || 'UNSPECIFIED'}' is not approved by ${isProvisional ? 'provisional' : 'Board'} policy.`,
    });
    if (!isEmpValid) blockers.push(`RULE-BRW-EMP: Employment type '${borrowerData.employmentType}' not approved.`);

    // Rule 3: Minimum Verified Income
    const minIncome = BigInt(rules.min_verified_monthly_income_paise || 1500000);
    const incomePaise = borrowerData.verifiedMonthlyIncomePaise || 0n;
    const exception = borrowerData.verifiedMonthlyIncomePaise ? undefined : borrowerData.incomeException;
    const isException = Boolean(exception && (exception.declaredPaise || 0n) >= minIncome);
    const isIncomeValid = incomePaise >= minIncome || isException;
    evaluations.push({
      ruleId: 'RULE-BRW-INCOME',
      name: `Minimum Verified Monthly Income (${isProvisional ? 'Provisional' : 'Board'} Policy: >= ₹${Number(minIncome / 100n).toLocaleString('en-IN')})`,
      category: policyCategory,
      statutoryCitation: policyCitation,
      passed: isIncomeValid,
      reason: isException
        ? `Income is declared by the borrower and was not checked. A checker approved this loan request as an exception on ${exception!.on} and recorded the reason.`
        : !borrowerData.verifiedMonthlyIncomePaise
        ? 'Monthly income has not been checked by staff. Finish the income check on the underwriting page.'
        : isIncomeValid
        ? `Verified monthly income meets ${isProvisional ? 'provisional' : 'Board'} minimum threshold of ₹${Number(minIncome / 100n).toLocaleString('en-IN')}.`
        : `Verified monthly income is below ${isProvisional ? 'provisional' : 'Board'} threshold of ₹${Number(minIncome / 100n).toLocaleString('en-IN')}.`,
    });
    if (!isIncomeValid) {
      blockers.push(borrowerData.verifiedMonthlyIncomePaise
        ? `RULE-BRW-INCOME: Verified monthly income below threshold.`
        : `RULE-BRW-INCOME: Monthly income has not been checked by staff.`);
    }

    // Rule 4: Maximum FOIR
    const maxFoirBps = rules.max_foir_bps || 6500;
    const foirBps = borrowerData.calculatedFoirBps !== undefined ? borrowerData.calculatedFoirBps : 0;
    const isFoirValid = foirBps <= maxFoirBps;
    evaluations.push({
      ruleId: 'RULE-BRW-FOIR',
      name: `Fixed Obligation to Income Ratio (FOIR <= ${(maxFoirBps / 100).toFixed(2)}%)`,
      category: policyCategory,
      statutoryCitation: policyCitation,
      passed: isFoirValid,
      reason: isFoirValid
        ? `Calculated FOIR is within ${isProvisional ? 'provisional' : 'Board'} policy limit of ${(maxFoirBps / 100).toFixed(2)}%.`
        : `Calculated FOIR exceeds ${isProvisional ? 'provisional' : 'Board'} limit of ${(maxFoirBps / 100).toFixed(2)}%.`,
    });
    if (!isFoirValid) blockers.push(`RULE-BRW-FOIR: FOIR exceeds Board limit of ${(maxFoirBps / 100).toFixed(2)}%.`);

    // Rule 5: Minimum Bureau Score (Phase 19 Underwriting Baseline)
    const minBureauScore = rules.min_bureau_score || 620;
    const bureauScore = borrowerData.bureauScore ?? 0;
    const isBureauValid = bureauScore >= minBureauScore;
    evaluations.push({
      ruleId: 'RULE-BRW-BUREAU',
      name: `Credit Bureau Score Threshold (>= ${minBureauScore})`,
      category: policyCategory,
      statutoryCitation: isProvisional
        ? 'RBI NBFC-P2P Directions 2025 Paragraph 32(1) (Provisional Underwriting Baseline) & CICRA Act 2005'
        : 'RBI NBFC-P2P Directions 2025 Paragraph 32(1) & CICRA Act 2005 Section 17',
      passed: isBureauValid,
      reason: isBureauValid
        ? `Bureau score meets credit underwriting threshold of ${minBureauScore}.`
        : `Bureau score (${borrowerData.bureauScore ?? 'UNAVAILABLE'}) is below minimum requirement of ${minBureauScore}.`,
    });
    if (!isBureauValid) blockers.push(`RULE-BRW-BUREAU: Credit bureau score below ${minBureauScore}.`);

    const passed = evaluations.every((e) => e.passed);
    return { passed, evaluations, blockers };
  }

  /**
   * Evaluates Board-Approved Lender Eligibility Rules (RBI Paragraph 32(1) & Paragraph 26).
   */
  public static evaluateLenderRules(
    rules: LenderPolicyRules,
    lenderData: {
      ageYears?: number;
      onboardingStatus?: string;
      hasVerifiedPan?: boolean;
      hasVerifiedBank?: boolean;
      projectedP2pExposurePaise?: bigint;
      hasValidCaNetWorthCert?: boolean;
    },
    policyRecord?: Partial<BoardApprovedPolicyRecord>
  ): { passed: boolean; evaluations: EligibilityRuleEvaluation[]; blockers: string[] } {
    // Fail-closed in live production if policy is unapproved or provisional
    if (
      (isProduction() || RegulatoryExecutionGate.getEnvironment() === 'production') &&
      policyRecord &&
      (!policyRecord.isBoardApproved || !policyRecord.isProductionAuthorized)
    ) {
      throw new Error(
        `PROVISIONAL_POLICY_NOT_PERMITTED_IN_PRODUCTION: Policy '${policyRecord.policyVersion || 'PROVISIONAL'}' is provisional and not authorized for live production operations.`
      );
    }

    const isProvisional = policyRecord?.isBoardApproved === false;
    const policyCategory: RuleCategory = isProvisional ? 'PROVISIONAL_INTERNAL_POLICY' : 'BOARD_APPROVED_POLICY';
    const policyCitation = isProvisional
      ? 'RBI NBFC-P2P Directions 2025 Paragraph 32(1) (Provisional Sandbox Threshold — Pending Formal Board Approval)'
      : 'RBI NBFC-P2P Directions 2025 Paragraph 32(1) (Board-Approved Participant Eligibility Criteria)';

    const evaluations: EligibilityRuleEvaluation[] = [];
    const blockers: string[] = [];

    // Rule 1: Minimum Age
    const minAge = rules.min_age_years || 18;
    const isAgeValid = lenderData.ageYears !== undefined && lenderData.ageYears >= minAge;
    evaluations.push({
      ruleId: 'RULE-LND-AGE',
      name: `Minimum Lender Age (${isProvisional ? 'Provisional' : 'Board'} Policy: >= ${minAge} years)`,
      category: policyCategory,
      statutoryCitation: policyCitation,
      passed: isAgeValid,
      reason: isAgeValid
        ? `Lender age (${lenderData.ageYears} years) satisfies ${isProvisional ? 'provisional' : 'Board'} minimum of ${minAge} years.`
        : `Lender age (${lenderData.ageYears ?? 'UNKNOWN'}) does not meet ${isProvisional ? 'provisional' : 'Board'} minimum of ${minAge} years.`,
    });
    if (!isAgeValid) blockers.push(`RULE-LND-AGE: Age under Board policy minimum of ${minAge} years.`);

    // Rule 2: Statutory Aggregate Limit & CA Certificate (RBI Paragraph 26)
    const exposurePaise = lenderData.projectedP2pExposurePaise || 0n;
    const TEN_LAKHS_PAISE = 100000000n; // ₹10,00,000
    const FIFTY_LAKHS_PAISE = 500000000n; // ₹50,00,000

    let isCapValid = true;
    let capReason = '';

    if (exposurePaise > FIFTY_LAKHS_PAISE) {
      isCapValid = false;
      capReason = `Projected exposure of ₹${Number(exposurePaise / 100n).toLocaleString('en-IN')} exceeds absolute statutory cap of ₹50,00,000 under RBI Paragraph 26.`;
    } else if (exposurePaise > TEN_LAKHS_PAISE && !lenderData.hasValidCaNetWorthCert) {
      isCapValid = false;
      capReason = `Projected exposure of ₹${Number(exposurePaise / 100n).toLocaleString('en-IN')} exceeds ₹10,00,000 without mandatory practicing CA net-worth certificate under RBI Paragraph 26.`;
    } else {
      capReason = `Exposure of ₹${Number(exposurePaise / 100n).toLocaleString('en-IN')} complies with Paragraph 26 statutory limits.`;
    }

    evaluations.push({
      ruleId: 'RULE-LND-CAP',
      name: 'Lender Statutory Aggregate Exposure Limit & CA Net-Worth Adherence',
      category: 'STATUTORY_REQUIREMENT',
      statutoryCitation: 'RBI NBFC-P2P Directions 2025 Paragraph 26 (Aggregate Limits Across P2P Platforms)',
      passed: isCapValid,
      reason: capReason,
    });
    if (!isCapValid) blockers.push(`RULE-LND-CAP: ${capReason}`);

    const passed = evaluations.every((e) => e.passed);
    return { passed, evaluations, blockers };
  }
}
