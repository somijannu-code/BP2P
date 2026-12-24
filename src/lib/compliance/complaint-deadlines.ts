// Phase 91: complaint dates in India calendar days. Safe to use in the browser.
// 48 hours to acknowledge is our own target; one month to resolve is the RBI limit (P2P Directions 2025, para 51).

export type DeadlineStage = 'ACK_LATE' | 'DAY_20' | 'DAY_25' | 'DAY_28' | 'PAST_MONTH';
export const CLOSED_COMPLAINT_STATUSES = ['RESOLVED', 'CLOSED'] as const;
export const REOPEN_DAYS = 30;

export const isOpenComplaint = (status: string) => !(CLOSED_COMPLAINT_STATUSES as readonly string[]).includes(status);

const indiaDay = (v: string | Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v));
/** Whole India calendar days from one moment to another (0 on the same day). */
export function daysBetween(from: string | Date, to: string | Date): number {
  return Math.round((Date.parse(`${indiaDay(to)}T00:00:00Z`) - Date.parse(`${indiaDay(from)}T00:00:00Z`)) / 86_400_000);
}

export interface ComplaintDates { status: string; created_at: string | Date; acknowledgment_due_at: string | Date | null; resolution_due_at: string | Date | null }

export interface DeadlineView {
  open: boolean;
  /** Waiting for acknowledgement. */
  waitingAck: boolean;
  ackLate: boolean;
  /** Days left to resolve; negative when late; null when closed. */
  daysLeft: number | null;
  pastMonth: boolean;
  stage: DeadlineStage | null;
}

export function complaintDeadline(t: ComplaintDates, now: Date = new Date()): DeadlineView {
  const open = isOpenComplaint(t.status);
  const waitingAck = t.status === 'SUBMITTED';
  const ackLate = waitingAck && !!t.acknowledgment_due_at && now.getTime() > new Date(t.acknowledgment_due_at).getTime();
  if (!open) return { open, waitingAck, ackLate: false, daysLeft: null, pastMonth: false, stage: null };
  const age = daysBetween(t.created_at, now);
  const daysLeft = t.resolution_due_at ? daysBetween(now, t.resolution_due_at) : 30 - age;
  const pastMonth = daysLeft < 0;
  const stage: DeadlineStage | null = pastMonth ? 'PAST_MONTH' : age >= 28 ? 'DAY_28' : age >= 25 ? 'DAY_25' : age >= 20 ? 'DAY_20' : null;
  return { open, waitingAck, ackLate, daysLeft, pastMonth, stage };
}

/** Last day the customer can reopen a resolved complaint, or null. */
export function reopenUntil(resolvedAt: string | Date | null | undefined): Date | null {
  return resolvedAt ? new Date(new Date(resolvedAt).getTime() + REOPEN_DAYS * 86_400_000) : null;
}
export function canReopen(status: string, resolvedAt: string | Date | null | undefined, now: Date = new Date()): boolean {
  const until = reopenUntil(resolvedAt);
  return !isOpenComplaint(status) && !!until && now.getTime() <= until.getTime();
}
