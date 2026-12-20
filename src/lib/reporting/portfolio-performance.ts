// =============================================================================
// Phase 73: public portfolio performance (RBI NBFC-P2P directions: monthly portfolio performance
// with NPA segregated by age and losses borne by lenders). Computed only from recorded P2P rows:
// settled disbursements, recorded repayments, instalments and escrow collections. Nothing is
// estimated or defaulted; an empty book shows zeros and says so.
// =============================================================================

import { indiaDate } from '@/lib/time/india-date';
import { daysBetween, todayIndia, NPA_DPD_THRESHOLD } from '@/lib/lender/portfolio-service';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

import { RBI_CAVEAT, REGISTERED_NAME_LINE } from './rbi-disclosures';
export { RBI_CAVEAT, REGISTERED_NAME_LINE };

export const DPD_BUCKETS = ['0', '1-30', '31-60', '61-90', '90+'] as const;
export type DpdBucket = (typeof DPD_BUCKETS)[number];

export function dpdBucket(dpd: number): DpdBucket {
  if (dpd <= 0) return '0';
  if (dpd <= 30) return '1-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= NPA_DPD_THRESHOLD) return '61-90';
  return '90+';
}

export interface LoanFacts {
  id: string;
  principalPaise: bigint;
  disbursedOn: string;
  installments: { id: string; dueDate: string; totalPaise: bigint; principalPaise: bigint; waived: boolean }[];
  payments: { installmentId: string; date: string; amountPaise: bigint; principalPaise: bigint }[];
}
export interface CollectionFacts { receivedOn: string; mustClearBy: string; distributedOn: string | null }

