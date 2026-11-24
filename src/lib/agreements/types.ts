// =============================================================================
// Loan Agreement & Pre-Disbursement Readiness Domain Types
// Phase 25: Model A Manual Marketplace & Explicit Individual Agreement Acceptance
//
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23: Participant Due Diligence
//       Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Cap Across All P2P Platforms
//       Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap Across All P2P Platforms
//       Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap Across All P2P Platforms
//       Paragraph 29: 36 Months Maximum Loan Tenure Cap
//       Paragraph 32: Board-Approved Policies (Provisional in Sandbox)
//       Paragraph 34: Matching / Mapping & Execution of Loan Contracts Before Disbursement
//       Paragraph 40: Mandatory Disclosures
//       Paragraph 46: Risk Declaration and Prohibition on Assured Returns
//
// Invariants:
//   - Integer-paise calculations only (decimal-safe).
//   - Zero real money movement or disbursement.
//   - Append-only audit events; immutable contract versions.
// =============================================================================

export type LoanAgreementStatus =
  | 'AGREEMENT_DRAFT'
  | 'AGREEMENT_PENDING_ACCEPTANCE'
  | 'PARTIAL_ACCEPTANCE'
  | 'ALL_PARTIES_ACCEPTED'
  | 'PRE_DISBURSEMENT_READY'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'INVALIDATED'
  | 'REJECTED'
  | 'SUPERSEDED';

export type LoanAgreementVersionStatus = 'ACTIVE' | 'SUPERSEDED' | 'INVALIDATED';

export type AgreementAcceptanceStatus = 'ACCEPTED' | 'REJECTED' | 'INVALIDATED';

export type AgreementParticipantRole = 'BORROWER' | 'LENDER';

/**
 * Authenticated Electronic Acceptance Method.
 * 
 * Statutory & Legal Boundary (Information Technology Act, 2000):
 * 1. Current Sandbox Workflow: "Authenticated electronic acceptance record"
 *    - An affirmative click binding authenticated participant session identity to the SHA-256
 *      canonical agreement terms digest creates an auditable electronic consent record.
 * 2. Section 3 Distinction (Digital Signatures):
 *    - Section 3 of the IT Act, 2000 specifically governs "Digital Signatures" generated using
 *      an asymmetric cryptosystem and hash function, verifiable via a Digital Signature Certificate (DSC)
 *      issued by a licensed Certifying Authority (CCA). The platform does NOT issue DSCs or generate Section 3
 *      digital signatures in this workflow.
 * 3. Section 3A Distinction (Electronic Signatures):
 *    - Section 3A of the IT Act, 2000 governs "Electronic Signatures" utilizing reliable electronic
 *      authentication techniques specified in the Second Schedule (e.g. Aadhaar eSign via licensed ESPs
 *      such as C-DAC / NSDL / Protean). Integration with a licensed ESP is an explicit future production milestone.
 * 4. Reserved Method 'DIGITAL_SIGNATURE':
 *    - The enum value 'DIGITAL_SIGNATURE' is reserved exclusively for future licensed ESP integration.
 *      Any invocation in the sandbox environment fails closed with UNSUPPORTED_SIGNATURE_METHOD.
 */
export type AgreementAcceptanceMethod =
  | 'EXPLICIT_AFFIRMATIVE_CLICK'
  | 'OTP_AUTHENTICATED_CLICK'
  | 'DIGITAL_SIGNATURE'; // Note: Reserved for future eSign ESP integration

export type AgreementReadinessStatus =
  | 'EVALUATING'
  | 'PRE_DISBURSEMENT_READY'
  | 'READINESS_BLOCKED'
  | 'REVOKED';

export interface AmortizationScheduleLeg {
  installmentNumber: number;
  dueDate: string; // ISO 8601 YYYY-MM-DD
  emiAmountPaise: bigint;
  principalComponentPaise: bigint;
  interestComponentPaise: bigint;
  closingPrincipalBalancePaise: bigint;
}

export interface LenderParticipationDetail {
  lenderId: bigint;
  commitmentId: bigint;
  committedAmountPaise: bigint;
  shareBps: number;
  monthlyEmiSharePaise: bigint;
  totalLenderRepaymentPaise: bigint;
  accepted: boolean;
  acceptedAt?: string;
}

export interface CanonicalAgreementTerms {
  agreementNumber: string;
  versionNumber: number;
  loanRequestId: string;
  readinessEvaluationId: bigint;
  marketplaceListingId?: bigint;
  borrowerId: bigint;
  borrowerName: string;
  borrowerPanMasked: string;
  
