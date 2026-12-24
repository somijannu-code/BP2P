// Phase 94: what a lender's money would do if every EMI were paid on its due date. The same reducing-balance schedule
// the loan agreement uses (Money.generateAmortizationSchedule), run for the lender's own amount. It is arithmetic on the
// contract, not a forecast: every screen that shows it must say it is not assured.
import { Money } from '@/lib/financial/money';

export interface OnTimeSchedule {
  emiPaise: bigint;
  totalInterestPaise: bigint;
  totalPaise: bigint;
  rows: Array<{ month: number; principalPaise: bigint; interestPaise: bigint; totalPaise: bigint }>;
}

/** null when the terms are missing or out of range, so a screen shows nothing rather than a guess. */
export function onTimeSchedule(amountPaise: bigint, interestRateBps: number, tenureMonths: number): OnTimeSchedule | null {
  if (amountPaise <= 0n || !Number.isInteger(interestRateBps) || interestRateBps <= 0) return null;
  if (!Number.isInteger(tenureMonths) || tenureMonths < 1 || tenureMonths > 36) return null;
  const rows = Money.generateAmortizationSchedule(amountPaise, interestRateBps, tenureMonths).map((r) => ({
    month: r.installmentNumber, principalPaise: r.principalDuePaise, interestPaise: r.interestDuePaise, totalPaise: r.totalInstallmentPaise,
  }));
  const totalInterestPaise = rows.reduce((t, r) => t + r.interestPaise, 0n);
  return { emiPaise: rows[0].totalPaise, totalInterestPaise, totalPaise: amountPaise + totalInterestPaise, rows };
}
