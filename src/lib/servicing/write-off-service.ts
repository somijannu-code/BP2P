// =============================================================================
// Phase 74: write-off of a non-performing P2P loan (more than 90 days past due), maker-checker.
//
// A write-off moves no money. It records that the lenders who funded the loan bear the loss on
// what is still unpaid (RBI NBFC-P2P directions: lenders bear the entire loss; the platform gives no
// guarantee of recovery). Each lender's loss is pro rata to the principal they disbursed:
//   principal loss = the loan's unpaid principal (all instalments not yet paid),
//   interest loss  = the unpaid interest on instalments already due on the write-off date
//                    (interest for future months was never earned, so it is not a loss).
// Shares are floored per lender; leftover paise go one each to the largest remainders (ties: lower
// lender id), so the lines always add up to the loan totals exactly.
//
// The borrower still owes the money: instalments are left as they are, so a later recovery is
// recorded and paid out to lenders through the usual repayment path. The repayment schedule is
// marked WRITTEN_OFF, which stops overdue reminders and takes the loan off the outstanding book.
//
// Maker (ADMIN, OPERATIONS, OPERATIONS_MAKER) proposes with a note; a different checker (ADMIN,
// OPERATIONS_CHECKER) approves or rejects with a note. On approval the plan is recomputed and must
// match the proposal exactly (a payment in between changes it, and the checker must start again).
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '@/db/client';
import { indiaDate } from '@/lib/time/india-date';
import { daysBetween, todayIndia, NPA_DPD_THRESHOLD } from '@/lib/lender/portfolio-service';
import { notify } from '@/lib/notifications/lifecycle';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>; withTransaction?: <T>(fn: (c: any) => Promise<T>) => Promise<T> };

export const WRITE_OFF_MIN_NOTE = 10;

export interface WriteOffLine { lenderId: string; sharePaise: bigint; principalLossPaise: bigint; interestLossPaise: bigint }
export interface WriteOffPlan {
  agreementId: string;
  agreementNumber: string;
  borrowerId: string;
  dpd: number;
  oldestUnpaidDueDate: string | null;
  principalPaise: bigint;
  interestPaise: bigint;
  lines: WriteOffLine[];
  hash: string;
}

/** Split `amount` across lenders in proportion to their disbursed principal; always sums to `amount`. */
export function splitProRata(shares: Array<{ lenderId: string; sharePaise: bigint }>, amount: bigint): Map<string, bigint> {
  const total = shares.reduce((t, s) => t + s.sharePaise, 0n);
  const out = new Map<string, bigint>();
  if (amount < 0n) throw new Error('VALIDATION_ERROR: amount cannot be negative.');
  if (shares.length === 0 || total <= 0n) {
    if (amount > 0n) throw new Error('WRITE_OFF_RECONCILIATION_FAILED: the loan has no lender principal to share the loss.');
    return out;
  }
  const base = shares.map((s) => ({ lenderId: s.lenderId, v: (amount * s.sharePaise) / total, rem: (amount * s.sharePaise) % total }));
  let left = amount - base.reduce((t, b) => t + b.v, 0n);
  const order = [...base].sort((a, b) => (a.rem === b.rem ? (BigInt(a.lenderId) < BigInt(b.lenderId) ? -1 : 1) : a.rem > b.rem ? -1 : 1));
  for (const b of order) { if (left <= 0n) break; b.v += 1n; left -= 1n; }
  for (const b of base) out.set(b.lenderId, b.v);
  return out;
}

function planHash(p: Omit<WriteOffPlan, 'hash'>): string {
  const canon = JSON.stringify({
    a: p.agreementId, p: p.principalPaise.toString(), i: p.interestPaise.toString(),
    l: p.lines.map((l) => [l.lenderId, l.principalLossPaise.toString(), l.interestLossPaise.toString()]),
  });
  return crypto.createHash('sha256').update(canon).digest('hex');
}