  principalAmountPaise: bigint;
  interestRateBps: number;
  tenureMonths: number;
  monthlyEmiPaise: bigint;
  totalRepaymentPaise: bigint;
  totalInterestPaise: bigint;
  originationFeePaise: bigint;
  
  lenderParticipations: Array<{
    lenderId: bigint;
    commitmentId: bigint;
    committedAmountPaise: bigint;
    shareBps: number;
    monthlyEmiSharePaise: bigint;
    totalLenderRepaymentPaise: bigint;
  }>;
  
  amortizationSchedule: Array<{
    installmentNumber: number;
    dueDate: string;
    emiAmountPaise: bigint;
    principalComponentPaise: bigint;
    interestComponentPaise: bigint;
    closingPrincipalBalancePaise: bigint;
  }>;
  
  regulatoryDisclosures: {
    rbiParagraph40Disclosures: string;
    rbiParagraph46RiskWarning: string;
    noAssuredReturnsNotice: string;
    noPlatformGuaranteeNotice: string;
    grievanceRedressalOfficer: string;
    interestCalculationBasis: string;
    latePaymentChargesBps: number;
    gracePeriodDays: number;
  };
  
  governingLaw: string;
  createdAt: string;
  expiresAt: string;
}

export interface P2pLoanAgreementRecord {
  id: bigint;
  agreement_uuid: string;
  agreement_number: string;
  loan_request_id: string;
  readiness_evaluation_id?: bigint;
  marketplace_listing_id?: bigint;
  borrower_id: bigint;
  current_version_number: number;
  status: LoanAgreementStatus;
  principal_amount_paise: bigint;
  interest_rate_bps: number;
  tenure_months: number;
  monthly_emi_paise: bigint;
  total_repayment_paise: bigint;
  origination_fee_paise: bigint;
  participating_lenders_count: number;
  accepted_lenders_count: number;
  borrower_accepted: boolean;
  all_parties_accepted: boolean;
  is_pre_disbursement_ready: boolean;
  expires_at: Date;
  cancelled_at?: Date;
  cancellation_reason?: string;
  invalidated_at?: Date;
  invalidation_reason?: string;
  created_at: Date;
  updated_at: Date;
}

export interface P2pLoanAgreementVersionRecord {
  id: bigint;
  version_uuid: string;
  agreement_id: bigint;
  version_number: number;
  content_hash: string;
  agreement_terms: CanonicalAgreementTerms;
  rendered_agreement_text: string;
  status: LoanAgreementVersionStatus;
  invalidation_reason?: string;
  invalidated_at?: Date;
  created_at: Date;
}

export interface P2pLoanAgreementLenderParticipationRecord {
  id: bigint;
  agreement_id: bigint;
  agreement_version_id: bigint;
  commitment_id: bigint;
  lender_id: bigint;
  committed_amount_paise: bigint;
  share_bps: number;
  monthly_emi_share_paise: bigint;
  created_at: Date;
}

export interface P2pLoanAgreementAcceptanceRecord {
  id: bigint;
  acceptance_uuid: string;
  agreement_id: bigint;
  agreement_version_id: bigint;
  version_number: number;
  participant_id: bigint;
  auth_user_id: bigint;
  participant_role: AgreementParticipantRole;
  commitment_id?: bigint;
  content_hash: string;
  accepted_terms_hash: string;
  acceptance_status: AgreementAcceptanceStatus;
  acceptance_method: AgreementAcceptanceMethod;
  ip_address: string;
  user_agent: string;
  accepted_at: Date;
  invalidation_reason?: string;
  invalidated_at?: Date;
}

export interface P2pLoanAgreementReadinessEvaluationRecord {
  id: bigint;
  evaluation_uuid: string;
  agreement_id: bigint;
  agreement_version_id: bigint;
  evaluation_status: AgreementReadinessStatus;
  is_ready: boolean;
  gate_results: LoanAgreementGateResult[];
  blockers: string[];
  evidence_snapshot: Record<string, any>;
  snapshot_hash: string;
  evaluated_at: Date;
}

export interface LoanAgreementGateResult {
  gateId: string;
  gateName: string;
  regulatoryReference: string;
  status: 'PASS' | 'FAIL' | 'BLOCKED';
  summary: string;
  evidenceReference: string;
  evaluatedAt: string;
}

export interface LoanAgreementReadinessReport {
  agreementId: bigint;
  agreementUuid: string;
  agreementNumber: string;
  versionNumber: number;
  contentHash: string;
  isPreDisbursementReady: boolean;
  status: LoanAgreementStatus;
  evaluatedAt: string;
  gateResults: LoanAgreementGateResult[];
  blockers: string[];
  evidenceSnapshot: Record<string, any>;
  snapshotHash: string;
}
