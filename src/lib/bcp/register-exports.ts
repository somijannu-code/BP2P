// =============================================================================
// Phase 87: business-continuity register exports, under dual control.
//   1. A maker (ADMIN or COMPLIANCE) asks for a register, with a purpose, who will hold it and a note.
//   2. A different person (ADMIN, COMPLIANCE or OPERATIONS_CHECKER) approves or rejects, with a note.
//      On approval the register is built, reconciled and encrypted with a one-time key. The key is
//      returned to the checker once and never stored (only its fingerprint); the encrypted file is kept
//      for 7 days.
//   3. Only the maker can download the file. So one person holds the file and another the key.
// Every step writes an audit event in the same transaction (counts, hashes and fingerprints only).
// A handover to a third party (successor servicer) is refused: it needs the Board-approved BCP naming
// the servicer, a signed servicing agreement and the participants' consent (paras 33, 48, 56, 58),
// none of which is on file. Nothing here moves money or changes a loan.
// =============================================================================

import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { indiaDate } from '@/lib/time/india-date';
import { buildServicingRegister, encryptRegister, summarizeRegister, type RegisterPurpose } from './servicing-register';

export const BCP_MAKER_ROLES = ['ADMIN', 'COMPLIANCE'] as const;
export const BCP_CHECKER_ROLES = ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER'] as const;
export const BCP_VIEW_ROLES = ['ADMIN', 'COMPLIANCE', 'OPERATIONS_CHECKER', 'AUDITOR'] as const;
export const BCP_PURPOSES: readonly RegisterPurpose[] = ['BCP_DRILL', 'REGULATOR_INSPECTION', 'SUCCESSOR_SERVICER_HANDOVER'];
export const BCP_EXPORT_TTL_DAYS = 7;
export const BCP_MIN_NOTE = 10;
/** A continuity drill is expected at least monthly; after this many days without one, staff screens flag it. */
export const BCP_DRILL_MAX_AGE_DAYS = 35;

export const HANDOVER_BLOCK_REASON =
  'A handover to a successor servicer needs the Board-approved Business Continuity Plan naming the servicer, a signed servicing agreement and the participants\u2019 consent to share their details (RBI P2P Directions 2025, paras 33, 48, 56 and 58). These are not on file yet.';

async function inTx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

export interface Actor {
  auth: AuthContext;
  userId: number;
  ipAddress?: string;
  userAgent?: string;
}

const PUBLIC_COLUMNS = `id, export_uuid, purpose, recipient, status, maker_user_id, maker_role, maker_notes, requested_at,
  checker_user_id, checker_role, checker_notes, decided_at, as_of_date, schema_version, live_loans_count, closed_loans_count,
  participants_count, installments_count, outstanding_principal_paise, outstanding_total_paise, money_in_transit_paise,
  reconciled, reconciliation_issues, plaintext_sha256, ciphertext_sha256, key_fingerprint, ciphertext_bytes, expires_at,
  first_downloaded_at, download_count, (ciphertext IS NOT NULL) AS file_available`;

/** Shown in groups of eight so it can be read out or typed without mistakes. */
export const groupKey = (hex: string) => (hex.match(/.{1,8}/g) || []).join(' ');

export class BcpRegisterService {
  /** False until migration 070 is applied (the page then says so instead of failing). */
  static async schemaReady(db?: DatabaseClient): Promise<boolean> {
    const client = db || (await PostgresConnectionManager.getClient());
    const r = await client.query(`SELECT to_regclass('public.bcp_register_exports') IS NOT NULL AS ok;`);
    return Boolean(r.rows[0]?.ok);
  }

  /** Clears the encrypted file of exports past their expiry. */
  static async expireOld(db: DatabaseClient): Promise<number> {
    const r = await db.query(
      `UPDATE bcp_register_exports SET status = 'EXPIRED', ciphertext = NULL, updated_at = NOW()
        WHERE status IN ('READY', 'DOWNLOADED') AND expires_at IS NOT NULL AND expires_at <= NOW()
        RETURNING id;`
    );
    return r.rows.length;
  }

