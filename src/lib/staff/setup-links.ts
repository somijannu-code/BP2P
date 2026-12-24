// =============================================================================
// Phase 92: single-use set-up links.
//   NEW_STAFF            the person chooses their own password and sets up their authenticator; only then does a
//                        staff account exist. Until then there is no login to attack.
//   AUTHENTICATOR_RESET  the person proves they know their password and sets up a new authenticator. Holding the
//                        link alone is not enough, so whoever passes it on cannot take the account over.
// Rules: created only by an approved request; valid 24 hours; only the token's hash is stored; sending again
// replaces the link and the authenticator key; ten wrong tries cancel it. An administrator never sees a
// colleague's password or authenticator key. When email is not set up (sandbox only) the person who asked can
// see the link once, to pass on.
// =============================================================================
import crypto from 'crypto';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { ADMIN_ROLE_DEFINITIONS } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { hashPassword, validatePasswordPolicy, verifyPassword } from '@/lib/auth/staging-auth-service';
import type { AuthContext, UserRole } from '@/lib/auth/rbac';
import { TotpMfa } from '@/lib/auth/totp';
import { SecurityCrypto } from '@/lib/security/crypto';
import { isEmailDeliveryConfigured, type EmailDelivery } from '@/lib/notifications/auth-emails';
import { sandboxOutboxAllowed } from '@/lib/notifications/sandbox-outbox';
import { MIN_ACCESS_REASON, SETUP_LINK_HOURS } from './access-policy';
import { sendSetupLinkEmail, sendStaffNotice, staffSetupLink } from './staff-emails';
import { authEvent, inTx, type StaffActor } from './tx';

const MAX_WRONG_TRIES = 10;
const MAX_SENDS = 20;
const LINK_ROLES: Record<string, readonly string[]> = { NEW_STAFF: ['ADMIN'], AUTHENTICATOR_RESET: ['ADMIN', 'COMPLIANCE'] };
const INVALID_LINK = 'LINK_NOT_VALID: This link has expired or has already been used. Ask your administrator to send a new one.';
const EMAIL_IN_USE = "EMAIL_ALREADY_EXISTS: This email already has a Bankscart login, so it can't be used for a new staff account. Nothing was changed. Use a different work email.";

const hashToken = (raw: string) => crypto.createHash('sha256').update(raw).digest('hex');
export const roleLabel = (role: string) => ADMIN_ROLE_DEFINITIONS[role]?.label || role;

/** Refuses an email that belongs to any login, customer or staff. Never changes anything. */
export async function assertEmailUnused(db: Pick<DatabaseClient, 'query'>, email: string): Promise<void> {
  const r = await db.query(`SELECT 1 FROM auth_users WHERE LOWER(email) = $1 LIMIT 1;`, [email.trim().toLowerCase()]);
  if (r.rows.length) throw new Error(EMAIL_IN_USE);
}

/**
 * A person who may no longer ask for staff changes leaves nothing behind that still works: links from their approved
 * requests are cancelled. Called in the same transaction as their suspension or role change.
 */
export async function cancelLinksAskedBy(tx: Pick<DatabaseClient, 'query'>, requesterId: number, byUserId: number, why: string): Promise<number> {
  return (await tx.query(
    `UPDATE staff_setup_links SET status = 'CANCELLED', cancelled_at = NOW(), cancelled_by_user_id = $2, cancel_reason = $3,
            key_ciphertext_hex = NULL, key_iv_hex = NULL, key_auth_tag_hex = NULL, updated_at = NOW()
      WHERE requested_by_user_id = $1 AND status IN ('READY', 'SENT') RETURNING id;`, [requesterId, byUserId, why]
  )).rows.length;
}

/** Whether the person who asked is still active in a role that may ask. */
async function requesterStillAllowed(db: Pick<DatabaseClient, 'query'>, link: any): Promise<boolean> {
  const u = (await db.query<any>(`SELECT role, status FROM auth_users WHERE id = $1;`, [link.requested_by_user_id])).rows[0];
  return u?.status === 'ACTIVE' && LINK_ROLES[link.purpose].includes(u.role);
}

/** Makes a fresh token and authenticator key for a link. Any earlier link stops working. */
async function renewToken(tx: Pick<DatabaseClient, 'query'>, linkId: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString('hex');
  const key = SecurityCrypto.encrypt(TotpMfa.generateSecret());
  const r = await tx.query(
    `UPDATE staff_setup_links
        SET status = 'SENT', token_hash = $2, key_ciphertext_hex = $3, key_iv_hex = $4, key_auth_tag_hex = $5,
            expires_at = NOW() + ($6 || ' hours')::interval, send_count = send_count + 1, last_sent_at = NOW(), failed_attempts = 0, updated_at = NOW()
      WHERE id = $1 AND status IN ('READY', 'SENT') RETURNING id;`,
    [linkId, hashToken(raw), key.ciphertextHex, key.ivHex, key.authTagHex, String(SETUP_LINK_HOURS)]
  );
  if (!r.rows.length) throw new Error('LINK_CLOSED: This invitation has been used or cancelled.');
  return raw;
}

