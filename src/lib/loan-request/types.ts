// =============================================================================
// Bankscart Borrower Loan Request & Lifecycle Domain Types
// Phase 20: Software Foundation for Borrower Loan Requests, Eligibility Gates,
//           Lifecycle State Machine, Operations Review Queue & Maker-Checker Controls
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 29: 36 Months Maximum Permissible Loan Tenure
//                      Paragraph 30: Borrower Self-Certification
// =============================================================================

export type LoanRequestStatus =
  | 'DRAFT'
  | 'READY_FOR_SUBMISSION'
  | 'SUBMITTED'
  | 'UNDER_OPERATIONS_REVIEW'
  | 'ADDITIONAL_INFORMATION_REQUIRED'
  | 'RETURNED_TO_BORROWER'
  | 'RESUBMITTED'
  | 'APPROVED_FOR_NEXT_STAGE'
  | 'REJECTED'
  | 'WITHDRAWN';

export type MakerRecommendation =
  | 'APPROVE_RECOMMENDATION'
  | 'DECLINE_RECOMMENDATION'
  | 'REQUEST_MORE_INFORMATION'
  | 'RETURN_TO_BORROWER';

export type CheckerDecision =
  | 'APPROVE_FOR_NEXT_STAGE'
  | 'REJECT';

export interface SupportingDocument {
  id: string;
  name: string;
  type: string;
  sizeBytes?: number;
  uploadedAt: string;
  documentUrl?: string;
}

export interface BorrowerLoanRequest {
  id: string;
  referenceNumber: string;
  authUserId: number;
  borrowerId?: number | null;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  /** Phase 74: preferred EMI day of the month (1–10), or null for the default (payout date). */
  preferredEmiDay?: number | null;
  loanPurpose: string;
  loanDescription?: string | null;
  supportingDocuments: SupportingDocument[];
  
  // Lineage References
  financialProfileId?: string | null;
  underwritingApplicationId?: string | null;
  underwritingAssessmentId?: string | null;
  verificationCaseId?: string | null;

  // Lifecycle State
  status: LoanRequestStatus;
  version: number;
  submittedAt?: Date | null;

  // Reviewer & Maker-Checker Dual Control
  assignedReviewerId?: number | null;
  makerUserId?: number | null;
  makerRecommendation?: MakerRecommendation | null;
  makerNotes?: string | null; // Redacted for non-operations callers
  makerSubmittedAt?: Date | null;
  
  checkerUserId?: number | null;
  checkerDecision?: CheckerDecision | null;
  checkerNotes?: string | null; // Redacted for non-operations callers
  checkerDecidedAt?: Date | null;

  decisionReason?: string | null;
  returnReason?: string | null;
  informationRequestedItems: string[];
  informationProvidedResponse?: string | null;

  // Explicit Statutory Consent
  borrowerConsentAccepted: boolean;
  borrowerConsentTimestamp?: Date | null;
  borrowerConsentVersion?: string | null;
  borrowerConsentText?: string | null;

  // Cross-Platform Exposure Hardening (RBI NBFC-P2P Directions, 2025 Paragraph 27 & 30)
  declaredOtherP2pExposurePaise: bigint;
  totalProjectedP2pExposurePaise: bigint;

  createdAt: Date;
  updatedAt: Date;
  isActive: boolean;
}

export type EligibilityGateClassification =
  | 'PLATFORM_SECURITY'
  | 'VERIFICATION_PREREQUISITE'
  | 'OPERATIONAL_CONTROL'
  | 'INTERNAL_UNDERWRITING'
  | 'STATUTORY_REQUIREMENT';

export interface EligibilityGateItem {
  id: string;
  name: string;
  classification: EligibilityGateClassification;
  authority: string;
  passed: boolean;
  message: string;
  actionableStep?: string;
}

export interface BorrowerAggregateP2pExposureSummary {
  authUserId: number;
  declaredOtherP2pExposurePaise: bigint;
  onPlatformActiveLoansPaise: bigint;
  onPlatformActiveRequestsPaise: bigint;
  currentRequestedAmountPaise: bigint;
  totalProjectedP2pExposurePaise: bigint;
  statutoryLimitPaise: bigint;
  remainingExposureHeadroomPaise: bigint;
  isStatutoryLimitExceeded: boolean;
  p2pBorrowingDeclarationStatus: string;
  isDeclarationCertified: boolean;
}