export function monthEnd(ym: string): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(last).padStart(2, '0')}`;
}
function addMonth(ym: string, n: number): string {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7)) - 1 + n;
  return `${y + Math.floor(m / 12)}-${String(((m % 12) + 12) % 12 + 1).padStart(2, '0')}`;
}
const pct = (num: bigint, den: bigint) => (den > 0n ? Number((num * 10000n) / den) / 100 : 0);

/** One snapshot of the book as on a date. Pure: easy to test with a fixture. */
export function snapshot(loans: LoanFacts[], collections: CollectionFacts[], asOn: string) {
  const buckets: Record<DpdBucket, { loans: number; outstandingPaise: bigint }> = Object.fromEntries(
    DPD_BUCKETS.map((b) => [b, { loans: 0, outstandingPaise: 0n }])) as any;
  const cohorts = new Map<string, { disbursedPaise: bigint; loans: number; outstandingPaise: bigint; npaPaise: bigint }>();
  let disbursedPaise = 0n, outstanding = 0n, npa = 0n, losses = 0n, count = 0, dueCount = 0, onTime = 0;
  for (const l of loans) {
    if (l.disbursedOn > asOn) continue;
    count++;
    disbursedPaise += l.principalPaise;
    const pays = l.payments.filter((p) => p.date <= asOn);
    const paidPrincipal = pays.reduce((t, p) => t + p.principalPaise, 0n);
    let lost = 0n;
    let oldestUnpaid: string | null = null;
    for (const i of l.installments) {
      const paidOnI = pays.filter((p) => p.installmentId === i.id);
      const paidTotal = paidOnI.reduce((t, p) => t + p.amountPaise, 0n);
      if (i.waived) {
        const paidPr = paidOnI.reduce((t, p) => t + p.principalPaise, 0n);
        if (i.dueDate <= asOn && i.principalPaise > paidPr) lost += i.principalPaise - paidPr;
        continue;
      }
      if (i.dueDate <= asOn) {
        dueCount++;
        const byDue = paidOnI.filter((p) => p.date <= i.dueDate).reduce((t, p) => t + p.amountPaise, 0n);
        if (byDue >= i.totalPaise) onTime++;
        if (paidTotal < i.totalPaise && (!oldestUnpaid || i.dueDate < oldestUnpaid)) oldestUnpaid = i.dueDate;
      }
    }
    losses += lost;
    let os = l.principalPaise - paidPrincipal - lost;
    if (os < 0n) os = 0n;
    const dpd = oldestUnpaid && oldestUnpaid < asOn ? daysBetween(oldestUnpaid, asOn) : 0;
    const b = dpdBucket(dpd);
    if (os > 0n) { buckets[b].loans++; buckets[b].outstandingPaise += os; }
    outstanding += os;
    const isNpa = dpd > NPA_DPD_THRESHOLD && os > 0n;
    if (isNpa) npa += os;
    const cohortKey = l.disbursedOn.slice(0, 7);
    const c = cohorts.get(cohortKey) || { disbursedPaise: 0n, loans: 0, outstandingPaise: 0n, npaPaise: 0n };
    c.loans++; c.disbursedPaise += l.principalPaise; c.outstandingPaise += os; if (isNpa) c.npaPaise += os;
    cohorts.set(cohortKey, c);
  }
  const due = collections.filter((c) => c.mustClearBy <= asOn);
  const met = due.filter((c) => c.distributedOn && c.distributedOn <= c.mustClearBy && c.distributedOn <= asOn).length;
  return {
    asOn,
    loansDisbursed: count,
    disbursedPaise: disbursedPaise.toString(),
    outstandingPaise: outstanding.toString(),
    instalmentsDue: dueCount,
    onTimeRepaymentPct: dueCount ? Math.round((onTime * 10000) / dueCount) / 100 : null,
    dpdBuckets: DPD_BUCKETS.map((k) => ({ bucket: k, loans: buckets[k].loans, outstandingPaise: buckets[k].outstandingPaise.toString(), sharePct: pct(buckets[k].outstandingPaise, outstanding) })),
    npaOutstandingPaise: npa.toString(),
    npaPct: pct(npa, outstanding),
    npaByDisbursalCohort: [...cohorts.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, c]) => ({
      disbursalMonth: month, loans: c.loans, disbursedPaise: c.disbursedPaise.toString(), outstandingPaise: c.outstandingPaise.toString(),
      npaOutstandingPaise: c.npaPaise.toString(), npaPct: pct(c.npaPaise, c.outstandingPaise),
    })),
    lossesBorneByLendersPaise: losses.toString(),
    escrowT1: { repaymentsDue: due.length, passedOnWithinT1: met, adherencePct: due.length ? Math.round((met * 10000) / due.length) / 100 : null },
  };
}

export async function loadPerformanceFacts(db: Db): Promise<{ loans: LoanFacts[]; collections: CollectionFacts[] }> {
  const ag = (await db.query(
    `SELECT a.id, a.principal_amount_paise, d.value_date FROM p2p_loan_agreements a
       JOIN LATERAL (SELECT value_date FROM p2p_disbursements dx WHERE dx.agreement_id = a.id AND dx.status = 'SETTLED' ORDER BY dx.id DESC LIMIT 1) d ON TRUE
      WHERE d.value_date IS NOT NULL;`)).rows;
  if (ag.length === 0) return { loans: [], collections: [] };
  const ids = ag.map((r) => String(r.id));
  const inst = (await db.query(
    `SELECT id, agreement_id, due_date, total_installment_paise, scheduled_principal_paise, status FROM p2p_repayment_installments
      WHERE agreement_id::text = ANY($1::text[]) AND status <> 'CANCELLED';`, [ids])).rows;
  const pays = (await db.query(
    `SELECT agreement_id, installment_id, payment_date, amount_paise, principal_component_paise FROM p2p_simulated_payment_events
      WHERE agreement_id::text = ANY($1::text[]) AND status = 'RECORDED';`, [ids])).rows;
  const loans: LoanFacts[] = ag.map((a) => ({
    id: String(a.id),
    principalPaise: BigInt(a.principal_amount_paise),
    disbursedOn: indiaDate(a.value_date) as string,
    installments: inst.filter((i) => String(i.agreement_id) === String(a.id)).map((i) => ({
      id: String(i.id), dueDate: indiaDate(i.due_date) as string, totalPaise: BigInt(i.total_installment_paise),
      principalPaise: BigInt(i.scheduled_principal_paise), waived: i.status === 'WAIVED',
    })),
    payments: pays.filter((p) => String(p.agreement_id) === String(a.id)).map((p) => ({
      installmentId: String(p.installment_id), date: indiaDate(p.payment_date) as string,
      amountPaise: BigInt(p.amount_paise), principalPaise: BigInt(p.principal_component_paise || 0),
    })),
  }));
  const collections = (await db.query(`SELECT received_on, must_clear_by, distributed_on FROM p2p_borrower_collections;`)).rows.map((c) => ({
    receivedOn: indiaDate(c.received_on) as string, mustClearBy: indiaDate(c.must_clear_by) as string, distributedOn: indiaDate(c.distributed_on),
  }));
  return { loans, collections };
}

/** Month-end snapshots (latest first, at most `months`), plus today's position. */
export async function portfolioPerformance(db: Db, opts: { months?: number; today?: string } = {}) {
  const today = opts.today || todayIndia();
  const months = Math.min(24, Math.max(1, opts.months ?? 12));
  const facts = await loadPerformanceFacts(db);
  const first = facts.loans.reduce<string | null>((m, l) => (!m || l.disbursedOn < m ? l.disbursedOn : m), null);
  const monthly: ReturnType<typeof snapshot>[] = [];
  if (first) {
    const thisMonth = today.slice(0, 7);
    let ym = addMonth(thisMonth, -1);
    while (monthly.length < months && ym >= first.slice(0, 7)) {
      monthly.push(snapshot(facts.loans, facts.collections, monthEnd(ym)));
      ym = addMonth(ym, -1);
    }
  }
  return {
    generatedOn: today,
    sandbox: (process.env.FINANCIAL_ENVIRONMENT || 'sandbox') !== 'production',
    npaDefinition: `A loan is a non-performing asset (NPA) when any instalment is more than ${NPA_DPD_THRESHOLD} days past due. NPA % is the share of outstanding principal.`,
    current: snapshot(facts.loans, facts.collections, today),
    monthly,
    rbiCaveat: RBI_CAVEAT,
    registeredNameLine: REGISTERED_NAME_LINE,
  };
}
