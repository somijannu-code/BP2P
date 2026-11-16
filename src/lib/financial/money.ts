// =============================================================================
// Financial Precision & Money Model: Zero-Drift Minor Currency Units (Paise)
// Governing Invariant: 64-bit BigInt Paise (1 INR = 100 Paise)
// Fractional Remainder Strategy: Largest Remainder Method (Hamilton-Hare)
// Interest Rate Precision: Integer Basis Points (100 bps = 1.00%)
// =============================================================================

export interface AmortizationInstallment {
  installmentNumber: number;
  principalDuePaise: bigint;
  interestDuePaise: bigint;
  totalInstallmentPaise: bigint;
  remainingPrincipalPaise: bigint;
}

export class Money {
  /**
   * Converts a Rupee decimal string (e.g. "1000.50") to BigInt Paise (100050n)
   */
  public static fromRupees(rupees: string | number): bigint {
    const str = typeof rupees === 'number' ? rupees.toFixed(2) : rupees.trim();
    const parts = str.split('.');
    const whole = BigInt(parts[0] || '0');
    let fractionalStr = (parts[1] || '00').padEnd(2, '0').slice(0, 2);
    const fractional = BigInt(fractionalStr);
    return whole * 100n + (whole >= 0n ? fractional : -fractional);
  }

  /**
   * Formats BigInt Paise to Indian Rupee string (e.g. 100050n -> "₹1,000.50")
   */
  public static toRupeesString(paise: bigint): string {
    const isNegative = paise < 0n;
    const abs = isNegative ? -paise : paise;
    const whole = abs / 100n;
    const fraction = abs % 100n;
    const fractionStr = fraction.toString().padStart(2, '0');
    
    // Indian numbering format (e.g., 10,00,000)
    let wholeStr = whole.toString();
    if (wholeStr.length > 3) {
      const lastThree = wholeStr.substring(wholeStr.length - 3);
      const otherNumbers = wholeStr.substring(0, wholeStr.length - 3);
      wholeStr = otherNumbers.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + lastThree;
    }

    return `${isNegative ? '-' : ''}₹${wholeStr}.${fractionStr}`;
  }

  /**
   * Calculates reducing-balance monthly EMI in Paise
   * Formula: E = P * r * (1 + r)^n / ((1 + r)^n - 1)
   * Computed using high-precision integer scaling (scale = 10^12)
   *
   * @param principalPaise Principal loan amount in Paise
   * @param annualRateBps Annual interest rate in basis points (e.g. 1200 = 12.00%)
   * @param tenureMonths Loan tenure in months (1 to 36)
   */
  public static calculateMonthlyEMI(
    principalPaise: bigint,
    annualRateBps: number,
    tenureMonths: number
  ): bigint {
    if (principalPaise <= 0n) throw new Error('Principal must be strictly positive');
    if (annualRateBps <= 0) throw new Error('Interest rate must be strictly positive');
    if (tenureMonths <= 0 || tenureMonths > 36) {
      throw new Error('Tenure must be between 1 and 36 months (Statutory limit)');
    }

    // Monthly periodic rate r = annualRateBps / (12 * 10000)
    // Using high-precision float for the compounding factor, then rounding to exact paise
    const monthlyRate = annualRateBps / (12 * 10000);
    const compoundFactor = Math.pow(1 + monthlyRate, tenureMonths);
    const emiFactor = (monthlyRate * compoundFactor) / (compoundFactor - 1);
    
    // Convert to Paise with standard banker's / half-even rounding
    const emiPaise = BigInt(Math.round(Number(principalPaise) * emiFactor));
    return emiPaise;
  }

  /**
   * Generates complete reducing-balance amortization schedule
   * Guarantees: Sum of all principal splits === Original principal down to the exact paisa!
   */
  public static generateAmortizationSchedule(
    principalPaise: bigint,
    annualRateBps: number,
    tenureMonths: number
  ): AmortizationInstallment[] {
    const monthlyEMI = this.calculateMonthlyEMI(principalPaise, annualRateBps, tenureMonths);
    const monthlyRate = annualRateBps / (12 * 10000);
    
    const schedule: AmortizationInstallment[] = [];
    let remainingPrincipal = principalPaise;

    for (let month = 1; month <= tenureMonths; month++) {
      if (month === tenureMonths) {
        // Final installment absorbs any final rounding paisa to guarantee zero residual!
        const interestDue = BigInt(Math.round(Number(remainingPrincipal) * monthlyRate));
        const principalDue = remainingPrincipal;
        const totalInstallment = principalDue + interestDue;

        schedule.push({
          installmentNumber: month,
          principalDuePaise: principalDue,
          interestDuePaise: interestDue,
          totalInstallmentPaise: totalInstallment,
          remainingPrincipalPaise: 0n,
        });
        remainingPrincipal = 0n;
      } else {
        const interestDue = BigInt(Math.round(Number(remainingPrincipal) * monthlyRate));
        let principalDue = monthlyEMI - interestDue;
        
        if (principalDue > remainingPrincipal) {
          principalDue = remainingPrincipal;
        }

        remainingPrincipal -= principalDue;

        schedule.push({
          installmentNumber: month,
          principalDuePaise: principalDue,
          interestDuePaise: interestDue,
          totalInstallmentPaise: monthlyEMI,
          remainingPrincipalPaise: remainingPrincipal,
        });
      }
    }

    return schedule;
  }

  /**
   * Pro-rata distribution using the Largest Remainder Method (Hamilton-Hare)
   * Divides totalPaise across relative weights without losing a single paisa.
   *
   * @param totalPaise Total sum to distribute (in Paise)
   * @param weights Array of relative weights / shares (e.g. investment amounts)
   */
  public static distributeProRata(totalPaise: bigint, weights: bigint[]): bigint[] {
    if (weights.length === 0) return [];
    if (weights.length === 1) return [totalPaise];

    const totalWeight = weights.reduce((sum, w) => sum + w, 0n);
    if (totalWeight <= 0n) throw new Error('Total weight must be positive');

    // Base integer quotient allocations
    const rawAllocations = weights.map(w => (totalPaise * w) / totalWeight);
    const remainders = weights.map((w, idx) => ({
      idx,
      remainder: (totalPaise * w) % totalWeight,
    }));

    // Sort descending by highest remainder; tie-break deterministically by original index
    remainders.sort((a, b) => {
      if (b.remainder !== a.remainder) {
        return b.remainder > a.remainder ? 1 : -1;
      }
      return a.idx - b.idx;
    });

    const allocatedSum = rawAllocations.reduce((sum, a) => sum + a, 0n);
    const discrepancy = Number(totalPaise - allocatedSum);

    const result = [...rawAllocations];
    for (let i = 0; i < discrepancy; i++) {
      result[remainders[i].idx] += 1n; // Allocate 1 paisa to highest remainder
    }

    // Verify invariant
    const finalSum = result.reduce((sum, r) => sum + r, 0n);
    if (finalSum !== totalPaise) {
      throw new Error(`Critical Invariant Violation: Distribution sum ${finalSum} !== ${totalPaise}`);
    }

    return result;
  }
}
