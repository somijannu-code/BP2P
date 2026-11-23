// =============================================================================
// Lender Commitment & Individual Investment Workflow Types & Constants
// Model A Manual Marketplace: Explicit Affirmative Lender Selection
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 26: ₹50,00,000 Lender Aggregate Cap (₹10,00,000 without CA Net-Worth Cert)
//   - Paragraph 27: ₹10,00,000 Borrower Aggregate Cap
//   - Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//   - Paragraph 29: 36 Months Maximum Loan Tenure Cap
//   - Paragraph 34: Explicit Individual Lender Affirmative Approval (Model A)
//   - Paragraph 46: Mandatory Statutory Risk Disclosures & Transparency
// =============================================================================

export type CommitmentStatus =
  | 'DRAFT'
  | 'PENDING_CONFIRMATION'
  | 'COMMITTED'
  | 'WITHDRAWN'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'CLOSED';

export const STATUTORY_LIMITS = {
  // Paragraph 26: Lender Aggregate Cap across all P2P platforms (₹50,00,000)
  MAX_LENDER_AGGREGATE_PAISE: 500000000n, // ₹50,00,000
  // Paragraph 26: Net-Worth Threshold requiring CA Certificate (₹10,00,000)
  LENDER_CA_NET_WORTH_THRESHOLD_PAISE: 100000000n, // ₹10,00,000
  // Paragraph 26: Minimum Certified Net Worth for CA Certificate (₹50,00,000)
  MIN_CA_CERTIFIED_NET_WORTH_PAISE: 500000000n, // ₹50,00,000
  // Paragraph 27: Borrower Aggregate Cap across all P2P platforms (₹10,00,000)
  MAX_BORROWER_AGGREGATE_PAISE: 100000000n, // ₹10,00,000
  // Paragraph 28: Single Lender to Same Borrower Cap across all P2P platforms (₹50,000)
  MAX_SINGLE_BORROWER_PAISE: 5000000n, // ₹50,000
  // Paragraph 29: Maximum Loan Tenure (36 months)
  MAX_TENURE_MONTHS: 36,
  // Minimum Investment Slice (₹100)
  MIN_COMMITMENT_SLICE_PAISE: 10000n, // ₹100
} as const;

export const STATUTORY_COMMITMENT_WARNINGS = [
  'RBI MANDATORY RISK DISCLOSURE (Paragraph 46): P2P lending is not an assured return product and involves risk of total loss of principal.',
  'Zero Platform Guarantee: Bankscart does NOT guarantee or assure recovery of principal or payment of interest.',
  'Model A Statutory Mandate (RBI Paragraph 34): Lenders must affirmatively select individual borrower opportunities. Automated investment pooling, portfolio auto-sweeps, and FMPP are strictly prohibited under RBI Master Direction 2025.',
  'Single Borrower Cap (Paragraph 28): Exposure to this individual borrower cannot exceed ₹50,000 across all P2P platforms.',
  'Aggregate Exposure Cap (Paragraph 26): Total exposure across all P2P platforms cannot exceed ₹50,00,000 (and cannot exceed ₹10,00,000 without a certified CA net-worth certificate).',
  'Credit assessment shown is an internal sandbox scoring model and does NOT represent an external credit bureau rating.',
  'Sandbox Isolation: This action creates a sandbox commitment record only. No real money is transferred, deposited, or disbursed.',
];

export interface LenderExposureSummary {
  lenderId: bigint;
  authUserId: bigint;
  hasValidCaNetWorthCert: boolean;
  caUdin?: string | null;
  caCertifiedNetWorthPaise?: bigint | null;
  declaredOutsideP2pExposurePaise: bigint;
  onPlatformActiveInvestmentsPaise: bigint;
  onPlatformActiveCommitmentsPaise: bigint;
  currentCommitmentAmountPaise: bigint;
  totalCurrentP2pExposurePaise: bigint;
  totalProjectedP2pExposurePaise: bigint;
  applicableCapPaise: bigint;
  remainingExposureHeadroomPaise: bigint;
  isStatutoryLimitExceeded: boolean;
  requiresCaCertificate: boolean;
  isCaCertificateVerified: boolean;
  regulatoryCitations: string[];
}