/** Work out the write-off for a loan as on `today`. Pure reads; no writes. */
export async function buildWriteOffPlan(c: Db, agreementId: string, today: string = todayIndia()): Promise<WriteOffPlan> {
  if (!/^\d+$/.test(String(agreementId))) throw new Error('WRITE_OFF_LOAN_NOT_FOUND: loan not found.');
  const a = (await c.query(
    `SELECT a.id, a.agreement_number, a.borrower_id, a.status, s.id AS schedule_id, s.status AS schedule_status
       FROM p2p_loan_agreements a LEFT JOIN p2p_repayment_schedules s ON s.agreement_id = a.id WHERE a.id = $1;`, [String(agreementId)])).rows[0];
  if (!a) throw new Error('WRITE_OFF_LOAN_NOT_FOUND: loan not found.');
  if (a.status !== 'DISBURSED' || !a.schedule_id) throw new Error('WRITE_OFF_NOT_ELIGIBLE: only a paid-out loan with a repayment schedule can be written off.');
  if (a.schedule_status === 'WRITTEN_OFF') throw new Error('WRITE_OFF_ALREADY_DONE: this loan has already been written off.');
  if (!['ACTIVE', 'IN_DEFAULT'].includes(a.schedule_status)) throw new Error('WRITE_OFF_NOT_ELIGIBLE: this loan is not active (it may be closed).');
  const inst = (await c.query(
    `SELECT due_date, outstanding_principal_paise, outstanding_interest_paise, status FROM p2p_repayment_installments
      WHERE schedule_id = $1 AND status NOT IN ('PAID', 'WAIVED', 'CANCELLED');`, [a.schedule_id])).rows;
  let principal = 0n, interest = 0n, oldest: string | null = null;
  for (const i of inst) {
    const due = indiaDate(i.due_date) as string;
    const op = BigInt(i.outstanding_principal_paise);
    const oi = BigInt(i.outstanding_interest_paise);
    principal += op;
    if (due <= today) {
      interest += oi;
      if (op + oi > 0n && (!oldest || due < oldest)) oldest = due;
    }
  }
  const dpd = oldest && oldest < today ? daysBetween(oldest, today) : 0;
  const rows = (await c.query(
    `SELECT dl.lender_id, SUM(dl.amount_paise) AS principal
       FROM p2p_disbursement_lender_debits dl JOIN p2p_disbursements d ON d.id = dl.disbursement_id
      WHERE d.agreement_id = $1 AND d.status = 'SETTLED' GROUP BY dl.lender_id ORDER BY dl.lender_id;`, [String(a.id)])).rows;
  const shares = rows.map((r) => ({ lenderId: String(r.lender_id), sharePaise: BigInt(r.principal) })).filter((r) => r.sharePaise > 0n);
  const pSplit = splitProRata(shares, principal);
  const iSplit = splitProRata(shares, interest);
  const lines = shares.map((s) => ({ lenderId: s.lenderId, sharePaise: s.sharePaise, principalLossPaise: pSplit.get(s.lenderId) ?? 0n, interestLossPaise: iSplit.get(s.lenderId) ?? 0n }));
  const base = { agreementId: String(a.id), agreementNumber: a.agreement_number, borrowerId: String(a.borrower_id), dpd, oldestUnpaidDueDate: oldest, principalPaise: principal, interestPaise: interest, lines };
  return { ...base, hash: planHash(base) };
}

function requireNote(notes: unknown): string {
  const n = String(notes ?? '').trim();
  if (n.length < WRITE_OFF_MIN_NOTE) throw new Error('VALIDATION_ERROR: Write the reason for your decision in your own words (at least 10 characters).');
  return n;
}

async function getDb(dbClient?: any): Promise<Db> {
  return dbClient || (await PostgresConnectionManager.getClient());
}

