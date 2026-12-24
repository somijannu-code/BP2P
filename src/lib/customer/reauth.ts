// =============================================================================
// Phase 89B: "is it really you?" before a contact or bank change. The password again, and a current
// authenticator code when two-step sign-in is on. Wrong answers share one limit with Settings > Security
// (5 in 15 minutes per account), so an attacker cannot switch screens to keep guessing.
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { verifyPassword } from '@/lib/auth/staging-auth-service';
import { TotpMfa } from '@/lib/auth/totp';
import { SecurityRateLimiter } from '@/lib/security/rate-limiter';

const LIMIT = { maxAttempts: 5, windowMs: 15 * 60 * 1000, lockoutMs: 15 * 60 * 1000 };

export interface CustomerActor {
  authUserId: number;
  sessionId?: string | null;
}

export interface CustomerLogin {
  authUserId: number;
  participantId: string;
  role: 'BORROWER' | 'LENDER';
  email: string;
  emailVerified: boolean;
  twoStepOn: boolean;
}

/** Security audit row. Deliberately not swallowed: the change must fail if it cannot be recorded. */
export async function auditCustomerChange(
  db: DatabaseClient, actor: CustomerActor, role: string, eventType: string, outcome: 'SUCCESS' | 'DENIED' | 'FAILED', details: Record<string, unknown>
): Promise<void> {
  await db.query(
    `INSERT INTO auth_audit_events (event_type, auth_user_id, session_id, actor_role, outcome, details_json) VALUES ($1, $2, $3, $4, $5, $6);`,
    [eventType, actor.authUserId, actor.sessionId || null, role, outcome, JSON.stringify(details)]
  );
}

async function loadRow(db: DatabaseClient, authUserId: number) {
  const row = (await db.query(
    `SELECT id, email, email_verified, role, participant_id, password_hash, password_salt, mfa_enabled, mfa_totp_secret, status FROM auth_users WHERE id = $1;`,
    [authUserId]
  )).rows[0] as any;
  if (!row || !row.participant_id || !['BORROWER', 'LENDER'].includes(String(row.role))) throw new Error('ACCOUNT_NOT_FOUND: Account not found.');
  if (row.status !== 'ACTIVE') throw new Error('ACCOUNT_NOT_ACTIVE: This account is not active.');
  return row;
}

const toLogin = (row: any): CustomerLogin => ({
  authUserId: Number(row.id), participantId: String(row.participant_id), role: row.role, email: String(row.email),
  emailVerified: Boolean(row.email_verified), twoStepOn: Boolean(row.mfa_enabled),
});

export async function loadCustomerLogin(db: DatabaseClient, authUserId: number): Promise<CustomerLogin> {
  return toLogin(await loadRow(db, authUserId));
}

export async function reauthenticate(db: DatabaseClient, actor: CustomerActor, given: { password?: unknown; twoStepCode?: unknown }, purpose: string): Promise<CustomerLogin> {
  const row = await loadRow(db, actor.authUserId);
  const key = `account-security:${actor.authUserId}`;
  if (!SecurityRateLimiter.checkLimit(key, LIMIT).allowed) throw new Error('TOO_MANY_ATTEMPTS: Too many attempts. Try again in 15 minutes.');
  const deny = async (reason: string, message: string): Promise<never> => {
    SecurityRateLimiter.recordFailure(key, LIMIT);
    await auditCustomerChange(db, actor, row.role, 'DETAILS_CHANGE_DENIED', 'DENIED', { purpose, reason });
    throw new Error(message);
  };
  if (!verifyPassword(String(given.password || ''), row.password_hash, row.password_salt)) {
    await deny('WRONG_PASSWORD', 'WRONG_PASSWORD: Your password is not correct.');
  }
  if (row.mfa_enabled) {
    if (!given.twoStepCode) throw new Error('TWO_STEP_CODE_REQUIRED: Enter the code from your authenticator app.');
    if (!row.mfa_totp_secret || !TotpMfa.verifyCode(row.mfa_totp_secret, String(given.twoStepCode))) {
      await deny('WRONG_TWO_STEP_CODE', 'WRONG_TWO_STEP_CODE: That authenticator code is not right. Try the newest one.');
    }
  }
  SecurityRateLimiter.reset(key);
  return toLogin(row);
}

export async function inTx<T>(db: DatabaseClient, fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  if (db.withTransaction) return db.withTransaction(fn);
  await db.query('BEGIN;');
  try { const r = await fn(db); await db.query('COMMIT;'); return r; }
  catch (e) { await db.query('ROLLBACK;').catch(() => {}); throw e; }
}
