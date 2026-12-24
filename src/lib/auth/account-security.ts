// =============================================================================
// Phase 84: account security for borrowers and lenders (what other Indian P2P apps already offer):
// change password while signed in, see where you are signed in and sign out other
// devices, optional two-step sign-in with an authenticator app, recent sign-in activity, and
// security alerts (always sent; the ACCOUNT_SECURITY notification category cannot be switched off).
//
// Rules:
// - Customer roles only. Staff accounts keep mandatory MFA and are managed by an ADMIN.
// - Session ids are never returned: a session is named by the first 16 hex of SHA-256(session_id).
// - IP addresses are shown masked (first two blocks of IPv4, first two groups of IPv6).
// - Changing the password signs out every other session; turning two-step off needs the password and
//   a current code. Every change is written to auth_audit_events.
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { TotpMfa } from './totp';
import { MfaRecoveryService } from './mfa-recovery';
import { hashPassword, verifyPassword, validatePasswordPolicy, StagingAuthService } from './staging-auth-service';
import { SessionManager } from './session';
import { RedisService } from '../infra/redis';
import { StructuredLogger } from '../infra/structured-logger';
import { notify } from '@/lib/notifications/lifecycle';

export const CUSTOMER_ROLES = new Set(['BORROWER', 'LENDER']);
const SESSION_TTL_FOR_REVOCATION_SECONDS = 3600;
const ACTIVITY_EVENTS = [
  'LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_MFA_FAILED', 'LOGIN_ACCOUNT_LOCKED', 'PASSWORD_CHANGED',
  'PASSWORD_RECOVERY_COMPLETED', 'TWO_STEP_ENABLED', 'TWO_STEP_DISABLED', 'SESSION_SIGNED_OUT_BY_USER',
  'OTHER_SESSIONS_SIGNED_OUT', 'MOBILE_NUMBER_CHANGED', 'EMAIL_CHANGED', 'BANK_ACCOUNT_CHANGE_REQUESTED', 'BANK_ACCOUNT_CHANGED',
];

export function sessionRef(sessionId: string): string {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 16);
}

export function maskIp(ip: string | null | undefined): string {
  const v = String(ip || '').trim().replace(/^::ffff:/i, '');
  if (!v) return 'Unknown';
  if (v === '::1' || /^127\./.test(v)) return 'Local';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) {
    const [a, b] = v.split('.');
    return `${a}.${b}.x.x`;
  }
  if (v.includes(':')) {
    const parts = v.split(':').filter(Boolean);
    return `${parts.slice(0, 2).join(':')}:…`;
  }
  return 'Unknown';
}

/** Plain-language device name from a user-agent string ("Chrome on macOS"). Never the raw string. */
export function describeDevice(userAgent: string | null | undefined): string {
  const ua = String(userAgent || '');
  if (!ua || ua === 'unknown') return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : /curl|node|python|axios|undici/i.test(ua) ? 'Script or app'
    : 'Browser';
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Linux/.test(ua) ? 'Linux'
    : '';
  return os ? `${browser} on ${os}` : browser;
}

function fail(code: string, message: string): never {
  throw new Error(`${code}: ${message}`);
}

async function audit(db: DatabaseClient, eventType: string, outcome: 'SUCCESS' | 'DENIED' | 'FAILED', authUserId: number, sessionId: string | null, role: string | null, details: Record<string, unknown> = {}) {
  try {
    await db.query(
      `INSERT INTO auth_audit_events (event_type, auth_user_id, session_id, actor_role, ip_address, outcome, details_json)
       VALUES ($1, $2, $3, $4, NULL, $5, $6);`,
      [eventType, authUserId, sessionId, role, outcome, JSON.stringify(details)]
    );
  } catch {
    // auditing must never block the security response
  }
  StructuredLogger.audit(eventType, String(authUserId), 'account_security', outcome, details);
}

async function loadUser(db: DatabaseClient, authUserId: number) {
  const row = (await db.query<any>(
    `SELECT id, email, role, participant_id, password_hash, password_salt, mfa_enabled, mfa_totp_secret, status
       FROM auth_users WHERE id = $1;`,
    [authUserId]
  )).rows[0];
  if (!row) fail('ACCOUNT_NOT_FOUND', 'Account not found.');
  if (!CUSTOMER_ROLES.has(String(row.role))) fail('STAFF_ACCOUNT', 'Staff accounts are managed by an administrator.');
  if (row.status !== 'ACTIVE') fail('ACCOUNT_NOT_ACTIVE', 'This account is not active.');
  return row;
}

async function securityAlert(db: DatabaseClient, participantId: unknown, role: unknown, event: 'PASSWORD_CHANGED' | 'TWO_STEP_ENABLED' | 'TWO_STEP_DISABLED' | 'NEW_DEVICE_SIGN_IN', key: string, device?: string) {
  if (!participantId) return;
  const actionUrl = String(role) === 'LENDER' ? '/lender/settings' : '/borrower/settings';
  await notify(event, [String(participantId)], { entityKey: key, reference: device || null, actionUrl }, db);
}