async function inTx<T>(client: Db, fn: (c: Db) => Promise<T>): Promise<T> {
  if (client.withTransaction) return client.withTransaction(fn as any);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

const lineJson = (l: WriteOffLine) => ({ lenderId: l.lenderId, principalLossPaise: l.principalLossPaise.toString(), interestLossPaise: l.interestLossPaise.toString() });
export const planJson = (p: WriteOffPlan) => ({
  agreementId: p.agreementId, agreementNumber: p.agreementNumber, dpd: p.dpd, oldestUnpaidDueDate: p.oldestUnpaidDueDate,
  principalPaise: p.principalPaise.toString(), interestPaise: p.interestPaise.toString(), lines: p.lines.map(lineJson),
});

/** Loans that can be written off today (more than 90 days past due), plus write-offs proposed or done. */
export async function listWriteOffs(opts: { today?: string; db?: any } = {}) {
  const c = await getDb(opts.db);
  const today = opts.today || todayIndia();
  const loans = (await c.query(
    `SELECT a.id FROM p2p_loan_agreements a JOIN p2p_repayment_schedules s ON s.agreement_id = a.id
      WHERE a.status = 'DISBURSED' AND s.status IN ('ACTIVE', 'IN_DEFAULT')
        AND EXISTS (SELECT 1 FROM p2p_repayment_installments i WHERE i.schedule_id = s.id
                     AND i.status NOT IN ('PAID', 'WAIVED', 'CANCELLED') AND i.outstanding_total_paise > 0 AND i.due_date < ($1::date - ($2::int)))
      ORDER BY a.id;`, [today, NPA_DPD_THRESHOLD])).rows;
  const candidates = [] as ReturnType<typeof planJson>[];
  for (const l of loans) {
    const p = await buildWriteOffPlan(c, String(l.id), today).catch(() => null);
    if (p && p.dpd > NPA_DPD_THRESHOLD) candidates.push(planJson(p));
  }
  const writeOffs = (await c.query(
    `SELECT w.id, w.agreement_id, a.agreement_number, w.status, w.dpd_at_proposal, w.principal_paise, w.interest_paise,
            w.maker_user_id, w.maker_notes, w.proposed_at, w.checker_user_id, w.checker_notes, w.decided_at, w.written_off_on
       FROM p2p_loan_write_offs w JOIN p2p_loan_agreements a ON a.id = w.agreement_id ORDER BY w.id DESC LIMIT 100;`)).rows.map((w) => ({
    id: String(w.id), agreementId: String(w.agreement_id), agreementNumber: w.agreement_number, status: w.status, dpdAtProposal: Number(w.dpd_at_proposal),
    principalPaise: String(w.principal_paise), interestPaise: String(w.interest_paise), makerUserId: String(w.maker_user_id), makerNotes: w.maker_notes,
    proposedAt: w.proposed_at, checkerUserId: w.checker_user_id ? String(w.checker_user_id) : null, checkerNotes: w.checker_notes || null,
    decidedAt: w.decided_at || null, writtenOffOn: indiaDate(w.written_off_on),
  }));
  return { candidates, writeOffs };
}

/** Maker: propose writing off a non-performing loan. */
export async function proposeWriteOff(p: { agreementId: string; makerUserId: number; notes: string; today?: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  const c = await getDb(dbClient);
  const today = p.today || todayIndia();
  return inTx(c, async (tx) => {
    await tx.query(`SELECT id FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`, [String(p.agreementId)]);
    const plan = await buildWriteOffPlan(tx, p.agreementId, today);
    if (plan.dpd <= NPA_DPD_THRESHOLD) {
      throw new Error(`WRITE_OFF_NOT_ELIGIBLE: only a loan more than ${NPA_DPD_THRESHOLD} days past due can be written off (this one is ${plan.dpd} days).`);
    }
    if (plan.principalPaise + plan.interestPaise <= 0n) throw new Error('WRITE_OFF_NOT_ELIGIBLE: nothing is unpaid on this loan.');
    const open = (await tx.query(`SELECT id, status FROM p2p_loan_write_offs WHERE agreement_id = $1 AND status IN ('PENDING_CHECKER', 'WRITTEN_OFF');`, [plan.agreementId])).rows[0];
    if (open) throw new Error(open.status === 'WRITTEN_OFF' ? 'WRITE_OFF_ALREADY_DONE: this loan has already been written off.' : 'WRITE_OFF_ALREADY_PROPOSED: a write-off for this loan is already waiting for a checker.');
    const row = (await tx.query(
      `INSERT INTO p2p_loan_write_offs (agreement_id, status, dpd_at_proposal, principal_paise, interest_paise, plan_hash, maker_user_id, maker_notes)
       VALUES ($1, 'PENDING_CHECKER', $2, $3, $4, $5, $6, $7) RETURNING *;`,
      [plan.agreementId, plan.dpd, plan.principalPaise.toString(), plan.interestPaise.toString(), plan.hash, p.makerUserId, notes])).rows[0];
    return { id: String(row.id), status: row.status, plan: planJson(plan) };
  });
}

/** Checker (never the maker): approve or reject. Approval records each lender's loss and marks the schedule WRITTEN_OFF. */
export async function decideWriteOff(p: { id: string; checkerUserId: number; decision: 'APPROVE' | 'REJECT'; notes: string; today?: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  if (p.decision !== 'APPROVE' && p.decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be APPROVE or REJECT.');
  if (!/^\d+$/.test(String(p.id))) throw new Error('WRITE_OFF_NOT_FOUND: write-off not found.');
  const c = await getDb(dbClient);
  const today = p.today || todayIndia();
  const result = await inTx(c, async (tx) => {
    const w = (await tx.query(`SELECT * FROM p2p_loan_write_offs WHERE id = $1 FOR UPDATE;`, [String(p.id)])).rows[0];
    if (!w) throw new Error('WRITE_OFF_NOT_FOUND: write-off not found.');
    if (w.status !== 'PENDING_CHECKER') throw new Error('WRITE_OFF_INVALID_STATE: this write-off has already been decided.');
    if (String(w.maker_user_id) === String(p.checkerUserId)) throw new Error('MAKER_CHECKER_VIOLATION: the person who proposed the write-off cannot also approve it.');
    if (p.decision === 'REJECT') {
      const r = (await tx.query(
        `UPDATE p2p_loan_write_offs SET status = 'REJECTED', checker_user_id = $2, checker_notes = $3, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *;`, [w.id, p.checkerUserId, notes])).rows[0];
      return { row: r, plan: null as WriteOffPlan | null };
    }
    await tx.query(`SELECT id FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`, [w.agreement_id]);
    await tx.query(`SELECT id FROM p2p_repayment_schedules WHERE agreement_id = $1 FOR UPDATE;`, [w.agreement_id]);
    const plan = await buildWriteOffPlan(tx, String(w.agreement_id), today);
    if (plan.hash !== w.plan_hash) {
      throw new Error('WRITE_OFF_PLAN_CHANGED: the unpaid amounts on this loan have changed since the write-off was proposed (for example a payment arrived). Reject this one and propose again.');
    }
    if (plan.dpd <= NPA_DPD_THRESHOLD) throw new Error('WRITE_OFF_NOT_ELIGIBLE: the loan is no longer more than 90 days past due.');
    const sumP = plan.lines.reduce((t, l) => t + l.principalLossPaise, 0n);
    const sumI = plan.lines.reduce((t, l) => t + l.interestLossPaise, 0n);
    if (sumP !== plan.principalPaise || sumI !== plan.interestPaise) throw new Error('WRITE_OFF_RECONCILIATION_FAILED: lender losses do not add up to the loan totals.');
    for (const l of plan.lines) {
      await tx.query(
        `INSERT INTO p2p_write_off_lender_losses (write_off_id, agreement_id, lender_id, principal_loss_paise, interest_loss_paise) VALUES ($1, $2, $3, $4, $5);`,
        [w.id, w.agreement_id, l.lenderId, l.principalLossPaise.toString(), l.interestLossPaise.toString()]);
    }
    await tx.query(`UPDATE p2p_repayment_schedules SET status = 'WRITTEN_OFF', updated_at = CURRENT_TIMESTAMP WHERE agreement_id = $1;`, [w.agreement_id]);
    const r = (await tx.query(
      `UPDATE p2p_loan_write_offs SET status = 'WRITTEN_OFF', checker_user_id = $2, checker_notes = $3, decided_at = CURRENT_TIMESTAMP,
              written_off_on = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`, [w.id, p.checkerUserId, notes, today])).rows[0];
    return { row: r, plan };
  });
  if (result.row.status === 'WRITTEN_OFF' && result.plan) {
    // After commit; notify() never throws and de-duplicates per write-off and lender.
    for (const l of result.plan.lines) {
      await notify('LENDER_LOAN_WRITTEN_OFF', [l.lenderId], {
        entityKey: `write-off:${result.row.id}`, reference: result.plan.agreementNumber, amountPaise: (l.principalLossPaise + l.interestLossPaise).toString(),
      });
    }
  }
  return { id: String(result.row.id), status: result.row.status, writtenOffOn: indiaDate(result.row.written_off_on) };
}

/** Per-agreement write-off losses for one lender (used by the lender portfolio and statements). */
export async function lenderWriteOffLosses(db: Db, lenderId: string) {
  const rows = (await db.query(
    `SELECT l.agreement_id, l.principal_loss_paise, l.interest_loss_paise, w.written_off_on, a.agreement_number
       FROM p2p_write_off_lender_losses l JOIN p2p_loan_write_offs w ON w.id = l.write_off_id AND w.status = 'WRITTEN_OFF'
       JOIN p2p_loan_agreements a ON a.id = l.agreement_id
      WHERE l.lender_id = $1;`, [String(lenderId)]).catch(() => ({ rows: [] as any[] }))).rows;
  return rows.map((r) => ({
    agreementId: String(r.agreement_id), agreementNumber: r.agreement_number, writtenOffOn: indiaDate(r.written_off_on) as string,
    principalLossPaise: BigInt(r.principal_loss_paise), interestLossPaise: BigInt(r.interest_loss_paise),
  }));
}
