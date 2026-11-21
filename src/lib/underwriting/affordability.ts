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
    const benchmarkRate =
      params.benchmarkRateBps !== undefined ? params.benchmarkRateBps : this.DEFAULT_BENCHMARK_INTEREST_RATE_BPS;
    const notes: string[] = [];

    // 1. Calculate Income Dimensions with Negative-Input Clamping & Null Safety
    const rawNetIncome = profile.netMonthlyIncomePaise ?? 0n;
    const rawOtherIncome = profile.otherMonthlyIncomePaise ?? 0n;
    const netIncomePaise = rawNetIncome < 0n ? 0n : rawNetIncome;
    const otherIncomePaise = rawOtherIncome < 0n ? 0n : rawOtherIncome;

    if (rawNetIncome < 0n || rawOtherIncome < 0n) {
      notes.push('Negative income inputs detected; clamped to zero for affordability evaluation.');
    }

    const isVerifiedIncome =
      profile.incomeVerificationStatus === 'DOCUMENT_VERIFIED' ||
      profile.incomeVerificationStatus === 'BANK_STATEMENT_VERIFIED';

    const verifiedIncomePaise = isVerifiedIncome ? netIncomePaise : 0n;
    const totalNetMonthlyIncomePaise = netIncomePaise + otherIncomePaise;

    if (!isVerifiedIncome) {
      notes.push('Income is self-declared and has not undergone document or bank statement verification.');
    }
    if (totalNetMonthlyIncomePaise === 0n) {
      notes.push('Zero net monthly income declared. Loan is severely unaffordable.');
    }

    // 2. Calculate Total Monthly Living Expenses with Negative-Input Clamping & Null Safety
    const rawHousehold = profile.monthlyHouseholdExpensesPaise ?? 0n;
    const rawRent = profile.monthlyRentOrMortgagePaise ?? 0n;
    const rawOtherExpenses = profile.monthlyOtherExpensesPaise ?? 0n;
    const householdExpenses = rawHousehold < 0n ? 0n : rawHousehold;
    const rentExpenses = rawRent < 0n ? 0n : rawRent;
    const otherExpenses = rawOtherExpenses < 0n ? 0n : rawOtherExpenses;

    const totalMonthlyExpensesPaise = householdExpenses + rentExpenses + otherExpenses;

    // 3. Calculate Existing Monthly Debt Obligations (with ID deduplication & negative clamping)
    let existingMonthlyDebtObligationsPaise = 0n;
    const seenLiabilityIds = new Set<string>();

    for (const liability of liabilities) {
      if (liability.id) {
        if (seenLiabilityIds.has(liability.id)) continue;
        seenLiabilityIds.add(liability.id);
      }
      const rawEmi = liability.monthlyEmiPaise ?? 0n;
      const emi = rawEmi < 0n ? 0n : rawEmi;
      if (emi > 0n) {
        existingMonthlyDebtObligationsPaise += emi;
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

    // 6. Calculate Proposed Loan Monthly EMI (Benchmark Rate & Zero-Interest Edge Case)
    let indicativeProposedMonthlyEmiPaise = 0n;
    if (requestedAmountPaise > 0n && requestedTenureMonths > 0) {
      if (benchmarkRate === 0) {
        // Zero-interest promotional / subsidy edge case: simple equal principal amortization
        const effectiveTenure = Math.min(36, requestedTenureMonths);
        indicativeProposedMonthlyEmiPaise = requestedAmountPaise / BigInt(effectiveTenure);
        notes.push('Zero-interest benchmark applied: EMI computed as straight-line principal division.');
      } else if (requestedTenureMonths <= 36) {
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
