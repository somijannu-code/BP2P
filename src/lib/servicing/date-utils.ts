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
  /**
   * Phase 74: the borrower chose an EMI day, so the first EMI may fall 15–45 days after payout.
   * Maturity is then the first EMI date plus (tenure - 1) months. The 36-month statutory cap
   * from the execution date is unchanged.
   */
  preferredEmiDay?: number | null;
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
  let contractualMaturityDate = addCalendarMonths(execDateOnly, tenureMonths);
  if (params.preferredEmiDay && scheduleLegs.length > 0) {
    const first = scheduleLegs[0].dueDate.split('T')[0];
    const gapDays = Math.round((Date.parse(`${first}T00:00:00Z`) - Date.parse(`${execDateOnly}T00:00:00Z`)) / 86_400_000);
    if (gapDays > 45) {
      throw new Error(`INVALID_FIRST_DUE_DATE: First installment (${first}) is more than 45 days after execution (${execDateOnly}).`);
    }
    const fromFirst = addCalendarMonths(first, tenureMonths - 1);
    if (fromFirst > contractualMaturityDate) contractualMaturityDate = fromFirst;
  }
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

// =============================================================================
// CIC Reporting Calendar & Deadline Arithmetic
// Phase 26.1.3.4: Four-Cycle Monthly Reporting Cadence per RBI/DOR/2025-26/117 & 119
// Effective Date: July 1, 2026
// Reference Dates: 9th, 16th, 23rd, and Last Calendar Day of Month
// Deadlines:
//   - Cycles 1-3: Within 4 calendar days from reference date (13th, 20th, 27th)
//   - Cycle 4: By 5th calendar day of succeeding month (Full Month-End file)
// =============================================================================

export interface CicReportingCycle {
  cycleNumber: 1 | 2 | 3 | 4;
  referenceDate: string; // YYYY-MM-DD
  submissionDeadline: string; // YYYY-MM-DD
  submissionType: 'INCREMENTAL' | 'FULL_MONTH_END';
  description: string;
  daysToSubmit: number;
}

export interface CicReportingMonthSchedule {
  year: number;
  month: number;
  timezone: 'Asia/Kolkata';
  governingInstrument: string;
  effectiveDate: '2026-07-01';
  lastCalendarDay: number;
  cycles: [CicReportingCycle, CicReportingCycle, CicReportingCycle, CicReportingCycle];
}

/**
 * Obsolete reference dates (e.g. 7th, 14th, 21st from legacy / other regimes).
 * Strictly rejected under RBI/DOR/2025-26/117.
 */
export const OBSOLETE_CIC_REFERENCE_DAYS = [7, 14, 21] as const;

/**
 * Compute the complete 4-cycle CIC reporting schedule for a given year and month.
 */
export function getCicReportingScheduleForMonth(year: number, month: number): CicReportingMonthSchedule {
  if (month < 1 || month > 12) {
    throw new Error(`INVALID_MONTH: Month must be between 1 and 12. Provided: ${month}`);
  }
  if (year < 2000 || year > 2100) {
    throw new Error(`INVALID_YEAR: Year must be between 2000 and 2100. Provided: ${year}`);
  }

  const yyyy = year.toString().padStart(4, '0');
  const mm = month.toString().padStart(2, '0');
  const lastDay = getDaysInMonth(year, month);
  const lastDayStr = lastDay.toString().padStart(2, '0');

  // Month-end successor month calculation for Cycle 4 deadline (5th of next month)
  let nextMonth = month + 1;
  let nextYear = year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear = year + 1;
  }
  const nextYyyy = nextYear.toString().padStart(4, '0');
  const nextMm = nextMonth.toString().padStart(2, '0');
  const cycle4Deadline = `${nextYyyy}-${nextMm}-05`;

  const cycles: [CicReportingCycle, CicReportingCycle, CicReportingCycle, CicReportingCycle] = [
    {
      cycleNumber: 1,
      referenceDate: `${yyyy}-${mm}-09`,
      submissionDeadline: `${yyyy}-${mm}-13`,
      submissionType: 'INCREMENTAL',
      description: 'Cycle 1: 1st to 9th (Reference: 9th, Submission deadline: 13th)',
      daysToSubmit: 4,
    },
    {
      cycleNumber: 2,
      referenceDate: `${yyyy}-${mm}-16`,
      submissionDeadline: `${yyyy}-${mm}-20`,
      submissionType: 'INCREMENTAL',
      description: 'Cycle 2: 10th to 16th (Reference: 16th, Submission deadline: 20th)',
      daysToSubmit: 4,
    },
    {
      cycleNumber: 3,
      referenceDate: `${yyyy}-${mm}-23`,
      submissionDeadline: `${yyyy}-${mm}-27`,
      submissionType: 'INCREMENTAL',
      description: 'Cycle 3: 17th to 23rd (Reference: 23rd, Submission deadline: 27th)',
      daysToSubmit: 4,
    },
    {
      cycleNumber: 4,
      referenceDate: `${yyyy}-${mm}-${lastDayStr}`,
      submissionDeadline: cycle4Deadline,
      submissionType: 'FULL_MONTH_END',
      description: `Cycle 4: 24th to Month-End (Reference: ${lastDayStr}th, Full File Submission deadline: 5th of next month)`,
      daysToSubmit: 5,
    },
  ];

  return {
    year,
    month,
    timezone: 'Asia/Kolkata',
    governingInstrument: 'RBI/DOR/2025-26/117 & RBI/DOR/2025-26/119 (Dec 4, 2025) amending MD 12955',
    effectiveDate: '2026-07-01',
    lastCalendarDay: lastDay,
    cycles,
  };
}

