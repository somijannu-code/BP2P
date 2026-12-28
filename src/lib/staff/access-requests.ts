// =============================================================================
// Phase 92: changes that need two people (staff_change_requests).
// Someone asks, with a reason; a different authorised person approves or rejects, with their own reason. An
// approval is applied in the same transaction as its audit event. Requests lapse after 7 days.
// Checks made at approval, not only when asked:
//   - the approver is not the requester, not the person the change is about, and still holds an approving role;
//   - the requester is still active in a role that may ask (a removed person's requests cannot go through);
//   - nothing has moved since (role, status, setting value, block): what was reviewed is what is applied;
//   - the last administrator who can sign in is never removed.
// Suspending someone or signing them out is immediate (`suspendStaff`): one person, with a reason.
// =============================================================================
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { normalizeDisplayName, staffLabel } from '@/lib/admin/staff-names';
import { afterLift, liftBlockInTx } from '@/lib/compliance/account-blocks';
import { BLOCK_LEVELS, isRestrictedCategory, type BlockCategory, type BlockLevel } from '@/lib/compliance/account-block-policy';
import {
  ACCESS_REQUEST_RULES, MAX_ACCESS_REASON, MIN_ACCESS_REASON, RESTRICTED_APPROVERS, RESTRICTED_VIEWERS, approverRoles, type AccessRequestKind,
} from './access-policy';
import { cancelLinksAskedBy, StaffSetupLinks, assertEmailUnused, roleLabel } from './setup-links';
import { sendStaffNotice } from './staff-emails';
import { OFFICER_KEY } from '@/lib/company/details';
import { applyOfficer } from '@/lib/company/public-details';
import { SANDBOX_BANNER_KEY, isEditableSetting, normalizeSettingValue, noticeText, settingInfo, settingLines } from './system-settings';
import { authEvent, finishRevocation, inTx, revokeSessionsInTx, type StaffActor } from './tx';

type Db = Pick<DatabaseClient, 'query'>;
export const SCHEMA_MISSING = 'ACCESS_SCHEMA_MISSING: This needs a database update (migration 078).';
const OUT_OF_DATE = 'REQUEST_OUT_OF_DATE: Something has changed since this was asked for. Reject it and ask again.';
/** Can this login actually be used? An administrator waiting for a new authenticator cannot sign in. */
const CAN_SIGN_IN = `status = 'ACTIVE' AND NOT (mfa_enabled AND mfa_totp_secret IS NULL)`;

function reasonOf(raw: unknown): string {
  const reason = typeof raw === 'string' ? raw.trim() : '';
  if (reason.length < MIN_ACCESS_REASON || reason.length > MAX_ACCESS_REASON) {
    throw new Error(`VALIDATION_ERROR: Write the reason in your own words (${MIN_ACCESS_REASON} to ${MAX_ACCESS_REASON} characters).`);
  }
  return reason;
}

async function staffMember(db: Db, id: unknown, lock = false) {
  if (!/^\d{1,18}$/.test(String(id ?? ''))) throw new Error('VALIDATION_ERROR: Choose a staff member.');
  const r = (await db.query<any>(
    `SELECT id, email, display_name, role, status, participant_id, mfa_enabled FROM auth_users WHERE id = $1${lock ? ' FOR UPDATE' : ''};`, [String(id)]
  )).rows[0];
  // A customer's login is reported as not found: this service can never touch one.
  if (!r || !AdminRbacService.isPrivilegedStaffRole(r.role) || r.participant_id) throw new Error('STAFF_NOT_FOUND: No such staff member.');
  return r;
}

/** Locks every usable administrator row (in id order), then checks another one would remain. */
async function assertAnotherAdmin(tx: Db, leavingId: number): Promise<void> {
  const admins = (await tx.query<any>(`SELECT id FROM auth_users WHERE role = 'ADMIN' AND ${CAN_SIGN_IN} ORDER BY id FOR UPDATE;`)).rows;
  if (!admins.some((a) => Number(a.id) !== leavingId)) {
    throw new Error('LAST_ADMIN: This is the only administrator who can sign in. Add another administrator first.');
  }
}

