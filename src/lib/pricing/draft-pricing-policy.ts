// Phase 71: listing pricing comes from a named, versioned pricing policy instead of numbers
// written inline in the marketplace service. This grid is a DRAFT: it has not been approved by
// the board, and every screen that shows a rate from it says so.
import { LoanPricingService } from './pricing';

export const PRICING_POLICY_VERSION = 'BANKSCART_PRICING_DRAFT_2026_12';
export const PRICING_POLICY_STATUS = 'DRAFT_PENDING_BOARD_APPROVAL' as const;
export const PRICING_POLICY_NOTICE = 'Draft pricing, pending board approval.';

export type RiskGrade = 'GRADE_A' | 'GRADE_B' | 'GRADE_C' | 'GRADE_D';

/** Grade bands by internal score (lower bound inclusive), highest first. */
export const DRAFT_PRICING_GRID: ReadonlyArray<{ grade: RiskGrade; minScore: number; interestRateBps: number }> = [
  { grade: 'GRADE_A', minScore: 850, interestRateBps: 1350 },
  { grade: 'GRADE_B', minScore: 750, interestRateBps: 1650 },
  { grade: 'GRADE_C', minScore: 680, interestRateBps: 2000 },
  { grade: 'GRADE_D', minScore: Number.NEGATIVE_INFINITY, interestRateBps: 2500 },
];

export const DRAFT_RATE_RANGE_BPS = {
  min: Math.min(...DRAFT_PRICING_GRID.map((g) => g.interestRateBps)),
  max: Math.max(...DRAFT_PRICING_GRID.map((g) => g.interestRateBps)),
};

export function priceForScore(internalScore: number): { grade: RiskGrade; interestRateBps: number; policyVersion: string } {
  const band = DRAFT_PRICING_GRID.find((g) => internalScore >= g.minScore)!;
  return { grade: band.grade, interestRateBps: band.interestRateBps, policyVersion: PRICING_POLICY_VERSION };
}

/**
 * APR from what the borrower is actually charged: the interest rate plus the annualised upfront
 * platform fee (with GST) from the pricing module. No invented markup.
 */
export function aprBpsFor(principalPaise: bigint, interestRateBps: number, tenureMonths: number): number {
  return LoanPricingService.calculatePricing(principalPaise, interestRateBps, tenureMonths).annualPercentageRateBps;
}