  /** Counts and totals of what a register would contain right now (no personal data). */
  static async preview(db?: DatabaseClient) {
    const client = db || (await PostgresConnectionManager.getClient());
    return summarizeRegister(await buildServicingRegister(client, { purpose: 'BCP_DRILL' }));
  }

  static async list(db?: DatabaseClient) {
    const client = db || (await PostgresConnectionManager.getClient());
    await this.expireOld(client);
    return (await client.query(`SELECT ${PUBLIC_COLUMNS} FROM bcp_register_exports ORDER BY id DESC LIMIT 50;`)).rows;
  }

  static async request(params: { actor: Actor; purpose: string; recipient: string; notes: string }) {
    if (!(await this.schemaReady())) throw new Error('BCP_SCHEMA_MISSING: Apply database migration 070 first (scripts/ops/neon-migrate-with-backup.ts --apply --expect=070).');
    const purpose = String(params.purpose || '').toUpperCase() as RegisterPurpose;
    if (!BCP_PURPOSES.includes(purpose)) throw new Error('VALIDATION_ERROR: Choose what the register is for.');
    if (purpose === 'SUCCESSOR_SERVICER_HANDOVER') throw new Error(`BCP_HANDOVER_NOT_AUTHORISED: ${HANDOVER_BLOCK_REASON}`);
    const recipient = String(params.recipient || '').trim();
    if (recipient.length < 2 || recipient.length > 200) throw new Error('VALIDATION_ERROR: Say who will hold the register (2 to 200 characters).');
    const notes = String(params.notes || '').trim();
    if (notes.length < BCP_MIN_NOTE) throw new Error(`VALIDATION_ERROR: Write why the register is needed (at least ${BCP_MIN_NOTE} characters).`);
    if (!(BCP_MAKER_ROLES as readonly string[]).includes(params.actor.auth.role)) throw new Error(`Unauthorized: Role '${params.actor.auth.role}' cannot request a register.`);
    return inTx(async (tx) => {
      const pending = await tx.query(`SELECT id FROM bcp_register_exports WHERE maker_user_id = $1 AND status = 'PENDING_APPROVAL' LIMIT 1;`, [params.actor.userId]);
      if (pending.rows.length) throw new Error('BCP_REQUEST_ALREADY_PENDING: You already have a register request waiting for approval.');
      const row = (await tx.query(
        `INSERT INTO bcp_register_exports (purpose, recipient, maker_user_id, maker_role, maker_notes)
         VALUES ($1, $2, $3, $4, $5) RETURNING ${PUBLIC_COLUMNS};`,
        [purpose, recipient, params.actor.userId, params.actor.auth.role, notes]
      )).rows[0];
      await recordAdminAuditEvent({
        auth: params.actor.auth, client: tx, actionType: 'BCP_REGISTER_REQUESTED', targetEntityType: 'BCP_REGISTER_EXPORT',
        targetEntityId: String(row.id), ipAddress: params.actor.ipAddress, userAgent: params.actor.userAgent,
        details: { purpose, recipient },
      });
      return row;
    });
  }

