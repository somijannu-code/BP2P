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
export function statusLabel(code?: string | null, lang: 'en' | 'hi' = 'en'): string {
  const c = (code || '').trim().toUpperCase();
  if (!c) return '';
  if (lang === 'hi') {
    if (STATUS_LABELS_HI[c]) return STATUS_LABELS_HI[c];
    const gh = /^GRADE_([A-Z][+-]?)$/.exec(c);
    if (gh) return `ग्रेड ${gh[1]}`;
    const th = /^TIER_(\d)$/.exec(c);
    if (th) return `टियर ${th[1]} शहर`;
  }
  if (STATUS_LABELS[c]) return STATUS_LABELS[c];
  const g = /^GRADE_([A-Z][+-]?)$/.exec(c);
  if (g) return `Grade ${g[1]}`;
  const t = /^TIER_(\d)$/.exec(c);
  if (t) return `Tier ${t[1]} city`;
  return humanizeCode(c);
}

/** Phase 75: Hindi labels for the same codes (codes without one fall back to English). */
export const STATUS_LABELS_HI: Record<string, string> = {
  PENDING_CHECKER: 'दूसरी मंज़ूरी का इंतज़ार', PENDING_MAKER: 'समीक्षा का इंतज़ार', PENDING_REVIEW: 'समीक्षा का इंतज़ार',
  SETTLEMENT_PROPOSED: 'निपटान प्रस्तावित', PAYMENT_RECORDED: 'भुगतान दर्ज', SETTLED: 'निपटान हो गया',
  REQUESTED: 'अनुरोध किया गया', MAKER_APPROVED: 'सिफ़ारिश हो गई, दूसरी मंज़ूरी का इंतज़ार', REJECTED: 'अस्वीकृत', APPROVED: 'मंज़ूर',
  DISBURSED: 'राशि दी गई', FULLY_FUNDED: 'पूरी फ़ंडिंग हो गई', PARTIALLY_FUNDED: 'आंशिक फ़ंडिंग', PUBLISHED: 'लेंडर के लिए खुला',
  OPEN: 'खुला', CLOSED: 'बंद', CANCELLED: 'रद्द', WAIVED: 'माफ़', PAID: 'भुगतान हो गया', PARTIALLY_PAID: 'आंशिक भुगतान',
  OVERDUE: 'बकाया (देर)', DUE: 'देय', SCHEDULED: 'आने वाली', UPCOMING: 'आने वाली', NPA: 'NPA (90 दिन से ज़्यादा बकाया)',
  COMMITTED: 'प्रतिबद्ध', CONFIRMED: 'पुष्टि हो गई', WITHDRAWN: 'वापस लिया गया', REFUNDED: 'वापस किया गया', EXPIRED: 'समय सीमा ख़त्म',
  UNDER_REVIEW: 'समीक्षा में', SUBMITTED: 'जमा किया गया', DRAFT: 'ड्राफ़्ट', MORE_INFO_REQUESTED: 'और जानकारी चाहिए',
  RETURNED: 'आपको लौटाया गया', DECLINED: 'मंज़ूर नहीं', LISTED: 'लेंडर के लिए खुला', ACTIVE: 'सक्रिय', COMPLETED: 'पूरा हुआ',
  IN_PROGRESS: 'प्रगति पर', ESCALATED: 'आगे भेजा गया', RESOLVED: 'सुलझ गया', KYC_VERIFIED: 'सत्यापित', VERIFIED: 'सत्यापित',
  PENDING_VERIFICATION: 'सत्यापन बाक़ी', MANUAL_REVIEW: 'मैन्युअल समीक्षा', COOLING_OFF_EXIT: 'कूलिंग-ऑफ़ में बाहर निकले',
  FULL_REPAYMENT: 'पूरा चुकाया गया', SANDBOX: 'सैंडबॉक्स (असली पैसा नहीं)', WRITTEN_OFF: 'बट्टे खाते में डाला गया',
  AWAITING_BORROWER_PAYMENT: 'उधारकर्ता के भुगतान का इंतज़ार', AWAITING_PAYIN: 'लेंडर के भुगतान का इंतज़ार', LAPSED: 'समाप्त',
};

/**
 * Rupees for display, in Indian grouping. Paise are shown as two decimals whenever there are any
 * (₹10,112.50, ₹343.10); whole amounts show no decimals (₹450) unless `always` is set, which tables
 * of EMIs and statements use so every row lines up (₹450.00).
 */
export function formatInr(rupees: number | string | null | undefined, opts: { always?: boolean } = {}): string {
  const n = Number(rupees ?? 0);
  if (!Number.isFinite(n)) return '₹0';
  const hasPaise = Math.round(Math.abs(n) * 100) % 100 !== 0;
  const digits = opts.always || hasPaise ? 2 : 0;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`;
}

/** Same as formatInr, from paise. */
export function formatInrFromPaise(paise: number | string | bigint | null | undefined, opts: { always?: boolean } = {}): string {
  return formatInr(Number(paise ?? 0) / 100, opts);
}
