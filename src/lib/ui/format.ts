// Phase 66: display helpers — names as people write them, not as databases store them.
const KEEP_UPPER = /^(II|III|IV|HUF|LLP|PVT|LTD)$/;

/** "TARA FIXTURAN" / "tara fixturan" → "Tara Fixturan". Mixed-case input is left as typed. */
export function formatPersonName(name?: string | null): string {
  const n = (name || '').trim().replace(/\s+/g, ' ');
  if (!n) return '';
  if (n !== n.toUpperCase() && n !== n.toLowerCase()) return n;
  return n
    .toLowerCase()
    .split(' ')
    .map((w) => (KEEP_UPPER.test(w.toUpperCase()) ? w.toUpperCase() : w.replace(/(^|[-'.])([a-z])/g, (_m, p, c) => p + c.toUpperCase())))
    .join(' ');
}

/** "UNDERWRITING_REVIEW" → "Underwriting review" for status codes that have no specific label. */
export function humanizeCode(code?: string | null): string {
  const c = (code || '').trim();
  if (!c) return '';
  const s = c.replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * A date as people in India read it: "17 Jan 2027". Calendar dates ("2027-01-17") are shown as stored, whatever the
 * viewer's time zone; timestamps are shown on the Indian calendar day. Returns '' for empty or invalid input.
 */
export function formatIndiaDate(v?: string | number | Date | null, opts: { withTime?: boolean } = {}): string {
  if (v === null || v === undefined || v === '') return '';
  const dateOnly = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const d = dateOnly ? new Date(`${v}T00:00:00Z`) : v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: dateOnly ? 'UTC' : 'Asia/Kolkata',
    day: '2-digit', month: 'short', year: 'numeric',
    ...(opts.withTime && !dateOnly ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

const STATUS_LABELS: Record<string, string> = {
  PENDING_CHECKER: 'Waiting for second approval', PENDING_MAKER: 'Waiting for review', PENDING_REVIEW: 'Waiting for review',
  SETTLEMENT_PROPOSED: 'Settlement proposed', PAYMENT_RECORDED: 'Payment recorded', SETTLED: 'Settled',
  REQUESTED: 'Requested', MAKER_APPROVED: 'Recommended, waiting for second approval', REJECTED: 'Rejected', APPROVED: 'Approved',
  DISBURSED: 'Paid out', FULLY_FUNDED: 'Fully funded', PARTIALLY_FUNDED: 'Partly funded', PUBLISHED: 'Open for lenders',
  OPEN: 'Open', CLOSED: 'Closed', CANCELLED: 'Cancelled', WAIVED: 'Waived', PAID: 'Paid', PARTIALLY_PAID: 'Partly paid',
  OVERDUE: 'Overdue', DUE: 'Due', SCHEDULED: 'Upcoming', UPCOMING: 'Upcoming', NPA: 'Non-performing (over 90 days overdue)',
  COMMITTED: 'Committed', CONFIRMED: 'Confirmed', WITHDRAWN: 'Withdrawn', REFUNDED: 'Refunded', EXPIRED: 'Expired',
  UNDER_REVIEW: 'Under review', SUBMITTED: 'Submitted', DRAFT: 'Draft', MORE_INFO_REQUESTED: 'More information needed',
  RETURNED: 'Returned to you', DECLINED: 'Declined', LISTED: 'Open for lenders', ACTIVE: 'Active', COMPLETED: 'Completed',
  IN_PROGRESS: 'In progress', ESCALATED: 'Escalated', RESOLVED: 'Resolved', KYC_VERIFIED: 'Verified', VERIFIED: 'Verified',
  PENDING_VERIFICATION: 'Verification pending', MANUAL_REVIEW: 'Manual review', COOLING_OFF_EXIT: 'Cooling-off exit',
  FULL_REPAYMENT: 'Repaid in full', SANDBOX: 'Sandbox (no real money)',
};

/** Plain words for a status or category code: GRADE_A → "Grade A", TIER_1 → "Tier 1 city", PENDING_CHECKER → "Waiting for second approval". */
export function statusLabel(code?: string | null): string {
  const c = (code || '').trim().toUpperCase();
  if (!c) return '';
  if (STATUS_LABELS[c]) return STATUS_LABELS[c];
  const g = /^GRADE_([A-Z][+-]?)$/.exec(c);
  if (g) return `Grade ${g[1]}`;
  const t = /^TIER_(\d)$/.exec(c);
  if (t) return `Tier ${t[1]} city`;
  return humanizeCode(c);
}
