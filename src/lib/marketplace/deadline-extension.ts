// =============================================================================
// Phase 75: extend a listing's funding deadline (maker-checker).
//
// A published listing (ACTIVE, PAUSED or FUNDING_IN_PROGRESS) that is not fully funded and has not
// passed its deadline may have its funding deadline extended once, by 1 to 14 days (draft policy
// LISTING_DEADLINE_EXTENSION_MAX_DAYS, pending Board approval).
//   Maker (ADMIN, OPERATIONS, OPERATIONS_MAKER) proposes the extra days with a note (10+ characters).
//   A different checker (ADMIN, OPERATIONS_CHECKER) approves or rejects with a note.
// On approval the deadline must still be the one the maker saw (else the checker must start again),
// the listing must still be open and not fully funded, and its deadline must not have passed. The new
// deadline is written in the same transaction as the decision, with a listing_state_history row as
// the audit trail. The borrower and every lender with an open commitment are told after commit.
// Model A is unchanged: nothing is allocated to anyone; lenders still choose each loan themselves.
// =============================================================================
import { PostgresConnectionManager } from '@/db/client';
import { notify } from '@/lib/notifications/lifecycle';
import { LISTING_DEADLINE_EXTENSION_MAX_DAYS, SERVICING_POLICY_VERSION } from '@/lib/pricing/servicing-policy';
import { indiaDate } from '@/lib/time/india-date';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }>; withTransaction?: <T>(fn: (c: any) => Promise<T>) => Promise<T> };

export const EXTENDABLE_LISTING_STATUSES = ['ACTIVE', 'PAUSED', 'FUNDING_IN_PROGRESS'];
const OPEN_COMMITMENT_STATUSES = ['DRAFT', 'PENDING_CONFIRMATION', 'COMMITTED'];
const MIN_NOTE = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function requireNote(notes: unknown): string {
  const n = String(notes ?? '').trim();
  if (n.length < MIN_NOTE) throw new Error('VALIDATION_ERROR: Write the reason for your decision in your own words (at least 10 characters).');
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

/** Why a listing cannot be extended right now, or null when it can. */
export function extensionBlocker(l: any, now: Date): string | null {
  if (!l) return 'LISTING_NOT_FOUND: listing not found.';
  if (!EXTENDABLE_LISTING_STATUSES.includes(String(l.status))) return `EXTENSION_NOT_ALLOWED: only a listing open to lenders can be extended (this one is ${l.status}).`;
  if (!l.expires_at) return 'EXTENSION_NOT_ALLOWED: this listing has no funding deadline.';
  if (new Date(l.expires_at).getTime() <= now.getTime()) return 'EXTENSION_NOT_ALLOWED: the funding deadline has already passed.';
  const target = BigInt(l.target_principal_paise || 0);
  if (target > 0n && BigInt(l.funded_principal_paise || 0) >= target) return 'EXTENSION_NOT_ALLOWED: the listing is already fully funded.';
  return null;
}

function parseDays(v: unknown): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > LISTING_DEADLINE_EXTENSION_MAX_DAYS) {
    throw new Error(`VALIDATION_ERROR: extra days must be a whole number from 1 to ${LISTING_DEADLINE_EXTENSION_MAX_DAYS}.`);
  }
  return n;
}

const rowJson = (r: any) => ({
  id: String(r.id), listingId: String(r.listing_id), status: r.status, extraDays: Number(r.extra_days),
  previousDeadline: new Date(r.previous_expires_at).toISOString(), newDeadline: new Date(r.new_expires_at).toISOString(),
  previousDeadlineDate: indiaDate(r.previous_expires_at), newDeadlineDate: indiaDate(r.new_expires_at),
  makerUserId: String(r.maker_user_id), makerNotes: r.maker_notes, proposedAt: r.proposed_at,
  checkerUserId: r.checker_user_id ? String(r.checker_user_id) : null, checkerNotes: r.checker_notes || null, decidedAt: r.decided_at || null,
  policyVersion: r.policy_version,
});

