// =============================================================================
// Phase 92: customer account blocks.
// - One guard (`assertNewBusinessAllowed`) used by every service that starts something new for a customer:
//   loan requests, listings, commitments, agreement acceptance, pay-ins, disbursements, bank and contact changes.
// - It is deliberately NOT used by EMI collection, allocation, lender payouts, refunds, statements, cooling-off
//   exits, complaints or data requests: a block must never stop those.
// - Placing or tightening a block is immediate (one person, with a reason). Lifting or loosening one needs an
//   approved request from a different person (see src/lib/staff/access-requests.ts).
// - The customer always sees the same neutral wording. The reason is never sent to them, and restricted reasons
//   (suspicious activity, authority orders) are kept out of the general audit details.
// Before migration 078 there are no blocks, so the guard lets everything through.
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { inTx, revokeSessionsInTx, finishRevocation, type StaffActor } from '@/lib/staff/tx';
import { notify } from '@/lib/notifications/lifecycle';
import { PostgresConnectionManager } from '@/db/client';
import {
  BLOCK_CATEGORIES, BLOCK_LEVELS, BLOCK_ROLES, CUSTOMER_PAUSED_MESSAGE, isRestrictedCategory,
  type BlockCategory, type BlockLevel,
} from './account-block-policy';

type Db = Pick<DatabaseClient, 'query'>;

