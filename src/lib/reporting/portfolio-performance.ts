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
  /** Set when the loan was written off (Phase 74): the lenders' recorded loss on that date. */
  writeOff?: { on: string; principalPaise: bigint; interestPaise: bigint; recoveries?: { on: string; amountPaise: bigint }[] } | null;
  /** Set when the borrower left within the cooling-off period and the lenders were paid back (Phase 73 settlement). */
  coolingOffExit?: { on: string; principalPaise: bigint } | null;
}
export interface CollectionFacts { receivedOn: string; mustClearBy: string; distributedOn: string | null }
/** A lender pay-in (Phase 75): when it reached the Lenders' Escrow, its T+1 date, and when it left (paid out to the borrower, or refunded). */
export interface PayinFacts { receivedOn: string; mustClearBy: string; movedOutOn: string | null }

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
export function snapshot(loans: LoanFacts[], collections: CollectionFacts[], asOn: string, payins: PayinFacts[] = []) {
  const buckets: Record<DpdBucket, { loans: number; outstandingPaise: bigint }> = Object.fromEntries(
    DPD_BUCKETS.map((b) => [b, { loans: 0, outstandingPaise: 0n }])) as any;
  const cohorts = new Map<string, { disbursedPaise: bigint; loans: number; outstandingPaise: bigint; npaPaise: bigint }>();
  let disbursedPaise = 0n, outstanding = 0n, npa = 0n, losses = 0n, count = 0, dueCount = 0, onTime = 0;
  for (const l of loans) {
    if (l.disbursedOn > asOn) continue;
    count++;
    disbursedPaise += l.principalPaise;
    const pays = l.payments.filter((p) => p.date <= asOn);
    if (l.coolingOffExit && l.coolingOffExit.on <= asOn) {
      // Phase 85: the borrower left within the cooling-off period and every lender was paid back on this date:
      // repaid in full, so off the outstanding book with no loss (the repayment is not an EMI payment event).
      const ck = l.disbursedOn.slice(0, 7);
      const cc = cohorts.get(ck) || { disbursedPaise: 0n, loans: 0, outstandingPaise: 0n, npaPaise: 0n };
      cc.loans++; cc.disbursedPaise += l.principalPaise;
      cohorts.set(ck, cc);
      continue;
    }
    if (l.writeOff && l.writeOff.on <= asOn) {
      // Written off: off the outstanding book. The loss is what was written off, less anything
      // recovered from the borrower after the write-off date.
      // Recoveries recorded against the write-off (migration 064) when present; otherwise payments after the write-off date.
      const recovered = l.writeOff.recoveries
        ? l.writeOff.recoveries.filter((r) => r.on <= asOn).reduce((t, r) => t + r.amountPaise, 0n)
        : pays.filter((p) => p.date > (l.writeOff as { on: string }).on).reduce((t, p) => t + p.amountPaise, 0n);
      const loss = l.writeOff.principalPaise + l.writeOff.interestPaise - recovered;
      losses += loss > 0n ? loss : 0n;
      const ck = l.disbursedOn.slice(0, 7);
      const cw = cohorts.get(ck) || { disbursedPaise: 0n, loans: 0, outstandingPaise: 0n, npaPaise: 0n };
      cw.loans++; cw.disbursedPaise += l.principalPaise;
      cohorts.set(ck, cw);
      continue;
    }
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
  const payinsDue = payins.filter((p) => p.mustClearBy <= asOn);
  const payinsMet = payinsDue.filter((p) => p.movedOutOn && p.movedOutOn <= p.mustClearBy && p.movedOutOn <= asOn).length;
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
    payinT1: { payinsDue: payinsDue.length, movedWithinT1: payinsMet, adherencePct: payinsDue.length ? Math.round((payinsMet * 10000) / payinsDue.length) / 100 : null },
  };
}

