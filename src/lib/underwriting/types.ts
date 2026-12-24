// =============================================================================
// Bankscart Borrower Underwriting & Credit Assessment Types
// Phase 19: Explainable Rule Engine, Affordability Math, Policy Versioning & Maker-Checker
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
//                      Responsible Lending Conduct & Fair Practices Code
// =============================================================================

export type EmploymentType =
  | 'SALARIED'
  | 'SELF_EMPLOYED'
  | 'BUSINESS_OWNER'
  | 'FREELANCER'
  | 'OTHER';

export type IncomeFrequency = 'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY' | 'IRREGULAR';

export type IncomeVerificationStatus =
  | 'UNVERIFIED'
  | 'SELF_DECLARED'
  | 'DOCUMENT_VERIFIED'
  | 'BANK_STATEMENT_VERIFIED'
  | 'REJECTED';

export type IncomeType =
  | 'PRIMARY_SALARY'
  | 'SECONDARY_JOB'
  | 'BUSINESS_PROFIT'
  | 'RENTAL_INCOME'
  | 'PENSION'
  | 'INVESTMENT_RETURNS'
  | 'OTHER';

export type LiabilityType =
  | 'PERSONAL_LOAN'
  | 'HOME_LOAN'
  | 'AUTO_LOAN'
  | 'EDUCATION_LOAN'
  | 'CREDIT_CARD_EMI'
  | 'OTHER_EMI';

export type LiabilityVerificationStatus =
  | 'SELF_DECLARED'
  | 'BUREAU_VERIFIED'
  | 'BANK_STATEMENT_VERIFIED';

export type RiskClassification =
  | 'LOW_RISK'
  | 'MODERATE_RISK'
  | 'HIGH_RISK'
  | 'INSUFFICIENT_DATA'
  | 'MANUAL_REVIEW_REQUIRED';

export type UnderwritingApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'DATA_COLLECTION'
  | 'ASSESSMENT_PENDING'
  | 'ASSESSMENT_COMPLETED'
  | 'MANUAL_REVIEW'
  | 'UNDERWRITER_RECOMMENDED'
  | 'CHECKER_REVIEW'
  | 'DECISION_RECORDED';

export type UnderwritingRecommendation =
  | 'APPROVE_RECOMMENDATION'
  | 'DECLINE_RECOMMENDATION'
  | 'REQUEST_MORE_INFORMATION'
  | 'MANUAL_REVIEW_REQUIRED'
  | 'INELIGIBLE'
  | 'ASSESSMENT_INCOMPLETE';

export type UnderwritingReviewActionType =
  | 'APPLICATION_SUBMITTED'
  | 'ASSESSMENT_EXECUTED'
  | 'INFO_REQUESTED'
  | 'INFO_SUBMITTED'
  | 'MAKER_RECOMMENDED'
  | 'CHECKER_APPROVED'
  | 'CHECKER_REJECTED'
  | 'OVERRIDE_RECORDED'
  | 'REASSESSMENT_TRIGGERED';

export type P2pBorrowingDeclarationStatus =
  | 'PENDING_DECLARATION'
  | 'SELF_DECLARED'
  | 'CERTIFIED_BY_BORROWER';

export type RuleKind =
  | 'STATUTORY_REQUIREMENT'
  | 'INTERNAL_CREDIT_POLICY'
  | 'SANDBOX_ASSUMPTION';

export interface BorrowerIncomeSource {
  id?: string;
  sourceName: string;
  incomeType: IncomeType;
  monthlyAmountPaise: bigint;
  verificationStatus: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  createdAt?: Date;
}

export interface BorrowerLiability {
  id?: string;
  lenderName: string;
  liabilityType: LiabilityType;
  outstandingPrincipalPaise: bigint;
  monthlyEmiPaise: bigint;
  remainingTenureMonths: number;
  verificationStatus: LiabilityVerificationStatus;
  createdAt?: Date;
}