export interface SendResult {
  emailDelivery: EmailDelivery;
  /** Only when email is not set up in the sandbox, and only for the person who asked. Shown once. */
  link?: string;
  sandboxNotice?: string;
  expiresInHours: number;
}

export class StaffSetupLinks {
  /** After approval: sends the link by email. Without email the link waits for the person who asked to collect it. */
  static async sendAfterApproval(linkId: string): Promise<EmailDelivery> {
    const db = await PostgresConnectionManager.getClient();
    if (!isEmailDeliveryConfigured()) return 'NOT_CONFIGURED';
    const link = (await db.query<any>(`SELECT id, purpose, email, role, requested_by_user_id FROM staff_setup_links WHERE id = $1;`, [linkId])).rows[0];
    if (!(await requesterStillAllowed(db, link))) throw new Error('LINK_CLOSED: The person who asked can no longer make staff changes. Ask again.');
    const raw = await renewToken(db, String(link.id));
    return sendSetupLinkEmail(db, { purpose: link.purpose, email: link.email, roleLabel: roleLabel(link.role), rawToken: raw });
  }

  /** Send, or send again. */
  static async send(actor: StaffActor, linkId: string): Promise<SendResult> {
    const byEmail = isEmailDeliveryConfigured();
    if (!byEmail && !sandboxOutboxAllowed()) throw new Error('EMAIL_NOT_CONFIGURED: Email is not set up, so the link cannot be sent. Set up email first.');
    const { link, raw } = await inTx(async (tx) => {
      const row = await this.lockForStaff(tx, actor, linkId);
      if (!['READY', 'SENT'].includes(row.status)) throw new Error('LINK_CLOSED: This invitation has been used or cancelled.');
      if (row.too_late) throw new Error('LINK_CLOSED: This approval is more than 7 days old. Cancel it and ask again.');
      if (!(await requesterStillAllowed(tx, row))) throw new Error('LINK_CLOSED: The person who asked can no longer make staff changes. Cancel this and ask again.');
      if (Number(row.send_count) >= MAX_SENDS) throw new Error('LINK_CLOSED: This link has been sent too many times. Cancel it and ask again.');
      if (!byEmail && String(row.requested_by_user_id) !== String(actor.userId)) {
        throw new Error('LINK_NOT_YOURS: Email is not set up, so only the person who asked can collect this link.');
      }
      if (row.purpose === 'NEW_STAFF') await assertEmailUnused(tx, row.email);
      const token = await renewToken(tx, String(row.id));
      await recordAdminAuditEvent({
        auth: actor.auth, client: tx, actionType: 'STAFF_SETUP_LINK_SENT', targetEntityType: 'STAFF_SETUP_LINK', targetEntityId: String(row.id),
        ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { purpose: row.purpose, role: row.role, timesSent: Number(row.send_count) + 1, shownOnScreen: !byEmail },
      });
      return { link: row, raw: token };
    });
    const db = await PostgresConnectionManager.getClient();
    const emailDelivery = await sendSetupLinkEmail(db, { purpose: link.purpose, email: link.email, roleLabel: roleLabel(link.role), rawToken: raw });
    return {
      emailDelivery,
      expiresInHours: SETUP_LINK_HOURS,
      ...(byEmail ? {} : {
        link: staffSetupLink(raw),
        sandboxNotice: 'Sandbox only: email is not set up. Pass this link to the person yourself and do not open it. It is shown once and works once.',
      }),
    };
  }

  static async cancel(actor: StaffActor, linkId: string, reasonRaw: string): Promise<void> {
    const reason = String(reasonRaw || '').trim();
    if (reason.length < MIN_ACCESS_REASON) throw new Error(`VALIDATION_ERROR: Write why (at least ${MIN_ACCESS_REASON} characters).`);
    await inTx(async (tx) => {
      const row = await this.lockForStaff(tx, actor, linkId);
      if (!['READY', 'SENT'].includes(row.status)) throw new Error('LINK_CLOSED: This invitation has been used or cancelled.');
      await tx.query(
        `UPDATE staff_setup_links SET status = 'CANCELLED', cancelled_at = NOW(), cancelled_by_user_id = $2, cancel_reason = $3,
                key_ciphertext_hex = NULL, key_iv_hex = NULL, key_auth_tag_hex = NULL, updated_at = NOW() WHERE id = $1;`,
        [row.id, actor.userId, reason.slice(0, 1000)]
      );
      await recordAdminAuditEvent({
        auth: actor.auth, client: tx, actionType: 'STAFF_SETUP_LINK_CANCELLED', targetEntityType: 'STAFF_SETUP_LINK', targetEntityId: String(row.id),
        ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { purpose: row.purpose, role: row.role, reason },
      });
    });
  }

