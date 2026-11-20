// =============================================================================
// Bankscart Explainable Underwriting Rule Engine
// Phase 19: Versioned Policies, Deterministic Scoring, Knockouts & Explainability
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
//                      Responsible Lending Conduct & Fair Practices Code
// =============================================================================

import { Money } from '../financial/money';
import {
  BorrowerFinancialProfile,
  AffordabilityMetrics,
  UnderwritingPolicy,
  RuleEvaluationResult,
  RiskClassification,
  UnderwritingRecommendation,
} from './types';

export interface EvaluationInput {
  profile: BorrowerFinancialProfile;
  affordability: AffordabilityMetrics;
  policy: UnderwritingPolicy;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  kycVerified: boolean;
  bankVerified: boolean;
}

export interface RuleEngineEvaluationResult {
  ruleResults: RuleEvaluationResult[];
  knockoutTriggered: boolean;
  knockoutCodes: string[];
  riskClassification: RiskClassification;
  internalScore: number;
  scoreLabel: string;
  positiveFactors: string[];
  negativeFactors: string[];
  missingInformation: string[];
  recommendation: UnderwritingRecommendation;
}

export class UnderwritingRuleEngine {
  public static readonly INTERNAL_SCORE_LABEL =
    'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE';

  /**
   * Evaluates underwriting rules deterministically against borrower profile, affordability, and policy
   */
  public static evaluate(input: EvaluationInput): RuleEngineEvaluationResult {
    const { profile, affordability, policy, requestedAmountPaise, requestedTenureMonths, kycVerified, bankVerified } = input;
    const ruleResults: RuleEvaluationResult[] = [];
    const knockouts: string[] = [];
    const positiveFactors: string[] = [];
    const negativeFactors: string[] = [];
    const missingInformation: string[] = [];

    // -------------------------------------------------------------------------
    // 1. STATUTORY KNOCK-OUT RULES (RBI NBFC-P2P Directions, 2025 §6)
    // -------------------------------------------------------------------------

    // R-STAT-001: Statutory Aggregate Borrower Exposure Cap (₹10,00,000 / 100,000,000 paise)
    const statutoryCapPaise = policy.maxRequestedAmountPaise;
    const statCapPassed = requestedAmountPaise <= statutoryCapPaise;
    ruleResults.push({
      ruleId: 'R-STAT-001',
      name: 'Statutory Aggregate Borrower Exposure Cap',
      passed: statCapPassed,
      category: 'STATUTORY',
      description: 'Requested loan amount must not exceed statutory limit of ₹10,00,000 across all P2P platforms under §6(1)(ii).',
      actualValue: Money.toRupeesString(requestedAmountPaise),
      thresholdValue: Money.toRupeesString(statutoryCapPaise),
      isKnockout: true,
    });
    if (!statCapPassed) {
      knockouts.push('KO-STAT-001');
      negativeFactors.push(`Requested amount of ${Money.toRupeesString(requestedAmountPaise)} exceeds statutory cap of ₹10,00,000.`);
    }

    // R-STAT-002: Statutory Maximum Tenure (36 Months)
    const statutoryTenureMonths = policy.maxTenureMonths;
    const statTenurePassed = requestedTenureMonths <= statutoryTenureMonths;
    ruleResults.push({
      ruleId: 'R-STAT-002',
      name: 'Statutory Maximum Tenure Cap',
      passed: statTenurePassed,
      category: 'STATUTORY',
      description: 'Requested loan tenure must not exceed statutory maximum permissible tenure of 36 months under §6(1)(iv).',
      actualValue: `${requestedTenureMonths} months`,
      thresholdValue: `${statutoryTenureMonths} months`,
      isKnockout: true,
    });
    if (!statTenurePassed) {
      knockouts.push('KO-STAT-002');
      negativeFactors.push(`Requested tenure of ${requestedTenureMonths} months exceeds statutory maximum of 36 months.`);
    }

    // -------------------------------------------------------------------------
    // 2. KYC & BANK VERIFICATION RULES
    // -------------------------------------------------------------------------

    // R-KYC-001: Customer Identity & KYC Verification Check
    ruleResults.push({
      ruleId: 'R-KYC-001',
      name: 'Identity & KYC Verification Check',
      passed: kycVerified,
      category: 'KYC',
      description: 'Applicant must have successfully verified identity (PAN / CKYC) prior to underwriting decision.',
      actualValue: kycVerified ? 'VERIFIED' : 'PENDING_OR_FAILED',
      thresholdValue: 'VERIFIED',
      isKnockout: false,
    });
    if (kycVerified) {
      positiveFactors.push('Identity and PAN coordinates are verified in compliance with KYC directions.');
    } else {
      negativeFactors.push('Identity / KYC verification is incomplete or pending.');
      missingInformation.push('Completed KYC verification');
    }

    // R-KYC-002: Bank Account Ownership Verification Check
    ruleResults.push({
      ruleId: 'R-KYC-002',
      name: 'Bank Account Ownership Verification',
      passed: bankVerified,
      category: 'KYC',
      description: 'Disbursement bank account must have successfully completed penny-drop verification.',
      actualValue: bankVerified ? 'VERIFIED' : 'PENDING_OR_FAILED',
      thresholdValue: 'VERIFIED',
      isKnockout: false,
    });
    if (bankVerified) {
      positiveFactors.push('Primary bank account ownership verified via simulated penny-drop credit.');
    } else {
      negativeFactors.push('Bank account penny-drop verification is pending.');
      missingInformation.push('Verified bank account');
    }

    // -------------------------------------------------------------------------
    // 3. INCOME & EMPLOYMENT CAPACITY RULES
    // -------------------------------------------------------------------------

    // R-INC-001: Minimum Net Monthly Income Threshold
    const minIncomePaise = policy.minNetMonthlyIncomePaise;
    const minIncomePassed = profile.netMonthlyIncomePaise >= minIncomePaise;
    ruleResults.push({
      ruleId: 'R-INC-001',
      name: 'Minimum Net Monthly Income Threshold',
      passed: minIncomePassed,
      category: 'AFFORDABILITY',
      description: `Applicant net monthly income must meet policy baseline of ${Money.toRupeesString(minIncomePaise)}.`,
      actualValue: Money.toRupeesString(profile.netMonthlyIncomePaise),
      thresholdValue: Money.toRupeesString(minIncomePaise),
      isKnockout: false,
    });
    if (minIncomePassed) {
      positiveFactors.push(`Net monthly income of ${Money.toRupeesString(profile.netMonthlyIncomePaise)} satisfies minimum policy threshold.`);
    } else {
      negativeFactors.push(`Net monthly income of ${Money.toRupeesString(profile.netMonthlyIncomePaise)} is below required policy threshold of ${Money.toRupeesString(minIncomePaise)}.`);
    }

    // R-INC-002: Income Evidence Verification Status
    const isIncomeEvidenceVerified =
      profile.incomeVerificationStatus === 'DOCUMENT_VERIFIED' ||
      profile.incomeVerificationStatus === 'BANK_STATEMENT_VERIFIED';
    ruleResults.push({
      ruleId: 'R-INC-002',
      name: 'Income Evidence Verification Status',
      passed: isIncomeEvidenceVerified,
      category: 'AFFORDABILITY',
      description: 'Declared income must be substantiated by bank statements or salary slips.',
      actualValue: profile.incomeVerificationStatus,
      thresholdValue: 'DOCUMENT_OR_BANK_STATEMENT_VERIFIED',
      isKnockout: false,
    });
    if (isIncomeEvidenceVerified) {
      positiveFactors.push('Income is supported by verified documentary or bank statement evidence.');
    } else {
      negativeFactors.push('Income is self-declared and unverified.');
      missingInformation.push('Income verification documentation (salary slips or bank statement)');
    }

    // R-EMP-001: Employment / Business Stability Duration
    const minEmploymentMonths = policy.minEmploymentMonths;
    const empStabilityPassed = profile.employmentDurationMonths >= minEmploymentMonths;
    ruleResults.push({
      ruleId: 'R-EMP-001',
      name: 'Employment Stability Duration',
      passed: empStabilityPassed,
      category: 'EMPLOYMENT',
      description: `Applicant must have at least ${minEmploymentMonths} months of continuous employment or business vintage.`,
      actualValue: `${profile.employmentDurationMonths} months`,
      thresholdValue: `${minEmploymentMonths} months`,
      isKnockout: false,
    });
    if (empStabilityPassed) {
      positiveFactors.push(`Employment vintage of ${profile.employmentDurationMonths} months confirms occupational stability.`);
    } else {
      negativeFactors.push(`Employment duration of ${profile.employmentDurationMonths} months is below required ${minEmploymentMonths} months.`);
    }

    // -------------------------------------------------------------------------
    // 4. AFFORDABILITY & LEVERAGE RULES (DTI & DISPOSABLE INCOME)
    // -------------------------------------------------------------------------

    // R-AFF-001: Pre-Existing Debt-to-Income (DTI) Ratio Threshold
    const maxDtiBps = policy.maxDtiRatioBps;
    const currentDtiPassed = affordability.dtiRatioBps <= maxDtiBps;
    ruleResults.push({
      ruleId: 'R-AFF-001',
      name: 'Existing Debt-to-Income (DTI) Ratio',
      passed: currentDtiPassed,
      category: 'AFFORDABILITY',
      description: `Pre-existing debt obligations must not exceed ${(maxDtiBps / 100).toFixed(1)}% of total net monthly income.`,
      actualValue: `${(affordability.dtiRatioBps / 100).toFixed(2)}%`,
      thresholdValue: `${(maxDtiBps / 100).toFixed(1)}%`,
      isKnockout: false,
    });
    if (currentDtiPassed) {
      positiveFactors.push(`Existing debt obligation burden of ${(affordability.dtiRatioBps / 100).toFixed(1)}% is within prudent limits.`);
    } else {
      negativeFactors.push(`Existing debt obligation burden of ${(affordability.dtiRatioBps / 100).toFixed(1)}% exceeds ${(maxDtiBps / 100).toFixed(1)}% policy ceiling.`);
    }

    // R-AFF-002: Post-Loan Debt-to-Income (DTI) Ratio
    const maxPostLoanDtiBps = policy.rulesConfig?.maxPostLoanDtiBps || 6000; // 60.00%
    const postLoanDtiPassed = affordability.postLoanDtiRatioBps <= maxPostLoanDtiBps;
    ruleResults.push({
      ruleId: 'R-AFF-002',
      name: 'Post-Loan Debt-to-Income (DTI) Capacity',
      passed: postLoanDtiPassed,
      category: 'AFFORDABILITY',
      description: `Projected total debt obligations including proposed EMI must not exceed ${(maxPostLoanDtiBps / 100).toFixed(1)}% of net monthly income.`,
      actualValue: `${(affordability.postLoanDtiRatioBps / 100).toFixed(2)}%`,
      thresholdValue: `${(maxPostLoanDtiBps / 100).toFixed(1)}%`,
      isKnockout: false,
    });
    if (postLoanDtiPassed) {
      positiveFactors.push(`Post-loan debt servicing capacity is adequate at ${(affordability.postLoanDtiRatioBps / 100).toFixed(1)}% DTI.`);
    } else {
      negativeFactors.push(`Post-loan debt obligation ratio of ${(affordability.postLoanDtiRatioBps / 100).toFixed(1)}% indicates excessive leverage.`);
    }

    // R-AFF-003: Post-Loan Disposable Income Surplus
    const minPostLoanSurplusPaise = BigInt(policy.rulesConfig?.minPostLoanDisposableIncomePaise || 500000); // ₹5,000
    const postLoanSurplusPassed = affordability.postLoanDisposableIncomePaise >= minPostLoanSurplusPaise;
    ruleResults.push({
      ruleId: 'R-AFF-003',
      name: 'Post-Loan Monthly Disposable Surplus',
      passed: postLoanSurplusPassed,
      category: 'AFFORDABILITY',
      description: `Applicant must retain at least ${Money.toRupeesString(minPostLoanSurplusPaise)} in unencumbered monthly disposable surplus after living expenses and loan payments.`,
      actualValue: Money.toRupeesString(affordability.postLoanDisposableIncomePaise),
      thresholdValue: Money.toRupeesString(minPostLoanSurplusPaise),
      isKnockout: false,
    });
    if (postLoanSurplusPassed) {
      positiveFactors.push(`Post-loan cashflow buffer of ${Money.toRupeesString(affordability.postLoanDisposableIncomePaise)}/month provides repayment resilience.`);
    } else {
      negativeFactors.push(`Post-loan disposable income of ${Money.toRupeesString(affordability.postLoanDisposableIncomePaise)}/month leaves insufficient cashflow cushion.`);
    }

    // -------------------------------------------------------------------------
    // 5. DETERMINISTIC INTERNAL SANDBOX ASSESSMENT SCORE (300 - 900 Scale)
    // -------------------------------------------------------------------------
    let score = 300; // Base score

    // Dimension 1: Income Capacity (up to 200 pts)
    if (profile.netMonthlyIncomePaise >= 10000000n) score += 200; // >= ₹1L
    else if (profile.netMonthlyIncomePaise >= 5000000n) score += 150; // >= ₹50k
    else if (profile.netMonthlyIncomePaise >= 2500000n) score += 100; // >= ₹25k
    else if (profile.netMonthlyIncomePaise > 0n) score += 40;

    // Dimension 2: DTI & Leverage Cushion (up to 200 pts)
    if (affordability.postLoanDtiRatioBps <= 3000) score += 200; // <= 30%
    else if (affordability.postLoanDtiRatioBps <= 4500) score += 140; // <= 45%
    else if (affordability.postLoanDtiRatioBps <= 5500) score += 80;  // <= 55%
    else if (affordability.postLoanDtiRatioBps <= 6500) score += 20;

    // Dimension 3: Disposable Income Buffer (up to 150 pts)
    if (affordability.postLoanDisposableIncomePaise >= 3000000n) score += 150; // >= ₹30k
    else if (affordability.postLoanDisposableIncomePaise >= 1500000n) score += 100; // >= ₹15k
    else if (affordability.postLoanDisposableIncomePaise >= 500000n) score += 60; // >= ₹5k
    else if (affordability.postLoanDisposableIncomePaise > 0n) score += 20;

    // Dimension 4: Employment Vintage & Stability (up to 100 pts)
    if (profile.employmentDurationMonths >= 36) score += 100; // >= 3 years
    else if (profile.employmentDurationMonths >= 24) score += 75; // >= 2 years
    else if (profile.employmentDurationMonths >= 12) score += 50; // >= 1 year
    else if (profile.employmentDurationMonths >= 6) score += 25;

    // Dimension 5: Verification Completeness (up to 150 pts)
    if (kycVerified) score += 50;
    if (bankVerified) score += 50;
    if (isIncomeEvidenceVerified) score += 50;

    // Cap between 300 and 900
    const internalScore = Math.min(900, Math.max(300, score));

    // -------------------------------------------------------------------------
    // 6. RISK CLASSIFICATION & RECOMMENDATION SYNTHESIS
    // -------------------------------------------------------------------------
    let riskClassification: RiskClassification = 'LOW_RISK';
    let recommendation: UnderwritingRecommendation = 'APPROVE_RECOMMENDATION';

    if (knockouts.length > 0) {
      riskClassification = 'HIGH_RISK';
      recommendation = 'INELIGIBLE';
    } else if (profile.netMonthlyIncomePaise === 0n || !profile.employmentType) {
      riskClassification = 'INSUFFICIENT_DATA';
      recommendation = 'ASSESSMENT_INCOMPLETE';
      missingInformation.push('Income and employment details required');
    } else if (
      affordability.postLoanDisposableIncomePaise < 0n ||
      affordability.postLoanDtiRatioBps > 6500 ||
      profile.netMonthlyIncomePaise < minIncomePaise
    ) {
      riskClassification = 'HIGH_RISK';
      recommendation = 'DECLINE_RECOMMENDATION';
    } else if (!kycVerified || !bankVerified || !isIncomeEvidenceVerified) {
      riskClassification = 'MANUAL_REVIEW_REQUIRED';
      recommendation = 'REQUEST_MORE_INFORMATION';
    } else if (
      affordability.postLoanDtiRatioBps > 5000 ||
      affordability.postLoanDisposableIncomePaise < minPostLoanSurplusPaise ||
      profile.employmentDurationMonths < 12 ||
      internalScore < 650
    ) {
      riskClassification = 'MODERATE_RISK';
      recommendation = 'MANUAL_REVIEW_REQUIRED';
    } else {
      riskClassification = 'LOW_RISK';
      recommendation = 'APPROVE_RECOMMENDATION';
    }

    return {
      ruleResults,
      knockoutTriggered: knockouts.length > 0,
      knockoutCodes: knockouts,
      riskClassification,
      internalScore,
      scoreLabel: this.INTERNAL_SCORE_LABEL,
      positiveFactors,
      negativeFactors,
      missingInformation,
      recommendation,
    };
  }
}
