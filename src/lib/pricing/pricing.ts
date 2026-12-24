// =============================================================================
// Loan Pricing, APR Calculation & Statutory Disclosures Module
// Conforms to RBI Guidelines on Digital Lending & Standardized Key Fact Statement (KFS)
// Zero flat-rate quotes; reducing-balance calculations exclusively
// =============================================================================

import { Money } from '../financial/money';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export interface PricingSummary {
  principalAmountPaise: bigint;
  tenureMonths: number;
  interestRateBps: number;
  annualPercentageRateBps: number;
  monthlyEmiPaise: bigint;
  totalInterestPaise: bigint;
  totalRepaymentPaise: bigint;
  upfrontPlatformFeePaise: bigint;
  netDisbursementPaise: bigint;
  effectiveAnnualizedCostPercent: string;
}

export interface KeyFactStatement {
  statementDate: string;
  loanId: string;
  borrowerCode: string;
  riskGrade: string;
  approvedPrincipal: string;
  tenure: string;
  interestRateAnnual: string;
  annualPercentageRate: string;
  monthlyEMI: string;
  totalInterestPayable: string;
  upfrontProcessingFee: string;
  netDisbursedAmount: string;
  totalRepaymentAmount: string;
  coolingOffPeriodDays: number;
  statutoryWarnings: string[];
}

export class LoanPricingService {
  /**
   * Default platform facilitation fee: 200 bps (2.00%) + 18% GST = 236 bps (2.36%)
   */
  public static readonly DEFAULT_PLATFORM_FEE_BPS = 200;
  public static readonly GST_BPS = 36; // 18% of 2.00% = 0.36% (36 bps)

  /**
   * Computes comprehensive loan pricing using reducing-balance formula
   */
  public static calculatePricing(
    principalPaise: bigint,
    interestRateBps: number,
    tenureMonths: number,
    platformFeeBps: number = this.DEFAULT_PLATFORM_FEE_BPS
  ): PricingSummary {
    if (principalPaise <= 0n) throw new Error('Principal amount must be positive');
    if (tenureMonths <= 0 || tenureMonths > 36) throw new Error('Tenure must be between 1 and 36 months');
    if (interestRateBps <= 0) throw new Error('Interest rate must be positive');

    // 1. Calculate Monthly Reducing Balance EMI
    const monthlyEmiPaise = Money.calculateMonthlyEMI(principalPaise, interestRateBps, tenureMonths);

    // 2. Total Repayment & Total Interest
    const totalRepaymentPaise = monthlyEmiPaise * BigInt(tenureMonths);
    const totalInterestPaise = totalRepaymentPaise - principalPaise;

    // 3. Upfront Platform Fee & GST
    const baseFeePaise = (principalPaise * BigInt(platformFeeBps)) / 10000n;
    const gstPaise = (baseFeePaise * 1800n) / 10000n; // 18% GST
    const upfrontPlatformFeePaise = baseFeePaise + gstPaise;

    // 4. Net Disbursable Capital
    const netDisbursementPaise = principalPaise - upfrontPlatformFeePaise;

    // 5. Annual Percentage Rate (APR)
    // APR accounts for annualized interest rate + annualized impact of upfront fee
    const feeImpactBps = Math.round((Number(upfrontPlatformFeePaise) / Number(principalPaise)) * (12 / tenureMonths) * 10000);
    const annualPercentageRateBps = interestRateBps + feeImpactBps;

    return {
      principalAmountPaise: principalPaise,
      tenureMonths,
      interestRateBps,
      annualPercentageRateBps,
      monthlyEmiPaise,
      totalInterestPaise,
      totalRepaymentPaise,
      upfrontPlatformFeePaise,
      netDisbursementPaise,
      effectiveAnnualizedCostPercent: (annualPercentageRateBps / 100).toFixed(2) + '%',
    };
  }

  /**
   * Generates a Standardized RBI Key Fact Statement (KFS)
   */
  public static generateKeyFactStatement(
    loanId: bigint,
    anonymizedBorrowerCode: string,
    riskGrade: string,
    principalPaise: bigint,
    interestRateBps: number,
    tenureMonths: number
  ): KeyFactStatement {
    const pricing = this.calculatePricing(principalPaise, interestRateBps, tenureMonths);

    return {
      statementDate: istBusinessDate(),
      loanId: loanId.toString(),
      borrowerCode: anonymizedBorrowerCode,
      riskGrade,
      approvedPrincipal: Money.toRupeesString(principalPaise),
      tenure: `${tenureMonths} Months`,
      interestRateAnnual: `${(interestRateBps / 100).toFixed(2)}% p.a. (Reducing)`,
      annualPercentageRate: `${(pricing.annualPercentageRateBps / 100).toFixed(2)}% p.a.`,
      monthlyEMI: Money.toRupeesString(pricing.monthlyEmiPaise),
      totalInterestPayable: Money.toRupeesString(pricing.totalInterestPaise),
      upfrontProcessingFee: Money.toRupeesString(pricing.upfrontPlatformFeePaise),
      netDisbursedAmount: Money.toRupeesString(pricing.netDisbursementPaise),
      totalRepaymentAmount: Money.toRupeesString(pricing.totalRepaymentPaise),
      coolingOffPeriodDays: 3,
      statutoryWarnings: this.getStatutoryLenderDisclosures(),
    };
  }

  /**
   * Non-Negotiable Statutory Risk Notice under RBI NBFC-P2P Master Directions
   */
  public static getStatutoryLenderDisclosures(): string[] {
    return [
      'P2P lending is an unsecured marketplace and carries significant risk of borrower default.',
      'Neither the Platform, nor the Reserve Bank of India, nor the Government of India guarantees repayment of principal or payment of interest.',
      'Lenders may lose partial or entire principal invested in peer loans.',
      'P2P loans are NOT bank deposits and are NOT covered by the Deposit Insurance and Credit Guarantee Corporation (DICGC).',
      'The platform does not assure or guarantee any fixed return or liquidity on invested capital.',
    ];
  }
}