export async function loadPerformanceFacts(db: Db): Promise<{ loans: LoanFacts[]; collections: CollectionFacts[]; payins: PayinFacts[] }> {
  // Phase 85: reads that do not depend on each other run at the same time (two rounds instead of nine
  // sequential round trips to a database far from the app server). Results are identical.
  const [agRes, payins, collectionsRes, tables] = await Promise.all([
    db.query(
      `SELECT a.id, a.principal_amount_paise, d.value_date FROM p2p_loan_agreements a
         JOIN LATERAL (SELECT value_date FROM p2p_disbursements dx WHERE dx.agreement_id = a.id AND dx.status = 'SETTLED' ORDER BY dx.id DESC LIMIT 1) d ON TRUE
        WHERE d.value_date IS NOT NULL;`),
    loadPayinFacts(db),
    db.query(`SELECT received_on, must_clear_by, distributed_on FROM p2p_borrower_collections;`),
    // Write-offs (migration 063) and recoveries (064): before they are applied the tables do not exist — treat as none.
    db.query(`SELECT to_regclass('public.p2p_loan_write_offs') IS NOT NULL AS wo, to_regclass('public.p2p_write_off_recoveries') IS NOT NULL AS rec,
                     to_regclass('public.p2p_cooling_off_lender_payouts') IS NOT NULL AS co;`),
  ]);
  const ag = agRes.rows;
  if (ag.length === 0) return { loans: [], collections: [], payins };
  const ids = ag.map((r) => String(r.id));
  const hasWriteOffs = tables.rows[0]?.wo === true;
  const hasRecoveries = hasWriteOffs && tables.rows[0]?.rec === true;
  const hasCoolingOff = tables.rows[0]?.co === true;
  const [inst, pays, wos, recs, exits] = await Promise.all([
    db.query(
      `SELECT id, agreement_id, due_date, total_installment_paise, scheduled_principal_paise, status FROM p2p_repayment_installments
        WHERE agreement_id::text = ANY($1::text[]) AND status <> 'CANCELLED';`, [ids]).then((r) => r.rows),
    db.query(
      `SELECT agreement_id, installment_id, payment_date, amount_paise, principal_component_paise FROM p2p_simulated_payment_events
        WHERE agreement_id::text = ANY($1::text[]) AND status = 'RECORDED';`, [ids]).then((r) => r.rows),
    hasWriteOffs
      ? db.query(
          `SELECT agreement_id, written_off_on, principal_paise, interest_paise FROM p2p_loan_write_offs
            WHERE status = 'WRITTEN_OFF' AND agreement_id::text = ANY($1::text[]);`, [ids]).then((r) => r.rows)
      : Promise.resolve([] as any[]),
    hasRecoveries
      ? db.query(
          `SELECT r.agreement_id, r.received_on, (r.principal_paise + r.interest_paise) AS amount FROM p2p_write_off_recoveries r
             JOIN p2p_loan_write_offs w ON w.id = r.write_off_id AND w.status = 'WRITTEN_OFF'
            WHERE r.agreement_id::text = ANY($1::text[]);`, [ids]).then((r) => r.rows)
      : Promise.resolve([] as any[]),
    // Cooling-off exits (migration 061): principal paid back to lenders, and the date the last lender was paid.
    hasCoolingOff
      ? db.query(
          `SELECT agreement_id, MAX(paid_on) AS paid_on, SUM(principal_paise) AS principal FROM p2p_cooling_off_lender_payouts
            WHERE status = 'PAID' AND paid_on IS NOT NULL AND agreement_id::text = ANY($1::text[]) GROUP BY agreement_id;`, [ids]).then((r) => r.rows)
      : Promise.resolve([] as any[]),
  ]);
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
  for (const w of wos) {
    const l = loans.find((x) => x.id === String(w.agreement_id));
    if (l) {
      l.writeOff = {
        on: indiaDate(w.written_off_on) as string, principalPaise: BigInt(w.principal_paise), interestPaise: BigInt(w.interest_paise),
        ...(hasRecoveries ? { recoveries: recs.filter((r) => String(r.agreement_id) === l.id).map((r) => ({ on: indiaDate(r.received_on) as string, amountPaise: BigInt(r.amount) })) } : {}),
      };
    }
  }
  for (const x of exits) {
    const l = loans.find((y) => y.id === String(x.agreement_id));
    if (l && x.paid_on) l.coolingOffExit = { on: indiaDate(x.paid_on) as string, principalPaise: BigInt(x.principal || 0) };
  }
  const collections = collectionsRes.rows.map((c) => ({
    receivedOn: indiaDate(c.received_on) as string, mustClearBy: indiaDate(c.must_clear_by) as string, distributedOn: indiaDate(c.distributed_on),
  }));
  return { loans, collections, payins };
}

/**
 * Lender pay-ins that reached the Lenders' Escrow, with the date the money left it: the settled
 * disbursement's value date (ALLOCATED) or the refund date (REFUNDED). Still held: null.
 */
async function loadPayinFacts(db: Db): Promise<PayinFacts[]> {
  const rows = (await db.query(
    `SELECT p.status, p.received_on, p.must_clear_by, p.refunded_on, d.value_date, d.status AS disbursement_status
       FROM p2p_lender_payins p LEFT JOIN p2p_disbursements d ON d.id = p.allocated_disbursement_id
      WHERE p.received_on IS NOT NULL AND p.must_clear_by IS NOT NULL;`).catch(() => ({ rows: [] as any[] }))).rows;
  return rows.map((r) => ({
    receivedOn: indiaDate(r.received_on) as string,
    mustClearBy: indiaDate(r.must_clear_by) as string,
    movedOutOn: r.status === 'REFUNDED' ? indiaDate(r.refunded_on)
      : r.status === 'ALLOCATED' && r.disbursement_status === 'SETTLED' ? indiaDate(r.value_date) : null,
  }));
}

