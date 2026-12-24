// =============================================================================
// Phase 94: phone alerts for borrowers and lenders who switched them on in a browser.
// - The alert says only that there is something new and opens the notifications page: no name, amount, loan or reason,
//   because it shows on a locked screen.
// - An alert is sent when a new in-app notification is written, so it follows the same preferences.
// - A browser belongs to one login. It stops when that login switches it off or signs out there (also when the sign-in is
//   ended from elsewhere), when somebody else signs in on that browser, or when the push service says the address is gone.
// - Never throws to the caller: a failed alert must not undo or slow down what the customer did.
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { SecurityCrypto } from '@/lib/security/crypto';
import { isPushEndpoint, pushConfig } from './config';
import { encryptPush, isP256Point, unb64u, vapidAuthorization } from './crypto';
import { pushTransport } from './transport';

type Db = Pick<DatabaseClient, 'query'>;
export const MAX_BROWSERS_PER_LOGIN = 10;

export async function pushSchemaReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.web_push_subscriptions') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

const seal = (v: string) => JSON.stringify(SecurityCrypto.encrypt(v));
const open = (v: string) => SecurityCrypto.decrypt(JSON.parse(v));
const fingerprint = (endpoint: string) => SecurityCrypto.generateBlindIndex(endpoint);

export function validSubscription(s: any): s is { endpoint: string; keys: { p256dh: string; auth: string } } {
  const b64 = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{16,120}$/.test(v);
  return isPushEndpoint(s?.endpoint) && b64(s?.keys?.p256dh) && b64(s?.keys?.auth) && isP256Point(unb64u(s.keys.p256dh)) && unb64u(s.keys.auth).length === 16;
}

