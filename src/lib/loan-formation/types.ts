// =============================================================================
// Bankscart Loan Formation Readiness & Commitment Aggregation Domain Types
// Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control
// Model A: Manual Marketplace & Explicit Individual Lender Affirmative Selection
// Total Financial Isolation: Zero Real Loans, Zero Escrow Movements, Zero Ledger Entries
// =============================================================================

export type CommitmentAggregationState =
  | 'NO_COMMITMENTS'
  | 'PARTIALLY_COMMITTED'
  | 'FULLY_COMMITTED'
  | 'OVER_COMMITTED'
  | 'COMMITMENTS_INVALID'
  | 'COMMITMENTS_REQUIRE_REVALIDATION';

export type LoanFormationReadinessStatus =
  | 'EVALUATING'
  | 'FORMATION_READY'
  | 'FORMATION_BLOCKED'
  | 'REVOKED';

export type ReadinessGateId =
  | 'FUNDING_TARGET_MATCH'
  | 'BORROWER_STATUTORY_CAP'
  | 'SINGLE_BORROWER_CAP'
  | 'LENDER_STATUTORY_CAPS'
  | 'TERMS_COMPATIBILITY'
  | 'CONSENT_INTEGRITY'
  | 'BORROWER_STATUS_ACTIVE'
  | 'MARKETPLACE_LISTING_STATE';

export interface ReadinessGateResult {
  gateId: ReadinessGateId;
  name: string;
  passed: boolean;
  reason: string;
  statutoryReference?: string;
  details?: Record<string, any>;
}

export interface EligibleCommitmentDetail {
  commitmentId: string;
  commitmentUuid: string;
  lenderId: string;
  authUserId: string;
  commitmentAmountPaise: string; // BigInt as string
  committedAt: string;
  consentHash: string;
  caCertificateVerified: boolean;
  statutoryDeclarationsAcknowledged: boolean;
  termsSnapshotHash?: string;
}

export interface IneligibleCommitmentDetail {
  commitmentId: string;
  commitmentUuid: string;
  lenderId: string;
  commitmentAmountPaise: string;
  status: string;
  reason: string;
}

export interface CommitmentAggregationResult {
  loanRequestId: string;
  marketplaceListingId: string | null;
  borrowerId: string;
  requestedPrincipalPaise: bigint;
  eligibleCommittedPaise: bigint;
  remainingPrincipalPaise: bigint;
  overcommittedPaise: bigint;
  commitmentProgressBps: number;
  eligibleLenderCount: number;
  eligibleCommitmentCount: number;
  ineligibleCommitmentCount: number;
  eligibleCommitments: EligibleCommitmentDetail[];
  ineligibleCommitments: IneligibleCommitmentDetail[];
  aggregationState: CommitmentAggregationState;
  termsDriftDetected: boolean;
  driftDetails: string[];
}

export interface LoanFormationReadinessEvaluation {
  id: string; // BigInt serialized as string
  evaluationUuid: string;
  loanRequestId: string;
  marketplaceListingId: string | null;
  borrowerId: string;
  requestedPrincipalPaise: bigint;
  eligibleCommittedPaise: bigint;
  remainingPrincipalPaise: bigint;
  commitmentProgressBps: number;
  eligibleLenderCount: number;
  eligibleCommitmentCount: number;
  ineligibleCommitmentCount: number;
  aggregationState: CommitmentAggregationState;
  readinessStatus: LoanFormationReadinessStatus;
  isFormationReady: boolean;
  readinessSnapshot: Record<string, any>;
  snapshotHash: string;
  blockers: string[];
  gateResults: ReadinessGateResult[];
  makerUserId?: string | null;
  makerRecommendation?: 'RECOMMEND_FORMATION' | 'RECOMMEND_BLOCK' | null;
  makerNotes?: string | null;
  makerSubmittedAt?: string | null;
  checkerUserId?: string | null;
  checkerDecision?: 'APPROVED' | 'REJECTED' | 'REVOKED' | null;
  checkerNotes?: string | null;
  checkerDecidedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EvaluateReadinessParams {
  loanRequestId?: string;
  marketplaceListingId?: bigint | string;
  actorUserId?: bigint | string;
  actorRole?: string;
}

export interface MakerReviewParams {
  evaluationId: bigint | string;
  makerUserId: bigint | string;
  makerRole: string;
  recommendation: 'RECOMMEND_FORMATION' | 'RECOMMEND_BLOCK';
  notes: string;
}

export interface CheckerDecisionParams {
  evaluationId: bigint | string;
  checkerUserId: bigint | string;
  checkerRole: string;
  decision: 'APPROVED' | 'REJECTED';
  notes: string;
  expectedSnapshotHash: string;
}

export interface RevokeReadinessParams {
  evaluationId: bigint | string;
  actorUserId: bigint | string;
  actorRole: string;
  reason: string;
}