export async function blocksSchemaReady(db?: Db): Promise<boolean> {
  const client = db || (await PostgresConnectionManager.getClient());
  return Boolean((await client.query<any>(`SELECT to_regclass('public.customer_account_blocks') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

export interface ActiveBlock { id: string; participantId: string; level: BlockLevel; category: BlockCategory; blockedAt: string }

export async function activeBlock(db: Db, participantId: string | number | bigint | null | undefined): Promise<ActiveBlock | null> {
  if (participantId === null || participantId === undefined || !/^\d+$/.test(String(participantId))) return null;
  if (!(await blocksSchemaReady(db))) return null;
  const r = (await db.query<any>(
    `SELECT id, participant_id, level, category, blocked_at FROM customer_account_blocks WHERE participant_id = $1 AND status = 'ACTIVE';`,
    [String(participantId)]
  )).rows[0];
  return r ? { id: String(r.id), participantId: String(r.participant_id), level: r.level, category: r.category, blockedAt: new Date(r.blocked_at).toISOString() } : null;
}

/** Who reads the refusal: the blocked customer, staff, or another customer who must not learn about the block. */
export type GuardAudience = 'CUSTOMER' | 'STAFF' | 'OTHER_CUSTOMER';

const REFUSAL: Record<GuardAudience, string> = {
  CUSTOMER: `ACCOUNT_ACTION_PAUSED: ${CUSTOMER_PAUSED_MESSAGE}`,
  STAFF: "CUSTOMER_ACCOUNT_BLOCKED: A customer in this loan has a block on their account, so this can't go ahead. See Account blocks.",
  OTHER_CUSTOMER: "NOT_AVAILABLE_NOW: This loan isn't available right now. Nothing has been taken from you.",
};

/**
 * The one guard for anything that starts new business. Throws when any of the given customers is blocked, at
 * either level. Database errors are not swallowed: if we cannot tell, the action does not go ahead.
 */
export async function assertNewBusinessAllowed(
  db: Db,
  who: { participantId?: string | number | bigint | null; participantIds?: Array<string | number | bigint | null>; authUserId?: string | number | bigint | null },
  audience: GuardAudience = 'CUSTOMER'
): Promise<void> {
  if (!(await blocksSchemaReady(db))) return;
  const ids = [who.participantId, ...(who.participantIds || [])].filter((v) => v !== null && v !== undefined && /^\d+$/.test(String(v))).map(String);
  const userId = who.authUserId !== null && who.authUserId !== undefined && /^\d+$/.test(String(who.authUserId)) ? String(who.authUserId) : null;
  if (!ids.length && !userId) return;
  const blocked = (await db.query<any>(
    `SELECT 1 FROM customer_account_blocks b
      WHERE b.status = 'ACTIVE'
        AND (b.participant_id = ANY($1::bigint[])
             OR ($2::bigint IS NOT NULL AND b.participant_id = (SELECT participant_id FROM auth_users WHERE id = $2::bigint)))
      LIMIT 1;`,
    [ids, userId]
  )).rows.length > 0;
  if (blocked) throw new Error(REFUSAL[audience]);
}

/** Refuses new commitments to, or publication of, a listing whose borrower is blocked. */
export async function assertListingBorrowerAllowed(db: Db, listingId: string | number | bigint, audience: GuardAudience): Promise<void> {
  if (!(await blocksSchemaReady(db))) return;
  const r = (await db.query<any>(
    `SELECT COALESCE(m.borrower_id, l.borrower_id, u.participant_id) AS borrower_id
       FROM marketplace_listings m LEFT JOIN loans l ON l.id = m.loan_id LEFT JOIN auth_users u ON u.id = m.auth_user_id WHERE m.id = $1;`,
    [String(listingId)]
  )).rows[0];
  if (r?.borrower_id) await assertNewBusinessAllowed(db, { participantId: r.borrower_id }, audience);
}

/** Refuses the next step of a new loan when its borrower or any of its lenders is blocked. */
export async function assertAgreementPartiesAllowed(db: Db, agreementId: string | number | bigint, audience: GuardAudience): Promise<void> {
  if (!(await blocksSchemaReady(db))) return;
  const ids = (await db.query<any>(
    `SELECT borrower_id AS id FROM p2p_loan_agreements WHERE id = $1
      UNION SELECT p.lender_id FROM p2p_loan_agreement_lender_participations p
              JOIN p2p_loan_agreement_versions v ON v.id = p.agreement_version_id AND v.status = 'ACTIVE' WHERE v.agreement_id = $1;`,
    [String(agreementId)]
  )).rows.map((r) => r.id);
  await assertNewBusinessAllowed(db, { participantIds: ids }, audience);
}

/** The same rule for a change of mobile, email, address or bank account, by its own name so callers are easy to find. */
export async function assertContactChangeAllowed(db: Db, who: { participantId?: string | number | bigint | null; authUserId?: string | number | bigint | null }): Promise<void> {
  await assertNewBusinessAllowed(db, who, 'CUSTOMER');
}

/** True when this login must not get a session. Staff logins have no participant and are never affected. */
export async function signInPaused(db: Db, authUserId: number): Promise<boolean> {
  const u = (await db.query<any>(`SELECT participant_id, role FROM auth_users WHERE id = $1;`, [authUserId])).rows[0];
  if (!u?.participant_id || !['BORROWER', 'LENDER'].includes(String(u.role))) return false;
  return (await activeBlock(db, u.participant_id))?.level === 'NO_SIGN_IN';
}

function customerNotice(level: BlockLevel, participantId: string, blockId: string, category: BlockCategory) {
  if (category === 'DECEASED') return Promise.resolve([]);
  return notify(level === 'NO_SIGN_IN' ? 'ACCOUNT_SIGN_IN_PAUSED' : 'ACCOUNT_ACTIONS_PAUSED', [participantId], { entityKey: `account-block:${blockId}` });
}

const sameOrStricter = (from: BlockLevel, to: BlockLevel) => to === 'NO_SIGN_IN' || from === to;

/** Places a block now, or tightens the one in force. Loosening goes through a request. */
export async function blockCustomer(p: { actor: StaffActor; participantId: string; level: string; category: string; reason: string }) {
  const { actor } = p;
  if (!BLOCK_ROLES.includes(actor.auth.role)) throw new Error('Unauthorized: Your role cannot block a customer account.');
  const level = String(p.level || '').toUpperCase() as BlockLevel;
  const asked = String(p.category || '').toUpperCase() as BlockCategory;
  const reason = String(p.reason || '').trim();
  if (!/^\d{1,18}$/.test(String(p.participantId))) throw new Error('VALIDATION_ERROR: Choose a customer.');
  if (!BLOCK_LEVELS[level]) throw new Error('VALIDATION_ERROR: Choose what the block should stop.');
  if (!BLOCK_CATEGORIES[asked]) throw new Error('VALIDATION_ERROR: Choose a reason from the list.');
  if (reason.length < 10 || reason.length > 1000) throw new Error('VALIDATION_ERROR: Write why, in your own words (10 to 1,000 characters).');
  if (!(await blocksSchemaReady())) throw new Error('ACCESS_SCHEMA_MISSING: This needs a database update (migration 078).');

  const out = await inTx(async (tx) => {
    const person = (await tx.query<any>(`SELECT id FROM participants WHERE id = $1 FOR UPDATE;`, [p.participantId])).rows[0];
    if (!person) throw new Error('CUSTOMER_NOT_FOUND: No customer has that number.');
    const old = (await tx.query<any>(`SELECT * FROM customer_account_blocks WHERE participant_id = $1 AND status = 'ACTIVE' FOR UPDATE;`, [p.participantId])).rows[0];
    let category = asked;
    if (old) {
      if (!sameOrStricter(old.level, level)) throw new Error('BLOCK_CANNOT_BE_LOOSENED: To loosen a block, ask for it to be lifted. A different person approves it.');
      // A restricted reason stays restricted: nobody can swap it for an ordinary one to get an easier approval.
      if (isRestrictedCategory(old.category)) category = old.category;
      if (old.level === level && old.category === category) throw new Error('ALREADY_BLOCKED: This account already has that block.');
      await tx.query(`UPDATE customer_account_blocks SET status = 'REPLACED', ended_at = NOW(), ended_by_user_id = $2 WHERE id = $1;`, [old.id, actor.userId]);
      await tx.query(
        `UPDATE staff_change_requests SET status = 'CANCELLED', updated_at = NOW()
          WHERE kind = 'CUSTOMER_UNBLOCK' AND target_participant_id = $1 AND status = 'PENDING';`,
        [p.participantId]
      );
    }
    const row = (await tx.query<any>(
      `INSERT INTO customer_account_blocks (participant_id, level, category, reason, blocked_by_user_id, blocked_by_role)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, level, category;`,
      [p.participantId, level, category, reason, actor.userId, actor.auth.role]
    )).rows[0];
    // A change that was waiting may be the very thing the block is for, and the customer may not be able to sign in to
    // stop it. It is cancelled, not paused: after the block they ask again, with a full new waiting period.
    const bank = (await tx.query<any>(
      `UPDATE bank_account_changes SET status = 'CANCELLED', cancelled_at = NOW(), new_account_encrypted = NULL WHERE participant_id = $1 AND status = 'WAITING' RETURNING id;`, [p.participantId])).rows.length;
    const contact = (await tx.query<any>(
      `UPDATE contact_change_requests SET status = 'CANCELLED', new_value = NULL, code_hash = NULL, finished_at = NOW() WHERE participant_id = $1 AND status = 'PENDING' RETURNING id;`, [p.participantId])).rows.length;
    const cancelled = { bankChangesCancelled: bank, contactChangesCancelled: contact };
    const sessions = level === 'NO_SIGN_IN' ? await signOutCustomer(tx, p.participantId) : [];
    const restricted = isRestrictedCategory(category);
    await recordAdminAuditEvent({
      auth: actor.auth, client: tx, actionType: old ? 'CUSTOMER_BLOCK_CHANGED' : 'CUSTOMER_ACCOUNT_BLOCKED', targetEntityType: 'PARTICIPANT',
      targetEntityId: String(p.participantId), ipAddress: actor.ipAddress, userAgent: actor.userAgent,
      details: restricted ? { blockId: String(row.id), level, restricted: true, ...cancelled } : { blockId: String(row.id), level, category, reason, ...cancelled },
    });
    return { id: String(row.id), level, category, sessions };
  });

  // A sign-in that was half-way through when the block was saved is caught here and by the check in login().
  if (level === 'NO_SIGN_IN') {
    const db = await PostgresConnectionManager.getClient();
    await finishRevocation([...out.sessions, ...(await signOutCustomer(db, p.participantId))]);
  }
  await customerNotice(level, String(p.participantId), out.id, out.category);
  return { id: out.id, level, sessionsEnded: out.sessions.length };
}

async function signOutCustomer(db: Db, participantId: string): Promise<string[]> {
  const ids = (await db.query<any>(`SELECT id FROM auth_users WHERE participant_id = $1 AND role IN ('BORROWER', 'LENDER');`, [participantId])).rows;
  const out: string[] = [];
  for (const u of ids) out.push(...(await revokeSessionsInTx(db, Number(u.id), 'ACCOUNT_ACCESS_PAUSED')));
  return out;
}

/**
 * Applies an approved request to lift a block. Only access-requests.ts calls this, inside the transaction that
 * records the approval. `keepLevel` swaps "no sign-in" for "no new business" instead of clearing the block.
 */
export async function liftBlockInTx(tx: Db, p: { blockId: string; participantId: string; requestId: string; approverId: number; approverRole: string; requesterId: string; keepLevel: boolean; reason: string }) {
  const row = (await tx.query<any>(`SELECT * FROM customer_account_blocks WHERE id = $1 AND participant_id = $2 FOR UPDATE;`, [p.blockId, p.participantId])).rows[0];
  if (!row || row.status !== 'ACTIVE') throw new Error('REQUEST_OUT_OF_DATE: The block has changed since this was asked for. Reject it and ask again.');
  await tx.query(
    `UPDATE customer_account_blocks SET status = 'LIFTED', ended_at = NOW(), ended_by_user_id = $2, end_change_request_id = $3 WHERE id = $1;`,
    [row.id, p.approverId, p.requestId]
  );
  let newBlockId: string | null = null;
  if (p.keepLevel && row.level === 'NO_SIGN_IN') {
    newBlockId = String((await tx.query<any>(
      `INSERT INTO customer_account_blocks (participant_id, level, category, reason, blocked_by_user_id, blocked_by_role)
       VALUES ($1, 'NO_NEW_BUSINESS', $2, $3, $4, $5) RETURNING id;`,
      [p.participantId, row.category, p.reason, p.approverId, p.approverRole]
    )).rows[0].id);
  }
  return { oldLevel: row.level as BlockLevel, category: row.category as BlockCategory, newBlockId };
}

/** After an approved lift has been saved. */
export async function afterLift(participantId: string, r: { oldBlockId: string; category: BlockCategory; newBlockId: string | null }) {
  if (r.category === 'DECEASED') return;
  if (r.newBlockId) await notify('ACCOUNT_ACTIONS_PAUSED', [participantId], { entityKey: `account-block:${r.newBlockId}` });
  else await notify('ACCOUNT_RESTORED', [participantId], { entityKey: `account-block-lifted:${r.oldBlockId}` });
}