export interface BorrowerFinancialProfile {
  id?: string;
  authUserId: number;
  participantId?: number;
  employmentType: EmploymentType;
  employerName?: string;
  employmentDurationMonths: number;
  occupationCategory?: string;
  incomeFrequency: IncomeFrequency;
  grossMonthlyIncomePaise: bigint;
  /** What the borrower declared. */
  netMonthlyIncomePaise: bigint;
  /** Phase 90: the figure staff confirmed from documents, while that check is current. */
  verifiedNetMonthlyIncomePaise?: bigint;
  otherMonthlyIncomePaise: bigint;
  monthlyHouseholdExpensesPaise: bigint;
  monthlyRentOrMortgagePaise: bigint;
  monthlyOtherExpensesPaise: bigint;
  dependentsCount: number;
  incomeVerificationStatus: IncomeVerificationStatus;
  declaredOtherP2pOutstandingPaise?: bigint;
  p2pBorrowingDeclarationStatus?: P2pBorrowingDeclarationStatus;
  p2pBorrowingDeclarationText?: string;
  p2pBorrowingDeclarationDate?: Date;
  incomeSources?: BorrowerIncomeSource[];
  liabilities?: BorrowerLiability[];
  version: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AffordabilityMetrics {
  totalVerifiedMonthlyIncomePaise: bigint;
  totalOtherMonthlyIncomePaise: bigint;
  totalNetMonthlyIncomePaise: bigint;
  totalMonthlyExpensesPaise: bigint;
  existingMonthlyDebtObligationsPaise: bigint;
  currentDisposableIncomePaise: bigint;
  dtiRatioBps: number; // Basis points: 5000 = 50.00%
  indicativeProposedMonthlyEmiPaise: bigint;
  postLoanDtiRatioBps: number;
  postLoanDisposableIncomePaise: bigint;
  isAffordable: boolean;
  notes: string[];
}

export interface RuleEvaluationResult {
  ruleId: string;
  name: string;
  passed: boolean;
  category: 'AFFORDABILITY' | 'STATUTORY' | 'EMPLOYMENT' | 'KYC' | 'EXPOSURE';
  description: string;
  actualValue: string | number;
  thresholdValue: string | number;
  isKnockout: boolean;
  isStatutory: boolean;
  authority: string;
  ruleKind: RuleKind;
  policyVersion: string;
  effectiveDate?: string;
}

export interface UnderwritingPolicy {
  id: string;
  versionCode: string;
  title: string;
  description?: string;
  effectiveFrom: Date;
  isActive: boolean;
  minNetMonthlyIncomePaise: bigint;
  maxDtiRatioBps: number;
  minDisposableIncomePaise: bigint;
  maxRequestedAmountPaise: bigint;
  maxTenureMonths: number;
  minEmploymentMonths: number;
  rulesConfig: Record<string, any>;
}

export interface UnderwritingAssessment {
  id: string;
  applicationId: string;
  authUserId: number;
  policyVersionId: string;
  assessmentVersion: number;
  affordability: AffordabilityMetrics;
  riskClassification: RiskClassification;
  internalScore?: number;
  scoreLabel: string;
  ruleResults: RuleEvaluationResult[];
  positiveFactors: string[];
  negativeFactors: string[];
  missingInformation: string[];
  recommendation: UnderwritingRecommendation;
  isLatest: boolean;
  createdAt: Date;
}

export interface UnderwritingApplication {
  id: string;
  authUserId: number;
  participantId?: number;
  financialProfileId?: string;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  loanPurpose: string;
  status: UnderwritingApplicationStatus;
  decisionOutcome?: UnderwritingRecommendation;
  policyVersionId?: string;
  existingP2pOutstandingPaise?: bigint;
  declaredOtherP2pOutstandingPaise?: bigint;
  totalProjectedP2pExposurePaise?: bigint;
  p2pCrossPlatformVerified?: boolean;
  p2pDeclarationStatus?: P2pBorrowingDeclarationStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface UnderwritingReviewEvent {
  id: string;
  applicationId: string;
  assessmentId?: string;
  actionType: UnderwritingReviewActionType;
  actorUserId?: number;
  actorRole: string;
  previousStatus?: string;
  newStatus: string;
  reason?: string;
  notes?: string;
  actionPayload: Record<string, any>;
  createdAt: Date;
}
