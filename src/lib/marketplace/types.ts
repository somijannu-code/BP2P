// =============================================================================
// Bankscart Marketplace Domain Types & Interfaces
// Phase 21: Marketplace Listing Lifecycle & Opportunity Discovery
// Model A: Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

export type MarketplaceListingStatus =
  | 'PENDING_LISTING_REVIEW'
  | 'ACTIVE'
  | 'PAUSED'
  | 'FULLY_FUNDED'
  | 'EXPIRED'
  | 'WITHDRAWN'
  | 'REJECTED'
  // Legacy backward-compatible statuses
  | 'DRAFT'
  | 'APPROVED_FOR_LISTING'
  | 'FUNDING_IN_PROGRESS'
  | 'CLOSED'
  | 'CANCELLED';

/** DECLARED: typed by the borrower. DOCUMENTS_CHECKED: confirmed by two Bankscart staff from documents. */
export type IncomeDisclosureBasis = 'DECLARED' | 'DOCUMENTS_CHECKED';

export interface MarketplaceOpportunityDiscovery {
  id: string; // BigInt serialized as string
  listingUuid: string;
  loanRequestId?: string | null;
  anonymizedBorrowerCode: string;
  /** null when nobody has recorded it; never a default. */
  borrowerCityTier: string | null;
  borrowerIndustry: string | null;
  /** null when the listing has no linked underwriting assessment (never a default). */
  borrowerIncomeBracket: string | null;
  /** Phase 90: who the income band comes from, fixed when the loan was listed. null when there is no band. */
  borrowerIncomeBasis: IncomeDisclosureBasis | null;
  riskGrade: 'GRADE_A' | 'GRADE_B' | 'GRADE_C' | 'GRADE_D' | null;
  riskCategory: string | null;
  internalScore: number | null;
  assessmentId: string | null;
  /** When the underwriting assessment was made (ISO), or null. */
  assessedAt: string | null;
  /** F65-36: which record the assessment came from (new-route assessment or older-route evaluation), or null. */
  assessmentSource?: 'UNDERWRITING_ASSESSMENT' | 'UNDERWRITING_EVALUATION' | null;
  scoreLabel: string;
  purposeCategory: string;
  targetPrincipalPaise: bigint;
  fundedPrincipalPaise: bigint;
  remainingPrincipalPaise: bigint;
  fundingPercentage: number;
  tenureMonths: number;
  interestRateBps: number;
  aprBps: number;
  minInvestmentSlicePaise: bigint;
  maxInvestmentSlicePaise: bigint;
  status: MarketplaceListingStatus;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ListingEligibilityResult {
  eligible: boolean;
  loanRequestId: string;
  authUserId: number;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  loanPurpose: string;
  existingListingId?: string;
  existingListingStatus?: MarketplaceListingStatus;
  gateResults: {
    gateId: string;
    name: string;
    passed: boolean;
    reason: string;
  }[];
  failureReasons: string[];
}

export interface CreateListingFromRequestParams {
  loanRequestId: string;
  actorUserId: number;
  actorRole: string;
  options?: {
    borrowerCityTier?: string;
    borrowerIndustry?: string;
    notes?: string;
  };
}

export interface MarketplaceDiscoveryFilter {
  minAmountPaise?: bigint;
  maxAmountPaise?: bigint;
  minTenureMonths?: number;
  maxTenureMonths?: number;
  minInterestRateBps?: number;
  maxInterestRateBps?: number;
  riskGrade?: string;
  riskCategory?: string;
  purposeCategory?: string;
  search?: string;
  /** Phase 73: borrower income band as shown on the listing (e.g. '₹50,000 - ₹75,000'). */
  incomeBracket?: string;
  /** Phase 73: funding progress range, whole percent 0..100. */
  minFundingPct?: number;
  maxFundingPct?: number;
  sortBy?: 'created_at' | 'interest_rate_bps' | 'tenure_months' | 'target_principal_paise' | 'funding_pct' | 'internal_score';
  sortOrder?: 'ASC' | 'DESC';
  page?: number;
  limit?: number;
}

export interface MarketplaceDiscoveryPageResult {
  listings: MarketplaceOpportunityDiscovery[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statutoryRiskWarnings: string[];
}