/** Month-end snapshots (latest first, at most `months`), plus today's position. */
export async function portfolioPerformance(db: Db, opts: { months?: number; today?: string } = {}) {
  const today = opts.today || todayIndia();
  const months = Math.min(24, Math.max(1, opts.months ?? 12));
  const facts = await loadPerformanceFacts(db);
  const first = facts.loans.reduce<string | null>((m, l) => (!m || l.disbursedOn < m ? l.disbursedOn : m), null);
  const monthly: (ReturnType<typeof snapshot> & { source: 'STORED' | 'COMPUTED' })[] = [];
  const stored = await loadStoredSnapshots(db);
  if (first || stored.size > 0) {
    const thisMonth = today.slice(0, 7);
    const earliest = [first ? first.slice(0, 7) : null, ...[...stored.keys()].map((d) => d.slice(0, 7))].filter(Boolean).sort()[0] as string;
    let ym = addMonth(thisMonth, -1);
    while (monthly.length < months && ym >= earliest) {
      const asOn = monthEnd(ym);
      // Published month-end figures are read back as stored, so history does not change afterwards.
      const s = stored.get(asOn);
      monthly.push(s ? { ...s, source: 'STORED' } : { ...snapshot(facts.loans, facts.collections, asOn, facts.payins), source: 'COMPUTED' });
      ym = addMonth(ym, -1);
    }
  }
  return {
    generatedOn: today,
    sandbox: (process.env.FINANCIAL_ENVIRONMENT || 'sandbox') !== 'production',
    npaDefinition: `A loan is a non-performing asset (NPA) when any instalment is more than ${NPA_DPD_THRESHOLD} days past due. NPA % is the share of outstanding principal.`,
    current: snapshot(facts.loans, facts.collections, today, facts.payins),
    monthly,
    rbiCaveat: RBI_CAVEAT,
    registeredNameLine: REGISTERED_NAME_LINE,
  };
}

async function hasSnapshotTable(db: Db): Promise<boolean> {
  return (await db.query(`SELECT to_regclass('public.p2p_portfolio_snapshots') IS NOT NULL AS ok;`)).rows[0]?.ok === true;
}

async function loadStoredSnapshots(db: Db): Promise<Map<string, ReturnType<typeof snapshot>>> {
  const out = new Map<string, ReturnType<typeof snapshot>>();
  if (!(await hasSnapshotTable(db))) return out;
  for (const r of (await db.query(`SELECT as_on, snapshot FROM p2p_portfolio_snapshots ORDER BY as_on DESC LIMIT 36;`)).rows) {
    const snap = typeof r.snapshot === 'string' ? JSON.parse(r.snapshot) : r.snapshot;
    out.set(indiaDate(r.as_on) as string, snap);
  }
  return out;
}

/**
 * PORTFOLIO_SNAPSHOT job: store the month-end figures for every month that has ended since the first
 * loan was paid out and is not stored yet (at most the last 12). Each month is stored once and never
 * rewritten (ON CONFLICT DO NOTHING), so re-running the job is harmless. Nothing is stored for the
 * current month until it has ended.
 */
export async function storeMonthEndSnapshots(db: Db, opts: { today?: string; by?: string } = {}): Promise<{ stored: string[]; alreadyStored: number; skipped?: string }> {
  const today = opts.today || todayIndia();
  if (!(await hasSnapshotTable(db))) return { stored: [], alreadyStored: 0, skipped: 'MIGRATION_063_NOT_APPLIED' };
  const facts = await loadPerformanceFacts(db);
  const first = facts.loans.reduce<string | null>((m, l) => (!m || l.disbursedOn < m ? l.disbursedOn : m), null);
  if (!first) return { stored: [], alreadyStored: 0, skipped: 'NO_LOANS_PAID_OUT' };
  const stored: string[] = [];
  let already = 0;
  let ym = addMonth(today.slice(0, 7), -1);
  for (let n = 0; n < 12 && ym >= first.slice(0, 7); n++, ym = addMonth(ym, -1)) {
    const asOn = monthEnd(ym);
    if (asOn >= today) continue;
    const snap = snapshot(facts.loans, facts.collections, asOn, facts.payins);
    const r = await db.query(
      `INSERT INTO p2p_portfolio_snapshots (as_on, period_month, snapshot, computed_by) VALUES ($1, $2, $3::jsonb, $4)
       ON CONFLICT (as_on) DO NOTHING RETURNING id;`, [asOn, ym, JSON.stringify(snap), opts.by || 'PORTFOLIO_SNAPSHOT']);
    if (r.rows.length) stored.push(asOn); else already++;
  }
  return { stored, alreadyStored: already };
}
