// Phase 74: funding window, preferred EMI day and penal charges.
// These are DRAFT policy values pending Board approval, kept in one place so every screen, the KFS
// and the scheduled jobs read the same numbers. Nothing here is charged to anyone until the policy
// status is changed to APPROVED by a Board-approved policy release.
import { addCalendarMonths } from '@/lib/servicing/date-utils';

export const SERVICING_POLICY_VERSION = 'BANKSCART_SERVICING_DRAFT_2026_12';
export const SERVICING_POLICY_STATUS: 'DRAFT_PENDING_BOARD_APPROVAL' | 'APPROVED' = 'DRAFT_PENDING_BOARD_APPROVAL';
export const SERVICING_POLICY_NOTICE = 'Draft policy, pending board approval.';

/** How long a published listing stays open for lenders before it expires unfunded. */
export const LISTING_FUNDING_WINDOW_DAYS = 14;
/** Draft: staff may extend a listing's funding deadline once, by at most this many days (maker-checker). */
export const LISTING_DEADLINE_EXTENSION_MAX_DAYS = 14;

/** Borrowers may pick an EMI day from 1 to 10 (to fall soon after salary credit). */
export const EMI_DAY_MIN = 1;
export const EMI_DAY_MAX = 10;
/** The first EMI is never sooner than this many days after payout. */
export const MIN_DAYS_TO_FIRST_EMI = 15;

/**
 * Penal charges for a late EMI (RBI circular on penal charges in loan accounts, 18 Aug 2023):
 * a fixed charge, not penal interest; never added to the interest rate; never capitalised or
 * compounded; disclosed in the Key Fact Statement and on the website. DRAFT: disclosed only —
 * not levied until the policy is Board-approved.
 */
export const PENAL_CHARGE_POLICY = {
  version: SERVICING_POLICY_VERSION,
  status: SERVICING_POLICY_STATUS,
  perMissedInstalmentPaise: 30000n, // ₹300 per instalment not paid by its due date
  graceDays: 3, // no charge if paid within 3 days of the due date
  maxPerInstalment: 1, // charged at most once per instalment
  gstApplies: true,
  capitalised: false,
  addedToInterestRate: false,
} as const;

export function penalChargesLevied(): boolean {
  const status: string = PENAL_CHARGE_POLICY.status;
  return status === 'APPROVED';
}

export function penalChargeSummary(): string {
  const rupees = Number(PENAL_CHARGE_POLICY.perMissedInstalmentPaise) / 100;
  return `₹${rupees.toLocaleString('en-IN')} plus GST for each EMI not paid within ${PENAL_CHARGE_POLICY.graceDays} days of its due date, charged once per EMI. It is a fixed charge: it is not added to your interest rate and no interest is charged on it.`;
}

export function isValidEmiDay(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= EMI_DAY_MIN && v <= EMI_DAY_MAX;
}

/** Parse a request field: undefined → not given, null/'' → cleared, else 1–10 or throws. */
export function parseEmiDay(raw: unknown): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const n = typeof raw === 'string' ? Number(raw) : raw;
  if (!isValidEmiDay(n)) throw new Error(`INVALID_EMI_DAY: preferred EMI day must be a whole number from ${EMI_DAY_MIN} to ${EMI_DAY_MAX}.`);
  return n;
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

function withDay(ym: string, day: number): string {
  return `${ym.slice(0, 7)}-${String(day).padStart(2, '0')}`;
}

/**
 * First EMI date for a preferred day: the earliest date falling on that day of a month which is at
 * least MIN_DAYS_TO_FIRST_EMI days after the payout (value) date. Gap is therefore 15–45 days.
 */
export function firstEmiDate(valueDate: string, emiDay: number): string {
  if (!isValidEmiDay(emiDay)) throw new Error('INVALID_EMI_DAY');
  for (let m = 0; m <= 2; m++) {
    const candidate = withDay(addCalendarMonths(withDay(valueDate, 1), m), emiDay);
    if (daysBetween(valueDate, candidate) >= MIN_DAYS_TO_FIRST_EMI) return candidate;
  }
  throw new Error('EMI_DATE_UNRESOLVED');
}

/**
 * All EMI due dates for a preferred day: monthly on that day from the first EMI date. EMI amounts
 * are unchanged (no broken-period interest adjustment in this draft policy; to be settled with the
 * Board-approved policy).
 */
export function emiDueDates(valueDate: string, emiDay: number, instalments: number): string[] {
  const first = firstEmiDate(valueDate, emiDay);
  return Array.from({ length: instalments }, (_, i) => withDay(addCalendarMonths(withDay(first, 1), i), emiDay));
}

/** Funding deadline (ISO timestamp) for a listing published at `publishedAt`. */
export function fundingDeadline(publishedAt: Date, days = LISTING_FUNDING_WINDOW_DAYS): Date {
  return new Date(publishedAt.getTime() + days * 86_400_000);
}

/** True once migration 062 is applied (columns exist). Never cached: Neon may be migrated while running. */
export async function hasPhase74Schema(client: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> }): Promise<boolean> {
  try {
    const r = await client.query(
      `SELECT COUNT(*)::int AS n FROM information_schema.columns
        WHERE (table_name = 'marketplace_listings' AND column_name IN ('funding_window_days', 'expired_at'))
           OR (table_name = 'borrower_loan_requests' AND column_name = 'preferred_emi_day');`
    );
    return Number(r.rows[0]?.n || 0) >= 3;
  } catch {
    return false;
  }
}

export interface PenalChargeDisclosure {
  policyVersion: string;
  status: typeof SERVICING_POLICY_STATUS;
  levied: boolean;
  perMissedInstalmentPaise: string;
  graceDays: number;
  gstApplies: boolean;
  summary: string;
  notice: string;
}

export function penalChargeDisclosure(): PenalChargeDisclosure {
  const levied = penalChargesLevied();
  return {
    policyVersion: PENAL_CHARGE_POLICY.version,
    status: PENAL_CHARGE_POLICY.status,
    levied,
    perMissedInstalmentPaise: PENAL_CHARGE_POLICY.perMissedInstalmentPaise.toString(),
    graceDays: PENAL_CHARGE_POLICY.graceDays,
    gstApplies: PENAL_CHARGE_POLICY.gstApplies,
    summary: penalChargeSummary(),
    notice: levied
      ? 'This charge applies to your loan.'
      : 'Draft policy pending Board approval: this charge is not being collected today. You will be told before it starts.',
  };
}