  private static async lockForStaff(tx: DatabaseClient, actor: StaffActor, linkId: string) {
    if (!/^\d{1,18}$/.test(String(linkId))) throw new Error('LINK_NOT_FOUND: No such invitation.');
    const row = (await tx.query<any>(`SELECT *, (send_until <= NOW()) AS too_late FROM staff_setup_links WHERE id = $1 FOR UPDATE;`, [linkId])).rows[0];
    if (!row) throw new Error('LINK_NOT_FOUND: No such invitation.');
    if (!LINK_ROLES[row.purpose].includes(actor.auth.role)) throw new Error('Unauthorized: Your role cannot manage this invitation.');
    return row;
  }

  /** Links still waiting to be used. Never includes the token or the authenticator key. */
  static async listOpen(db: DatabaseClient) {
    return (await db.query<any>(
      `SELECT l.id, l.purpose, l.email, l.display_name, l.role, l.status, l.expires_at, l.send_count, l.last_sent_at, l.requested_by_user_id,
              (l.expires_at IS NOT NULL AND l.expires_at <= NOW()) AS expired, (l.send_until <= NOW()) AS too_late
         FROM staff_setup_links l WHERE l.status IN ('READY', 'SENT') ORDER BY l.id DESC LIMIT 50;`
    )).rows.map((l) => ({
      id: String(l.id), purpose: l.purpose, email: l.email, displayName: l.display_name, role: l.role, roleLabel: roleLabel(l.role),
      state: l.too_late ? 'TOO_LATE' : l.status === 'READY' ? 'NOT_SENT' : l.expired ? 'EXPIRED' : 'SENT',
      expiresAt: l.expires_at ? new Date(l.expires_at).toISOString() : null, timesSent: Number(l.send_count), requestedByUserId: String(l.requested_by_user_id),
    }));
  }

  // ---- The person who received the link (no session) ------------------------------------------------------

  private static async findLive(db: Pick<DatabaseClient, 'query'>, rawToken: string, lock = false) {
    if (!/^[0-9a-f]{64}$/.test(String(rawToken || ''))) throw new Error(INVALID_LINK);
    const row = (await db.query<any>(
      `SELECT * FROM staff_setup_links WHERE token_hash = $1 AND status = 'SENT' AND expires_at > NOW()${lock ? ' FOR UPDATE' : ''};`,
      [hashToken(rawToken)]
    )).rows[0];
    if (!row || !(await requesterStillAllowed(db, row))) throw new Error(INVALID_LINK);
    return row;
  }

  private static keyOf(row: any): string {
    return SecurityCrypto.decrypt({ ciphertextHex: row.key_ciphertext_hex, ivHex: row.key_iv_hex, authTagHex: row.key_auth_tag_hex });
  }

  /** Every opening makes a new authenticator key, so whoever passed the link on cannot already know it. */
  static async open(rawToken: string) {
    const { row, secret } = await inTx(async (tx) => {
      const live = await this.findLive(tx, rawToken, true);
      const fresh = TotpMfa.generateSecret();
      const key = SecurityCrypto.encrypt(fresh);
      await tx.query(`UPDATE staff_setup_links SET key_ciphertext_hex = $2, key_iv_hex = $3, key_auth_tag_hex = $4, updated_at = NOW() WHERE id = $1;`,
        [live.id, key.ciphertextHex, key.ivHex, key.authTagHex]);
      await authEvent(tx, 'STAFF_SETUP_LINK_OPENED', live.auth_user_id === null ? null : Number(live.auth_user_id), live.role, { linkId: String(live.id), purpose: live.purpose });
      return { row: live, secret: fresh };
    });
    return {
      purpose: row.purpose as 'NEW_STAFF' | 'AUTHENTICATOR_RESET',
      email: row.email as string, displayName: row.display_name as string | null, roleLabel: roleLabel(row.role),
      expiresAt: new Date(row.expires_at).toISOString(),
      secret, otpauthUri: TotpMfa.buildOtpAuthUri(row.email, secret, 'Bankscart'),
    };
  }

