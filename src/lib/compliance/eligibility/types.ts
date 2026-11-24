// =============================================================================
// Participant Eligibility & Due Diligence Domain Types
// Phase 24: Participant Due Diligence, KYC & Eligibility Enforcement
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 23(1): Mandatory Participant Due Diligence
//   - Paragraph 4(11): Applicability of RBI KYC Master Direction, 2016
//   - Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//   - Paragraph 32(3): Board-Approved Matching & Mapping Policy
//   - Paragraph 26: Lender Aggregate Cap (₹10L without CA cert, ₹50L with CA cert)
//   - Paragraph 27: Borrower Aggregate Cap (₹10L across platforms)
//   - Paragraph 28: Single Lender-to-Same-Borrower Cap (₹50,000)
//   - Paragraph 29: Loan Tenure Cap (36 Months)
//   - Paragraph 34: Affirmative Lender Consent & Loan Formation Prerequisites
// =============================================================================

export type EligibilityDecisionOutcome =
  | 'ELIGIBLE'
  | 'INELIGIBLE'
  | 'PENDING_VERIFICATION'
  | 'MANUAL_REVIEW_REQUIRED'
  | 'VERIFICATION_EXPIRED'
  | 'VERIFICATION_REVOKED'
  | 'RESTRICTED'
  | 'INSUFFICIENT_EVIDENCE';

export type EligibilityActionContext =
  | 'LOAN_APPLICATION_SUBMISSION'
  | 'MARKETPLACE_LISTING'
  | 'COMMITMENT_CREATION'
  | 'COMMITMENT_CONFIRMATION'
  | 'LOAN_FORMATION_READINESS'
  | 'GENERAL_ELIGIBILITY';

export type PolicyApprovalStatus =
  | 'DRAFT'
  | 'PROVISIONAL'
  | 'BOARD_APPROVED'
  | 'REJECTED'
  | 'SUPERSEDED';

export type RuleCategory =
  | 'STATUTORY_REQUIREMENT'
  | 'BOARD_APPROVED_POLICY'
  | 'PROVISIONAL_INTERNAL_POLICY'
  | 'OPERATIONAL_CONTROL'
  | 'TECHNICAL_SECURITY';

export interface EligibilityRuleEvaluation {
  ruleId: string;
  name: string;
  category: RuleCategory;
  statutoryCitation?: string;
  passed: boolean;
  reason: string;
  evidenceRef?: string;
}

export interface EligibilityEvidenceSnapshot {
  participantStatus: string;
  onboardingApplicationId?: number;
  onboardingStatus?: string;
  panCaseId?: string;
  panStatus?: string;
  panMasked?: string;
  panIsSimulated?: boolean;
  panProviderName?: string;
  bankCaseId?: string;
  bankStatus?: string;
  bankAccountId?: number;
  isPennyDropVerified?: boolean;
  bankIsSimulated?: boolean;
  bankProviderName?: string;
  identityRecordId?: number;
  hasIdentityRecord?: boolean;
  ckycCaseId?: string;
  ckycStatus?: string;
  ckycIsSimulated?: boolean;
  ckycProviderName?: string;
  underwritingAssessmentId?: number;
  underwritingRecommendation?: string;
  caCertificationCaseId?: number;
  caCertStatus?: string;
  caCertifiedNetWorthPaise?: string;
  caCertIsSimulated?: boolean;
  complianceCaseId?: number;
  complianceReviewStatus?: string;
  isSimulatedVerification?: boolean;
  verificationMode?: 'SANDBOX_SIMULATED' | 'LIVE_PRODUCTION';
  policyApprovalStatus?: PolicyApprovalStatus;
  isBoardApprovedPolicy?: boolean;
  isProductionAuthorizedPolicy?: boolean;
  provisionalNotice?: string;
}

export interface ParticipantEligibilityResult {
  decisionUuid?: string;
  participantId: bigint;
  authUserId?: bigint;
  participantRole: 'BORROWER' | 'INDIVIDUAL_LENDER' | 'INSTITUTIONAL_LENDER';
  actionContext: EligibilityActionContext;
  decisionOutcome: EligibilityDecisionOutcome;
  isEligible: boolean;
  policyVersion: string;
  evaluatedAt: string;
  expiresAt?: string;
  evidenceSnapshot: EligibilityEvidenceSnapshot;
  ruleEvaluations: EligibilityRuleEvaluation[];
  reasonCodes: string[];
  blockers: string[];
  auditCorrelationId: string;
}

export interface BorrowerPolicyRules {
  min_age_years: number;
  allowed_employment_types: string[];
  min_verified_monthly_income_paise: number | bigint;
  max_foir_bps: number;
  min_bureau_score?: number;
  require_onboarding_verified: boolean;
  require_pan_verified: boolean;
  require_bank_account_verified: boolean;
  require_statutory_exposure_declaration: boolean;
}

export interface LenderPolicyRules {
  min_age_years: number;
  require_onboarding_verified: boolean;
  require_pan_verified: boolean;
  require_bank_account_verified: boolean;
  require_statutory_exposure_compliance: boolean;
  require_ca_net_worth_above_ten_lakhs: boolean;
}

export interface BoardApprovedPolicyRecord {
  id: number;
  policyUuid: string;
  policyVersion: string;
  policyName: string;
  approvalStatus: PolicyApprovalStatus;
  isBoardApproved: boolean;
  isProductionAuthorized: boolean;
  provisionalNotice?: string;
  approvalEvidenceUri?: string;
  borrowerRules: BorrowerPolicyRules;
  lenderRules: LenderPolicyRules;
  boardApprovalReference?: string;
  boardApprovalDate?: string;
  effectiveFrom: string;
  effectiveTo?: string;
  isActive: boolean;
  makerUserId?: number;
  checkerUserId?: number;
}