export async function accessSchemaReady(db?: Db): Promise<boolean> {
  const client = db || (await PostgresConnectionManager.getClient());
  return Boolean((await client.query<any>(`SELECT to_regclass('public.staff_change_requests') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

export interface Approver { id: string; label: string }

/** Who could approve this, leaving out the requester and the person it is about. */
export async function eligibleApprovers(db: Db, kind: AccessRequestKind, not: Array<string | number | null | undefined>, restricted = false, viewerId?: number): Promise<Approver[]> {
  const skip = not.filter((v) => v !== null && v !== undefined).map(String);
  return (await db.query<any>(
    `SELECT id, role, display_name FROM auth_users WHERE role = ANY($1::text[]) AND ${CAN_SIGN_IN} AND NOT (id = ANY($2::bigint[])) ORDER BY id;`,
    [[...approverRoles(kind, restricted)], skip]
  )).rows.map((r) => ({ id: String(r.id), label: staffLabel(r.id, r.role, viewerId, r.display_name) || `Staff #${r.id}` }));
}

interface NewRequest {
  kind: AccessRequestKind;
  subjectKey: string;
  targetAuthUserId?: number | null;
  targetParticipantId?: string | null;
  payload: Record<string, unknown>;
  reason: string;
}

async function createRequest(tx: Db & DatabaseClient, actor: StaffActor, r: NewRequest) {
  if (!ACCESS_REQUEST_RULES[r.kind].request.includes(actor.auth.role)) throw new Error('Unauthorized: Your role cannot ask for this change.');
  const open = (await tx.query<any>(`SELECT id FROM staff_change_requests WHERE kind = $1 AND subject_key = $2 AND status = 'PENDING';`, [r.kind, r.subjectKey])).rows[0];
  if (open) throw new Error('REQUEST_ALREADY_OPEN: This has already been asked for and is waiting for approval.');
  const row = (await tx.query<any>(
    `INSERT INTO staff_change_requests (kind, subject_key, target_auth_user_id, target_participant_id, payload, reason, requested_by_user_id, requested_by_role)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8) ON CONFLICT (kind, subject_key) WHERE status = 'PENDING' DO NOTHING RETURNING id, kind, status, expires_at;`,
    [r.kind, r.subjectKey, r.targetAuthUserId ?? null, r.targetParticipantId ?? null, JSON.stringify(r.payload), r.reason, actor.userId, actor.auth.role]
  )).rows[0];
  if (!row) throw new Error('REQUEST_ALREADY_OPEN: This has already been asked for and is waiting for approval.');
  const restricted = r.payload.restricted === true;
  await recordAdminAuditEvent({
    auth: actor.auth, client: tx, actionType: 'ACCESS_CHANGE_REQUESTED', targetEntityType: 'ACCESS_REQUEST', targetEntityId: String(row.id),
    ipAddress: actor.ipAddress, userAgent: actor.userAgent,
    details: restricted ? { kind: r.kind, restricted: true } : { kind: r.kind, subject: r.subjectKey, change: r.payload, reason: r.reason },
  });
  return { id: String(row.id), kind: row.kind as AccessRequestKind, status: 'PENDING' as const, expiresAt: new Date(row.expires_at).toISOString() };
}

const created = async (actor: StaffActor, build: (tx: DatabaseClient) => Promise<NewRequest>) => {
  await AccessRequests.expireOld();
  const request = await inTx(async (tx) => createRequest(tx, actor, await build(tx)));
  const row = (await (await PostgresConnectionManager.getClient()).query<any>(`SELECT kind, target_auth_user_id, payload FROM staff_change_requests WHERE id = $1;`, [request.id])).rows[0];
  const approvers = await eligibleApprovers(await PostgresConnectionManager.getClient(), row.kind, [actor.userId, row.target_auth_user_id], row.payload?.restricted === true, actor.userId);
  return { ...request, approvers };
};

export class AccessRequests {
  /** Marks lapsed requests. Safe to call often. */
  static async expireOld(db?: Db): Promise<void> {
    const client = db || (await PostgresConnectionManager.getClient());
    if (!(await accessSchemaReady(client))) throw new Error(SCHEMA_MISSING);
    await client.query(`UPDATE staff_change_requests SET status = 'EXPIRED', updated_at = NOW() WHERE status = 'PENDING' AND expires_at <= NOW();`);
  }

  // ---- Asking ------------------------------------------------------------------------------------------------

  static async inviteStaff(actor: StaffActor, p: { email?: unknown; displayName?: unknown; role?: unknown; reason?: unknown }) {
    const email = String(p.email ?? '').trim().toLowerCase();
    if (!/^[^\s@<>"',;]{1,64}@[^\s@<>"',;]+\.[^\s@<>"',;]{2,}$/.test(email) || email.length > 255) throw new Error('VALIDATION_ERROR: Enter a valid work email.');
    const role = String(p.role ?? '').toUpperCase();
    if (!AdminRbacService.isPrivilegedStaffRole(role)) throw new Error('VALIDATION_ERROR: Choose a staff role.');
    const displayName = normalizeDisplayName(p.displayName);
    if (!displayName) throw new Error("VALIDATION_ERROR: Enter the person's name.");
    const reason = reasonOf(p.reason);
    await assertEmailUnused(await PostgresConnectionManager.getClient(), email);
    return created(actor, async (tx) => {
      const waiting = (await tx.query(`SELECT 1 FROM staff_setup_links WHERE purpose = 'NEW_STAFF' AND lower(email) = $1 AND status IN ('READY', 'SENT');`, [email])).rows[0];
      if (waiting) throw new Error('INVITE_ALREADY_OPEN: This person already has an invitation. Send it again, or cancel it first.');
      return { kind: 'STAFF_INVITE', subjectKey: `email:${email}`, payload: { email, displayName, role }, reason };
    });
  }

  static async changeRole(actor: StaffActor, p: { targetAuthUserId?: unknown; role?: unknown; reason?: unknown }) {
    const role = String(p.role ?? '').toUpperCase();
    if (!AdminRbacService.isPrivilegedStaffRole(role)) throw new Error('INVALID_ROLE: Choose a staff role.');
    if (String(p.targetAuthUserId) === String(actor.userId)) throw new Error("SELF_ROLE_MODIFICATION_FORBIDDEN: You can't change your own role. Ask another administrator.");
    const db = await PostgresConnectionManager.getClient();
    const who = await staffMember(db, p.targetAuthUserId);
    const reason = reasonOf(p.reason);
    if (who.role === role) throw new Error('VALIDATION_ERROR: This person already has that role.');
    return created(actor, async () => ({
      kind: 'STAFF_ROLE_CHANGE', subjectKey: `user:${who.id}`, targetAuthUserId: Number(who.id), payload: { fromRole: who.role, toRole: role }, reason,
    }));
  }

  static async reactivate(actor: StaffActor, p: { targetAuthUserId?: unknown; reason?: unknown }) {
    const who = await staffMember(await PostgresConnectionManager.getClient(), p.targetAuthUserId);
    const reason = reasonOf(p.reason);
    if (who.status === 'ACTIVE') throw new Error('VALIDATION_ERROR: This account is already on.');
    return created(actor, async () => ({
      kind: 'STAFF_REACTIVATE', subjectKey: `user:${who.id}`, targetAuthUserId: Number(who.id), payload: { fromStatus: who.status, role: who.role }, reason,
    }));
  }

  static async resetAuthenticator(actor: StaffActor, p: { targetAuthUserId?: unknown; reason?: unknown }) {
    if (String(p.targetAuthUserId) === String(actor.userId)) throw new Error('SELF_RESET_NOT_ALLOWED: To change your own authenticator, use My security.');
    const who = await staffMember(await PostgresConnectionManager.getClient(), p.targetAuthUserId);
    const reason = reasonOf(p.reason);
    if (who.status !== 'ACTIVE') throw new Error('VALIDATION_ERROR: This account is suspended. Turn it back on first.');
    return created(actor, async () => ({
      kind: 'AUTHENTICATOR_RESET', subjectKey: `user:${who.id}`, targetAuthUserId: Number(who.id), payload: { role: who.role }, reason,
    }));
  }

  static async changeSetting(actor: StaffActor, p: { key?: unknown; value?: unknown; reason?: unknown }) {
    const key = String(p.key ?? '').trim();
    const row = (await (await PostgresConnectionManager.getClient()).query<any>(`SELECT config_value, is_editable FROM platform_system_config WHERE config_key = $1;`, [key])).rows[0];
    if (!row) throw new Error('SETTING_NOT_FOUND: No such setting.');
    if (!row.is_editable || !isEditableSetting(key)) throw new Error('IMMUTABLE_REGULATORY_CONFIG: This setting is locked and cannot be changed from the platform.');
    const next = normalizeSettingValue(key, p.value);
    const reason = reasonOf(p.reason);
    if (sameJson(row.config_value, next)) throw new Error('VALIDATION_ERROR: That is already the current value.');
    return created(actor, async () => ({ kind: 'SYSTEM_SETTING', subjectKey: `setting:${key}`, payload: { key, from: row.config_value, to: next }, reason }));
  }

  static async liftBlock(actor: StaffActor, p: { participantId?: unknown; keepNoNewBusiness?: unknown; reason?: unknown }) {
    const participantId = String(p.participantId ?? '');
    if (!/^\d{1,18}$/.test(participantId)) throw new Error('VALIDATION_ERROR: Choose a customer.');
    const reason = reasonOf(p.reason);
    return created(actor, async (tx) => {
      const b = (await tx.query<any>(`SELECT id, level, category FROM customer_account_blocks WHERE participant_id = $1 AND status = 'ACTIVE';`, [participantId])).rows[0];
      if (!b) throw new Error('NOT_BLOCKED: This account has no block.');
      const restricted = isRestrictedCategory(b.category);
      if (restricted && !RESTRICTED_APPROVERS.includes(actor.auth.role)) throw new Error('Unauthorized: Only the compliance team can ask to lift this block.');
      const keepLevel = p.keepNoNewBusiness === true;
      if (keepLevel && b.level !== 'NO_SIGN_IN') throw new Error('VALIDATION_ERROR: This block already lets the customer sign in.');
      return {
        kind: 'CUSTOMER_UNBLOCK', subjectKey: `participant:${participantId}`, targetParticipantId: participantId,
        payload: { blockId: String(b.id), level: b.level, keepLevel, ...(restricted ? { restricted: true } : {}) }, reason,
      };
    });
  }

  // ---- Deciding ----------------------------------------------------------------------------------------------

  static async decide(actor: StaffActor, p: { requestId?: unknown; decision?: unknown; reason?: unknown }) {
    if (!/^\d{1,18}$/.test(String(p.requestId ?? ''))) throw new Error('REQUEST_NOT_FOUND: No such request.');
    const decision = String(p.decision ?? '').toUpperCase();
    if (!['APPROVE', 'REJECT', 'WITHDRAW'].includes(decision)) throw new Error('VALIDATION_ERROR: Choose approve or reject.');
    const reason = reasonOf(p.reason);
    await this.expireOld();

    const result = await inTx(async (tx) => {
      const me = (await tx.query<any>(`SELECT role, status FROM auth_users WHERE id = $1;`, [actor.userId])).rows[0];
      if (!me || me.status !== 'ACTIVE' || me.role !== actor.auth.role) throw new Error('Unauthorized: Your access has changed. Sign in again.');
      const r = (await tx.query<any>(`SELECT * FROM staff_change_requests WHERE id = $1 FOR UPDATE;`, [String(p.requestId)])).rows[0];
      if (!r) throw new Error('REQUEST_NOT_FOUND: No such request.');
      const kind = r.kind as AccessRequestKind;
      const payload = r.payload || {};
      const restricted = payload.restricted === true;
      const mine = String(r.requested_by_user_id) === String(actor.userId);
      const audit = (actionType: string, targetEntityType: string, targetEntityId: string, details: Record<string, unknown>) => recordAdminAuditEvent({
        auth: actor.auth, client: tx, actionType, targetEntityType, targetEntityId, ipAddress: actor.ipAddress, userAgent: actor.userAgent,
        details: { requestId: String(r.id), kind, askedBy: String(r.requested_by_user_id), ...details, ...(restricted ? { restricted: true } : { decisionReason: reason }) },
      });

      if (decision === 'WITHDRAW') {
        if (!mine) throw new Error('Unauthorized: Only the person who asked can withdraw a request.');
        if (r.status !== 'PENDING') throw new Error('REQUEST_CLOSED: This request has already been decided or has lapsed.');
        await tx.query(`UPDATE staff_change_requests SET status = 'CANCELLED', updated_at = NOW() WHERE id = $1;`, [r.id]);
        await audit('ACCESS_CHANGE_WITHDRAWN', 'ACCESS_REQUEST', String(r.id), {});
        return { status: 'CANCELLED' as const, after: async () => ({}) };
      }

      if (!approverRoles(kind, restricted).includes(actor.auth.role)) throw new Error('Unauthorized: Your role cannot decide this request.');
      if (r.status !== 'PENDING') throw new Error('REQUEST_CLOSED: This request has already been decided or has lapsed.');
      if (mine) throw new Error('SELF_APPROVAL_BLOCKED: You asked for this, so a different person must decide it.');
      if (r.target_auth_user_id !== null && String(r.target_auth_user_id) === String(actor.userId)) throw new Error('SELF_APPROVAL_BLOCKED: This is about your own account, so someone else must decide it.');

      const close = (status: 'APPROVED' | 'REJECTED') => tx.query(
        `UPDATE staff_change_requests SET status = $2, decided_by_user_id = $3, decided_by_role = $4, decision_reason = $5, decided_at = NOW(), updated_at = NOW() WHERE id = $1;`,
        [r.id, status, actor.userId, actor.auth.role, reason]
      );
      if (decision === 'REJECT') {
        await close('REJECTED');
        await audit('ACCESS_CHANGE_REJECTED', 'ACCESS_REQUEST', String(r.id), {});
        return { status: 'REJECTED' as const, after: async () => ({}) };
      }

      const asker = (await tx.query<any>(`SELECT role, status FROM auth_users WHERE id = $1;`, [r.requested_by_user_id])).rows[0];
      const mayAsk = restricted ? RESTRICTED_APPROVERS : ACCESS_REQUEST_RULES[kind].request;
      if (!asker || asker.status !== 'ACTIVE' || !mayAsk.includes(asker.role)) {
        throw new Error('REQUESTER_NO_LONGER_ALLOWED: The person who asked no longer has access to ask for this. Reject it, and ask again if it is still needed.');
      }
      const after = await this.apply(tx, { row: r, kind, payload, actor, audit, reason });
      await close('APPROVED');
      return { status: 'APPROVED' as const, after };
    });

    return { status: result.status, ...(await result.after()) };
  }

  /** Makes the approved change. Returns what to do once it is saved (emails, caches). */
  private static async apply(
    tx: DatabaseClient,
    c: { row: any; kind: AccessRequestKind; payload: any; actor: StaffActor; reason: string; audit: (a: string, t: string, id: string, d: Record<string, unknown>) => Promise<void> }
  ): Promise<() => Promise<{ linkState?: 'EMAILED' | 'WAITING_FOR_REQUESTER' | 'EMAIL_FAILED' }>> {
    const { row, payload, actor } = c;
    const db = await PostgresConnectionManager.getClient();
    const newLink = async (purpose: 'NEW_STAFF' | 'AUTHENTICATOR_RESET', v: { email: string; displayName: string | null; role: string; userId: number | null }) => String((await tx.query<any>(
      `INSERT INTO staff_setup_links (purpose, change_request_id, auth_user_id, email, display_name, role, requested_by_user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id;`,
      [purpose, row.id, v.userId, v.email, v.displayName, v.role, row.requested_by_user_id]
    )).rows[0].id);
    const deliver = async (linkId: string) => {
      const d = await StaffSetupLinks.sendAfterApproval(linkId);
      return { linkState: d === 'SENT' ? 'EMAILED' as const : d === 'NOT_CONFIGURED' ? 'WAITING_FOR_REQUESTER' as const : 'EMAIL_FAILED' as const };
    };

    switch (c.kind) {
      case 'STAFF_INVITE': {
        await assertEmailUnused(tx, payload.email);
        if (!AdminRbacService.isPrivilegedStaffRole(payload.role)) throw new Error(OUT_OF_DATE);
        const linkId = await newLink('NEW_STAFF', { email: payload.email, displayName: payload.displayName, role: payload.role, userId: null });
        await c.audit('STAFF_INVITATION_APPROVED', 'STAFF_SETUP_LINK', linkId, { role: payload.role });
        return () => deliver(linkId);
      }
      case 'STAFF_ROLE_CHANGE': {
        if (payload.fromRole === 'ADMIN') await assertAnotherAdmin(tx, Number(row.target_auth_user_id));
        const who = await staffMember(tx, row.target_auth_user_id, true);
        if (who.role !== payload.fromRole || !AdminRbacService.isPrivilegedStaffRole(payload.toRole)) throw new Error(OUT_OF_DATE);
        await tx.query(`UPDATE auth_users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`, [payload.toRole, who.id]);
        await tx.query(`UPDATE staff_change_requests SET status = 'CANCELLED', updated_at = NOW() WHERE requested_by_user_id = $1 AND status = 'PENDING';`, [who.id]);
        await cancelLinksAskedBy(tx, Number(who.id), Number(actor.userId), 'The role of the person who asked was changed');
        const ended = await revokeSessionsInTx(tx, Number(who.id), 'ROLE_CHANGED');
        await authEvent(tx, 'ROLE_ASSIGNED', who.id, payload.toRole, { fromRole: payload.fromRole, toRole: payload.toRole, requestId: String(row.id) });
        await c.audit('STAFF_ROLE_UPDATED', 'AUTH_USER', String(who.id), { fromRole: payload.fromRole, newRole: payload.toRole, sessionsEnded: ended.length });
        return async () => { await finishRevocation(ended); await sendStaffNotice(db, who.email, 'STAFF_ROLE_CHANGED'); return {}; };
      }
      case 'STAFF_REACTIVATE': {
        const who = await staffMember(tx, row.target_auth_user_id, true);
        // The role is part of what was reviewed: a role change in between needs a fresh look.
        if (who.status === 'ACTIVE' || who.role !== payload.role) throw new Error(OUT_OF_DATE);
        await tx.query(`UPDATE auth_users SET status = 'ACTIVE', failed_login_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [who.id]);
        await c.audit('STAFF_STATUS_CHANGED', 'AUTH_USER', String(who.id), { previousStatus: who.status, newStatus: 'ACTIVE' });
        return async () => ({});
      }
      case 'AUTHENTICATOR_RESET': {
        const who = await staffMember(tx, row.target_auth_user_id, true);
        if (who.status !== 'ACTIVE') throw new Error(OUT_OF_DATE);
        // No key on file means no code can match: nobody signs in to this account until the new one is set up.
        await tx.query(`UPDATE auth_users SET mfa_enabled = TRUE, mfa_totp_secret = NULL, mfa_pending_secret = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [who.id]);
        const ended = await revokeSessionsInTx(tx, Number(who.id), 'AUTHENTICATOR_RESET');
        await tx.query(
          `UPDATE staff_setup_links SET status = 'CANCELLED', cancelled_at = NOW(), cancelled_by_user_id = $2, cancel_reason = 'Replaced by a newer reset', updated_at = NOW()
            WHERE purpose = 'AUTHENTICATOR_RESET' AND auth_user_id = $1 AND status IN ('READY', 'SENT');`,
          [who.id, actor.userId]
        );
        const linkId = await newLink('AUTHENTICATOR_RESET', { email: who.email, displayName: who.display_name, role: who.role, userId: Number(who.id) });
        await authEvent(tx, 'STAFF_AUTHENTICATOR_RESET', who.id, who.role, { requestId: String(row.id) });
        await c.audit('STAFF_AUTHENTICATOR_RESET', 'AUTH_USER', String(who.id), { sessionsEnded: ended.length });
        return async () => { await finishRevocation(ended); await sendStaffNotice(db, who.email, 'STAFF_AUTHENTICATOR_RESET'); return deliver(linkId); };
      }
      case 'SYSTEM_SETTING': {
        const cur = (await tx.query<any>(`SELECT config_value, is_editable FROM platform_system_config WHERE config_key = $1 FOR UPDATE;`, [payload.key])).rows[0];
        if (!cur?.is_editable || !isEditableSetting(payload.key) || !sameJson(cur.config_value, payload.from)) throw new Error(OUT_OF_DATE);
        const next = normalizeSettingValue(payload.key, payload.to);
        await tx.query(`UPDATE platform_system_config SET config_value = $1::jsonb, updated_by_user_id = $2, updated_at = CURRENT_TIMESTAMP WHERE config_key = $3;`, [JSON.stringify(next), actor.userId, payload.key]);
        if (payload.key === OFFICER_KEY) await applyOfficer(tx, next);
        await c.audit('SYSTEM_CONFIG_UPDATED', 'SYSTEM_CONFIG', payload.key, { previousValue: cur.config_value, newValue: next });
        return async () => ({});
      }
      case 'CUSTOMER_UNBLOCK': {
        const participantId = String(row.target_participant_id);
        const lifted = await liftBlockInTx(tx, {
          blockId: String(payload.blockId), participantId, requestId: String(row.id), approverId: actor.userId, approverRole: actor.auth.role,
          requesterId: String(row.requested_by_user_id), keepLevel: payload.keepLevel === true, reason: String(row.reason),
        });
        // Someone may have marked the block as restricted since this was asked for.
        if (isRestrictedCategory(lifted.category) && payload.restricted !== true) throw new Error(OUT_OF_DATE);
        await c.audit('CUSTOMER_BLOCK_LIFTED', 'PARTICIPANT', participantId, { blockId: String(payload.blockId), nowLevel: lifted.newBlockId ? 'NO_NEW_BUSINESS' : 'NONE' });
        return async () => { await afterLift(participantId, { oldBlockId: String(payload.blockId), category: lifted.category as BlockCategory, newBlockId: lifted.newBlockId }); return {}; };
      }
    }
  }

  // ---- Reading -----------------------------------------------------------------------------------------------

  static async list(viewer: StaffActor, opts: { kind?: AccessRequestKind; participantId?: string; limit?: number } = {}) {
    const db = await PostgresConnectionManager.getClient();
    if (!(await accessSchemaReady(db))) return [];
    await this.expireOld(db);
    const rows = (await db.query<any>(
      `SELECT r.*, a.display_name AS asker_name, a.role AS asker_role, d.display_name AS decider_name, d.role AS decider_role,
              t.display_name AS target_name, t.role AS target_role, t.email AS target_email, i.full_legal_name AS customer_name
         FROM staff_change_requests r
         LEFT JOIN auth_users a ON a.id = r.requested_by_user_id
         LEFT JOIN auth_users d ON d.id = r.decided_by_user_id
         LEFT JOIN auth_users t ON t.id = r.target_auth_user_id
         LEFT JOIN identity_records i ON i.participant_id = r.target_participant_id
        WHERE ($1::text IS NULL OR r.kind = $1) AND ($2::bigint IS NULL OR r.target_participant_id = $2)
        ORDER BY (r.status = 'PENDING') DESC, r.id DESC LIMIT $3;`,
      [opts.kind || null, opts.participantId || null, Math.min(opts.limit || 100, 200)]
    )).rows.filter((r) => this.canSee(viewer, r));
    const out = [];
    for (const r of rows) out.push(await this.toJson(db, viewer, r));
    return out;
  }

  private static canSee(viewer: StaffActor, r: any): boolean {
    const role = viewer.auth.role;
    if (r.payload?.restricted === true) return RESTRICTED_VIEWERS.includes(role);
    if (role === 'AUDITOR') return true;
    const rule = ACCESS_REQUEST_RULES[r.kind as AccessRequestKind];
    return rule.approve.includes(role) || rule.request.includes(role);
  }

  private static async toJson(db: Db, viewer: StaffActor, r: any) {
    const kind = r.kind as AccessRequestKind;
    const p = r.payload || {};
    const restricted = p.restricted === true;
    const person = staffLabel(r.target_auth_user_id, r.target_role, viewer.userId, r.target_name);
    const change: Array<{ label: string; from?: string; to: string }> = [];
    let title: string = ACCESS_REQUEST_RULES[kind].label;
    if (kind === 'STAFF_INVITE') { title = `Invite ${p.displayName}`; change.push({ label: 'Email', to: p.email }, { label: 'Role', to: roleLabel(p.role) }); }
    if (kind === 'STAFF_ROLE_CHANGE') { title = `Change ${person}'s role`; change.push({ label: 'Role', from: roleLabel(p.fromRole), to: roleLabel(p.toRole) }); }
    if (kind === 'STAFF_REACTIVATE') { title = `Turn ${person}'s account back on`; change.push({ label: 'Account', from: 'Off', to: 'On' }, { label: 'Role', to: roleLabel(p.role) }); }
    if (kind === 'AUTHENTICATOR_RESET') { title = `Reset ${person}'s authenticator`; change.push({ label: 'What happens', to: 'Their old authenticator stops working, they are signed out, and they get a set-up link.' }); }
    if (kind === 'SYSTEM_SETTING') { title = `Change "${settingInfo(p.key).label}"`; 
      if (p.key === SANDBOX_BANNER_KEY) change.push({ label: 'Text', from: noticeText(p.from) || 'None yet', to: String(p.to?.message ?? '') });
      else {
        // Every detail is listed, changed or not: the second person approves the whole of what will be published.
        const was = new Map(settingLines(p.key, p.from).map((l) => [l.label, l.text]));
        for (const l of settingLines(p.key, p.to)) {
          const from = was.get(l.label);
          change.push({ label: l.label, ...(from && from !== l.text ? { from } : {}), to: l.label === 'Details' ? 'Taken down' : l.text || '' });
        }
      }
    }
    if (kind === 'CUSTOMER_UNBLOCK') {
      title = `Lift the block on ${r.customer_name || `customer ${r.target_participant_id}`}`;
      change.push({ label: 'Block', from: BLOCK_LEVELS[p.level as BlockLevel]?.label, to: p.keepLevel ? BLOCK_LEVELS.NO_NEW_BUSINESS.label : 'None' });
    }
    if (r.target_email) change.push({ label: 'Account', to: r.target_email });

    const open = r.status === 'PENDING';
    const mine = String(r.requested_by_user_id) === String(viewer.userId);
    const aboutMe = r.target_auth_user_id !== null && String(r.target_auth_user_id) === String(viewer.userId);
    const allowed = approverRoles(kind, restricted).includes(viewer.auth.role);
    return {
      id: String(r.id), kind, kindLabel: ACCESS_REQUEST_RULES[kind].label, title, change, status: r.status as string,
      participantId: r.target_participant_id === null ? null : String(r.target_participant_id),
      reason: r.reason as string,
      askedBy: staffLabel(r.requested_by_user_id, r.asker_role, viewer.userId, r.asker_name),
      askedAt: new Date(r.requested_at).toISOString(), expiresAt: new Date(r.expires_at).toISOString(),
      decidedBy: staffLabel(r.decided_by_user_id, r.decider_role, viewer.userId, r.decider_name),
      decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null, decisionReason: r.decision_reason as string | null,
      canDecide: open && allowed && !mine && !aboutMe, canWithdraw: open && mine,
      whyNot: open && allowed && mine ? 'You asked for this, so someone else must decide it.' : open && allowed && aboutMe ? 'This is about your own account, so someone else must decide it.' : null,
      approvers: open ? (await eligibleApprovers(db, kind, [r.requested_by_user_id, r.target_auth_user_id], restricted, viewer.userId)).map((a) => a.label) : [],
    };
  }

  // ---- Immediate actions (one person, with a reason) ------------------------------------------------------------

  static async suspendStaff(actor: StaffActor, p: { targetAuthUserId?: unknown; status?: unknown; reason?: unknown }) {
    const status = String(p.status ?? '').toUpperCase();
    if (!['SUSPENDED', 'DISABLED'].includes(status)) throw new Error('INVALID_STATUS: Choose suspend.');
    if (String(p.targetAuthUserId) === String(actor.userId)) throw new Error("SELF_ROLE_MODIFICATION_FORBIDDEN: You can't suspend yourself.");
    const reason = reasonOf(p.reason);
    const hasRequests = await accessSchemaReady();
    const out = await inTx(async (tx) => {
      const role = (await staffMember(tx, p.targetAuthUserId)).role;
      if (role === 'ADMIN') await assertAnotherAdmin(tx, Number(p.targetAuthUserId));
      const who = await staffMember(tx, p.targetAuthUserId, true);
      if (who.role !== role) throw new Error(OUT_OF_DATE);
      await tx.query(`UPDATE auth_users SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`, [status, who.id]);
      const ended = await revokeSessionsInTx(tx, Number(who.id), `ADMIN_${status}`);
      if (hasRequests) {
        await tx.query(`UPDATE staff_change_requests SET status = 'CANCELLED', updated_at = NOW() WHERE requested_by_user_id = $1 AND status = 'PENDING';`, [who.id]);
        await cancelLinksAskedBy(tx, Number(who.id), actor.userId, 'The person who asked was suspended');
      }
      await recordAdminAuditEvent({
        auth: actor.auth, client: tx, actionType: 'STAFF_STATUS_CHANGED', targetEntityType: 'AUTH_USER', targetEntityId: String(who.id),
        ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { previousStatus: who.status, newStatus: status, reason, sessionsEnded: ended.length },
      });
      return { ended, user: { id: Number(who.id), email: who.email, role: who.role, status } };
    });
    await finishRevocation(out.ended);
    return out.user;
  }

  static async signOutStaff(actor: StaffActor, p: { targetAuthUserId?: unknown; reason?: unknown }) {
    const reason = reasonOf(p.reason);
    const ended = await inTx(async (tx) => {
      const who = await staffMember(tx, p.targetAuthUserId);
      const ids = await revokeSessionsInTx(tx, Number(who.id), `ADMIN_REVOKE: ${reason}`);
      await recordAdminAuditEvent({
        auth: actor.auth, client: tx, actionType: 'STAFF_SESSIONS_REVOKED', targetEntityType: 'AUTH_USER', targetEntityId: String(who.id),
        ipAddress: actor.ipAddress, userAgent: actor.userAgent, details: { reason, sessionsEnded: ids.length },
      });
      return ids;
    });
    await finishRevocation(ended);
    return ended.length;
  }
}

function sameJson(a: any, b: any): boolean {
  const norm = (v: any): any => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])])) : v);
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}
