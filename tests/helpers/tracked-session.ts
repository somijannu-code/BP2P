// Test fixture (Phases 63–64): signs a session token exactly like SessionManager.createSessionToken
// and records the matching server-side session (auth_sessions), as a real login does. Revocation-
// checked routes accept only tokens whose session exists — in every environment, tests included.
//  - Token for a persisted auth user (opts.authUserId): the session belongs to that user.
//  - Principal-only token (legacy suites, e.g. '101' as BORROWER): claims are left unchanged and
//    the session is owned by a dedicated, email-verified fixture account, so suite semantics hold.
import crypto from 'crypto';
import { SessionManager } from '../../src/lib/auth/session';
import { PostgresConnectionManager } from '../../src/db/client';

const FIXTURE_EMAIL = 'session-fixture-owner@fixtures.bankscart.test';

async function fixtureOwnerId(db: any): Promise<number> {
  const found = await db.query('SELECT id FROM auth_users WHERE email = $1;', [FIXTURE_EMAIL]);
  if (found.rows[0]) return Number(found.rows[0].id);
  const ins = await db.query(
    `INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified)
     VALUES ($1, 'fixture-no-login', 'fixture', 'AUDITOR', 'ACTIVE', TRUE)
     ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email
     RETURNING id;`,
    [FIXTURE_EMAIL]
  );
  return Number(ins.rows[0].id);
}

export async function trackedTestToken(
  principalUserId: string,
  role: any,
  ttlSeconds = 3600,
  opts: Record<string, any> = {}
): Promise<string> {
  const db = await PostgresConnectionManager.getClient();
  const sessionId: string = opts.sessionId || crypto.randomBytes(24).toString('hex');
  const requested = opts.authUserId !== undefined && opts.authUserId !== null ? Number(opts.authUserId) : undefined;
  let owner: number | undefined;
  if (requested) {
    const exists = await db.query('SELECT 1 FROM auth_users WHERE id = $1;', [requested]);
    owner = exists.rows.length > 0 ? requested : undefined;
  } else {
    owner = await fixtureOwnerId(db);
  }
  if (owner) {
    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, mfa_verified, expires_at, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + ($7 || ' seconds')::interval, 'bankscart-test-fixture')
       ON CONFLICT (session_id) DO NOTHING;`,
      [sessionId, owner, String(principalUserId), String(role), opts.csrfTokenHash || SessionManager.generateCsrfToken().csrfTokenHash, opts.mfaVerified !== false, String(ttlSeconds)]
    );
  }
  // Token claims stay exactly as the caller specified; only the session id is added.
  return SessionManager.createSessionToken(principalUserId, role, ttlSeconds, { ...opts, sessionId } as any);
}
