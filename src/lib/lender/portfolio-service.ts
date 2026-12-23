// =============================================================================
// Phase 73: lender orders, portfolio, statements and interest certificate.
// Every query is scoped to ONE lender participant id taken from the signed-in session; callers
// never pass a lender id from the request. Figures come only from recorded rows (commitments,
// escrow pay-ins and refunds, repayment attributions and payouts). Model A: these are the lender's
// own individual choices; nothing here allocates, recommends or pools.
// =============================================================================

import { indiaDate } from '@/lib/time/india-date';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

/** Lender-side fees in the current (draft) fee schedule. The platform charges the borrower an
 *  upfront fee; lenders are not charged on the P2P journey, so each repayment share is paid in full. */
export const LENDER_FEE_SCHEDULE = {
  version: 'BANKSCART_PRICING_DRAFT_2026_12',
  status: 'DRAFT_PENDING_BOARD_APPROVAL',
  lenderFeeBps: 0,
  description: 'No fee is charged to lenders. Your share of each repayment is passed on in full.',
} as const;

export const NPA_DPD_THRESHOLD = 90;

const big = (v: any) => BigInt(v ?? 0);
const s = (v: bigint) => v.toString();

export function daysBetween(fromDate: string, toDate: string): number {
  const a = Date.UTC(+fromDate.slice(0, 4), +fromDate.slice(5, 7) - 1, +fromDate.slice(8, 10));
  const b = Date.UTC(+toDate.slice(0, 4), +toDate.slice(5, 7) - 1, +toDate.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

export function todayIndia(): string {
  return indiaDate(new Date()) as string;
}

export type OrderStage = 'AWAITING_CONFIRMATION' | 'COMMITTED' | 'AWAITING_PAYIN' | 'PAID_IN' | 'DISBURSED' | 'REFUNDED' | 'WITHDRAWN' | 'CANCELLED' | 'EXPIRED';

export const ORDER_STAGE_LABEL: Record<OrderStage, string> = {
  AWAITING_CONFIRMATION: 'Waiting for your confirmation',
  COMMITTED: 'Committed, loan still being funded',
  AWAITING_PAYIN: 'Waiting for your money',
  PAID_IN: 'Money received in escrow',
  DISBURSED: 'Paid out to the borrower',
  REFUNDED: 'Refunded to you',
  WITHDRAWN: 'Withdrawn by you',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Expired',
};

/** Each commitment as an order: committed → awaiting pay-in → paid in → disbursed | refunded/withdrawn. */
export async function listLenderOrders(db: Db, lenderId: bigint | string) {
  const rows = (await db.query(
    `SELECT c.id, c.commitment_uuid, c.status, c.commitment_amount_paise, c.committed_at, c.withdrawn_at, c.created_at,
            l.anonymized_borrower_code, l.interest_rate_bps, l.tenure_months, l.risk_grade, l.purpose_category,
            p.id AS payin_id, p.status AS payin_status, p.amount_paise AS payin_amount_paise, p.received_on, p.refunded_on, p.created_at AS payin_created_at,
            a.agreement_number, a.status AS agreement_status, d.value_date AS disbursed_on
       FROM lender_commitments c
       LEFT JOIN marketplace_listings l ON l.id = c.marketplace_listing_id
       LEFT JOIN LATERAL (SELECT * FROM p2p_lender_payins px WHERE px.commitment_id = c.id ORDER BY px.id DESC LIMIT 1) p ON TRUE
       LEFT JOIN p2p_loan_agreements a ON a.id = p.agreement_id
       LEFT JOIN LATERAL (SELECT value_date FROM p2p_disbursements dx WHERE dx.agreement_id = a.id AND dx.status = 'SETTLED' ORDER BY dx.id DESC LIMIT 1) d ON TRUE
      WHERE c.lender_id = $1 AND c.status <> 'DRAFT'
      ORDER BY c.id DESC;`, [String(lenderId)])).rows;
  return rows.map((r) => {
    let stage: OrderStage;
    if (r.payin_status === 'REFUNDED') stage = 'REFUNDED';
    else if (r.disbursed_on && r.payin_status === 'ALLOCATED') stage = 'DISBURSED';
    else if (r.payin_status === 'RECEIVED' || r.payin_status === 'ALLOCATED') stage = 'PAID_IN';
    else if (r.payin_status === 'AWAITING_FUNDS') stage = 'AWAITING_PAYIN';
    else if (r.status === 'WITHDRAWN') stage = 'WITHDRAWN';
    else if (r.status === 'CANCELLED') stage = 'CANCELLED';
    else if (r.status === 'EXPIRED' || r.payin_status === 'EXPIRED') stage = 'EXPIRED';
    else if (r.status === 'PENDING_CONFIRMATION') stage = 'AWAITING_CONFIRMATION';
    else stage = 'COMMITTED';
    return {
      commitmentId: String(r.id),
      reference: r.commitment_uuid,
      borrowerCode: r.anonymized_borrower_code || null,
      riskGrade: r.risk_grade || null,
      purpose: r.purpose_category || null,
      interestRateBps: r.interest_rate_bps === null || r.interest_rate_bps === undefined ? null : Number(r.interest_rate_bps),
      tenureMonths: r.tenure_months === null || r.tenure_months === undefined ? null : Number(r.tenure_months),
      amountPaise: s(big(r.commitment_amount_paise)),
      commitmentStatus: r.status,
      stage,
      stageLabel: ORDER_STAGE_LABEL[stage],
      agreementNumber: r.agreement_number || null,
      dates: {
        committedOn: indiaDate(r.committed_at || r.created_at),
        payinRequestedOn: indiaDate(r.payin_created_at),
        paidInOn: indiaDate(r.received_on),
        disbursedOn: stage === 'DISBURSED' ? indiaDate(r.disbursed_on) : null,
        refundedOn: indiaDate(r.refunded_on),
        withdrawnOn: indiaDate(r.withdrawn_at),
      },
    };
  });
}

/** Active and closed loans the lender is in, with what has come back and what is overdue. */
export async function listLenderLoans(db: Db, lenderId: bigint | string, asOf: string = todayIndia()) {
  const lid = String(lenderId);
  const parts = (await db.query(
    `SELECT lp.id AS participation_id, lp.agreement_id, lp.committed_amount_paise, lp.share_bps,
            a.agreement_number, a.interest_rate_bps, a.tenure_months, a.status AS agreement_status,
            l.anonymized_borrower_code, l.risk_grade, l.purpose_category,
            d.value_date AS disbursed_on, sch.status AS schedule_status, cl.noc_issued_at
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON a.id = lp.agreement_id
       LEFT JOIN marketplace_listings l ON l.id = a.marketplace_listing_id
       JOIN LATERAL (SELECT value_date FROM p2p_disbursements dx WHERE dx.agreement_id = a.id AND dx.status = 'SETTLED' ORDER BY dx.id DESC LIMIT 1) d ON TRUE
       LEFT JOIN p2p_repayment_schedules sch ON sch.agreement_id = a.id
       LEFT JOIN p2p_loan_closures cl ON cl.agreement_id = a.id AND cl.status = 'CLOSED'
      WHERE lp.lender_id = $1
      ORDER BY d.value_date DESC, a.id DESC;`, [lid])).rows;
  if (parts.length === 0) return { active: [], closed: [], totals: emptyTotals() };
  const ids = parts.map((p) => String(p.agreement_id));
  // Phase 85: these five reads only depend on the agreement ids, so they run at the same time (the database is
  // far from the app server; one round trip each, in sequence, made the lender pages slow).
  const [attr, coolOff, woRows, recRows, inst] = await Promise.all([
    db.query(
      `SELECT at.agreement_id, COALESCE(SUM(at.principal_share_paise),0) AS principal, COALESCE(SUM(at.interest_share_paise),0) AS interest,
              COALESCE(SUM(CASE WHEN po.status = 'PAID' THEN po.amount_paise ELSE 0 END),0) AS paid_out
         FROM p2p_lender_repayment_attributions at
         LEFT JOIN p2p_collection_payouts po ON po.attribution_id = at.id
        WHERE at.lender_id = $1 AND at.attribution_status = 'ATTRIBUTED' AND at.agreement_id::text = ANY($2::text[])
        GROUP BY at.agreement_id;`, [lid, ids]).then((r: any) => r.rows),
    // Money paid back when a borrower exited within the cooling-off period (principal + interest for the days used).
    db.query(
      `SELECT agreement_id, SUM(principal_paise) AS principal, SUM(cost_paise) AS interest, SUM(amount_paise) AS paid_out
         FROM p2p_cooling_off_lender_payouts WHERE lender_id = $1 AND status = 'PAID' AND agreement_id::text = ANY($2::text[])
        GROUP BY agreement_id;`, [lid, ids]).then((r: any) => r.rows, () => [] as any[]),
    // Write-offs (Phase 74, migration 063): the lender's recorded loss on loans written off.
    db.query(
      `SELECT l.agreement_id, l.principal_loss_paise, l.interest_loss_paise, w.written_off_on
         FROM p2p_write_off_lender_losses l JOIN p2p_loan_write_offs w ON w.id = l.write_off_id AND w.status = 'WRITTEN_OFF'
        WHERE l.lender_id = $1 AND l.agreement_id::text = ANY($2::text[]);`, [lid, ids]).then((r: any) => r.rows, () => [] as any[]),
    // Recoveries after a write-off (Phase 75, migration 064): the lender's share of later borrower payments.
    db.query(
      `SELECT agreement_id, SUM(principal_paise + interest_paise) AS recovered FROM p2p_write_off_recoveries
        WHERE lender_id = $1 AND agreement_id::text = ANY($2::text[]) GROUP BY agreement_id;`, [lid, ids]).then((r: any) => r.rows, () => [] as any[]),
    db.query(
      `SELECT i.agreement_id, i.due_date, i.status, i.outstanding_total_paise FROM p2p_repayment_installments i
        WHERE i.agreement_id::text = ANY($1::text[]) AND i.status NOT IN ('PAID','WAIVED','CANCELLED') AND i.outstanding_total_paise > 0;`, [ids]).then((r: any) => r.rows),
  ]);
  const byAg = new Map<string, any>(attr.map((r: any) => [String(r.agreement_id), r]));
  for (const r of coolOff) {
    const k = String(r.agreement_id);
    const prev = byAg.get(k);
    byAg.set(k, {
      agreement_id: k,
      principal: (big(prev?.principal) + big(r.principal)).toString(),
      interest: (big(prev?.interest) + big(r.interest)).toString(),
      paid_out: (big(prev?.paid_out) + big(r.paid_out)).toString(),
    });
  }
  const writeOffs = new Map<string, any>(woRows.map((r: any) => [String(r.agreement_id), r]));
  const recovered = new Map<string, bigint>(recRows.map((r: any) => [String(r.agreement_id), big(r.recovered)]));
  const oldestUnpaid = new Map<string, string>();
  for (const i of inst) {
    const due = indiaDate(i.due_date) as string;
    const k = String(i.agreement_id);
    if (!oldestUnpaid.has(k) || due < (oldestUnpaid.get(k) as string)) oldestUnpaid.set(k, due);
  }
  const active: any[] = [];
  const closed: any[] = [];
  const totals = emptyTotals();
  for (const p of parts) {
    const k = String(p.agreement_id);
    const a = byAg.get(k);
    const lent = big(p.committed_amount_paise);
    const principal = big(a?.principal);
    const interest = big(a?.interest);
    const paidOut = big(a?.paid_out);
    const outstanding = lent > principal ? lent - principal : 0n;
    const due = oldestUnpaid.get(k);
    const dpd = due && due < asOf ? daysBetween(due, asOf) : 0;
    const wo = writeOffs.get(k);
    const isWrittenOff = !!wo || p.schedule_status === 'WRITTEN_OFF';
    const isClosed = isWrittenOff || !!p.noc_issued_at || ['COMPLETED', 'SETTLED'].includes(p.schedule_status);
    const row = {
      participationId: String(p.participation_id),
      agreementId: k,
      agreementNumber: p.agreement_number,
      borrowerCode: p.anonymized_borrower_code || null,
      riskGrade: p.risk_grade || null,
      purpose: p.purpose_category || null,
      interestRateBps: Number(p.interest_rate_bps),
      tenureMonths: Number(p.tenure_months),
      disbursedOn: indiaDate(p.disbursed_on),
      principalLentPaise: s(lent),
      principalReceivedPaise: s(principal),
      interestReceivedPaise: s(interest),
      feesDeductedPaise: '0',
      totalReceivedPaise: s(principal + interest),
      paidToBankPaise: s(paidOut),
      awaitingPayoutPaise: s(principal + interest - paidOut > 0n ? principal + interest - paidOut : 0n),
      outstandingPrincipalPaise: s(isClosed ? 0n : outstanding),
      dpd: isClosed ? 0 : dpd,
      isNpa: !isClosed && dpd > NPA_DPD_THRESHOLD,
      status: isWrittenOff ? 'WRITTEN_OFF' : isClosed ? 'CLOSED' : dpd > NPA_DPD_THRESHOLD ? 'NPA' : dpd > 0 ? 'OVERDUE' : 'ON_TIME',
      writtenOffOn: wo ? indiaDate(wo.written_off_on) : null,
      writtenOffPrincipalPaise: s(big(wo?.principal_loss_paise)),
      writtenOffInterestPaise: s(big(wo?.interest_loss_paise)),
      recoveredAfterWriteOffPaise: s(recovered.get(k) ?? 0n),
      netWriteOffLossPaise: s(wo ? netLoss(big(wo.principal_loss_paise) + big(wo.interest_loss_paise), recovered.get(k) ?? 0n) : 0n),
    };
    (isClosed ? closed : active).push(row);
    totals.principalLentPaise += lent;
    totals.principalReceivedPaise += principal;
    totals.interestReceivedPaise += interest;
    if (!isClosed) totals.outstandingPrincipalPaise += outstanding;
    if (row.isNpa) totals.npaOutstandingPaise += outstanding;
    totals.writtenOffPaise += big(wo?.principal_loss_paise) + big(wo?.interest_loss_paise);
    if (wo) {
      totals.writeOffRecoveredPaise += recovered.get(k) ?? 0n;
      totals.netWriteOffLossPaise += netLoss(big(wo.principal_loss_paise) + big(wo.interest_loss_paise), recovered.get(k) ?? 0n);
    }
  }
  return {
    active,
    closed,
    totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, s(v)])) as Record<keyof ReturnType<typeof emptyTotals>, string>,
  };
}

