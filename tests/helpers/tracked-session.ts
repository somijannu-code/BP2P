// Test fixture (Phase 63): signs a session token exactly like SessionManager.createSessionToken and,
// when the token belongs to a persisted auth user, records the matching auth_sessions row — the same
// server-side session that a real login creates. Revocation-checked routes accept only such tokens.
import crypto from 'crypto';
import { SessionManager } from '../../src/lib/auth/session';
import { PostgresConnectionManager } from '../../src/db/client';

export async function trackedTestToken(
  principalUserId: string,
  role: any,
  ttlSeconds: number,
  opts: Record<string, any> = {}
): Promise<string> {
  const authUserId = opts.authUserId !== undefined && opts.authUserId !== null ? Number(opts.authUserId) : undefined;
  if (!authUserId) return SessionManager.createSessionToken(principalUserId, role, ttlSeconds, opts as any);

  const sessionId: string = opts.sessionId || crypto.randomBytes(24).toString('hex');
  const csrfTokenHash: string = opts.csrfTokenHash || SessionManager.generateCsrfToken().csrfTokenHash;
  const db = await PostgresConnectionManager.getClient();
  const exists = await db.query('SELECT 1 FROM auth_users WHERE id = $1;', [authUserId]);
  if (exists.rows.length > 0) {
    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, mfa_verified, expires_at, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + ($7 || ' seconds')::interval, 'bankscart-test-fixture')
       ON CONFLICT (session_id) DO NOTHING;`,
      [sessionId, authUserId, String(principalUserId), String(role), csrfTokenHash, opts.mfaVerified !== false, String(ttlSeconds)]
    );
  }
  // Token claims stay exactly as the caller specified (CSRF behaviour unchanged); only the
  // session id is added so the server-side session can be found and revoked.
  return SessionManager.createSessionToken(principalUserId, role, ttlSeconds, { ...opts, sessionId } as any);
}