/** Open listings that can still be extended, and extensions proposed or decided. */
export async function listDeadlineExtensions(opts: { now?: Date; db?: any } = {}) {
  const c = await getDb(opts.db);
  const now = opts.now || new Date();
  const open = (await c.query(
    `SELECT l.id, l.anonymized_borrower_code, l.status, l.expires_at, l.target_principal_paise, l.funded_principal_paise,
            EXISTS (SELECT 1 FROM p2p_listing_deadline_extensions e WHERE e.listing_id = l.id AND e.status IN ('PENDING_CHECKER', 'APPROVED')) AS has_extension
       FROM marketplace_listings l
      WHERE l.status = ANY($1::text[]) AND l.expires_at IS NOT NULL AND l.expires_at > $2
      ORDER BY l.expires_at ASC, l.id ASC LIMIT 200;`, [EXTENDABLE_LISTING_STATUSES, now.toISOString()])).rows;
  const listings = open.filter((l) => !extensionBlocker(l, now)).map((l) => ({
    id: String(l.id), borrowerCode: l.anonymized_borrower_code, status: l.status,
    deadline: new Date(l.expires_at).toISOString(), deadlineDate: indiaDate(l.expires_at),
    targetPrincipalPaise: String(l.target_principal_paise), fundedPrincipalPaise: String(l.funded_principal_paise || 0),
    canPropose: !l.has_extension,
  }));
  const extensions = (await c.query(`SELECT * FROM p2p_listing_deadline_extensions ORDER BY id DESC LIMIT 100;`)).rows.map(rowJson);
  return { maxExtraDays: LISTING_DEADLINE_EXTENSION_MAX_DAYS, policyVersion: SERVICING_POLICY_VERSION, listings, extensions };
}

/** Maker: propose extending a listing's funding deadline. */
export async function proposeDeadlineExtension(p: { listingId: string; extraDays: unknown; makerUserId: number; notes: string; now?: Date }, dbClient?: any) {
  const notes = requireNote(p.notes);
  const days = parseDays(p.extraDays);
  if (!/^\d+$/.test(String(p.listingId))) throw new Error('LISTING_NOT_FOUND: listing not found.');
  const now = p.now || new Date();
  const c = await getDb(dbClient);
  return inTx(c, async (tx) => {
    const l = (await tx.query(`SELECT id, status, expires_at, target_principal_paise, funded_principal_paise FROM marketplace_listings WHERE id = $1 FOR UPDATE;`, [String(p.listingId)])).rows[0];
    const blocker = extensionBlocker(l, now);
    if (blocker) throw new Error(blocker);
    const existing = (await tx.query(`SELECT status FROM p2p_listing_deadline_extensions WHERE listing_id = $1 AND status IN ('PENDING_CHECKER', 'APPROVED');`, [l.id])).rows[0];
    if (existing) {
      throw new Error(existing.status === 'APPROVED'
        ? 'EXTENSION_ALREADY_USED: this listing has already been extended once.'
        : 'EXTENSION_ALREADY_PROPOSED: an extension for this listing is already waiting for a checker.');
    }
    const prev = new Date(l.expires_at);
    const next = new Date(prev.getTime() + days * DAY_MS);
    const row = (await tx.query(
      `INSERT INTO p2p_listing_deadline_extensions (listing_id, status, previous_expires_at, extra_days, new_expires_at, policy_version, maker_user_id, maker_notes)
       VALUES ($1, 'PENDING_CHECKER', $2, $3, $4, $5, $6, $7) RETURNING *;`,
      [l.id, prev.toISOString(), days, next.toISOString(), SERVICING_POLICY_VERSION, p.makerUserId, notes])).rows[0];
    return rowJson(row);
  });
}