  static async complete(p: { token: string; password: string; code: string; ipAddress?: string; userAgent?: string }): Promise<{ email: string }> {
    const outcome = await inTx(async (tx): Promise<{ email: string; purpose: string } | { error: string }> => {
      const row = await this.findLive(tx, p.token, true);
      const isNew = row.purpose === 'NEW_STAFF';
      const secret = this.keyOf(row);
      const wrong = async (error: string) => {
        const n = Number(row.failed_attempts) + 1;
        await tx.query(
          `UPDATE staff_setup_links SET failed_attempts = $2, updated_at = NOW()${n >= MAX_WRONG_TRIES ? `, status = 'CANCELLED', cancelled_at = NOW(), cancel_reason = 'Too many wrong tries', key_ciphertext_hex = NULL, key_iv_hex = NULL, key_auth_tag_hex = NULL` : ''} WHERE id = $1;`,
          [row.id, n]
        );
        return { error: n >= MAX_WRONG_TRIES ? 'LINK_NOT_VALID: Too many wrong tries, so this link no longer works. Ask your administrator for a new one.' : error };
      };
      const password = String(p.password || '');

      const user = isNew ? null : (await tx.query<any>(
        `SELECT id, role, status, password_hash, password_salt FROM auth_users WHERE id = $1 AND role NOT IN ('BORROWER', 'LENDER') FOR UPDATE;`, [row.auth_user_id])).rows[0];
      if (isNew) {
        const weak = validatePasswordPolicy(password);
        if (weak) return { error: `WEAK_PASSWORD: ${weak}` };
      } else {
        if (!user || user.status !== 'ACTIVE') throw new Error(INVALID_LINK);
        if (!verifyPassword(password, user.password_hash, user.password_salt)) return wrong('WRONG_PASSWORD: That is not your current password.');
      }
      if (!TotpMfa.verifyCode(secret, String(p.code || ''))) {
        return wrong('INVALID_CODE: That code did not match. Check the time on your phone and enter the newest code.');
      }

      let userId: number;
      if (isNew) {
        const { hash, salt } = hashPassword(password);
        await assertEmailUnused(tx, row.email);
        const made = (await tx.query<any>(
          `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, email_verified, status, mfa_enabled, mfa_totp_secret, display_name)
           VALUES ($1, $2, $3, $4, NULL, TRUE, 'ACTIVE', TRUE, $5, $6) ON CONFLICT (email) DO NOTHING RETURNING id;`,
          [row.email, hash, salt, row.role, secret, row.display_name]
        )).rows[0];
        if (!made) throw new Error(EMAIL_IN_USE);
        userId = Number(made.id);
      } else {
        userId = Number(user.id);
        await tx.query(`UPDATE auth_users SET mfa_totp_secret = $2, mfa_pending_secret = NULL, mfa_enabled = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [userId, secret]);
      }
      await tx.query(
        `UPDATE staff_setup_links SET status = 'USED', used_at = NOW(), auth_user_id = $2, key_ciphertext_hex = NULL, key_iv_hex = NULL, key_auth_tag_hex = NULL, updated_at = NOW() WHERE id = $1;`,
        [row.id, userId]
      );
      const role = String(isNew ? row.role : user.role) as UserRole;
      const self = { role, userId: String(userId), authUserId: userId, isAuthenticated: true } as AuthContext;
      const req = (await tx.query<any>(`SELECT requested_by_user_id, decided_by_user_id FROM staff_change_requests WHERE id = $1;`, [row.change_request_id])).rows[0];
      await recordAdminAuditEvent({
        auth: self, client: tx, actionType: isNew ? 'STAFF_ACCOUNT_PROVISIONED' : 'STAFF_AUTHENTICATOR_SET_UP', targetEntityType: 'AUTH_USER', targetEntityId: String(userId),
        ipAddress: p.ipAddress, userAgent: p.userAgent,
        details: { role, requestId: String(row.change_request_id), askedBy: String(req?.requested_by_user_id ?? ''), approvedBy: String(req?.decided_by_user_id ?? '') },
      });
      await authEvent(tx, isNew ? 'STAFF_ACCOUNT_ACTIVATED' : 'STAFF_MFA_ROTATED', userId, role, {}, p.ipAddress || null);
      return { email: row.email, purpose: row.purpose };
    });
    if ('error' in outcome) throw new Error(outcome.error);
    if (outcome.purpose === 'AUTHENTICATOR_RESET') await sendStaffNotice(await PostgresConnectionManager.getClient(), outcome.email, 'STAFF_AUTHENTICATOR_CHANGED');
    return { email: outcome.email };
  }
}
