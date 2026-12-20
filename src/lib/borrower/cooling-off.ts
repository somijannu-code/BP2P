// =============================================================================
// Cooling-off exit (Phase 73).
// Within the cooling-off period after disbursement the borrower may exit the loan by paying the
// principal plus the proportionate APR for the days used, with no penalty. This is its own path,
// separate from prepayment, so a policy that blocks prepayment does not block a cooling-off exit.
//   borrower requests → maker recommends or rejects (own note) → a different checker approves
//   (AWAITING_BORROWER_PAYMENT) or rejects (own note) → staff record the sandbox payment received
//   → a maker proposes the settlement (lender payback plan) → a different checker approves it.
// Settlement approval, in ONE transaction: the exit payment is credited to the Borrowers' Escrow
// (GL Dr 1002 / Cr 2010 per lender), each lender is paid back on the sandbox rail (GL Dr 2010 /
// Cr 1002), the remaining EMIs are cancelled, and the loan is closed with a no-dues certificate
// (p2p_loan_closures, closure_type COOLING_OFF_EXIT). Sandbox only: production is blocked.
// =============================================================================
import { PostgresConnectionManager } from '@/db/client';
import { indiaDate } from '@/lib/time/india-date';
import { buildAgreementKfs, COOLING_OFF_DAYS } from '@/lib/borrower/kfs';
import crypto from 'crypto';
import { SandboxEscrowProvider } from '@/lib/escrow/sandbox-provider';
import { LedgerService } from '@/lib/financial/ledger';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { verifiedBank } from '@/lib/collections/collection-service';
import { nocNumber } from '@/lib/servicing/p2p-closure';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';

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
      ORDER BY (x.status IN ('SETTLED', 'REJECTED')), x.id DESC LIMIT 200;`
  )).rows.map((r: any) => ({
    id: String(r.id), agreementId: String(r.agreement_id), agreementNumber: r.agreement_number, status: r.status,
    disbursedOn: indiaDate(r.disbursed_on), requestedOn: indiaDate(r.requested_on), daysUsed: Number(r.days_used),
    principalPaise: String(r.principal_paise), aprBps: Number(r.apr_bps), proportionateCostPaise: String(r.proportionate_cost_paise),
    totalPayablePaise: String(r.total_payable_paise), borrowerReason: r.borrower_reason || null,
    makerUserId: r.maker_user_id ? String(r.maker_user_id) : null, makerNotes: r.maker_notes || null,
    checkerNotes: r.checker_notes || null, paymentReference: r.payment_reference || null, mode: r.mode,
    settlementMakerUserId: r.settlement_maker_user_id ? String(r.settlement_maker_user_id) : null,
    settlementMakerNotes: r.settlement_maker_notes || null, settlementCheckerNotes: r.settlement_checker_notes || null,
    nocNumber: r.noc_number || null, settledAt: r.settled_at ? new Date(r.settled_at).toISOString() : null,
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

// ---- Settlement: paying the lenders back and closing the loan ----------------------------------

export const COOLING_OFF_SANDBOX_MARKER = 'SIMULATED_COOLING_OFF_EXIT — NO REAL MONEY MOVED';

export interface SettlementLine { lenderId: string; principalPaise: bigint; costPaise: bigint; amountPaise: bigint }

/**
 * Split the exit payment across lenders. Each lender gets back exactly the principal they disbursed,
 * plus cost × (their principal / total principal). The cost is first floored per lender; the paise
 * left over (fewer than the number of lenders) go one each to the lenders with the largest
 * fractional remainders, ties broken by the lower lender id. The lines always sum to
 * principal + cost exactly.
 */
export function splitCoolingOffPayment(shares: Array<{ lenderId: string; principalPaise: bigint }>, costPaise: bigint): SettlementLine[] {
  const total = shares.reduce((a, s) => a + s.principalPaise, 0n);
  if (total <= 0n) throw new Error('SETTLEMENT_RECONCILIATION_FAILED: the loan has no lender principal to return.');
  const base = shares.map((s) => {
    const num = costPaise * s.principalPaise;
    return { ...s, cost: num / total, rem: num % total };
  });
  let left = costPaise - base.reduce((a, b) => a + b.cost, 0n);
  const order = [...base].sort((a, b) => (a.rem === b.rem ? (BigInt(a.lenderId) < BigInt(b.lenderId) ? -1 : 1) : a.rem > b.rem ? -1 : 1));
  for (const o of order) { if (left <= 0n) break; o.cost += 1n; left -= 1n; }
  return base
    .map((b) => ({ lenderId: b.lenderId, principalPaise: b.principalPaise, costPaise: b.cost, amountPaise: b.principalPaise + b.cost }))
    .sort((a, b) => (BigInt(a.lenderId) < BigInt(b.lenderId) ? -1 : 1));
}

/** Each lender's disbursed principal on this loan (from the settled disbursement), reconciled to the exit. */
async function settlementPlan(c: any, x: any): Promise<SettlementLine[]> {
  const rows = (await c.query(
    `SELECT dl.lender_id, SUM(dl.amount_paise) AS principal
       FROM p2p_disbursement_lender_debits dl JOIN p2p_disbursements d ON d.id = dl.disbursement_id
      WHERE d.agreement_id = $1 AND d.status = 'SETTLED'
      GROUP BY dl.lender_id ORDER BY dl.lender_id;`, [String(x.agreement_id)])).rows;
  const shares = rows.map((r: any) => ({ lenderId: String(r.lender_id), principalPaise: BigInt(r.principal) })).filter((r: any) => r.principalPaise > 0n);
  const principal = shares.reduce((a: bigint, r: any) => a + r.principalPaise, 0n);
  if (principal !== BigInt(x.principal_paise)) {
    throw new Error(`SETTLEMENT_RECONCILIATION_FAILED: lenders disbursed ${principal} paise but the exit is for ${x.principal_paise} paise of principal.`);
  }
  const lines = splitCoolingOffPayment(shares, BigInt(x.proportionate_cost_paise));
  const sum = lines.reduce((a, l) => a + l.amountPaise, 0n);
  if (sum !== BigInt(x.total_payable_paise)) {
    throw new Error(`SETTLEMENT_RECONCILIATION_FAILED: lender payouts ${sum} paise do not equal the recorded payment ${x.total_payable_paise} paise.`);
  }
  return lines;
}

function blockLive(op: string) {
  if (FinancialExecutionGate.getEnvironment() === 'production' || (process.env.FINANCIAL_ENVIRONMENT && process.env.FINANCIAL_ENVIRONMENT !== 'sandbox')) {
    throw new Error(`SANDBOX_ONLY: ${op} is only available in the sandbox; no licensed escrow adapter is configured.`);
  }
}

/** Maker: propose paying the lenders back and closing the loan, after the borrower's payment is recorded. */
export async function proposeCoolingOffSettlement(p: { id: string; makerUserId: number; notes: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  blockLive('settling a cooling-off exit');
  const client = await db(dbClient);
  return inTx(client, async (c: any) => {
    const x = await lockExit(c, p.id);
    if (x.status === 'SETTLED') throw new Error('COOLING_OFF_ALREADY_SETTLED: this exit has already been settled.');
    if (x.status !== 'PAYMENT_RECORDED') throw new Error('COOLING_OFF_INVALID_STATE: record the borrower\'s payment before proposing the settlement.');
    const lines = await settlementPlan(c, x);
    await c.query(`DELETE FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1 AND status = 'PLANNED';`, [x.id]);
    for (const l of lines) {
      await c.query(
        `INSERT INTO p2p_cooling_off_lender_payouts (exit_id, agreement_id, lender_id, principal_paise, cost_paise, amount_paise, status, mode)
         VALUES ($1, $2, $3, $4, $5, $6, 'PLANNED', 'SANDBOX');`,
        [x.id, x.agreement_id, l.lenderId, l.principalPaise.toString(), l.costPaise.toString(), l.amountPaise.toString()]);
    }
    const row = (await c.query(
      `UPDATE p2p_cooling_off_exits SET status = 'SETTLEMENT_PROPOSED', settlement_maker_user_id = $2, settlement_maker_notes = $3,
              settlement_maker_at = CURRENT_TIMESTAMP, settlement_checker_user_id = NULL, settlement_checker_notes = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *;`, [x.id, p.makerUserId, notes])).rows[0];
    return { ...row, payouts: lines.map((l) => ({ lenderId: l.lenderId, principalPaise: l.principalPaise.toString(), costPaise: l.costPaise.toString(), amountPaise: l.amountPaise.toString() })) };
  });
}

/**
 * Checker (not the settlement maker): approve or reject the settlement. Approval pays every lender,
 * cancels the remaining EMIs and closes the loan, all in one transaction — any failure (a lender
 * without a verified bank account, a transfer that does not succeed, amounts that do not reconcile)
 * rolls everything back and nothing is paid.
 */
export async function decideCoolingOffSettlement(p: { id: string; checkerUserId: number; decision: 'APPROVE' | 'REJECT'; notes: string }, dbClient?: any) {
  const notes = requireNote(p.notes);
  if (p.decision !== 'APPROVE' && p.decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be APPROVE or REJECT.');
  blockLive('settling a cooling-off exit');
  const client = await db(dbClient);
  const result = await inTx(client, async (c: any) => {
    const x = await lockExit(c, p.id);
    if (x.status === 'SETTLED') throw new Error('COOLING_OFF_ALREADY_SETTLED: this exit has already been settled.');
    if (x.status !== 'SETTLEMENT_PROPOSED') throw new Error('COOLING_OFF_INVALID_STATE: there is no settlement waiting for a checker.');
    if (String(x.settlement_maker_user_id) === String(p.checkerUserId)) {
      throw new Error('MAKER_CHECKER_VIOLATION: the person who proposed the settlement cannot also approve it.');
    }
    if (p.decision === 'REJECT') {
      await c.query(`DELETE FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1 AND status = 'PLANNED';`, [x.id]);
      return (await c.query(
        `UPDATE p2p_cooling_off_exits SET status = 'PAYMENT_RECORDED', settlement_checker_user_id = $2, settlement_checker_notes = $3, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *;`, [x.id, p.checkerUserId, notes])).rows[0];
    }

    const ag = (await c.query(`SELECT id, agreement_number, borrower_id, status FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`, [x.agreement_id])).rows[0];
    if (!ag || ag.status !== 'DISBURSED') throw new Error('LOAN_NOT_ACTIVE: only a disbursed loan can be settled.');
    const sched = (await c.query(`SELECT id, status FROM p2p_repayment_schedules WHERE agreement_id = $1 FOR UPDATE;`, [x.agreement_id])).rows[0];
    if (!sched || sched.status === 'COMPLETED') throw new Error('LOAN_ALREADY_CLOSED: this loan is already closed.');
    const paidEmis = Number((await c.query(`SELECT COUNT(*)::int AS n FROM p2p_borrower_collections WHERE agreement_id = $1;`, [x.agreement_id])).rows[0].n);
    if (paidEmis > 0) throw new Error('SETTLEMENT_RECONCILIATION_FAILED: an EMI has been paid since the exit was quoted; settle this loan through the normal closure steps.');

    // The plan the maker proposed must match a fresh recomputation to the paisa.
    const lines = await settlementPlan(c, x);
    const planned = (await c.query(`SELECT * FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1 ORDER BY lender_id FOR UPDATE;`, [x.id])).rows;
    const same = planned.length === lines.length && planned.every((r: any) => {
      const l = lines.find((q) => q.lenderId === String(r.lender_id));
      return r.status === 'PLANNED' && !!l && BigInt(r.principal_paise) === l.principalPaise && BigInt(r.cost_paise) === l.costPaise;
    });
    if (!same) throw new Error('SETTLEMENT_RECONCILIATION_FAILED: the proposed payouts no longer match the loan; ask the maker to propose the settlement again.');

    const acct = (await c.query(`SELECT id FROM escrow_provider_accounts WHERE account_type = 'COLLECTION' AND is_active = TRUE ORDER BY id LIMIT 1;`)).rows[0];
    if (!acct) throw new Error('ESCROW_ACCOUNT_NOT_CONFIGURED: no active Borrowers\' (collection) escrow account.');
    const banks = new Map<string, { masked: string; ifsc: string }>();
    for (const r of planned) {
      const b = await verifiedBank(c, String(r.lender_id));
      if (!b) throw new Error(`LENDER_BANK_NOT_VERIFIED: lender ${r.lender_id} has no verified bank account; nothing was paid.`);
      banks.set(String(r.lender_id), b);
    }

    const today = istBusinessDate();
    const env = 'SANDBOX' as const;
    // Exit payment credited to the Borrowers' Escrow, owed to each lender.
    await LedgerService.postJournalEntry({
      transactionUuid: crypto.randomUUID(),
      idempotencyKey: `cooloff-rcv-${x.id}`,
      sourceEventType: 'COOLING_OFF_EXIT_RECEIVED',
      sourceEventRef: String(x.id),
      description: `Cooling-off exit payment received into Borrowers' Escrow (agreement ${x.agreement_id}) [SANDBOX — simulated]`,
      entryDate: today,
      environment: env,
      postedByUserId: BigInt(p.checkerUserId),
      lines: [
        { accountCode: '1002', direction: 'DEBIT', amountPaise: BigInt(x.total_payable_paise), participantId: BigInt(x.borrower_id) },
        ...planned.map((r: any) => ({ accountCode: '2010', direction: 'CREDIT' as const, amountPaise: BigInt(r.amount_paise), participantId: BigInt(r.lender_id) })),
      ],
    }, c, { inTransaction: true });

    const provider = new SandboxEscrowProvider(c);
    const paid: any[] = [];
    for (const r of planned) {
      const bank = banks.get(String(r.lender_id))!;
      const t = await provider.initiateTransfer({
        transferType: 'LENDER_REPAYMENT_PAYOUT', sourceAccountId: BigInt(acct.id), beneficiaryName: `LENDER-${r.lender_id}`,
        beneficiaryAccount: bank.masked, beneficiaryIfsc: bank.ifsc, amountPaise: BigInt(r.amount_paise),
        idempotencyKey: `cooloff-pay-${r.payout_uuid}`, notes: COOLING_OFF_SANDBOX_MARKER,
      });
      if (t.status !== 'SUCCESS') {
        throw new Error(`SETTLEMENT_TRANSFER_FAILED: the payout to lender ${r.lender_id} did not succeed (${t.failureReason || t.status}); nothing was paid.`);
      }
      const row = (await c.query(
        `UPDATE p2p_cooling_off_lender_payouts SET status = 'PAID', beneficiary_account_masked = $2, escrow_request_uuid = $3, utr_number = $4, paid_on = $5,
                updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`, [r.id, bank.masked, t.requestUuid, t.utrNumber || null, today])).rows[0];
      await LedgerService.postJournalEntry({
        transactionUuid: crypto.randomUUID(),
        idempotencyKey: `cooloff-pay-${r.payout_uuid}`,
        sourceEventType: 'COOLING_OFF_LENDER_PAID',
        sourceEventRef: String(r.id),
        description: `Cooling-off exit: lender paid back from Borrowers' Escrow (agreement ${x.agreement_id}) [SANDBOX — simulated]`,
        entryDate: today,
        environment: env,
        postedByUserId: BigInt(p.checkerUserId),
        lines: [
          { accountCode: '2010', direction: 'DEBIT', amountPaise: BigInt(r.amount_paise), participantId: BigInt(r.lender_id) },
          { accountCode: '1002', direction: 'CREDIT', amountPaise: BigInt(r.amount_paise), participantId: BigInt(r.lender_id) },
        ],
      }, c, { inTransaction: true });
      paid.push(row);
    }

    // Remaining EMIs are cancelled (the loan is repaid by the exit), the schedule is completed, and the
    // loan is closed with its no-dues certificate, as the normal closure does.
    await c.query(
      `UPDATE p2p_repayment_installments SET status = 'CANCELLED', dpd = 0, dpd_bucket = 'SETTLED', updated_at = CURRENT_TIMESTAMP
        WHERE agreement_id = $1 AND status NOT IN ('PAID', 'WAIVED', 'CANCELLED');`, [x.agreement_id]);
    await c.query(`UPDATE p2p_repayment_schedules SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [sched.id]);
    const noc = nocNumber(ag.agreement_number, String(ag.id));
    const closure = (await c.query(
      `INSERT INTO p2p_loan_closures (agreement_id, status, closure_type, maker_user_id, maker_notes, checker_user_id, checker_notes, decided_at, noc_number, noc_issued_at)
       VALUES ($1, 'CLOSED', 'COOLING_OFF_EXIT', $2, $3, $4, $5, CURRENT_TIMESTAMP, $6, CURRENT_TIMESTAMP)
       ON CONFLICT (agreement_id) DO UPDATE
         SET status = 'CLOSED', closure_type = 'COOLING_OFF_EXIT', maker_user_id = EXCLUDED.maker_user_id, maker_notes = EXCLUDED.maker_notes,
             checker_user_id = EXCLUDED.checker_user_id, checker_notes = EXCLUDED.checker_notes, decided_at = EXCLUDED.decided_at,
             noc_number = EXCLUDED.noc_number, noc_issued_at = EXCLUDED.noc_issued_at, updated_at = CURRENT_TIMESTAMP
         WHERE p2p_loan_closures.status = 'REJECTED'
       RETURNING *;`,
      [ag.id, x.settlement_maker_user_id, x.settlement_maker_notes, p.checkerUserId, notes, noc])).rows[0];
    if (!closure) throw new Error('CLOSURE_CONFLICT: a closure for this loan is already waiting for a checker or done.');
    const settled = (await c.query(
      `UPDATE p2p_cooling_off_exits SET status = 'SETTLED', settlement_checker_user_id = $2, settlement_checker_notes = $3, settled_at = CURRENT_TIMESTAMP,
              noc_number = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`, [x.id, p.checkerUserId, notes, noc])).rows[0];
    return { ...settled, payouts: paid };
  });
  if (result?.status === 'SETTLED') await LifecycleHooks.coolingOffSettled(String(result.id));
  return result;
}