/** Checker (never the maker): approve or reject. Approval moves the listing's deadline. */
export async function decideDeadlineExtension(
  p: { id: string; checkerUserId: number; checkerRole?: string; decision: 'APPROVE' | 'REJECT'; notes: string; now?: Date },
  dbClient?: any
) {
  const notes = requireNote(p.notes);
  if (p.decision !== 'APPROVE' && p.decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be APPROVE or REJECT.');
  if (!/^\d+$/.test(String(p.id))) throw new Error('EXTENSION_NOT_FOUND: extension not found.');
  const now = p.now || new Date();
  const c = await getDb(dbClient);
  const result = await inTx(c, async (tx) => {
    const e = (await tx.query(`SELECT * FROM p2p_listing_deadline_extensions WHERE id = $1 FOR UPDATE;`, [String(p.id)])).rows[0];
    if (!e) throw new Error('EXTENSION_NOT_FOUND: extension not found.');
    if (e.status !== 'PENDING_CHECKER') throw new Error('EXTENSION_INVALID_STATE: this extension has already been decided.');
    if (String(e.maker_user_id) === String(p.checkerUserId)) throw new Error('MAKER_CHECKER_VIOLATION: the person who proposed the extension cannot also approve it.');
    if (p.decision === 'REJECT') {
      const r = (await tx.query(
        `UPDATE p2p_listing_deadline_extensions SET status = 'REJECTED', checker_user_id = $2, checker_notes = $3, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *;`, [e.id, p.checkerUserId, notes])).rows[0];
      return { row: r, approved: false };
    }
    const l = (await tx.query(
      `SELECT id, loan_request_id, status, expires_at, target_principal_paise, funded_principal_paise FROM marketplace_listings WHERE id = $1 FOR UPDATE;`, [e.listing_id])).rows[0];
    const blocker = extensionBlocker(l, now);
    if (blocker) throw new Error(blocker);
    if (new Date(l.expires_at).getTime() !== new Date(e.previous_expires_at).getTime()) {
      throw new Error('EXTENSION_PLAN_CHANGED: the listing\'s deadline changed after this extension was proposed. Reject this one and propose again.');
    }
    await tx.query(`UPDATE marketplace_listings SET expires_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [l.id, new Date(e.new_expires_at).toISOString()]);
    const actorType = p.checkerRole === 'ADMIN' ? 'ADMIN' : 'OPERATIONS';
    await tx.query(
      `INSERT INTO listing_state_history (listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason)
       VALUES ($1, $2, $3, $3, $4, $5, $6);`,
      [l.id, l.loan_request_id, l.status, actorType, String(p.checkerUserId),
       `Funding deadline extended by ${e.extra_days} day(s) to ${indiaDate(e.new_expires_at)} (extension ${e.id}; maker ${e.maker_user_id}, checker ${p.checkerUserId}). Checker note: ${notes}`.slice(0, 1000)]);
    const r = (await tx.query(
      `UPDATE p2p_listing_deadline_extensions SET status = 'APPROVED', checker_user_id = $2, checker_notes = $3, decided_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *;`, [e.id, p.checkerUserId, notes])).rows[0];
    return { row: r, approved: true };
  });
  if (result.approved) await notifyExtension(c, result.row);
  return rowJson(result.row);
}

/** After commit: tell the borrower and every lender with an open commitment. notify() never throws. */
async function notifyExtension(c: Db, e: any) {
  try {
    const l = (await c.query(`SELECT id, borrower_id, auth_user_id, target_principal_paise FROM marketplace_listings WHERE id = $1;`, [e.listing_id])).rows[0];
    if (!l) return;
    let borrower: string | null = l.borrower_id ? String(l.borrower_id) : null;
    if (!borrower && l.auth_user_id) {
      const a = (await c.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [l.auth_user_id])).rows[0];
      borrower = a?.participant_id ? String(a.participant_id) : null;
    }
    const data = { entityKey: `listing-extension:${e.id}`, reference: `listing #${l.id}`, amountPaise: l.target_principal_paise, dueDate: indiaDate(e.new_expires_at) };
    if (borrower) await notify('LISTING_DEADLINE_EXTENDED', [borrower], data);
    const lenders = (await c.query(
      `SELECT DISTINCT lender_id FROM lender_commitments WHERE marketplace_listing_id = $1 AND status = ANY($2::text[]);`, [l.id, OPEN_COMMITMENT_STATUSES])).rows;
    if (lenders.length) await notify('LENDER_LISTING_EXTENDED', lenders.map((r: any) => String(r.lender_id)), data);
  } catch {
    // Notifications never undo or block the decision.
  }
}
