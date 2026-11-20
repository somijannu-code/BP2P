// =============================================================================
// Bankscart Deterministic Affordability Calculator
// Phase 19: High-Precision Paise Math, Zero Floating-Point Arithmetic
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025;
//                      Responsible Lending Conduct & DTI Capacity Verification
// =============================================================================

import { Money } from '../financial/money';
import {
  BorrowerFinancialProfile,
  BorrowerLiability,
  AffordabilityMetrics,
} from './types';

export class AffordabilityCalculator {
  // Default conservative benchmark interest rate (15.00% p.a.) used for indicative affordability assessment
  public static readonly DEFAULT_BENCHMARK_INTEREST_RATE_BPS = 1500;

  /**
   * Calculates comprehensive affordability metrics deterministically in BigInt Paise.
   * Prohibits floating-point arithmetic for precision and regulatory auditability.
   */
  public static calculateAffordability(params: {
    profile: BorrowerFinancialProfile;
    liabilities: BorrowerLiability[];
    requestedAmountPaise: bigint;
    requestedTenureMonths: number;
    benchmarkRateBps?: number;
  }): AffordabilityMetrics {
    const { profile, liabilities, requestedAmountPaise, requestedTenureMonths } = params;
    const benchmarkRate = params.benchmarkRateBps || this.DEFAULT_BENCHMARK_INTEREST_RATE_BPS;
    const notes: string[] = [];

    // 1. Calculate Income Dimensions
    const isVerifiedIncome =
      profile.incomeVerificationStatus === 'DOCUMENT_VERIFIED' ||
      profile.incomeVerificationStatus === 'BANK_STATEMENT_VERIFIED';

    const verifiedIncomePaise = isVerifiedIncome ? profile.netMonthlyIncomePaise : 0n;
    const unverifiedIncomePaise = isVerifiedIncome ? 0n : profile.netMonthlyIncomePaise;
    const otherIncomePaise = profile.otherMonthlyIncomePaise;

    const totalNetMonthlyIncomePaise = profile.netMonthlyIncomePaise + profile.otherMonthlyIncomePaise;

    if (!isVerifiedIncome) {
      notes.push('Income is self-declared and has not undergone document or bank statement verification.');
    }
    if (totalNetMonthlyIncomePaise === 0n) {
      notes.push('Zero net monthly income declared. Loan is severely unaffordable.');
    }

    // 2. Calculate Total Monthly Living Expenses
    const totalMonthlyExpensesPaise =
      profile.monthlyHouseholdExpensesPaise +
      profile.monthlyRentOrMortgagePaise +
      profile.monthlyOtherExpensesPaise;

    // 3. Calculate Existing Monthly Debt Obligations (Sum of declared & verified EMIs)
    let existingMonthlyDebtObligationsPaise = 0n;
    for (const liability of liabilities) {
      if (liability.monthlyEmiPaise > 0n) {
        existingMonthlyDebtObligationsPaise += liability.monthlyEmiPaise;
      }
    }

    // 4. Current Debt-to-Income (DTI) Ratio in Basis Points (100 bps = 1.00%)
    let dtiRatioBps = 0;
    if (totalNetMonthlyIncomePaise > 0n) {
      dtiRatioBps = Number((existingMonthlyDebtObligationsPaise * 10000n) / totalNetMonthlyIncomePaise);
    } else if (existingMonthlyDebtObligationsPaise > 0n) {
      dtiRatioBps = 10000; // 100%
    }

    // 5. Current Disposable Income (DI = Net Income - Expenses - Existing Debt Obligations)
    const currentDisposableIncomePaise =
      totalNetMonthlyIncomePaise - totalMonthlyExpensesPaise - existingMonthlyDebtObligationsPaise;

    if (currentDisposableIncomePaise < 0n) {
      notes.push(
        `Pre-existing financial deficit: Current expenses and obligations exceed total income by ${Money.toRupeesString(
          -currentDisposableIncomePaise
        )}/month.`
      );
    }

    // 6. Calculate Proposed Loan Monthly EMI (Benchmark Rate)
    let indicativeProposedMonthlyEmiPaise = 0n;
    if (requestedAmountPaise > 0n && requestedTenureMonths > 0) {
      if (requestedTenureMonths <= 36) {
        indicativeProposedMonthlyEmiPaise = Money.calculateMonthlyEMI(
          requestedAmountPaise,
          benchmarkRate,
          requestedTenureMonths
        );
      } else {
        // Capped at 36 months for estimation if requested tenure breaches statutory limit
        indicativeProposedMonthlyEmiPaise = Money.calculateMonthlyEMI(
          requestedAmountPaise,
          benchmarkRate,
          36
        );
        notes.push('Requested tenure exceeds statutory maximum permissible tenure of 36 months.');
      }
    }

    // 7. Post-Loan Debt Obligations & Post-Loan DTI
    const totalPostLoanObligationsPaise = existingMonthlyDebtObligationsPaise + indicativeProposedMonthlyEmiPaise;

    let postLoanDtiRatioBps = 0;
    if (totalNetMonthlyIncomePaise > 0n) {
      postLoanDtiRatioBps = Number((totalPostLoanObligationsPaise * 10000n) / totalNetMonthlyIncomePaise);
    } else {
      postLoanDtiRatioBps = 10000;
    }

    // 8. Post-Loan Disposable Income (DI_after = DI - Proposed EMI)
    const postLoanDisposableIncomePaise = currentDisposableIncomePaise - indicativeProposedMonthlyEmiPaise;

    if (postLoanDisposableIncomePaise < 0n) {
      notes.push(
        `Deficit Post-Loan: Servicing proposed EMI of ${Money.toRupeesString(
          indicativeProposedMonthlyEmiPaise
        )}/month results in negative disposable income of ${Money.toRupeesString(
          postLoanDisposableIncomePaise
        )}/month.`
      );
    }

    // 9. Affordability Determination
    // Affordable requires:
    // a) Positive post-loan disposable income (> 0)
    // b) Post-loan DTI <= 60.00% (6,000 bps)
    // c) Net monthly income > 0
    const isAffordable =
      totalNetMonthlyIncomePaise > 0n &&
      postLoanDisposableIncomePaise >= 0n &&
      postLoanDtiRatioBps <= 6000;

    if (isAffordable) {
      notes.push(
        `Affordable capacity confirmed: Post-loan DTI is ${(postLoanDtiRatioBps / 100).toFixed(
          2
        )}% with ${Money.toRupeesString(postLoanDisposableIncomePaise)} monthly surplus.`
      );
    }

    return {
      totalVerifiedMonthlyIncomePaise: verifiedIncomePaise,
      totalOtherMonthlyIncomePaise: otherIncomePaise,
      totalNetMonthlyIncomePaise,
      totalMonthlyExpensesPaise,
      existingMonthlyDebtObligationsPaise,
      currentDisposableIncomePaise,
      dtiRatioBps,
      indicativeProposedMonthlyEmiPaise,
      postLoanDtiRatioBps,
      postLoanDisposableIncomePaise,
      isAffordable,
      notes,
    };
  }
}
