// =============================================================================
// Phase 88: the quarterly statements an NBFC-P2P sends to the RBI Regional Office within 15 days after
// each quarter ends (NBFC-P2P Directions 2025, para 75):
//   75(1) loans disbursed, closed and outstanding at the start and end of the quarter, and the number of
//         lenders and borrowers with loans outstanding at quarter end;
//   75(2) funds held in escrow, split into lenders' and borrowers' funds, with the quarter's credits and debits;
//   75(3) complaints outstanding at the start and end of the quarter and disposed of in it, by lenders and borrowers;
//   75(4) leverage ratio — taken from the company's accounts, not computed here.
// Loan figures come from the same loan-book facts as the published portfolio performance page, so the two
// always agree. Escrow figures come from the general ledger (accounts 1001 and 1002). Each statement checks
// its own arithmetic. In the sandbox the figures are simulated and marked "not for filing".
// Counts and amounts only: no names, contacts or account numbers.
// =============================================================================

import { loadPerformanceFacts, snapshot, type LoanFacts } from '@/lib/reporting/portfolio-performance';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { istBusinessDate } from '@/lib/servicing/date-utils';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

const QUARTER_ENDS = ['03-31', '06-30', '09-30', '12-31'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function shiftDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export interface QuarterBounds { start: string; end: string; dayBeforeStart: string; dueDate: string; label: string }

/** A calendar quarter from its last day (31 Mar, 30 Jun, 30 Sep or 31 Dec). The return is due 15 days later. */
export function quarterBounds(quarterEnd: string): QuarterBounds {
  if (!DATE_RE.test(String(quarterEnd)) || !QUARTER_ENDS.includes(quarterEnd.slice(5))) {
    throw new Error('VALIDATION_ERROR: quarterEnd must be a quarter\u2019s last day (YYYY-03-31, -06-30, -09-30 or -12-31).');
  }
  const y = Number(quarterEnd.slice(0, 4));
  const startMonth = { '03-31': '01', '06-30': '04', '09-30': '07', '12-31': '10' }[quarterEnd.slice(5)] as string;
  const start = `${y}-${startMonth}-01`;
  const label = `Quarter ended ${new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${quarterEnd}T00:00:00Z`))}`;
  return { start, end: quarterEnd, dayBeforeStart: shiftDays(start, -1), dueDate: shiftDays(quarterEnd, 15), label };
}

/** The last day of the quarter that contains `day`. */
export function quarterEndOf(day: string): string {
  const y = day.slice(0, 4);
  const m = Number(day.slice(5, 7));
  return `${y}-${QUARTER_ENDS[Math.floor((m - 1) / 3)]}`;
}

/**
 * A loan's principal still owed on a day, by exactly the rules of the published portfolio snapshot:
 * nothing before payout; nothing after a cooling-off exit or a write-off (off the book); otherwise principal
 * less principal paid and less principal on waived instalments that fell due unpaid.
 */
export function principalOutstandingOn(l: LoanFacts, asOn: string): bigint {
  if (l.disbursedOn > asOn) return 0n;
  if (l.coolingOffExit && l.coolingOffExit.on <= asOn) return 0n;
  if (l.writeOff && l.writeOff.on <= asOn) return 0n;
  const pays = l.payments.filter((p) => p.date <= asOn);
  const paidPrincipal = pays.reduce((t, p) => t + p.principalPaise, 0n);
  let lost = 0n;
  for (const i of l.installments) {
    if (!i.waived || i.dueDate > asOn) continue;
    const paidPr = pays.filter((p) => p.installmentId === i.id).reduce((t, p) => t + p.principalPaise, 0n);
    if (i.principalPaise > paidPr) lost += i.principalPaise - paidPr;
  }
  const os = l.principalPaise - paidPrincipal - lost;
  return os < 0n ? 0n : os;
}

const inRange = (d: string | null | undefined, a: string, b: string) => !!d && d >= a && d <= b;
const s = (v: bigint) => v.toString();

export interface LoanStatement {
  outstandingAtStart: { count: number; principalPaise: string };
  disbursed: { count: number; principalPaise: string };
  /** Principal fully repaid in the quarter (cooling-off exits included); written-off loans are counted separately. */
  closed: { count: number; principalPaise: string; coolingOffExits: number };
  writtenOff: { count: number; principalPaise: string };
  reducedByRepaymentsPaise: string;
  outstandingAtEnd: { count: number; principalPaise: string };
  lendersWithOutstanding: number;
  borrowersWithOutstanding: number;
  reconciles: boolean;
}

/** 75(1), from loan-book facts. `asOn` is the quarter's last day, or today while the quarter is still running. */
export function loanStatement(loans: LoanFacts[], q: { start: string; dayBeforeStart: string }, asOn: string,
  parties: { borrowerOf: Map<string, string>; lendersOf: Map<string, string[]> }): LoanStatement {
  let startN = 0, endN = 0, disbN = 0, closedN = 0, exitsN = 0, woN = 0;
  let startP = 0n, endP = 0n, disbP = 0n, closedP = 0n, woP = 0n;
  const lenders = new Set<string>();
  const borrowers = new Set<string>();
  for (const l of loans) {
    const os0 = principalOutstandingOn(l, q.dayBeforeStart);
    const os1 = principalOutstandingOn(l, asOn);
    const disbursedNow = inRange(l.disbursedOn, q.start, asOn);
    if (os0 > 0n) { startN++; startP += os0; }
    if (os1 > 0n) {
      endN++; endP += os1;
      const b = parties.borrowerOf.get(l.id);
      if (b) borrowers.add(b);
      for (const x of parties.lendersOf.get(l.id) || []) lenders.add(x);
    }
    if (disbursedNow) { disbN++; disbP += l.principalPaise; }
    const writtenOffNow = !!l.writeOff && inRange(l.writeOff.on, q.start, asOn);
    if (writtenOffNow) { woN++; woP += (l.writeOff as { principalPaise: bigint }).principalPaise; }
    const wasLive = os0 > 0n || disbursedNow;
    const offBookByWriteOff = !!l.writeOff && l.writeOff.on <= asOn;
    if (wasLive && os1 === 0n && !offBookByWriteOff) {
      closedN++; closedP += l.principalPaise;
      if (l.coolingOffExit && inRange(l.coolingOffExit.on, q.start, asOn)) exitsN++;
    }
  }
  // Everything that reduced the book in the quarter, less what the write-offs took off; the rest is repayments
  // (cooling-off exits are repayments in full).
  const reduced = startP + disbP - endP;
  const byRepayments = reduced - woP;
  return {
    outstandingAtStart: { count: startN, principalPaise: s(startP) },
    disbursed: { count: disbN, principalPaise: s(disbP) },
    closed: { count: closedN, principalPaise: s(closedP), coolingOffExits: exitsN },
    writtenOff: { count: woN, principalPaise: s(woP) },
    reducedByRepaymentsPaise: s(byRepayments),
    outstandingAtEnd: { count: endN, principalPaise: s(endP) },
    lendersWithOutstanding: lenders.size,
    borrowersWithOutstanding: borrowers.size,
    reconciles: byRepayments >= 0n && startP + disbP - woP - byRepayments === endP,
  };
}

export interface EscrowPool { ledgerAccount: string; openingPaise: string; creditsPaise: string; debitsPaise: string; closingPaise: string }

/**
 * 75(2), from the general ledger: Escrow 1 holds lenders' funds (1001), Escrow 2 borrowers' repayments (1002).
 * Each closing balance is also split by what the money is held for, using the obligation accounts the escrow
 * postings pair with (escrow-postings.ts): 2001 lenders' money not yet lent and 2003 fees withheld at payout
 * (both held in Escrow 1), and 2010 repayments owed to lenders (held in Escrow 2). Any part of a balance that
 * no obligation explains is reported, not hidden: it has to be investigated before the return is filed.
 */
export async function escrowStatement(db: Db, q: { start: string }, asOn: string, environment: 'SANDBOX' | 'PRODUCTION') {
  const rows = (await db.query(
    `SELECT l.account_code,
            COALESCE(SUM(CASE WHEN e.entry_date < $1::date AND l.direction = 'DEBIT' THEN l.amount_paise END), 0)::text AS dr_before,
            COALESCE(SUM(CASE WHEN e.entry_date < $1::date AND l.direction = 'CREDIT' THEN l.amount_paise END), 0)::text AS cr_before,
            COALESCE(SUM(CASE WHEN e.entry_date BETWEEN $1::date AND $2::date AND l.direction = 'DEBIT' THEN l.amount_paise END), 0)::text AS dr_in,
            COALESCE(SUM(CASE WHEN e.entry_date BETWEEN $1::date AND $2::date AND l.direction = 'CREDIT' THEN l.amount_paise END), 0)::text AS cr_in,
            COALESCE(SUM(CASE WHEN e.entry_date <= $2::date THEN (CASE WHEN l.direction = 'CREDIT' THEN l.amount_paise ELSE -l.amount_paise END) END), 0)::text AS cr_balance
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_code IN ('1001', '1002', '2001', '2003', '2010')
        AND (e.environment = $3 OR ($3 = 'SANDBOX' AND e.environment IS NULL))
      GROUP BY l.account_code;`,
    [q.start, asOn, environment]
  )).rows;
  const pool = (code: string): EscrowPool => {
    const r = rows.find((x) => x.account_code === code) || {};
    const opening = BigInt(r.dr_before || 0) - BigInt(r.cr_before || 0);
    const credits = BigInt(r.dr_in || 0); // money into the escrow account (a debit to the asset in the ledger)
    const debits = BigInt(r.cr_in || 0); // money out of it
    return { ledgerAccount: code, openingPaise: s(opening), creditsPaise: s(credits), debitsPaise: s(debits), closingPaise: s(opening + credits - debits) };
  };
  const lenders = pool('1001');
  const borrowers = pool('1002');
  const owed = (code: string) => BigInt((rows.find((x) => x.account_code === code) || {}).cr_balance || 0);
  const notYetLent = owed('2001');
  const feesWithheld = owed('2003');
  const owedToLenders = owed('2010');
  const lendersUnmatched = BigInt(lenders.closingPaise) - notYetLent - feesWithheld;
  const borrowersUnmatched = BigInt(borrowers.closingPaise) - owedToLenders;
  return {
    lenders,
    borrowers,
    totalClosingPaise: s(BigInt(lenders.closingPaise) + BigInt(borrowers.closingPaise)),
    heldFor: {
      lendersNotYetLentPaise: s(notYetLent),
      feesWithheldAtPayoutPaise: s(feesWithheld),
      lendersUnmatchedPaise: s(lendersUnmatched),
      repaymentsOwedToLendersPaise: s(owedToLenders),
      borrowersUnmatchedPaise: s(borrowersUnmatched),
    },
    // An escrow account cannot hold less than nothing; a negative figure means a posting is missing.
    reconciles: BigInt(lenders.closingPaise) >= 0n && BigInt(borrowers.closingPaise) >= 0n,
    // Every rupee in each account is held for a recorded obligation.
    matchesObligations: lendersUnmatched === 0n && borrowersUnmatched === 0n,
  };
}

export interface ComplaintCounts { outstandingAtStart: number; received: number; reopened: number; disposed: number; outstandingAtEnd: number }

/**
 * Every time a complaint was disposed of or reopened (Phase 91). A ticket's resolved_at is its current resolution;
 * earlier ones are in grievance_reopenings (migration 080). Tickets reopened before that migration still carry the
 * old resolved_at while open: they count as disposed of on that date and reopened when last changed.
 */
export async function complaintEventsSql(db: Db): Promise<string> {
  const history = Boolean((await db.query(`SELECT to_regclass('public.grievance_reopenings') IS NOT NULL AS ok;`)).rows[0]?.ok);
  return `SELECT id AS ticket_id, 'DISPOSED' AS what, resolved_at AS at FROM grievance_tickets WHERE resolved_at IS NOT NULL
    UNION ALL SELECT id, 'REOPENED', GREATEST(updated_at, resolved_at) FROM grievance_tickets WHERE resolved_at IS NOT NULL AND status NOT IN ('RESOLVED', 'CLOSED')
    ${history ? `UNION ALL SELECT ticket_id, 'DISPOSED', previous_resolved_at FROM grievance_reopenings
    UNION ALL SELECT ticket_id, 'REOPENED', reopened_at FROM grievance_reopenings` : ''}`;
}

/**
 * 75(3), from grievance tickets, by the India calendar day. A complaint is outstanding on a day when it was received by
 * then and has been reopened as often as it was disposed of. So a complaint resolved in one quarter and reopened in the
 * next stays disposed of in the first statement and appears as "reopened" in the second.
 */
export async function complaintStatement(db: Db, q: { start: string }, asOn: string) {
  const rows = (await db.query(
    `WITH ev AS (SELECT ticket_id, what, (at AT TIME ZONE 'Asia/Kolkata')::date AS d FROM (${await complaintEventsSql(db)}) e),
          t AS (SELECT g.id, g.participant_id, (g.created_at AT TIME ZONE 'Asia/Kolkata')::date AS created_d,
                       COUNT(*) FILTER (WHERE ev.what = 'DISPOSED' AND ev.d < $1::date) - COUNT(*) FILTER (WHERE ev.what = 'REOPENED' AND ev.d < $1::date) AS closed_before,
                       COUNT(*) FILTER (WHERE ev.what = 'DISPOSED' AND ev.d <= $2::date) - COUNT(*) FILTER (WHERE ev.what = 'REOPENED' AND ev.d <= $2::date) AS closed_by_end,
                       COUNT(*) FILTER (WHERE ev.what = 'DISPOSED' AND ev.d BETWEEN $1::date AND $2::date) AS disposed,
                       COUNT(*) FILTER (WHERE ev.what = 'REOPENED' AND ev.d BETWEEN $1::date AND $2::date) AS reopened
                  FROM grievance_tickets g LEFT JOIN ev ON ev.ticket_id = g.id GROUP BY g.id)
     SELECT CASE WHEN p.participant_type = 'BORROWER' THEN 'borrowers'
                 WHEN p.participant_type LIKE '%LENDER' THEN 'lenders' ELSE 'others' END AS who,
            COUNT(*) FILTER (WHERE t.created_d < $1::date AND t.closed_before <= 0)::int AS outstanding_start,
            COUNT(*) FILTER (WHERE t.created_d BETWEEN $1::date AND $2::date)::int AS received,
            COALESCE(SUM(t.reopened), 0)::int AS reopened,
            COALESCE(SUM(t.disposed), 0)::int AS disposed,
            COUNT(*) FILTER (WHERE t.created_d <= $2::date AND t.closed_by_end <= 0)::int AS outstanding_end
       FROM t LEFT JOIN participants p ON p.id = t.participant_id
      GROUP BY 1;`,
    [q.start, asOn]
  )).rows;
  const get = (who: string): ComplaintCounts => {
    const r = rows.find((x) => x.who === who) || {};
    return { outstandingAtStart: Number(r.outstanding_start || 0), received: Number(r.received || 0), reopened: Number(r.reopened || 0), disposed: Number(r.disposed || 0), outstandingAtEnd: Number(r.outstanding_end || 0) };
  };
  const lenders = get('lenders');
  const borrowers = get('borrowers');
  const others = get('others');
  const sum = (k: keyof ComplaintCounts) => lenders[k] + borrowers[k] + others[k];
  const total: ComplaintCounts = { outstandingAtStart: sum('outstandingAtStart'), received: sum('received'), reopened: sum('reopened'), disposed: sum('disposed'), outstandingAtEnd: sum('outstandingAtEnd') };
  return { lenders, borrowers, others, total, reconciles: total.outstandingAtStart + total.received + total.reopened - total.disposed === total.outstandingAtEnd };
}

/** The whole quarterly return. A quarter still running is computed up to today and marked incomplete. */
export async function buildQuarterlyReturn(db: Db, quarterEnd: string, opts: { today?: string } = {}) {
  const q = quarterBounds(quarterEnd);
  const today = opts.today || istBusinessDate();
  if (q.start > today) throw new Error('VALIDATION_ERROR: That quarter has not started yet.');
  const complete = q.end <= today;
  const asOn = complete ? q.end : today;
  const env = FinancialExecutionGate.getEnvironment() === 'production' ? 'PRODUCTION' : 'SANDBOX';

  const facts = await loadPerformanceFacts(db);
  const ids = facts.loans.map((l) => l.id);
  const [borrowerRows, lenderRows, escrow, complaints] = await Promise.all([
    ids.length ? db.query(`SELECT id, borrower_id FROM p2p_loan_agreements WHERE id::text = ANY($1::text[]);`, [ids]).then((r) => r.rows) : Promise.resolve([] as any[]),
    ids.length
      ? db.query(
          `SELECT DISTINCT lp.agreement_id, lp.lender_id FROM p2p_loan_agreement_lender_participations lp
             JOIN p2p_loan_agreements a ON a.id = lp.agreement_id
             LEFT JOIN p2p_loan_agreement_versions v ON v.id = lp.agreement_version_id
            WHERE lp.agreement_id::text = ANY($1::text[]) AND (v.id IS NULL OR v.version_number = a.current_version_number);`, [ids]).then((r) => r.rows)
      : Promise.resolve([] as any[]),
    escrowStatement(db, q, asOn, env),
    complaintStatement(db, q, asOn),
  ]);
  const borrowerOf = new Map<string, string>(borrowerRows.map((r: any) => [String(r.id), String(r.borrower_id)]));
  const lendersOf = new Map<string, string[]>();
  for (const r of lenderRows) {
    const k = String(r.agreement_id);
    if (!lendersOf.has(k)) lendersOf.set(k, []);
    (lendersOf.get(k) as string[]).push(String(r.lender_id));
  }
  const loans = loanStatement(facts.loans, q, asOn, { borrowerOf, lendersOf });
  // Independent check: the published portfolio snapshot, computed its own way, must show the same book.
  const matchesPublishedBook =
    snapshot(facts.loans, [], q.dayBeforeStart).outstandingPaise === loans.outstandingAtStart.principalPaise &&
    snapshot(facts.loans, [], asOn).outstandingPaise === loans.outstandingAtEnd.principalPaise;

  return {
    paragraph: 'RBI (NBFC \u2013 Peer to Peer Lending Platform) Directions, 2025, para 75',
    quarter: { ...q, complete, asOn },
    environment: env,
    forFiling: env === 'PRODUCTION' && complete,
    loans,
    escrow,
    complaints,
    leverageRatio: {
      computed: false,
      note: 'Take it from the company\u2019s accounts: total outside liabilities divided by owned funds, with both figures (para 75(4)). The platform does not hold the balance sheet.',
    },
    checks: { loans: loans.reconciles, matchesPublishedBook, escrow: escrow.reconciles, escrowMatchesObligations: escrow.matchesObligations, complaints: complaints.reconciles },
    generatedAt: new Date().toISOString(),
  };
}

export type QuarterlyReturn = Awaited<ReturnType<typeof buildQuarterlyReturn>>;
