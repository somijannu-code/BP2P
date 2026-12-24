// =============================================================================
// Phase 90: how the paid-out loans are doing, split by grade, month paid out, purpose and where the income
// figure came from. Counts and amounts for staff; read only. Every figure is made by the same snapshot() as
// the published portfolio page, run on each group of loans, so the groups must add up to the published book.
// =============================================================================

import { loadPerformanceFacts, snapshot, type LoanFacts } from './portfolio-performance';
import { istBusinessDate } from '@/lib/servicing/date-utils';

type Db = Parameters<typeof loadPerformanceFacts>[0];

export const OVERDUE_BUCKETS = ['1-30', '31-60', '61-90', '90+'] as const;

export interface QualityRow {
  key: string;
  label: string;
  loans: number;
  paidOutPaise: string;
  outstandingLoans: number;
  outstandingPaise: string;
  overdue: Array<{ bucket: string; loans: number; outstandingPaise: string }>;
  writtenOffLoans: number;
  writtenOffPaise: string;
}

function rowFor(key: string, label: string, loans: LoanFacts[], today: string): QualityRow {
  const s = snapshot(loans, [], today);
  const bucket = (b: string) => s.dpdBuckets.find((x) => x.bucket === b)!;
  const open = s.dpdBuckets.reduce((n, b) => n + b.loans, 0);
  const off = loans.filter((l) => l.writeOff && l.writeOff.on <= today);
  return {
    key, label, loans: s.loansDisbursed, paidOutPaise: String(s.disbursedPaise), outstandingLoans: open, outstandingPaise: String(s.outstandingPaise),
    overdue: OVERDUE_BUCKETS.map((b) => ({ bucket: b, loans: bucket(b).loans, outstandingPaise: String(bucket(b).outstandingPaise) })),
    writtenOffLoans: off.length, writtenOffPaise: off.reduce((t, l) => t + l.writeOff!.principalPaise, 0n).toString(),
  };
}

const NOT_KNOWN = 'Not recorded';
const GRADE: Record<string, string> = { GRADE_A: 'Grade A', GRADE_B: 'Grade B', GRADE_C: 'Grade C', GRADE_D: 'Grade D' };
const INCOME: Record<string, string> = { DOCUMENTS_CHECKED: 'Checked by staff', DECLARED: 'Declared by the borrower' };
const month = (ym: string) => new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-01T00:00:00Z`));

export async function creditQuality(db: Db, opts: { today?: string } = {}) {
  const today = opts.today || istBusinessDate();
  const { loans } = await loadPerformanceFacts(db);
  const paid = loans.filter((l) => l.disbursedOn <= today);
  // to_jsonb keeps this working before migration 077 adds the income basis (listings then were all declared).
  const meta = paid.length === 0 ? [] : (await db.query(
    `SELECT a.id, l.risk_grade, l.borrower_income_bracket, to_jsonb(l) ->> 'borrower_income_basis' AS income_basis, COALESCE(NULLIF(btrim(r.loan_purpose), ''), l.purpose_category) AS purpose
       FROM p2p_loan_agreements a
       LEFT JOIN marketplace_listings l ON l.id = a.marketplace_listing_id
       LEFT JOIN borrower_loan_requests r ON r.id = a.loan_request_id
      WHERE a.id::text = ANY($1::text[]);`, [paid.map((l) => l.id)])).rows;
  const byId = new Map(meta.map((m) => [String(m.id), m]));
  const group = (keyOf: (l: LoanFacts) => string | null, labelOf: (k: string) => string, order: (a: string, b: string) => number = (a, b) => (a < b ? -1 : 1)) => {
    const sets = new Map<string, LoanFacts[]>();
    for (const l of paid) {
      const k = keyOf(l) || '';
      sets.set(k, [...(sets.get(k) || []), l]);
    }
    return [...sets.entries()].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : order(a, b))).map(([k, ls]) => rowFor(k || 'NONE', k ? labelOf(k) : NOT_KNOWN, ls, today));
  };
  const groups = {
    grade: group((l) => byId.get(l.id)?.risk_grade ?? null, (k) => GRADE[k] || k),
    month: group((l) => l.disbursedOn.slice(0, 7), month, (a, b) => (a > b ? -1 : 1)),
    purpose: group((l) => byId.get(l.id)?.purpose ?? null, (k) => k),
    income: group((l) => { const m = byId.get(l.id); return m?.income_basis || (m?.borrower_income_bracket ? 'DECLARED' : null); }, (k) => INCOME[k] || k),
  };
  const total = rowFor('ALL', 'All loans', paid, today);
  const book = snapshot(loans, [], today);
  const sum = (rows: QualityRow[], f: (r: QualityRow) => string) => rows.reduce((t, r) => t + BigInt(f(r)), 0n).toString();
  const reconciled = String(book.disbursedPaise) === total.paidOutPaise && String(book.outstandingPaise) === total.outstandingPaise && Object.values(groups).every((rows) =>
    rows.reduce((n, r) => n + r.loans, 0) === total.loans && sum(rows, (r) => r.paidOutPaise) === total.paidOutPaise && sum(rows, (r) => r.outstandingPaise) === total.outstandingPaise &&
    sum(rows, (r) => r.writtenOffPaise) === total.writtenOffPaise && OVERDUE_BUCKETS.every((_, i) => sum(rows, (r) => r.overdue[i].outstandingPaise) === total.overdue[i].outstandingPaise));
  return { asOn: today, total, groups, reconciled };
}
