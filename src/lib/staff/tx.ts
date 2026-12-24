// Phase 92: small shared pieces for staff-access changes: one transaction helper, the acting staff member, and
// ending sessions. The database row is what ends a session (every request checks it), so it is updated inside the
// caller's transaction; the in-memory and shared caches are told after the commit.
import type { NextRequest } from 'next/server';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { resolveActorUserId } from '@/lib/auth/route-auth';
import { SessionManager } from '@/lib/auth/session';
import { RedisService } from '@/lib/infra/redis';
import { clientIp } from '@/lib/security/request-throttle';

const SESSION_SECONDS = 3600;

export interface StaffActor {
  auth: AuthContext;
  userId: number;
  ipAddress?: string;
  userAgent?: string;
}

export function staffActor(req: NextRequest, auth: AuthContext): StaffActor {
  return { auth, userId: resolveActorUserId(auth), ipAddress: clientIp(req), userAgent: (req.headers.get('user-agent') || '').slice(0, 300) || undefined };
}

export async function inTx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

/** Ends every open session of a login. Returns their ids for `finishRevocation` after the commit. */
export async function revokeSessionsInTx(tx: Pick<DatabaseClient, 'query'>, authUserId: number, reason: string): Promise<string[]> {
  return (await tx.query<{ session_id: string }>(
    `UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP, revocation_reason = $2
      WHERE auth_user_id = $1 AND revoked_at IS NULL RETURNING session_id;`,
    [authUserId, reason.slice(0, 128)]
  )).rows.map((r) => r.session_id);
}

export async function finishRevocation(sessionIds: string[]): Promise<void> {
  for (const id of new Set(sessionIds)) {
    SessionManager.revokeSessionSync(id);
    await RedisService.markSessionRevoked(id, SESSION_SECONDS);
  }
}

/** A line in the person's own sign-in history. */
export async function authEvent(tx: Pick<DatabaseClient, 'query'>, eventType: string, authUserId: number | string | null, role: string | null, details: Record<string, unknown> = {}, ip: string | null = null): Promise<void> {
  await tx.query(
    `INSERT INTO auth_audit_events (event_type, auth_user_id, session_id, actor_role, ip_address, outcome, details_json)
     VALUES ($1, $2, NULL, $3, $4, 'SUCCESS', $5);`,
    [eventType, authUserId, role, ip, JSON.stringify(details)]
  );
}
