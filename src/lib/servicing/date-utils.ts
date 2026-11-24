// =============================================================================
// Servicing Date Utilities & Calendar Month Arithmetic
// Phase 26.1.1: Deterministic Calendar Month Addition & Contractual Maturity Validation
//
// Invariants:
//   - Strict integer calendar month date math with month-end clamping.
//   - Zero reliance on naive Date.prototype.setMonth() which overflows on month-ends (e.g., Jan 31).
//   - Full support for leap years, month-end anchoring, and non-leap transitions.
//   - Enforces RBI NBFC-P2P Directions Paragraph 29 statutory 36-month ceiling.
// =============================================================================

/**
 * Determine if a given Gregorian year is a leap year.
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Get maximum number of days in a given calendar month of a given year.
 * @param year Full year (e.g., 2026)
 * @param month 1-based month (1 = January, 12 = December)
 */
export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Add exact calendar months to an ISO date string (YYYY-MM-DD), with month-end clamping.
 * E.g.:
 *   2026-01-31 + 1 month -> 2026-02-28
 *   2024-01-31 + 1 month -> 2024-02-29 (leap year)
 *   2026-08-31 + 6 months -> 2027-02-28
 *   2024-02-29 + 12 months -> 2025-02-28
 *   2026-03-31 + 1 month -> 2026-04-30
 */
export function addCalendarMonths(startDateStr: string, monthsToAdd: number): string {
  const dateOnly = startDateStr.split('T')[0];
  const parts = dateOnly.split('-').map((p) => parseInt(p, 10));
  if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    throw new Error(`INVALID_DATE_FORMAT: Date string '${startDateStr}' must be in YYYY-MM-DD format.`);
  }

  const startYear = parts[0];
  const startMonth = parts[1]; // 1-12
  const startDay = parts[2]; // 1-31

  // Compute target month index (0-based) and target year
  const startMonthIndex = startMonth - 1; // 0-11
  const totalMonths = startYear * 12 + startMonthIndex + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1; // 1-12

  // Month-end clamping rule: clamp day to maximum days available in target month
  const maxDays = getDaysInMonth(targetYear, targetMonth);
  const targetDay = Math.min(startDay, maxDays);

  const yyyy = targetYear.toString().padStart(4, '0');
  const mm = targetMonth.toString().padStart(2, '0');
  const dd = targetDay.toString().padStart(2, '0');

  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Validate repayment schedule contractual maturity and due date monotonicity.
 * Fails closed if final installment exceeds contractual maturity or statutory 36-month cap.
 */
export function validateContractualMaturity(params: {
  executionDate: string; // YYYY-MM-DD
  tenureMonths: number;
  frequency?: string;
  scheduleLegs: Array<{ installmentNumber: number; dueDate: string }>;
}): {
  contractualMaturityDate: string;
  maxStatutoryMaturityDate: string;
} {
  const { executionDate, tenureMonths, scheduleLegs } = params;
  const frequency = params.frequency || 'MONTHLY';

  // 1. Frequency validation: Strictly MONTHLY
  if (frequency !== 'MONTHLY') {
    throw new Error(
      `UNSUPPORTED_REPAYMENT_FREQUENCY: Repayment frequency '${frequency}' is not supported. Only 'MONTHLY' frequency is permitted under Model A servicing.`
    );
  }

  // 2. Statutory tenure limits under RBI Paragraph 29 (Max 36 Months)
  if (tenureMonths <= 0 || tenureMonths > 36) {
    throw new Error(
      `STATUTORY_TENURE_EXCEEDED: Requested tenure of ${tenureMonths} months exceeds RBI statutory maximum ceiling of 36 months under Paragraph 29 of NBFC-P2P Directions.`
    );
  }

  if (!Array.isArray(scheduleLegs) || scheduleLegs.length === 0) {
    throw new Error('SCHEDULE_LEGS_MISSING: Schedule contains no amortization legs to validate.');
  }

  if (scheduleLegs.length !== tenureMonths) {
    throw new Error(
      `INSTALLMENT_COUNT_MISMATCH: Schedule contains ${scheduleLegs.length} installments, but agreed contractual tenure is ${tenureMonths} months.`
    );
  }

  // 3. Execution date anchor
  const execDateOnly = executionDate.split('T')[0];
  const contractualMaturityDate = addCalendarMonths(execDateOnly, tenureMonths);
  const maxStatutoryMaturityDate = addCalendarMonths(execDateOnly, 36);

  // 4. First installment validation
  const firstLeg = scheduleLegs[0];
  const firstDueDate = firstLeg.dueDate.split('T')[0];
  if (firstDueDate <= execDateOnly) {
    throw new Error(
      `INVALID_FIRST_DUE_DATE: First installment due date (${firstDueDate}) must be strictly after agreement execution date (${execDateOnly}).`
    );
  }

  // 5. Monotonicity and final due date validation
  let prevDueDate = execDateOnly;
  for (let i = 0; i < scheduleLegs.length; i++) {
    const leg = scheduleLegs[i];
    const legDueDate = leg.dueDate.split('T')[0];
    if (legDueDate <= prevDueDate) {
      throw new Error(
        `NON_MONOTONIC_DUE_DATE: Installment ${leg.installmentNumber} due date (${legDueDate}) is not strictly after previous date (${prevDueDate}).`
      );
    }
    prevDueDate = legDueDate;
  }

  const finalLeg = scheduleLegs[scheduleLegs.length - 1];
  const finalDueDate = finalLeg.dueDate.split('T')[0];

  // 6. Contractual maturity check
  if (finalDueDate > contractualMaturityDate) {
    throw new Error(
      `MATURITY_DATE_EXCEEDED: Final installment due date (${finalDueDate}) exceeds contractual maturity date (${contractualMaturityDate}) for agreed tenure of ${tenureMonths} months.`
    );
  }

  // 7. Statutory 36-month ceiling check
  if (finalDueDate > maxStatutoryMaturityDate) {
    throw new Error(
      `STATUTORY_MATURITY_EXCEEDED: Final installment due date (${finalDueDate}) exceeds statutory maximum 36-month maturity date (${maxStatutoryMaturityDate}) under RBI Paragraph 29.`
    );
  }

  return {
    contractualMaturityDate,
    maxStatutoryMaturityDate,
  };
}