export class AccountSecurityService {
  constructor(private db: DatabaseClient) {}

  async overview(authUserId: number, currentSessionId: string | null | undefined) {
    const user = await loadUser(this.db, authUserId);
    const sessions = (await this.db.query<any>(
      `SELECT session_id, issued_at, expires_at, ip_address, user_agent
         FROM auth_sessions
        WHERE auth_user_id = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP
        ORDER BY issued_at DESC LIMIT 20;`,
      [authUserId]
    )).rows.map((s) => ({
      ref: sessionRef(s.session_id),
      current: !!currentSessionId && s.session_id === currentSessionId,
      device: describeDevice(s.user_agent),
      location: maskIp(s.ip_address),
      signedInAt: new Date(s.issued_at).toISOString(),
      expiresAt: new Date(s.expires_at).toISOString(),
    }));
    const activity = (await this.db.query<any>(
      `SELECT event_type, outcome, ip_address, created_at
         FROM auth_audit_events
        WHERE auth_user_id = $1 AND event_type = ANY($2::text[])
        ORDER BY created_at DESC, id DESC LIMIT 15;`,
      [authUserId, ACTIVITY_EVENTS]
    )).rows.map((a) => ({ event: a.event_type, outcome: a.outcome, location: maskIp(a.ip_address), at: new Date(a.created_at).toISOString() }));
    return {
      twoStepEnabled: Boolean(user.mfa_enabled),
      twoStepPending: !user.mfa_enabled && !!user.mfa_totp_secret,
      sessions,
      activity,
    };
  }

  async changePassword(p: { authUserId: number; currentSessionId: string | null | undefined; currentPassword: string; newPassword: string }) {
    const user = await loadUser(this.db, p.authUserId);
    if (!verifyPassword(String(p.currentPassword || ''), user.password_hash, user.password_salt)) {
      await audit(this.db, 'PASSWORD_CHANGE_DENIED', 'DENIED', p.authUserId, p.currentSessionId || null, user.role, { reason: 'WRONG_CURRENT_PASSWORD' });
      fail('WRONG_PASSWORD', 'Your current password is not correct.');
    }
    const policy = validatePasswordPolicy(String(p.newPassword || ''));
    if (policy) fail('WEAK_PASSWORD', policy);
    if (verifyPassword(String(p.newPassword), user.password_hash, user.password_salt)) fail('SAME_PASSWORD', 'Choose a password you are not using now.');
    const { hash, salt } = hashPassword(String(p.newPassword));
    await this.db.query(
      `UPDATE auth_users SET password_hash = $1, password_salt = $2, failed_login_attempts = 0, locked_until = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $3;`,
      [hash, salt, p.authUserId]
    );
    const signedOut = await this.signOutOthers(p.authUserId, p.currentSessionId, 'PASSWORD_CHANGED', false);
    await audit(this.db, 'PASSWORD_CHANGED', 'SUCCESS', p.authUserId, p.currentSessionId || null, user.role, { otherSessionsSignedOut: signedOut });
    await securityAlert(this.db, user.participant_id, user.role, 'PASSWORD_CHANGED', `password:${p.authUserId}:${Date.now()}`);
    return { otherSessionsSignedOut: signedOut };
  }

  /** Signs out every session except the current one. */
  async signOutOthers(authUserId: number, currentSessionId: string | null | undefined, reason = 'USER_SIGNED_OUT_OTHERS', auditIt = true): Promise<number> {
    const user = auditIt ? await loadUser(this.db, authUserId) : null;
    const rows = (await this.db.query<{ session_id: string }>(
      `UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP, revocation_reason = $3
        WHERE auth_user_id = $1 AND revoked_at IS NULL AND ($2::text IS NULL OR session_id <> $2)
        RETURNING session_id;`,
      [authUserId, currentSessionId || null, reason]
    )).rows;
    for (const r of rows) {
      SessionManager.revokeSessionSync(r.session_id);
      await RedisService.markSessionRevoked(r.session_id, SESSION_TTL_FOR_REVOCATION_SECONDS);
    }
    if (auditIt) await audit(this.db, 'OTHER_SESSIONS_SIGNED_OUT', 'SUCCESS', authUserId, currentSessionId || null, user?.role || null, { count: rows.length });
    return rows.length;
  }

  /** Signs out one of the user's own sessions, named by its ref. */
  async signOutSession(authUserId: number, currentSessionId: string | null | undefined, ref: string) {
    const user = await loadUser(this.db, authUserId);
    if (!/^[0-9a-f]{16}$/.test(String(ref || ''))) fail('INVALID_SESSION', 'Unknown session.');
    const active = (await this.db.query<any>(
      `SELECT session_id FROM auth_sessions WHERE auth_user_id = $1 AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP;`,
      [authUserId]
    )).rows.find((s) => sessionRef(s.session_id) === ref);
    if (!active) fail('INVALID_SESSION', 'That session is not active.');
    const isCurrent = active.session_id === currentSessionId;
    await new StagingAuthService(this.db).logoutSession(active.session_id, 'USER_SIGNED_OUT_SESSION');
    await audit(this.db, 'SESSION_SIGNED_OUT_BY_USER', 'SUCCESS', authUserId, currentSessionId || null, user.role, { current: isCurrent });
    return { signedOutCurrent: isCurrent };
  }