/** A written-off loss less what was recovered later, never below zero. */
function netLoss(loss: bigint, recovered: bigint): bigint {
  return loss > recovered ? loss - recovered : 0n;
}

function emptyTotals() {
  return { principalLentPaise: 0n, principalReceivedPaise: 0n, interestReceivedPaise: 0n, outstandingPrincipalPaise: 0n, npaOutstandingPaise: 0n, feesDeductedPaise: 0n, writtenOffPaise: 0n, writeOffRecoveredPaise: 0n, netWriteOffLossPaise: 0n };
}

export interface StatementEntry {
  date: string;
  type: 'COMMITMENT' | 'PAY_IN' | 'REFUND' | 'REPAYMENT_PAYOUT' | 'COOLING_OFF_PAYBACK' | 'WRITE_OFF';
  reference: string;
  loan: string;
  moneyOutPaise: string;
  moneyInPaise: string;
  principalPaise: string;
  interestPaise: string;
  feePaise: string;
  note: string;
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Statement entries between two India calendar dates (inclusive). Own data only. */
export async function lenderStatement(db: Db, lenderId: bigint | string, from: string, to: string): Promise<StatementEntry[]> {
  if (!isDate(from) || !isDate(to) || from > to) throw new Error('INVALID_DATE_RANGE: use from/to as YYYY-MM-DD with from on or before to.');
  if (daysBetween(from, to) > 3660) throw new Error('INVALID_DATE_RANGE: choose a range of at most ten years.');
  const lid = String(lenderId);
  const out: StatementEntry[] = [];
  const commits = (await db.query(
    `SELECT c.commitment_uuid, c.commitment_amount_paise, c.committed_at, l.anonymized_borrower_code
       FROM lender_commitments c LEFT JOIN marketplace_listings l ON l.id = c.marketplace_listing_id
      WHERE c.lender_id = $1 AND c.committed_at IS NOT NULL;`, [lid])).rows;
  for (const c of commits) {
    const d = indiaDate(c.committed_at) as string;
    if (d < from || d > to) continue;
    out.push({ date: d, type: 'COMMITMENT', reference: c.commitment_uuid, loan: c.anonymized_borrower_code || '', moneyOutPaise: '0', moneyInPaise: '0',
      principalPaise: s(big(c.commitment_amount_paise)), interestPaise: '0', feePaise: '0', note: 'You chose to fund this loan (no money moved yet)' });
  }
  const payins = (await db.query(
    `SELECT p.payin_uuid, p.amount_paise, p.received_on, p.refunded_on, p.receipt_utr, p.refund_utr, a.agreement_number
       FROM p2p_lender_payins p JOIN p2p_loan_agreements a ON a.id = p.agreement_id WHERE p.lender_id = $1;`, [lid])).rows;
  for (const p of payins) {
    const rec = indiaDate(p.received_on);
    if (rec && rec >= from && rec <= to) out.push({ date: rec, type: 'PAY_IN', reference: p.receipt_utr || p.payin_uuid, loan: p.agreement_number,
      moneyOutPaise: s(big(p.amount_paise)), moneyInPaise: '0', principalPaise: s(big(p.amount_paise)), interestPaise: '0', feePaise: '0', note: 'Your money received in the Lenders\' Escrow Account' });
    const ref = indiaDate(p.refunded_on);
    if (ref && ref >= from && ref <= to) out.push({ date: ref, type: 'REFUND', reference: p.refund_utr || p.payin_uuid, loan: p.agreement_number,
      moneyOutPaise: '0', moneyInPaise: s(big(p.amount_paise)), principalPaise: s(big(p.amount_paise)), interestPaise: '0', feePaise: '0', note: 'Refunded to your bank account' });
  }
  const payouts = (await db.query(
    `SELECT po.amount_paise, po.paid_on, po.utr_number, po.attribution_id, at.principal_share_paise, at.interest_share_paise, a.agreement_number
       FROM p2p_collection_payouts po JOIN p2p_lender_repayment_attributions at ON at.id = po.attribution_id
       JOIN p2p_loan_agreements a ON a.id = at.agreement_id
      WHERE po.lender_id = $1 AND po.status = 'PAID';`, [lid])).rows;
  const recoveryAttr = new Set((await db.query(`SELECT attribution_id FROM p2p_write_off_recoveries WHERE lender_id = $1;`, [lid])
    .catch(() => ({ rows: [] as any[] }))).rows.map((r: any) => String(r.attribution_id)));
  for (const p of payouts) {
    const d = indiaDate(p.paid_on) as string;
    if (d < from || d > to) continue;
    out.push({ date: d, type: 'REPAYMENT_PAYOUT', reference: p.utr_number || '', loan: p.agreement_number, moneyOutPaise: '0', moneyInPaise: s(big(p.amount_paise)),
      principalPaise: s(big(p.principal_share_paise)), interestPaise: s(big(p.interest_share_paise)), feePaise: '0',
      note: recoveryAttr.has(String(p.attribution_id)) ? 'Recovered after the loan was written off: your share, paid to your bank account (reduces your recorded loss)' : 'Your share of a borrower repayment, paid to your bank account' });
  }
  const backs = (await db.query(
    `SELECT po.amount_paise, po.principal_paise, po.cost_paise, po.paid_on, po.utr_number, a.agreement_number
       FROM p2p_cooling_off_lender_payouts po JOIN p2p_loan_agreements a ON a.id = po.agreement_id
      WHERE po.lender_id = $1 AND po.status = 'PAID';`, [lid]).catch(() => ({ rows: [] as any[] }))).rows;
  for (const p of backs) {
    const d = indiaDate(p.paid_on) as string;
    if (d < from || d > to) continue;
    out.push({ date: d, type: 'COOLING_OFF_PAYBACK', reference: p.utr_number || '', loan: p.agreement_number, moneyOutPaise: '0', moneyInPaise: s(big(p.amount_paise)),
      principalPaise: s(big(p.principal_paise)), interestPaise: s(big(p.cost_paise)), feePaise: '0', note: 'Borrower exited within the cooling-off period; your principal and interest for the days used, paid to your bank account' });
  }
  const lossRows = (await db.query(
    `SELECT l.principal_loss_paise, l.interest_loss_paise, w.written_off_on, a.agreement_number
       FROM p2p_write_off_lender_losses l JOIN p2p_loan_write_offs w ON w.id = l.write_off_id AND w.status = 'WRITTEN_OFF'
       JOIN p2p_loan_agreements a ON a.id = l.agreement_id
      WHERE l.lender_id = $1;`, [lid]).catch(() => ({ rows: [] as any[] }))).rows;
  for (const r of lossRows) {
    const d = indiaDate(r.written_off_on) as string;
    if (d < from || d > to) continue;
    out.push({ date: d, type: 'WRITE_OFF', reference: '', loan: r.agreement_number, moneyOutPaise: '0', moneyInPaise: '0',
      principalPaise: s(big(r.principal_loss_paise)), interestPaise: s(big(r.interest_loss_paise)), feePaise: '0',
      note: 'Loan written off after more than 90 days overdue: your unpaid share is recorded as a loss (no money moved). Any later recovery is paid to you' });
  }
  const order: Record<string, number> = { COMMITMENT: 0, PAY_IN: 1, REFUND: 2, REPAYMENT_PAYOUT: 3, COOLING_OFF_PAYBACK: 4, WRITE_OFF: 5 };
  return out.sort((x, y) => (x.date === y.date ? order[x.type] - order[y.type] : x.date < y.date ? -1 : 1));
}

const csvCell = (v: string) => {
  // Neutralise spreadsheet formula injection and quote every cell.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
};
const rupees = (paise: string) => {
  const p = BigInt(paise);
  const neg = p < 0n;
  const a = neg ? -p : p;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};

export function statementToCsv(entries: StatementEntry[]): string {
  const head = ['Date', 'Type', 'Reference', 'Loan', 'Money out (INR)', 'Money in (INR)', 'Principal (INR)', 'Interest (INR)', 'Fee (INR)', 'Note'];
  const lines = [head.map(csvCell).join(',')];
  for (const e of entries) {
    lines.push([e.date, e.type, e.reference, e.loan, rupees(e.moneyOutPaise), rupees(e.moneyInPaise), rupees(e.principalPaise), rupees(e.interestPaise), rupees(e.feePaise), e.note]
      .map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** '2026-27' → Apr 1 2026 .. Mar 31 2027. */
export function financialYearRange(fy: string): { from: string; to: string; label: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(String(fy || ''));
  if (!m || (Number(m[1]) + 1) % 100 !== Number(m[2])) throw new Error('INVALID_FINANCIAL_YEAR: use the form 2026-27.');
  const y = Number(m[1]);
  return { from: `${y}-04-01`, to: `${y + 1}-03-31`, label: `FY ${y}-${m[2]} (1 April ${y} to 31 March ${y + 1})` };
}

export function currentFinancialYear(today: string = todayIndia()): string {
  const y = Number(today.slice(0, 4));
  const start = Number(today.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Interest actually paid to the lender's bank in a financial year, loan by loan. */
export async function interestCertificate(db: Db, lenderId: bigint | string, fy: string) {
  const range = financialYearRange(fy);
  const entries = (await lenderStatement(db, lenderId, range.from, range.to)).filter((e) => e.type === 'REPAYMENT_PAYOUT' || e.type === 'COOLING_OFF_PAYBACK');
  const byLoan = new Map<string, { loan: string; interestPaise: bigint; principalPaise: bigint; payouts: number }>();
  for (const e of entries) {
    const cur = byLoan.get(e.loan) || { loan: e.loan, interestPaise: 0n, principalPaise: 0n, payouts: 0 };
    cur.interestPaise += BigInt(e.interestPaise);
    cur.principalPaise += BigInt(e.principalPaise);
    cur.payouts += 1;
    byLoan.set(e.loan, cur);
  }
  const loans = [...byLoan.values()].map((l) => ({ loan: l.loan, interestPaise: s(l.interestPaise), principalPaise: s(l.principalPaise), payouts: l.payouts }));
  const totalInterest = [...byLoan.values()].reduce((t, l) => t + l.interestPaise, 0n);
  const totalPrincipal = [...byLoan.values()].reduce((t, l) => t + l.principalPaise, 0n);
  return {
    financialYear: fy,
    period: range,
    loans,
    totalInterestPaise: s(totalInterest),
    totalPrincipalReturnedPaise: s(totalPrincipal),
    taxDeductedPaise: '0',
    basis: 'Interest paid to your bank account in the year (date paid), from recorded payouts.',
  };
}