export interface SingleBorrowerExposureSummary {
  lenderId: bigint;
  borrowerId?: bigint | null;
  listingId: bigint;
  existingCommitmentsToBorrowerPaise: bigint;
  existingAllocationsToBorrowerPaise: bigint;
  proposedCommitmentAmountPaise: bigint;
  totalProjectedBorrowerExposurePaise: bigint;
  statutoryMaxCapPaise: bigint;
  remainingBorrowerHeadroomPaise: bigint;
  isSingleBorrowerCapExceeded: boolean;
  regulatoryCitation: string;
}

export interface ListingCapacitySummary {
  listingId: bigint;
  listingUuid: string;
  targetPrincipalPaise: bigint;
  fundedPrincipalPaise: bigint;
  remainingPrincipalPaise: bigint;
  minInvestmentSlicePaise: bigint;
  maxInvestmentSlicePaise: bigint;
  status: string;
  canAcceptCommitment: boolean;
  reason?: string;
}

export interface CommitmentPreviewResult {
  listingId: bigint;
  listingUuid: string;
  anonymizedBorrowerCode: string;
  creditScore: number;
  scoreLabel: string;
  riskCategory: string;
  targetPrincipalPaise: bigint;
  remainingPrincipalPaise: bigint;
  proposedAmountPaise: bigint;
  tenureMonths: number;
  interestRateBps: number;
  indicativeAnnualRatePercent: number;
  indicativeTotalInterestPaise: bigint;
  indicativeTotalReceivablePaise: bigint;
  indicativeMonthlyEmiPaise: bigint;
  lenderExposure: LenderExposureSummary;
  borrowerExposure: SingleBorrowerExposureSummary;
  listingCapacity: ListingCapacitySummary;
  isEligible: boolean;
  ineligibilityReasons: string[];
  statutoryDisclosures: string[];
  simulationDisclaimer: string;
}

export interface LenderCommitmentRecord {
  id: bigint;
  commitmentUuid: string;
  lenderId: bigint;
  authUserId: bigint;
  marketplaceListingId: bigint;
  borrowerLoanRequestId?: string | null;
  commitmentAmountPaise: bigint;
  currency: string;
  status: CommitmentStatus;
  idempotencyKey?: string | null;
  termsSnapshot: Record<string, any>;
  exposureSnapshot: Record<string, any>;
  consentTimestamp?: string | null;
  consentHash?: string | null;
  statutoryDeclarationsAcknowledged: boolean;
  caCertificateVerified: boolean;
  cancellationReason?: string | null;
  withdrawnReason?: string | null;
  withdrawnAt?: string | null;
  committedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // Augmented UI fields
  anonymizedBorrowerCode?: string;
  tenureMonths?: number;
  interestRateBps?: number;
  indicativeMonthlyEmiPaise?: bigint;
  indicativeTotalReceivablePaise?: bigint;
  listingStatus?: string;
}

export interface CommitmentLifecycleEvent {
  id: bigint;
  commitmentId: bigint;
  commitmentUuid: string;
  fromStatus?: string | null;
  toStatus: string;
  actorUserId?: bigint | null;
  actorRole: string;
  eventReason: string;
  metadata: Record<string, any>;
  createdAt: string;
}

export interface CreateCommitmentDraftParams {
  lenderId: bigint;
  authUserId: bigint;
  marketplaceListingId: bigint;
  commitmentAmountPaise: bigint;
  idempotencyKey?: string;
}

export interface ConfirmCommitmentParams {
  commitmentId: bigint;
  lenderId: bigint;
  authUserId: bigint;
  affirmativeBorrowerSelectionConsent: boolean;
  statutoryRiskDisclosureAcknowledged: boolean;
  singleBorrowerCapAcknowledged: boolean;
  aggregateExposureCapAcknowledged: boolean;
  idempotencyKey?: string;
}

export interface WithdrawCommitmentParams {
  commitmentId: bigint;
  lenderId: bigint;
  authUserId: bigint;
  reason: string;
}