  /**
   * Approve (builds and encrypts the register; returns the key once) or reject. The checker must be a
   * different person from the maker.
   */
  static async decide(params: { actor: Actor; exportId: string; decision: string; notes: string }) {
    if (!(await this.schemaReady())) throw new Error('BCP_SCHEMA_MISSING: Apply database migration 070 first (scripts/ops/neon-migrate-with-backup.ts --apply --expect=070).');
    if (!/^\d+$/.test(String(params.exportId))) throw new Error('VALIDATION_ERROR: exportId is required.');
    const decision = String(params.decision || '').toUpperCase();
    if (decision !== 'APPROVE' && decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be APPROVE or REJECT.');
    const notes = String(params.notes || '').trim();
    if (notes.length < BCP_MIN_NOTE) throw new Error(`VALIDATION_ERROR: Write a note for the decision (at least ${BCP_MIN_NOTE} characters).`);
    if (!(BCP_CHECKER_ROLES as readonly string[]).includes(params.actor.auth.role)) throw new Error(`Unauthorized: Role '${params.actor.auth.role}' cannot approve a register.`);
    return inTx(async (tx) => {
      // One snapshot for the whole register: a repayment posted while it is being built cannot leave it half-updated.
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;');
      const row = (await tx.query(`SELECT id, export_uuid, purpose, status, maker_user_id FROM bcp_register_exports WHERE id = $1 FOR UPDATE;`, [params.exportId])).rows[0];
      if (!row) throw new Error('BCP_EXPORT_NOT_FOUND: No such register request.');
      if (row.status !== 'PENDING_APPROVAL') throw new Error('BCP_EXPORT_NOT_PENDING: This request has already been decided.');
      if (String(row.maker_user_id) === String(params.actor.userId)) throw new Error('BCP_SELF_APPROVAL_BLOCKED: A different person must approve the register.');
      if (row.purpose === 'SUCCESSOR_SERVICER_HANDOVER') throw new Error(`BCP_HANDOVER_NOT_AUTHORISED: ${HANDOVER_BLOCK_REASON}`);

      if (decision === 'REJECT') {
        const out = (await tx.query(
          `UPDATE bcp_register_exports SET status = 'REJECTED', checker_user_id = $2, checker_role = $3, checker_notes = $4, decided_at = NOW(), updated_at = NOW()
            WHERE id = $1 RETURNING ${PUBLIC_COLUMNS};`,
          [row.id, params.actor.userId, params.actor.auth.role, notes]
        )).rows[0];
        await recordAdminAuditEvent({
          auth: params.actor.auth, client: tx, actionType: 'BCP_REGISTER_REJECTED', targetEntityType: 'BCP_REGISTER_EXPORT',
          targetEntityId: String(row.id), ipAddress: params.actor.ipAddress, userAgent: params.actor.userAgent, details: { purpose: row.purpose },
        });
        return { export: out, key: null as string | null };
      }

      await this.expireOld(tx);
      const register = await buildServicingRegister(tx, { purpose: row.purpose, exportId: String(row.export_uuid) });
      const sum = summarizeRegister(register);
      const enc = encryptRegister(register);
      const out = (await tx.query(
        `UPDATE bcp_register_exports
            SET status = 'READY', checker_user_id = $2, checker_role = $3, checker_notes = $4, decided_at = NOW(),
                as_of_date = $5, schema_version = $6, live_loans_count = $7, closed_loans_count = $8, participants_count = $9,
                installments_count = $10, outstanding_principal_paise = $11, outstanding_total_paise = $12, money_in_transit_paise = $13,
                reconciled = $14, reconciliation_issues = $15, plaintext_sha256 = $16, ciphertext_sha256 = $17, key_fingerprint = $18,
                ciphertext_bytes = $19, ciphertext = $20, expires_at = NOW() + ($21 || ' days')::interval, updated_at = NOW()
          WHERE id = $1 RETURNING ${PUBLIC_COLUMNS};`,
        [
          row.id, params.actor.userId, params.actor.auth.role, notes,
          sum.asOfDate, sum.schema, sum.counts.liveLoans, sum.counts.closedLoans, sum.counts.participants,
          sum.counts.installments, sum.totals.outstandingPrincipalPaise, sum.totals.outstandingTotalPaise, sum.totals.moneyInTransitPaise,
          sum.reconciled, sum.issues, enc.plaintextSha256, enc.ciphertextSha256, enc.keyFingerprint,
          enc.file.length, enc.file, String(BCP_EXPORT_TTL_DAYS),
        ]
      )).rows[0];
      await recordAdminAuditEvent({
        auth: params.actor.auth, client: tx, actionType: 'BCP_REGISTER_APPROVED', targetEntityType: 'BCP_REGISTER_EXPORT',
        targetEntityId: String(row.id), ipAddress: params.actor.ipAddress, userAgent: params.actor.userAgent,
        details: { purpose: row.purpose, ...sum, plaintextSha256: enc.plaintextSha256, ciphertextSha256: enc.ciphertextSha256, keyFingerprint: enc.keyFingerprint },
      });
      return { export: out, key: groupKey(enc.keyHex), reconciliation: register.header.reconciliation };
    });
  }

  /** The encrypted file, for the person who asked for it. */
  static async download(params: { actor: Actor; exportId: string }) {
    if (!(await this.schemaReady())) throw new Error('BCP_SCHEMA_MISSING: Apply database migration 070 first (scripts/ops/neon-migrate-with-backup.ts --apply --expect=070).');
    if (!/^\d+$/.test(String(params.exportId))) throw new Error('VALIDATION_ERROR: exportId is required.');
    return inTx(async (tx) => {
      await this.expireOld(tx);
      const row = (await tx.query(
        `SELECT id, export_uuid, status, maker_user_id, as_of_date, ciphertext, ciphertext_sha256, purpose FROM bcp_register_exports WHERE id = $1 FOR UPDATE;`,
        [params.exportId]
      )).rows[0];
      if (!row) throw new Error('BCP_EXPORT_NOT_FOUND: No such register request.');
      if (String(row.maker_user_id) !== String(params.actor.userId)) throw new Error('BCP_DOWNLOAD_NOT_ALLOWED: Only the person who asked for this register can download it.');
      if (!['READY', 'DOWNLOADED'].includes(row.status) || !row.ciphertext) throw new Error('BCP_FILE_NOT_AVAILABLE: This register is not approved yet, or its file has expired.');
      await tx.query(
        `UPDATE bcp_register_exports SET status = 'DOWNLOADED', download_count = download_count + 1,
                first_downloaded_at = COALESCE(first_downloaded_at, NOW()), updated_at = NOW() WHERE id = $1;`,
        [row.id]
      );
      await recordAdminAuditEvent({
        auth: params.actor.auth, client: tx, actionType: 'BCP_REGISTER_DOWNLOADED', targetEntityType: 'BCP_REGISTER_EXPORT',
        targetEntityId: String(row.id), ipAddress: params.actor.ipAddress, userAgent: params.actor.userAgent,
        details: { purpose: row.purpose, ciphertextSha256: row.ciphertext_sha256 },
      });
      const asOf = indiaDate(row.as_of_date) || 'undated';
      const bytes: Buffer = Buffer.isBuffer(row.ciphertext) ? row.ciphertext : Buffer.from(row.ciphertext);
      return { fileName: `bankscart-servicing-register-${asOf}-${row.id}.bksreg`, bytes, sha256: String(row.ciphertext_sha256) };
    });
  }

  /** Last approved register and whether a drill is overdue (for the compliance centre). */
  static async freshness(db?: DatabaseClient, now: Date = new Date()) {
    const client = db || (await PostgresConnectionManager.getClient());
    if (!(await this.schemaReady(client))) return { schemaReady: false, lastApprovedAt: null as string | null, daysSince: null as number | null, overdue: true };
    const lastApprovedAt = await this.lastApproved(client);
    const daysSince = lastApprovedAt ? Math.floor((now.getTime() - Date.parse(lastApprovedAt)) / 86_400_000) : null;
    return { schemaReady: true, lastApprovedAt, daysSince, overdue: daysSince === null || daysSince > BCP_DRILL_MAX_AGE_DAYS };
  }

  /** Days since the last approved register (for the "is it fresh?" indicator). */
  static async lastApproved(db?: DatabaseClient) {
    const client = db || (await PostgresConnectionManager.getClient());
    const r = (await client.query(
      `SELECT decided_at FROM bcp_register_exports WHERE status IN ('READY', 'DOWNLOADED', 'EXPIRED') AND decided_at IS NOT NULL ORDER BY decided_at DESC LIMIT 1;`
    )).rows[0];
    return r?.decided_at ? new Date(r.decided_at).toISOString() : null;
  }
}
