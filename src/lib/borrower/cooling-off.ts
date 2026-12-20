// =============================================================================
// Cooling-off exit (Phase 73).
// Within the cooling-off period after disbursement the borrower may exit the loan by paying the
// principal plus the proportionate APR for the days used, with no penalty. This is its own path,
// separate from prepayment, so a policy that blocks prepayment does not block a cooling-off exit.
//   borrower requests → maker recommends or rejects (own note) → a different checker approves
//   (AWAITING_BORROWER_PAYMENT) or rejects (own note) → staff record the sandbox payment received.
// Sandbox only: nothing here moves money. Returning the money to lenders and closing the loan are
// separate steps that are not yet wired to this request (see the admin panel note).
// =============================================================================
import { PostgresConnectionManager } from '@/db/client';
import { indiaDate } from '@/lib/time/india-date';
import { buildAgreementKfs, COOLING_OFF_DAYS } from '@/lib/borrower/kfs';

export const MIN_REVIEW_NOTE = 10;

export function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((Date.parse(toDate) - Date.parse(fromDate)) / 86400000);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
}

/** Principal × APR × days / 365, rounded half up, in paise. */
export function proportionateCostPaise(principalPaise: bigint, aprBps: number, days: number): bigint {
  if (days <= 0 || aprBps <= 0) return 0n;
  const denom = 365n * 10000n;
  return (principalPaise * BigInt(aprBps) * BigInt(days) + denom / 2n) / denom;
}

async function db(dbClient?: any) {
  return dbClient || (await PostgresConnectionManager.getClient());
}

export async function coolingOffQuote(borrowerParticipantId: string, agreementId: string, opts: { today?: string; db?: any } = {}) {
  if (!/^\d+$/.test(String(agreementId))) return null;
  const c = await db(opts.db);
  const a = (await c.query(
    `SELECT a.id, a.principal_amount_paise,
            (SELECT MIN(d.settled_at) FROM p2p_disbursements d WHERE d.agreement_id = a.id AND d.status = 'SETTLED') AS disbursed_at,
            (SELECT COUNT(*) FROM p2p_borrower_collections bc WHERE bc.agreement_id = a.id) AS collections,
            (SELECT s.status FROM p2p_repayment_schedules s WHERE s.agreement_id = a.id LIMIT 1) AS schedule_status
       FROM p2p_loan_agreements a
      WHERE a.id = $1 AND a.borrower_id = $2 AND a.status = 'DISBURSED';`,
    [String(agreementId), String(borrowerParticipantId)]
  )).rows[0];
  if (!a) return null;
  const kfs = await buildAgreementKfs(String(agreementId), c);
  const today = opts.today || indiaDate(new Date())!;
  const disbursedOn = indiaDate(a.disbursed_at);
  const principal = BigInt(a.principal_amount_paise);
  const aprBps = kfs?.aprBps ?? 0;
  const daysUsed = disbursedOn ? Math.max(0, daysBetween(disbursedOn, today)) : 0;
  const cost = proportionateCostPaise(principal, aprBps, daysUsed);
  const existing = (await c.query(
    `SELECT id, status, total_payable_paise, requested_on, maker_notes, checker_notes, payment_reference
       FROM p2p_cooling_off_exits WHERE agreement_id = $1 ORDER BY id DESC LIMIT 1;`,
    [String(agreementId)]
  )).rows[0] || null;
  const reasons: string[] = [];
  if (!disbursedOn) reasons.push('The loan has not been disbursed yet.');
  else if (daysUsed > COOLING_OFF_DAYS) reasons.push(`The cooling-off period of ${COOLING_OFF_DAYS} days after disbursement has ended.`);
  if (Number(a.collections) > 0) reasons.push('An EMI has already been paid on this loan; contact support to repay early.');
  if (a.schedule_status === 'COMPLETED') reasons.push('This loan is already closed.');
  if (existing && existing.status !== 'REJECTED') reasons.push('You have already asked to exit this loan.');
  return {
    agreementId: String(a.id),
    eligible: reasons.length === 0,
    reasons,
    coolingOffDays: COOLING_OFF_DAYS,
    disbursedOn,
    windowEndsOn: disbursedOn ? addDays(disbursedOn, COOLING_OFF_DAYS) : null,
    daysUsed,
    principalPaise: principal.toString(),
    aprBps,
    proportionateCostPaise: cost.toString(),
    totalPayablePaise: (principal + cost).toString(),
    penaltyPaise: '0',
    request: existing ? {
      id: String(existing.id), status: existing.status, totalPayablePaise: String(existing.total_payable_paise),
      requestedOn: indiaDate(existing.requested_on), reviewerNote: existing.checker_notes || existing.maker_notes || null,
    } : null,
  };
}

export async function requestCoolingOffExit(p: { borrowerParticipantId: string; authUserId: number; agreementId: string; reason?: string; today?: string }, dbClient?: any) {
  const c = await db(dbClient);
  const q = await coolingOffQuote(p.borrowerParticipantId, p.agreementId, { today: p.today, db: c });
  if (!q) throw new Error('LOAN_NOT_FOUND: loan not found.');
  if (!q.eligible) throw new Error(`COOLING_OFF_NOT_AVAILABLE: ${q.reasons.join(' ')}`);
  const reason = typeof p.reason === 'string' ? p.reason.trim().slice(0, 500) : '';
  try {
    return (await c.query(
      `INSERT INTO p2p_cooling_off_exits (agreement_id, borrower_id, requested_by_auth_user_id, disbursed_on, requested_on, days_used,
              cooling_off_days, principal_paise, apr_bps, proportionate_cost_paise, total_payable_paise, borrower_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *;`,
      [q.agreementId, String(p.borrowerParticipantId), p.authUserId, q.disbursedOn, p.today || indiaDate(new Date()), q.daysUsed,
       q.coolingOffDays, q.principalPaise, q.aprBps, q.proportionateCostPaise, q.totalPayablePaise, reason || null]
    )).rows[0];
  } catch (e: any) {
    if (/uq_cooling_off_exit_active|duplicate key/.test(String(e?.message))) throw new Error('COOLING_OFF_ALREADY_REQUESTED: you have already asked to exit this loan.');
    throw e;
  }
}