/**
 * Validates whether a given ISO date string (YYYY-MM-DD) is an authoritative CIC reporting reference date.
 * Strictly rejects obsolete 7th, 14th, 21st dates with an explicit descriptive error.
 */
export function validateCicReportingReferenceDate(dateStr: string): {
  isValid: boolean;
  cycle?: CicReportingCycle;
  rejectionReason?: string;
} {
  const parts = dateStr.split('T')[0].split('-').map((p) => parseInt(p, 10));
  if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    return { isValid: false, rejectionReason: `INVALID_DATE_FORMAT: '${dateStr}' is not a valid YYYY-MM-DD date.` };
  }

  const [year, month, day] = parts;
  if (month < 1 || month > 12) {
    return { isValid: false, rejectionReason: `INVALID_MONTH: Month ${month} out of range 1-12.` };
  }

  // Reject obsolete 7th, 14th, 21st dates explicitly
  if (OBSOLETE_CIC_REFERENCE_DAYS.includes(day as any)) {
    return {
      isValid: false,
      rejectionReason: `OBSOLETE_CIC_REFERENCE_DATE: Day ${day} is an obsolete reference date. Authoritative reference dates under RBI/DOR/2025-26/117 are the 9th, 16th, 23rd, and last calendar day of the month.`,
    };
  }

  const schedule = getCicReportingScheduleForMonth(year, month);
  const matchingCycle = schedule.cycles.find((c) => c.referenceDate === dateStr.split('T')[0]);
  if (!matchingCycle) {
    return {
      isValid: false,
      rejectionReason: `NOT_A_CIC_REFERENCE_DATE: Date '${dateStr}' is not a valid CIC reporting reference date for ${year}-${month.toString().padStart(2, '0')}. Valid dates are: ${schedule.cycles.map((c) => c.referenceDate).join(', ')}.`,
    };
  }

  return { isValid: true, cycle: matchingCycle };
}

/**
 * Calculates next upcoming CIC reporting reference date and deadline as of a given date.
 */
export function getNextCicReportingDeadline(asOfDateStr: string): {
  asOfDate: string;
  nextReferenceDate: string;
  submissionDeadline: string;
  cycleNumber: 1 | 2 | 3 | 4;
  submissionType: 'INCREMENTAL' | 'FULL_MONTH_END';
  daysUntilReferenceDate: number;
  daysUntilSubmissionDeadline: number;
} {
  const dateOnly = asOfDateStr.split('T')[0];
  const parts = dateOnly.split('-').map((p) => parseInt(p, 10));
  if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
    throw new Error(`INVALID_DATE_FORMAT: Date '${asOfDateStr}' must be YYYY-MM-DD.`);
  }

  const [year, month, day] = parts;
  const currentMonthSchedule = getCicReportingScheduleForMonth(year, month);

  // Look for first cycle whose deadline is on or after asOfDate
  for (const cycle of currentMonthSchedule.cycles) {
    if (cycle.submissionDeadline >= dateOnly) {
      const refTime = new Date(`${cycle.referenceDate}T00:00:00+05:30`).getTime();
      const deadTime = new Date(`${cycle.submissionDeadline}T00:00:00+05:30`).getTime();
      const asOfTime = new Date(`${dateOnly}T00:00:00+05:30`).getTime();
      const daysUntilRef = Math.ceil((refTime - asOfTime) / (1000 * 60 * 60 * 24));
      const daysUntilDead = Math.ceil((deadTime - asOfTime) / (1000 * 60 * 60 * 24));

      return {
        asOfDate: dateOnly,
        nextReferenceDate: cycle.referenceDate,
        submissionDeadline: cycle.submissionDeadline,
        cycleNumber: cycle.cycleNumber,
        submissionType: cycle.submissionType,
        daysUntilReferenceDate: daysUntilRef,
        daysUntilSubmissionDeadline: daysUntilDead,
      };
    }
  }

  // If past month-end deadline, move to next month cycle 1
  let nextMonth = month + 1;
  let nextYear = year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear = year + 1;
  }
  const nextMonthSchedule = getCicReportingScheduleForMonth(nextYear, nextMonth);
  const cycle1 = nextMonthSchedule.cycles[0];

  const refTime = new Date(`${cycle1.referenceDate}T00:00:00+05:30`).getTime();
  const deadTime = new Date(`${cycle1.submissionDeadline}T00:00:00+05:30`).getTime();
  const asOfTime = new Date(`${dateOnly}T00:00:00+05:30`).getTime();
  const daysUntilRef = Math.ceil((refTime - asOfTime) / (1000 * 60 * 60 * 24));
  const daysUntilDead = Math.ceil((deadTime - asOfTime) / (1000 * 60 * 60 * 24));

  return {
    asOfDate: dateOnly,
    nextReferenceDate: cycle1.referenceDate,
    submissionDeadline: cycle1.submissionDeadline,
    cycleNumber: cycle1.cycleNumber,
    submissionType: cycle1.submissionType,
    daysUntilReferenceDate: daysUntilRef,
    daysUntilSubmissionDeadline: daysUntilDead,
  };
}

/**
 * Indian business date (Asia/Kolkata, UTC+05:30, no DST) as YYYY-MM-DD.
 * Phase 64: servicing must not use the UTC date — between 00:00 and 05:30 IST the UTC date is
 * still the previous day, which would understate days-past-due by one.
 */
export function istBusinessDate(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}