export interface IllustrativeEmiPreview {
  principalPaise: bigint;
  tenureMonths: number;
  annualInterestRateBps: number;
  annualInterestRatePercent: number;
  monthlyEmiPaise: bigint;
  totalInterestPaise: bigint;
  totalRepaymentPaise: bigint;
  calculationBasis: string;
  isIllustrative: true;
  disclaimerText: string;
}

export interface EligibilityGateResult {
  isEligible: boolean;
  canCreateDraft: boolean;
  canSubmit: boolean;
  gates: EligibilityGateItem[];
  verificationStatus?: {
    kycVerified: boolean;
    bankVerified: boolean;
    panVerified: boolean;
  };
  financialProfile?: {
    isComplete: boolean;
    netIncomePaise: bigint;
    monthlyExpensesPaise: bigint;
    p2pCertified: boolean;
  };
  underwriting?: {
    assessed: boolean;
    assessmentId?: string;
    recommendation?: string;
    riskClassification?: string;
    score?: number;
    scoreLabel?: string;
  };
  aggregateExposure?: BorrowerAggregateP2pExposureSummary;
  blockingReasons: string[];
}

export interface LoanRequestLifecycleEvent {
  id: string;
  loanRequestId: string;
  eventType: string;
  actorUserId: number;
  actorRole: string;
  fromStatus?: LoanRequestStatus | null;
  toStatus: LoanRequestStatus;
  notes?: string | null;
  isInternalNotes: boolean;
  metadata?: Record<string, any>;
  createdAt: Date;
}

export interface CreateLoanRequestParams {
  authUserId: number;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  loanPurpose: string;
  loanDescription?: string;
  supportingDocuments?: SupportingDocument[];
  preferredEmiDay?: number | null;
}

export interface UpdateLoanRequestParams {
  loanRequestId: string;
  authUserId: number;
  requestedAmountPaise?: bigint;
  requestedTenureMonths?: number;
  loanPurpose?: string;
  loanDescription?: string;
  supportingDocuments?: SupportingDocument[];
  /** undefined = unchanged, null = clear, 1–10 = set. */
  preferredEmiDay?: number | null;
}

export interface SubmitLoanRequestParams {
  loanRequestId: string;
  authUserId: number;
  consentAccepted: boolean;
  /** Ignored for storage since F65-24: the server stores its own canonical declaration texts. */
  consentVersion?: string;
  /** Ignored for storage since F65-24: the server stores its own canonical declaration texts. */
  consentText?: string;
  /** Every code in BORROWER_DECLARATIONS must be explicitly `true` (fail closed). */
  declarations?: Record<string, boolean>;
  /** Must equal BORROWER_DECLARATIONS_VERSION when supplied (stale screens are refused). */
  declarationsVersion?: string;
  /** Outstanding on other P2P platforms (whole paise). Re-certifies the Para 27/30 declaration at submission. */
  declaredOtherP2pOutstandingPaise?: string;
}

export interface RespondInformationParams {
  loanRequestId: string;
  authUserId: number;
  responseNotes: string;
  supplementaryDocuments?: SupportingDocument[];
}

export interface ResubmitLoanRequestParams {
  loanRequestId: string;
  authUserId: number;
  requestedAmountPaise?: bigint;
  requestedTenureMonths?: number;
  loanPurpose?: string;
  correctionExplanation: string;
}

export interface MakerReviewParams {
  loanRequestId: string;
  makerUserId: number;
  makerRole: string;
  recommendation: MakerRecommendation;
  notes: string;
  requestedItems?: string[];
  returnReason?: string;
}

export interface CheckerDecisionParams {
  loanRequestId: string;
  checkerUserId: number;
  checkerRole: string;
  decision: CheckerDecision;
  notes: string;
  decisionReason: string;
  /** Phase 90: needed to approve while the borrower's income has not been checked by staff. */
  incomeExceptionReason?: string;
}