export async function listCoolingOffExitsForStaff(dbClient?: any) {
  const c = await db(dbClient);
  return (await c.query(
    `SELECT x.*, a.agreement_number FROM p2p_cooling_off_exits x JOIN p2p_loan_agreements a ON a.id = x.agreement_id
      ORDER BY (x.status IN ('PAYMENT_RECORDED', 'REJECTED')), x.id DESC LIMIT 200;`
  )).rows.map((r: any) => ({
    id: String(r.id), agreementId: String(r.agreement_id), agreementNumber: r.agreement_number, status: r.status,
    disbursedOn: indiaDate(r.disbursed_on), requestedOn: indiaDate(r.requested_on), daysUsed: Number(r.days_used),
    principalPaise: String(r.principal_paise), aprBps: Number(r.apr_bps), proportionateCostPaise: String(r.proportionate_cost_paise),
    totalPayablePaise: String(r.total_payable_paise), borrowerReason: r.borrower_reason || null,
    makerUserId: r.maker_user_id ? String(r.maker_user_id) : null, makerNotes: r.maker_notes || null,
    checkerNotes: r.checker_notes || null, paymentReference: r.payment_reference || null, mode: r.mode,
  }));
}

function requireNote(notes: unknown): string {
  const n = String(notes ?? '').trim();
  if (n.length < MIN_REVIEW_NOTE) throw new Error('VALIDATION_ERROR: Write the reason for your decision in your own words (at least 10 characters).');
  return n;
}

async function lockExit(c: any, id: string) {
  if (!/^\d+$/.test(String(id))) throw new Error('COOLING_OFF_NOT_FOUND: request not found.');
  const row = (await c.query(`SELECT * FROM p2p_cooling_off_exits WHERE id = $1 FOR UPDATE;`, [String(id)])).rows[0];
  if (!row) throw new Error('COOLING_OFF_NOT_FOUND: request not found.');
  return row;
}

async function inTx<T>(client: any, fn: (c: any) => Promise<T>): Promise<T> {
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

/** Maker: recommend approval or reject a borrower's request, with their own note. */
export async function makerReviewCoolingOff(p: { id: string; makerUserId: number; decision: 'RECOMMEND' | 'REJECT'; notes: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  if (p.decision !== 'RECOMMEND' && p.decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be RECOMMEND or REJECT.');
  const client = await db(dbClient);
  return inTx(client, async (c: any) => {
    const x = await lockExit(c, p.id);
    if (x.status !== 'REQUESTED') throw new Error('COOLING_OFF_INVALID_STATE: this request is not waiting for a maker review.');
    return (await c.query(
      `UPDATE p2p_cooling_off_exits SET status = $2, maker_user_id = $3, maker_notes = $4, maker_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *;`,
      [x.id, p.decision === 'RECOMMEND' ? 'RECOMMENDED' : 'REJECTED', p.makerUserId, notes]
    )).rows[0];
  });
}

/** Checker (a different person): approve (borrower may now repay) or reject, with their own note. */
export async function checkerDecideCoolingOff(p: { id: string; checkerUserId: number; decision: 'APPROVE' | 'REJECT'; notes: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  if (p.decision !== 'APPROVE' && p.decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be APPROVE or REJECT.');
  const client = await db(dbClient);
  return inTx(client, async (c: any) => {
    const x = await lockExit(c, p.id);
    if (x.status !== 'RECOMMENDED') throw new Error('COOLING_OFF_INVALID_STATE: this request is not waiting for a checker.');
    if (String(x.maker_user_id) === String(p.checkerUserId)) throw new Error('MAKER_CHECKER_VIOLATION: the maker cannot also approve this request.');
    return (await c.query(
      `UPDATE p2p_cooling_off_exits SET status = $2, checker_user_id = $3, checker_notes = $4, checker_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *;`,
      [x.id, p.decision === 'APPROVE' ? 'AWAITING_BORROWER_PAYMENT' : 'REJECTED', p.checkerUserId, notes]
    )).rows[0];
  });
}

/** Staff record that the borrower's repayment arrived (sandbox reference only). */
export async function recordCoolingOffPayment(p: { id: string; userId: number; reference: string; notes: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  const reference = String(p.reference || '').trim();
  if (!/^[A-Za-z0-9-]{6,64}$/.test(reference)) throw new Error('VALIDATION_ERROR: enter the payment reference (6 to 64 letters or digits).');
  if (process.env.FINANCIAL_ENVIRONMENT && process.env.FINANCIAL_ENVIRONMENT !== 'sandbox') {
    throw new Error('SANDBOX_ONLY: recording a cooling-off repayment is only available in the sandbox.');
  }
  const client = await db(dbClient);
  return inTx(client, async (c: any) => {
    const x = await lockExit(c, p.id);
    if (x.status !== 'AWAITING_BORROWER_PAYMENT') throw new Error('COOLING_OFF_INVALID_STATE: this request is not waiting for the borrower\'s payment.');
    return (await c.query(
      `UPDATE p2p_cooling_off_exits SET status = 'PAYMENT_RECORDED', payment_recorded_by = $2, payment_reference = $3, payment_notes = $4,
              payment_recorded_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`,
      [x.id, p.userId, reference, notes]
    )).rows[0];
  });
}