/** Switches alerts on for this browser. If the browser belonged to another login, it now belongs to this one. */
export async function addBrowser(db: Db, authUserId: number, sessionId: string | null, s: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<void> {
  if (!validSubscription(s)) throw new Error('VALIDATION_ERROR: This browser’s alert address is not one we can use.');
  await db.query(
    `INSERT INTO web_push_subscriptions (auth_user_id, session_id, endpoint_encrypted, endpoint_fingerprint, p256dh, auth_secret_encrypted)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (endpoint_fingerprint) DO UPDATE SET auth_user_id = EXCLUDED.auth_user_id, session_id = EXCLUDED.session_id,
       endpoint_encrypted = EXCLUDED.endpoint_encrypted, p256dh = EXCLUDED.p256dh, auth_secret_encrypted = EXCLUDED.auth_secret_encrypted, created_at = NOW();`,
    [authUserId, sessionId, seal(s.endpoint), fingerprint(s.endpoint), s.keys.p256dh, seal(s.keys.auth)]);
  await db.query(
    `DELETE FROM web_push_subscriptions WHERE auth_user_id = $1 AND id NOT IN (SELECT id FROM web_push_subscriptions WHERE auth_user_id = $1 ORDER BY created_at DESC, id DESC LIMIT ${MAX_BROWSERS_PER_LOGIN});`, [authUserId]);
}

/** On each visit: keeps the browser tied to the current sign-in. 'GONE' when it is not this login's (then it is removed). */
export async function refreshBrowser(db: Db, authUserId: number, sessionId: string | null, endpoint: string): Promise<'KEPT' | 'GONE'> {
  const fp = fingerprint(endpoint);
  const kept = await db.query<any>(`UPDATE web_push_subscriptions SET session_id = $3 WHERE endpoint_fingerprint = $1 AND auth_user_id = $2 RETURNING id;`, [fp, authUserId, sessionId]);
  if (kept.rows.length) return 'KEPT';
  await db.query(`DELETE FROM web_push_subscriptions WHERE endpoint_fingerprint = $1;`, [fp]);
  return 'GONE';
}

export async function removeBrowser(db: Db, authUserId: number, endpoint: string): Promise<void> {
  await db.query(`DELETE FROM web_push_subscriptions WHERE auth_user_id = $1 AND endpoint_fingerprint = $2;`, [authUserId, fingerprint(endpoint)]);
}

export async function hasBrowser(db: Db, authUserId: number, endpoint: string): Promise<boolean> {
  return (await db.query<any>(`SELECT 1 FROM web_push_subscriptions WHERE auth_user_id = $1 AND endpoint_fingerprint = $2;`, [authUserId, fingerprint(endpoint)])).rows.length > 0;
}

/**
 * Removes browsers whose sign-in was ended on purpose (sign-out, "sign out other devices", a password change, a block).
 * A sign-in that merely expired keeps its alerts: telling somebody who is not signed in is what they are for. A renewed
 * sign-in gets a new session id, so the chain of renewals is followed.
 */
export async function dropSignedOutBrowsers(db: Db, authUserId?: number): Promise<number> {
  const r = await db.query<any>(
    `DELETE FROM web_push_subscriptions w WHERE ($1::bigint IS NULL OR w.auth_user_id = $1) AND w.session_id IS NOT NULL AND EXISTS (
       WITH RECURSIVE chain AS (
         SELECT s.session_id, s.revoked_at, s.revocation_reason FROM auth_sessions s WHERE s.session_id = w.session_id
         UNION
         SELECT n.session_id, n.revoked_at, n.revocation_reason FROM auth_sessions n JOIN chain c ON n.rotated_from_session_id = c.session_id)
       SELECT 1 FROM chain WHERE revoked_at IS NOT NULL AND COALESCE(revocation_reason, '') <> 'SESSION_ROTATED')
     RETURNING w.id;`, [authUserId ?? null]);
  return r.rows.length;
}

export interface PushResult { sent: number; gone: number; failed: number }

/** One alert to every browser this login switched on. Never throws. */
export async function sendPush(db: Db, authUserId: number, opts: { role: string; lang?: 'en' | 'hi' }): Promise<PushResult> {
  const out: PushResult = { sent: 0, gone: 0, failed: 0 };
  try {
    const keys = pushConfig();
    if (!keys || !(await pushSchemaReady(db))) return out;
    await dropSignedOutBrowsers(db, authUserId);
    const rows = (await db.query<any>(`SELECT id, endpoint_encrypted, p256dh, auth_secret_encrypted FROM web_push_subscriptions WHERE auth_user_id = $1;`, [authUserId])).rows;
    // The words are fixed in the service worker; this only says which language and which portal.
    const message = Buffer.from(JSON.stringify({ lang: opts.lang === 'hi' ? 'hi' : 'en', portal: opts.role === 'LENDER' ? 'lender' : 'borrower' }));
    await Promise.all(rows.map(async (r) => {
      try {
        const endpoint = open(r.endpoint_encrypted);
        const { status } = await pushTransport()({
          endpoint,
          headers: { Authorization: vapidAuthorization(endpoint, keys), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal', Topic: 'bankscart' },
          body: encryptPush(message, r.p256dh, open(r.auth_secret_encrypted)),
        });
        if (status === 404 || status === 410) {
          await db.query(`DELETE FROM web_push_subscriptions WHERE id = $1;`, [r.id]);
          out.gone++;
        } else if (status >= 200 && status < 300) {
          await db.query(`UPDATE web_push_subscriptions SET last_sent_at = NOW() WHERE id = $1;`, [r.id]);
          out.sent++;
        } else {
          out.failed++;
          StructuredLogger.warn('Phone alert refused by the push service', { status });
        }
      } catch (e: any) {
        out.failed++;
        StructuredLogger.warn('Phone alert could not be sent', { reason: String(e?.message || e).replace(/https?:\S+/g, '[address]').slice(0, 80) });
      }
    }));
  } catch (e: any) {
    StructuredLogger.warn('Phone alerts could not run', { reason: String(e?.message || e).slice(0, 80) });
  }
  return out;
}