  /** Step 1 of turning on two-step sign-in: a new secret, kept inactive until a code confirms it. */
  async startTwoStep(authUserId: number) {
    const user = await loadUser(this.db, authUserId);
    if (user.mfa_enabled) fail('TWO_STEP_ALREADY_ON', 'Two-step sign-in is already on.');
    const secret = TotpMfa.generateSecret();
    await this.db.query(`UPDATE auth_users SET mfa_totp_secret = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND mfa_enabled = FALSE;`, [secret, authUserId]);
    return { secret, otpauthUri: TotpMfa.buildOtpAuthUri(String(user.email), secret, 'Bankscart') };
  }

  /** Step 2: a current code from the app switches two-step on. */
  async confirmTwoStep(authUserId: number, currentSessionId: string | null | undefined, code: string) {
    const user = await loadUser(this.db, authUserId);
    if (user.mfa_enabled) fail('TWO_STEP_ALREADY_ON', 'Two-step sign-in is already on.');
    if (!user.mfa_totp_secret) fail('TWO_STEP_NOT_STARTED', 'Start setting up two-step sign-in first.');
    if (!TotpMfa.verifyCode(user.mfa_totp_secret, String(code || ''))) {
      await audit(this.db, 'TWO_STEP_CONFIRM_FAILED', 'FAILED', authUserId, currentSessionId || null, user.role);
      fail('INVALID_CODE', 'That code did not match. Check the time on your phone and try the newest code.');
    }
    await this.db.query(`UPDATE auth_users SET mfa_enabled = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [authUserId]);
    await audit(this.db, 'TWO_STEP_ENABLED', 'SUCCESS', authUserId, currentSessionId || null, user.role);
    await securityAlert(this.db, user.participant_id, user.role, 'TWO_STEP_ENABLED', `two-step-on:${authUserId}:${Date.now()}`);
    return { twoStepEnabled: true };
  }

  /** Turning two-step off needs the password and a current code, or a recovery code. */
  async disableTwoStep(p: { authUserId: number; currentSessionId: string | null | undefined; password: string; code: string }) {
    const user = await loadUser(this.db, p.authUserId);
    if (!user.mfa_enabled) {
      await this.db.query(`UPDATE auth_users SET mfa_totp_secret = NULL WHERE id = $1 AND mfa_enabled = FALSE;`, [p.authUserId]);
      return { twoStepEnabled: false };
    }
    if (!verifyPassword(String(p.password || ''), user.password_hash, user.password_salt)) fail('WRONG_PASSWORD', 'Your password is not correct.');
    // A recovery code works here too: without it a lost phone would leave two-step sign-in on for good.
    if (!TotpMfa.verifyCode(user.mfa_totp_secret, String(p.code || '')) && !(await MfaRecoveryService.consumeCode(this.db, p.authUserId, String(p.code || '')))) fail('INVALID_CODE', 'That code did not match.');
    await this.db.query(`UPDATE auth_users SET mfa_enabled = FALSE, mfa_totp_secret = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [p.authUserId]);
    await audit(this.db, 'TWO_STEP_DISABLED', 'SUCCESS', p.authUserId, p.currentSessionId || null, user.role);
    await securityAlert(this.db, user.participant_id, user.role, 'TWO_STEP_DISABLED', `two-step-off:${p.authUserId}:${Date.now()}`);
    return { twoStepEnabled: false };
  }
}

/**
 * After a successful customer sign-in: alert when the browser/app has not been used on this account in
 * the last 90 days. No alert on the very first sign-in. Never throws.
 */
export async function alertIfNewDevice(db: DatabaseClient, p: { authUserId: number; sessionId: string; role: string; userAgent?: string | null }) {
  try {
    if (!CUSTOMER_ROLES.has(String(p.role))) return;
    const r = (await db.query<any>(
      `SELECT COUNT(*)::int AS earlier,
              COUNT(*) FILTER (WHERE user_agent IS NOT DISTINCT FROM $3 AND issued_at > CURRENT_TIMESTAMP - INTERVAL '90 days')::int AS same_device
         FROM auth_sessions WHERE auth_user_id = $1 AND session_id <> $2;`,
      [p.authUserId, p.sessionId, p.userAgent || null]
    )).rows[0];
    if (!r || Number(r.earlier) === 0 || Number(r.same_device) > 0) return;
    const u = (await db.query<any>(`SELECT participant_id FROM auth_users WHERE id = $1;`, [p.authUserId])).rows[0];
    await securityAlert(db, u?.participant_id, p.role, 'NEW_DEVICE_SIGN_IN', `sign-in:${sessionRef(p.sessionId)}`, describeDevice(p.userAgent));
  } catch (e: any) {
    StructuredLogger.warn('New-device sign-in alert failed', { reason: String(e?.message || e).slice(0, 120) });
  }
}
