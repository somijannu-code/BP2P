// =============================================================================
// Escrow reconciliation (Phase 65H)
//   1. Statement import — bank statement lines per escrow account and day (validated, de-duplicated,
//      running balance checked). In sandbox a simulator produces the "bank" statement.
//   2. Reconciliation run — every expected movement for the account and Indian business date
//      (lender pay-ins credited to the Lenders' Escrow; escrow transfers debited) is matched to a
//      statement line by direction + bank reference (UTR); amounts must be equal.
//   3. Exceptions — resolved by maker (proposal + notes) and an independent checker (approval).
//      A transfer whose status is UNKNOWN can be settled only this way, backed by statement evidence.
// Replaces the legacy EscrowReconciliationEngine (retired in Phase 65O).
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { staffLabel } from '@/lib/admin/staff-names';

const MAKERS = new Set(['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);
const CHECKERS = new Set(['OPERATIONS_CHECKER', 'ADMIN']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REF_RE = /^[A-Za-z0-9/_-]{1,64}$/;
const PAISE_RE = /^\d{1,15}$/;

export type ReconAction = 'MARK_TRANSFER_SUCCESS' | 'MARK_TRANSFER_FAILED' | 'ACCEPT_WITH_EXPLANATION';

export interface StatementLineInput {
  refNumber: string;
  valueDate: string;
  transactionDate?: string;
  narration: string;
  debitPaise: string;
  creditPaise: string;
  balancePaise: string;
}

const d10 = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

async function tx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

function assertDate(v: string, name: string) {
  if (!DATE_RE.test(v || '') || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new Error(`INVALID_DATE: ${name} must be YYYY-MM-DD.`);
  if (v > istBusinessDate()) throw new Error(`FUTURE_DATE_REFUSED: ${name} ${v} is in the future.`);
}

async function account(c: DatabaseClient, id: string) {
  if (!/^\d+$/.test(String(id || ''))) throw new Error('INVALID_ACCOUNT: escrowAccountId is required.');
  const a = (await c.query(`SELECT id, account_type, reported_balance_paise FROM escrow_provider_accounts WHERE id = $1;`, [id])).rows[0];
  if (!a) throw new Error(`ESCROW_ACCOUNT_NOT_FOUND: ${id}`);
  return a;
}

/** What the platform says moved through the account on the business date. */
async function expectedMovements(c: DatabaseClient, acct: any, date: string) {
  const out: Array<{ direction: 'CREDIT' | 'DEBIT'; ref: string | null; amount: bigint; type: 'TRANSFER' | 'PAYIN' | 'COLLECTION'; id: string; transferStatus?: string }> = [];
  if (acct.account_type === 'DISBURSEMENT') {
    const payins = (await c.query(
      `SELECT id, receipt_utr, amount_paise FROM p2p_lender_payins WHERE received_on = $1 AND status IN ('RECEIVED', 'ALLOCATED', 'REFUNDED') ORDER BY id;`, [date])).rows;
    for (const p of payins) out.push({ direction: 'CREDIT', ref: p.receipt_utr, amount: BigInt(p.amount_paise), type: 'PAYIN', id: String(p.id) });
  }
  if (acct.account_type === 'COLLECTION') {
    // Phase 65J: borrower repayments credited to the Borrowers' Escrow.
    const cols = (await c.query(`SELECT id, receipt_utr, amount_paise FROM p2p_borrower_collections WHERE escrow_account_id = $1 AND received_on = $2 ORDER BY id;`, [acct.id, date])).rows;
    for (const r of cols) out.push({ direction: 'CREDIT', ref: r.receipt_utr, amount: BigInt(r.amount_paise), type: 'COLLECTION', id: String(r.id) });
  }
  const transfers = (await c.query(
    `SELECT id, request_uuid, utr_number, amount_paise, status FROM escrow_transfer_requests
      WHERE source_escrow_account_id = $1 AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date
        AND status IN ('SUCCESS', 'UNKNOWN', 'PROCESSING', 'SUBMITTED') ORDER BY id;`, [acct.id, date])).rows;
  for (const t of transfers) out.push({ direction: 'DEBIT', ref: t.utr_number, amount: BigInt(t.amount_paise), type: 'TRANSFER', id: String(t.id), transferStatus: t.status });
  return out;
}

export class EscrowReconService {
  static async importStatement(p: { escrowAccountId: string; statementDate: string; lines: StatementLineInput[]; source: 'BANK_FILE' | 'SANDBOX_SIMULATOR'; actorUserId: number; actorRole: string }) {
    if (!MAKERS.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot import statements.`);
    assertDate(p.statementDate, 'statementDate');
    if (!Array.isArray(p.lines) || p.lines.length > 5000) throw new Error('STATEMENT_INVALID: lines must be an array of at most 5000 entries.');
    const clean = p.lines.map((l, i) => {
      const where = `line ${i + 1}`;
      if (!REF_RE.test(String(l?.refNumber || ''))) throw new Error(`STATEMENT_INVALID: ${where}: refNumber must be 1–64 characters [A-Za-z0-9/_-].`);
      if (!DATE_RE.test(String(l.valueDate || ''))) throw new Error(`STATEMENT_INVALID: ${where}: valueDate must be YYYY-MM-DD.`);
      for (const k of ['debitPaise', 'creditPaise', 'balancePaise'] as const) {
        if (!PAISE_RE.test(String(l[k] ?? ''))) throw new Error(`STATEMENT_INVALID: ${where}: ${k} must be a whole number of paise.`);
      }
      const dr = BigInt(l.debitPaise), cr = BigInt(l.creditPaise);
      if ((dr > 0n) === (cr > 0n)) throw new Error(`STATEMENT_INVALID: ${where}: exactly one of debitPaise / creditPaise must be positive.`);
      return {
        ref: l.refNumber, valueDate: l.valueDate, txAt: l.transactionDate && !Number.isNaN(Date.parse(l.transactionDate)) ? l.transactionDate : `${l.valueDate}T12:00:00+05:30`,
        narration: String(l.narration || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) || '—', dr, cr, bal: BigInt(l.balancePaise),
      };
    });
    for (let i = 1; i < clean.length; i++) {
      if (clean[i - 1].bal + clean[i].cr - clean[i].dr !== clean[i].bal) {
        throw new Error(`STATEMENT_BALANCE_BREAK: running balance does not follow at line ${i + 1}.`);
      }
    }
    const sha = crypto.createHash('sha256').update(JSON.stringify(clean, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))).digest('hex');
    return tx(async (c) => {
      await account(c, p.escrowAccountId);
      let inserted = 0, dup = 0;
      const imp = (await c.query(
        `INSERT INTO escrow_statement_imports (escrow_account_id, statement_date, source, lines_received, lines_inserted, lines_duplicate, content_sha256, imported_by_user_id, imported_by_role)
         VALUES ($1, $2, $3, $4, 0, 0, $5, $6, $7) RETURNING id, import_uuid;`,
        [p.escrowAccountId, p.statementDate, p.source, clean.length, sha, p.actorUserId, p.actorRole])).rows[0];
      for (const l of clean) {
        const exists = (await c.query(
          `SELECT 1 FROM escrow_statement_lines WHERE escrow_account_id = $1 AND ref_number = $2 AND debit_paise = $3 AND credit_paise = $4 AND value_date = $5 LIMIT 1;`,
          [p.escrowAccountId, l.ref, l.dr.toString(), l.cr.toString(), l.valueDate])).rows[0];
        if (exists) { dup++; continue; }
        await c.query(
          `INSERT INTO escrow_statement_lines (escrow_account_id, statement_date, transaction_date, value_date, narration, ref_number, debit_paise, credit_paise, balance_paise, import_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
          [p.escrowAccountId, p.statementDate, l.txAt, l.valueDate, l.narration, l.ref, l.dr.toString(), l.cr.toString(), l.bal.toString(), imp.id]);
        inserted++;
      }
      await c.query(`UPDATE escrow_statement_imports SET lines_inserted = $2, lines_duplicate = $3 WHERE id = $1;`, [imp.id, inserted, dup]);
      return { importId: String(imp.id), importUuid: imp.import_uuid, linesReceived: clean.length, linesInserted: inserted, linesDuplicate: dup };
    });
  }

  /** Sandbox only: produce the "bank statement" from the platform's own sandbox movements. */
  static async generateSandboxStatement(p: { escrowAccountId: string; statementDate: string; actorUserId: number; actorRole: string; omitRefs?: string[] }) {
    if (FinancialExecutionGate.getEnvironment() === 'production') {
      throw new Error('SANDBOX_ONLY: the statement simulator is unavailable in production; import the bank\'s statement instead.');
    }
    const db = await PostgresConnectionManager.getClient();
    const acct = await account(db, p.escrowAccountId);
    assertDate(p.statementDate, 'statementDate');
    const moves = (await expectedMovements(db, acct, p.statementDate)).filter((m) => m.ref && !(p.omitRefs || []).includes(m.ref));
    const last = (await db.query(`SELECT balance_paise FROM escrow_statement_lines WHERE escrow_account_id = $1 ORDER BY value_date DESC, id DESC LIMIT 1;`, [acct.id])).rows[0];
    let bal = BigInt(last?.balance_paise ?? acct.reported_balance_paise ?? 0);
    const lines: StatementLineInput[] = moves.map((m) => {
      bal = bal + (m.direction === 'CREDIT' ? m.amount : -m.amount);
      if (bal < 0n) bal = 0n;
      return {
        refNumber: m.ref!, valueDate: p.statementDate, narration: `SANDBOX ${m.direction === 'CREDIT' ? 'NEFT CR' : 'NEFT DR'} ${m.type}`,
        debitPaise: m.direction === 'DEBIT' ? m.amount.toString() : '0', creditPaise: m.direction === 'CREDIT' ? m.amount.toString() : '0', balancePaise: bal.toString(),
      };
    });
    return this.importStatement({ escrowAccountId: p.escrowAccountId, statementDate: p.statementDate, lines, source: 'SANDBOX_SIMULATOR', actorUserId: p.actorUserId, actorRole: p.actorRole });
  }

  static async run(p: { escrowAccountId: string; businessDate: string; actorUserId: number; actorRole: string }) {
    if (!MAKERS.has(p.actorRole) && !CHECKERS.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot run reconciliation.`);
    assertDate(p.businessDate, 'businessDate');
    return tx(async (c) => {
      const acct = await account(c, p.escrowAccountId);
      const expected = await expectedMovements(c, acct, p.businessDate);
      const lines = (await c.query(
        `SELECT id, ref_number, debit_paise, credit_paise FROM escrow_statement_lines WHERE escrow_account_id = $1 AND value_date = $2 ORDER BY id;`,
        [acct.id, p.businessDate])).rows;
      const used = new Set<string>();
      const items: any[] = [];
      for (const m of expected) {
        const line = m.ref ? lines.find((l: any) => !used.has(String(l.id)) && l.ref_number === m.ref && (m.direction === 'CREDIT' ? BigInt(l.credit_paise) > 0n : BigInt(l.debit_paise) > 0n)) : undefined;
        if (!line) { items.push({ kind: 'MISSING_IN_BANK', m, line: null, actual: null }); continue; }
        used.add(String(line.id));
        const actual = m.direction === 'CREDIT' ? BigInt(line.credit_paise) : BigInt(line.debit_paise);
        const kind = actual !== m.amount ? 'AMOUNT_MISMATCH' : m.transferStatus && m.transferStatus !== 'SUCCESS' ? 'UNKNOWN_STATUS_IN_BANK' : 'MATCHED';
        items.push({ kind, m, line, actual });
      }
      for (const l of lines) {
        if (used.has(String(l.id))) continue;
        const credit = BigInt(l.credit_paise) > 0n;
        items.push({ kind: 'MISSING_IN_APP', m: { direction: credit ? 'CREDIT' : 'DEBIT', ref: l.ref_number, amount: null, type: null, id: null }, line: l, actual: credit ? BigInt(l.credit_paise) : BigInt(l.debit_paise) });
      }
      const sum = (dir: string, f: (x: any) => bigint | null) => items.filter((x) => x.m.direction === dir).reduce((a, x) => a + (f(x) ?? 0n), 0n);
      const exceptions = items.filter((x) => x.kind !== 'MATCHED').length;
      const runNumber = Number((await c.query(`SELECT COALESCE(MAX(run_number), 0) + 1 AS n FROM escrow_recon_runs WHERE escrow_account_id = $1 AND business_date = $2;`, [acct.id, p.businessDate])).rows[0].n);
      const run = (await c.query(
        `INSERT INTO escrow_recon_runs (escrow_account_id, business_date, run_number, status, expected_credits_paise, expected_debits_paise, bank_credits_paise, bank_debits_paise,
            matched_count, exception_count, statement_lines, run_by_user_id, run_by_role)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *;`,
        [acct.id, p.businessDate, runNumber, exceptions === 0 ? 'MATCHED' : 'EXCEPTIONS',
         sum('CREDIT', (x) => x.m.amount).toString(), sum('DEBIT', (x) => x.m.amount).toString(),
         sum('CREDIT', (x) => x.actual).toString(), sum('DEBIT', (x) => x.actual).toString(),
         items.length - exceptions, exceptions, lines.length, p.actorUserId, p.actorRole])).rows[0];
      for (const x of items) {
        await c.query(
          `INSERT INTO escrow_recon_items (run_id, kind, direction, bank_reference, app_ref_type, app_ref_id, statement_line_id, expected_paise, actual_paise, resolution_status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
          [run.id, x.kind, x.m.direction, x.m.ref, x.m.type, x.m.id, x.line ? x.line.id : null,
           x.m.amount === null ? null : x.m.amount.toString(), x.actual === null ? null : x.actual.toString(), x.kind === 'MATCHED' ? 'NOT_REQUIRED' : 'OPEN']);
        if (x.kind === 'MATCHED') await c.query(`UPDATE escrow_statement_lines SET is_reconciled = TRUE WHERE id = $1;`, [x.line.id]);
      }
      return run;
    });
  }

  /** Escrow accounts for the reconciliation screen (masked account numbers only). */
  static async listAccounts() {
    const db = await PostgresConnectionManager.getClient();
    const rows = (await db.query(`SELECT id, account_uuid, account_number, account_type, bank_name, is_active FROM escrow_provider_accounts ORDER BY id;`)).rows;
    return rows.map((r: any) => ({
      id: String(r.id), accountUuid: r.account_uuid, accountType: r.account_type, bankName: r.bank_name, isActive: r.is_active,
      label: r.account_type === 'DISBURSEMENT' ? "Lenders' Escrow" : r.account_type === 'COLLECTION' ? "Borrowers' Escrow" : r.account_type,
      accountNumberMasked: `XXXX-XXXX-${String(r.account_number || '').replace(/[^0-9]/g, '').slice(-4)}`,
    }));
  }

  /** Recent runs, newest first, optionally for one account and/or business date. */
  static async listRuns(p: { escrowAccountId?: string; businessDate?: string; limit?: number } = {}) {
    if (p.escrowAccountId !== undefined && !/^\d+$/.test(p.escrowAccountId)) throw new Error('INVALID_ACCOUNT: escrowAccountId must be numeric.');
    if (p.businessDate !== undefined && !DATE_RE.test(p.businessDate)) throw new Error('INVALID_DATE: businessDate must be YYYY-MM-DD.');
    const db = await PostgresConnectionManager.getClient();
    const limit = Math.min(Math.max(Number(p.limit) || 50, 1), 200);
    const rows = (await db.query(
      `SELECT r.*, (SELECT COUNT(*)::int FROM escrow_recon_items i WHERE i.run_id = r.id AND i.resolution_status IN ('OPEN', 'PROPOSED')) AS open_items
         FROM escrow_recon_runs r
        WHERE ($1::bigint IS NULL OR r.escrow_account_id = $1::bigint) AND ($2::date IS NULL OR r.business_date = $2::date)
        ORDER BY r.business_date DESC, r.id DESC LIMIT $3;`,
      [p.escrowAccountId ?? null, p.businessDate ?? null, limit])).rows;
    return rows.map((r: any) => ({ ...r, business_date: d10(r.business_date) }));
  }

  static async getRun(id: string, viewerUserId?: number) {
    const db = await PostgresConnectionManager.getClient();
    const run = (await db.query(`SELECT * FROM escrow_recon_runs WHERE id = $1;`, [id])).rows[0];
    if (!run) return null;
    const items = (await db.query(
      `SELECT i.*, pu.role AS proposed_by_role, pu.display_name AS proposed_by_name, ru.role AS resolved_by_role, ru.display_name AS resolved_by_name
         FROM escrow_recon_items i
         LEFT JOIN auth_users pu ON pu.id = i.proposed_by_user_id
         LEFT JOIN auth_users ru ON ru.id = i.resolved_by_user_id
        WHERE i.run_id = $1 ORDER BY i.id;`, [id])).rows.map((r: any) => {
      // Staff shown by display name (or role + number); never by email (Phase 65P).
      const { proposed_by_role, proposed_by_name, resolved_by_role, resolved_by_name, ...item } = r;
      return {
        ...item,
        proposed_by_label: staffLabel(r.proposed_by_user_id, proposed_by_role, viewerUserId, proposed_by_name),
        resolved_by_label: staffLabel(r.resolved_by_user_id, resolved_by_role, viewerUserId, resolved_by_name),
      };
    });
    return { run, items };
  }

  static async propose(p: { itemId: string; action: ReconAction; notes: string; actorUserId: number; actorRole: string }) {
    if (!MAKERS.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot propose resolutions.`);
    if (!['MARK_TRANSFER_SUCCESS', 'MARK_TRANSFER_FAILED', 'ACCEPT_WITH_EXPLANATION'].includes(p.action)) throw new Error('INVALID_ACTION: unknown resolution action.');
    if ((p.notes || '').trim().length < 10) throw new Error('REASON_REQUIRED: notes of at least 10 characters are required.');
    return tx(async (c) => {
      const it = (await c.query(`SELECT * FROM escrow_recon_items WHERE id = $1 FOR UPDATE;`, [p.itemId])).rows[0];
      if (!it) throw new Error(`RECON_ITEM_NOT_FOUND: ${p.itemId}`);
      if (it.resolution_status !== 'OPEN') throw new Error(`INVALID_RECON_ITEM_STATE: item is ${it.resolution_status}.`);
      await this.assertActionFits(c, it, p.action);
      return (await c.query(
        `UPDATE escrow_recon_items SET resolution_status = 'PROPOSED', proposed_action = $2, proposed_by_user_id = $3, proposed_notes = $4, proposed_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *;`, [it.id, p.action, p.actorUserId, p.notes.trim().slice(0, 1000)])).rows[0];
    });
  }

  static async reject(p: { itemId: string; notes: string; actorUserId: number; actorRole: string }) {
    if (!CHECKERS.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot review resolutions.`);
    if ((p.notes || '').trim().length < 5) throw new Error('REASON_REQUIRED: notes of at least 5 characters are required.');
    return tx(async (c) => {
      const it = (await c.query(`SELECT * FROM escrow_recon_items WHERE id = $1 FOR UPDATE;`, [p.itemId])).rows[0];
      if (!it) throw new Error(`RECON_ITEM_NOT_FOUND: ${p.itemId}`);
      if (it.resolution_status !== 'PROPOSED') throw new Error(`INVALID_RECON_ITEM_STATE: item is ${it.resolution_status}.`);
      return (await c.query(
        `UPDATE escrow_recon_items SET resolution_status = 'OPEN', proposed_action = NULL, proposed_by_user_id = NULL,
            proposed_notes = LEFT('Returned by checker ' || $2 || ': ' || $3, 1000), proposed_at = NULL WHERE id = $1 RETURNING *;`,
        [it.id, String(p.actorUserId), p.notes.trim()])).rows[0];
    });
  }

  static async approve(p: { itemId: string; notes: string; actorUserId: number; actorRole: string }) {
    if (!CHECKERS.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot approve resolutions. Checker role required.`);
    if ((p.notes || '').trim().length < 5) throw new Error('REASON_REQUIRED: notes of at least 5 characters are required.');
    return tx(async (c) => {
      const it = (await c.query(`SELECT * FROM escrow_recon_items WHERE id = $1 FOR UPDATE;`, [p.itemId])).rows[0];
      if (!it) throw new Error(`RECON_ITEM_NOT_FOUND: ${p.itemId}`);
      if (it.resolution_status !== 'PROPOSED') throw new Error(`INVALID_RECON_ITEM_STATE: item is ${it.resolution_status}.`);
      if (String(it.proposed_by_user_id) === String(p.actorUserId)) throw new Error('MAKER_CHECKER_VIOLATION: the proposer cannot approve their own resolution.');
      await this.assertActionFits(c, it, it.proposed_action);
      if (it.proposed_action === 'MARK_TRANSFER_SUCCESS' || it.proposed_action === 'MARK_TRANSFER_FAILED') {
        const ok = it.proposed_action === 'MARK_TRANSFER_SUCCESS';
        await c.query(
          `UPDATE escrow_transfer_requests SET status = $2, failure_reason = $3, status_resolved_by_recon_item_id = $4, updated_at = CURRENT_TIMESTAMP
            WHERE id = $1 AND status = 'UNKNOWN';`,
          [it.app_ref_id, ok ? 'SUCCESS' : 'FAILED', ok ? null : 'NOT_ON_BANK_STATEMENT — resolved by reconciliation', it.id]);
      }
      return (await c.query(
        `UPDATE escrow_recon_items SET resolution_status = 'RESOLVED', resolved_by_user_id = $2, resolved_notes = $3, resolved_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`,
        [it.id, p.actorUserId, p.notes.trim().slice(0, 1000)])).rows[0];
    });
  }

  private static async assertActionFits(c: DatabaseClient, it: any, action: ReconAction) {
    if (action === 'ACCEPT_WITH_EXPLANATION') {
      if (it.kind === 'UNKNOWN_STATUS_IN_BANK') throw new Error('ACTION_NOT_ALLOWED_FOR_ITEM: a transfer with unknown status must be marked SUCCESS from the bank evidence.');
      return;
    }
    if (it.app_ref_type !== 'TRANSFER') throw new Error('ACTION_NOT_ALLOWED_FOR_ITEM: only escrow transfers can be marked SUCCESS or FAILED.');
    const t = (await c.query(`SELECT status, utr_number, source_escrow_account_id FROM escrow_transfer_requests WHERE id = $1 FOR UPDATE;`, [it.app_ref_id])).rows[0];
    if (!t || t.status !== 'UNKNOWN') throw new Error(`TRANSFER_NOT_UNKNOWN: transfer is ${t ? t.status : 'missing'}; only UNKNOWN transfers are settled by reconciliation.`);
    if (action === 'MARK_TRANSFER_SUCCESS') {
      if (it.kind !== 'UNKNOWN_STATUS_IN_BANK' || !it.statement_line_id) throw new Error('ACTION_NOT_ALLOWED_FOR_ITEM: SUCCESS requires a matching debit on the bank statement.');
    } else {
      if (it.kind !== 'MISSING_IN_BANK') throw new Error('ACTION_NOT_ALLOWED_FOR_ITEM: FAILED requires the transfer to be absent from the bank statement.');
      const seen = t.utr_number ? (await c.query(`SELECT 1 FROM escrow_statement_lines WHERE escrow_account_id = $1 AND ref_number = $2 AND debit_paise > 0 LIMIT 1;`, [t.source_escrow_account_id, t.utr_number])).rows[0] : null;
      if (seen) throw new Error('ACTION_NOT_ALLOWED_FOR_ITEM: the bank statement shows this transfer; it cannot be marked FAILED.');
    }
  }
}

export function reconOpenItemsCount(db: DatabaseClient) {
  return db.query(`SELECT COUNT(*)::int AS n FROM escrow_recon_items WHERE resolution_status IN ('OPEN', 'PROPOSED');`).then((r: any) => r.rows[0].n as number);
}

export { d10 };
