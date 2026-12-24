// =============================================================================
// Phase 89B: a customer changes their own mobile number or email.
//   1. Password (and authenticator code when two-step is on), then a 6-digit code goes to the NEW contact.
//   2. The code confirms it: 10 minutes, 5 wrong tries in all, 3 sends, one pending change at a time,
//      5 changes a day. Only a keyed hash of the code is stored.
//   3. The change, its audit event and (for an email) signing out other devices happen in one transaction;
//      the old contact and the customer's inbox are then warned.
// A contact that belongs to another customer is refused only after the code proves the person holds it, so
// nobody can use this screen to find out who has an account.
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { SecurityCrypto } from '@/lib/security/crypto';
import { AccountSecurityService } from '@/lib/auth/account-security';
import { normalizeIndianMobile, maskIndianMobile } from '@/lib/validation/indian-mobile';
import { languageForParticipant } from '@/lib/i18n/preference';
import { notify } from '@/lib/notifications/lifecycle';
import { contactChannelReady, sendContactCode, warnOldContact, type CodeDelivery, type ContactKind } from './contact-messages';
import { auditCustomerChange, inTx, loadCustomerLogin, reauthenticate, type CustomerActor, type CustomerLogin } from './reauth';

export const CODE_MINUTES = 10;
export const MAX_CODE_TRIES = 5;
export const MAX_CODE_SENDS = 3;
export const RESEND_AFTER_SECONDS = 60;
export const MAX_CHANGES_PER_DAY = 5;

const CODE_LOST = "We couldn't send the code. Check the details and try again in a few minutes.";
const NOT_AVAILABLE = 'This mobile number or email can’t be used for your account. Use a different one, or contact support.';

export function maskEmailAddress(email: string): string {
  const [local, domain] = String(email || '').split('@');
  return domain ? `${local.slice(0, 2)}***@${domain}` : '***';
}

function normaliseEmail(raw: unknown): string | null {
  const v = String(raw ?? '').trim().toLowerCase();
  return v.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) ? v : null;
}

const newCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const hashCode = (requestUuid: string, code: string) => SecurityCrypto.generateBlindIndex(`contact-change:${requestUuid}:${code}`);
const sameHash = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const isDuplicate = (e: any) => e?.code === '23505' || /duplicate key|unique constraint/i.test(String(e?.message || ''));
const actionUrl = (l: CustomerLogin) => (l.role === 'LENDER' ? '/lender/profile' : '/borrower/profile');

/** False until migration 076 is applied. */
export async function contactChangesReady(db: DatabaseClient): Promise<boolean> {
  return Boolean((await db.query(`SELECT to_regclass('public.contact_change_requests') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

async function assertReady(db: DatabaseClient) {
  if (!(await contactChangesReady(db))) throw new Error('UPDATE_NEEDED: Changing your details isn’t available yet. It needs a database update (migration 076).');
}

/** The mobile on file, whether the customer confirmed it with a code, and whether they ever gave it. Works before migration 076. */
async function mobileOnFile(db: DatabaseClient, participantId: string) {
  const r = (await db.query(
    `SELECT p.mobile_number, to_jsonb(p)->>'mobile_confirmed_at' AS confirmed_at, to_jsonb(p)->>'mobile_source' AS source FROM participants p WHERE p.id = $1;`,
    [participantId]
  )).rows[0] as any;
  const number = normalizeIndianMobile(r?.mobile_number ?? '');
  const source = (r?.source as string) || null;
  return { number, confirmedAt: number && r?.confirmed_at ? new Date(r.confirmed_at).toISOString() : null, givenByCustomer: !!source && source !== 'UNKNOWN' };
}

async function pendingRow(db: DatabaseClient, participantId: string) {
  await db.query(
    `UPDATE contact_change_requests SET status = 'EXPIRED', new_value = NULL, code_hash = NULL, finished_at = NOW()
      WHERE participant_id = $1 AND status = 'PENDING' AND code_expires_at <= NOW();`, [participantId]);
  return (await db.query(`SELECT * FROM contact_change_requests WHERE participant_id = $1 AND status = 'PENDING' LIMIT 1;`, [participantId])).rows[0] as any;
}

const pendingJson = (r: any) => r && ({
  kind: r.kind as ContactKind, newMasked: r.new_value_masked as string, codeExpiresAt: new Date(r.code_expires_at).toISOString(),
  triesLeft: Math.max(0, MAX_CODE_TRIES - Number(r.attempts)), sendsLeft: Math.max(0, MAX_CODE_SENDS - Number(r.codes_sent)),
});

export async function contactOverview(db: DatabaseClient, authUserId: number) {
  const login = await loadCustomerLogin(db, authUserId);
  const ready = await contactChangesReady(db);
  return {
    login,
    ready,
    mobile: { ...(await mobileOnFile(db, login.participantId)), canChange: ready && contactChannelReady('MOBILE') },
    email: { address: login.email, confirmed: login.emailVerified, canChange: ready && contactChannelReady('EMAIL') },
    pending: ready ? pendingJson(await pendingRow(db, login.participantId)) || null : null,
    twoStepOn: login.twoStepOn,
  };
}

async function finish(db: DatabaseClient, id: unknown, status: 'CANCELLED' | 'LOCKED' | 'FAILED') {
  await db.query(`UPDATE contact_change_requests SET status = $2, new_value = NULL, code_hash = NULL, finished_at = NOW() WHERE id = $1 AND status = 'PENDING';`, [id, status]);
}

export async function startContactChange(
  db: DatabaseClient, actor: CustomerActor, p: { kind: unknown; newValue: unknown; password?: unknown; twoStepCode?: unknown }
): Promise<{ pending: ReturnType<typeof pendingJson>; delivery: CodeDelivery }> {
  await assertReady(db);
  const kind = String(p.kind || '').toUpperCase() as ContactKind;
  if (kind !== 'MOBILE' && kind !== 'EMAIL') throw new Error('INVALID_DETAILS: Choose what to change: mobile number or email.');
  const value = kind === 'MOBILE' ? normalizeIndianMobile(String(p.newValue ?? '')) : normaliseEmail(p.newValue);
  if (!value) throw new Error(kind === 'MOBILE' ? 'INVALID_DETAILS: Enter a valid 10-digit Indian mobile number.' : 'INVALID_DETAILS: Enter a valid email address.');
  if (!contactChannelReady(kind)) {
    throw new Error(kind === 'MOBILE'
      ? 'CONTACT_CHANNEL_UNAVAILABLE: We can’t send text messages yet, so the mobile number can’t be changed here. Contact support.'
      : 'CONTACT_CHANNEL_UNAVAILABLE: We can’t send emails right now, so the email can’t be changed here. Contact support.');
  }
  const login = await reauthenticate(db, actor, p, `CONTACT_CHANGE_${kind}`);
  const current = await mobileOnFile(db, login.participantId);
  if (kind === 'MOBILE' ? value === current.number && current.confirmedAt : value === login.email.toLowerCase() && login.emailVerified) {
    throw new Error('ALREADY_YOURS: This is already on your account and confirmed.');
  }
  const masked = kind === 'MOBILE' ? maskIndianMobile(value) : maskEmailAddress(value);
  const code = newCode();
  const row = await inTx(db, async (tx) => {
    // One request at a time per customer: serialise on the participant row.
    await tx.query(`SELECT id FROM participants WHERE id = $1 FOR UPDATE;`, [login.participantId]);
    if (await pendingRow(tx, login.participantId)) throw new Error('CHANGE_ALREADY_PENDING: You already have a change waiting for its code. Enter the code, or cancel it first.');
    const today = (await tx.query(`SELECT COUNT(*)::int AS n FROM contact_change_requests WHERE participant_id = $1 AND created_at > NOW() - INTERVAL '24 hours';`, [login.participantId])).rows[0] as any;
    if (Number(today.n) >= MAX_CHANGES_PER_DAY) throw new Error('TOO_MANY_CHANGES: You have tried to change your contact details too many times today. Try again tomorrow, or contact support.');
    const uuid = crypto.randomUUID();
    const r = (await tx.query(
      `INSERT INTO contact_change_requests (request_uuid, participant_id, auth_user_id, kind, new_value, new_value_masked, code_hash, code_expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW() + ($8 || ' minutes')::interval) RETURNING *;`,
      [uuid, login.participantId, login.authUserId, kind, value, masked, hashCode(uuid, code), String(CODE_MINUTES)]
    )).rows[0] as any;
    await auditCustomerChange(tx, actor, login.role, 'CONTACT_CHANGE_REQUESTED', 'SUCCESS', { kind, nextMasked: masked, requestId: uuid });
    return r;
  });
  const delivery = await sendContactCode(db, { kind, to: value, code, participantId: login.participantId, key: `contact-code:${row.request_uuid}:1`, lang: await languageForParticipant(login.participantId, db) });
  if (delivery === 'FAILED') {
    await finish(db, row.id, 'FAILED');
    throw new Error(`CODE_NOT_SENT: ${CODE_LOST}`);
  }
  return { pending: pendingJson(row), delivery };
}

export async function resendContactCode(db: DatabaseClient, actor: CustomerActor): Promise<{ pending: ReturnType<typeof pendingJson>; delivery: CodeDelivery }> {
  await assertReady(db);
  const login = await loadCustomerLogin(db, actor.authUserId);
  const code = newCode();
  const row = await inTx(db, async (tx) => {
    const r = await pendingRow(tx, login.participantId);
    if (!r) throw new Error('NO_PENDING_CHANGE: There is no change waiting for a code. Start again.');
    if (Number(r.codes_sent) >= MAX_CODE_SENDS) throw new Error('NO_MORE_CODES: We have sent this code 3 times. Cancel the change and start again.');
    const up = (await tx.query(
      `UPDATE contact_change_requests SET code_hash = $2, code_expires_at = NOW() + ($3 || ' minutes')::interval, codes_sent = codes_sent + 1, last_sent_at = NOW()
        WHERE id = $1 AND status = 'PENDING' AND codes_sent = $4 AND last_sent_at <= NOW() - ($5 || ' seconds')::interval RETURNING *;`,
      [r.id, hashCode(r.request_uuid, code), String(CODE_MINUTES), r.codes_sent, String(RESEND_AFTER_SECONDS)]
    )).rows[0] as any;
    if (!up) throw new Error('RESEND_TOO_SOON: Wait a minute before asking for another code.');
    await auditCustomerChange(tx, actor, login.role, 'CONTACT_CHANGE_CODE_RESENT', 'SUCCESS', { kind: r.kind, requestId: r.request_uuid, send: up.codes_sent });
    return up;
  });
  const delivery = await sendContactCode(db, { kind: row.kind, to: row.new_value, code, participantId: login.participantId, key: `contact-code:${row.request_uuid}:${row.codes_sent}`, lang: await languageForParticipant(login.participantId, db) });
  if (delivery === 'FAILED') throw new Error(`CODE_NOT_SENT: ${CODE_LOST}`);
  return { pending: pendingJson(row), delivery };
}

export async function cancelContactChange(db: DatabaseClient, actor: CustomerActor): Promise<void> {
  await assertReady(db);
  const login = await loadCustomerLogin(db, actor.authUserId);
  await inTx(db, async (tx) => {
    const r = await pendingRow(tx, login.participantId);
    if (!r) return;
    await finish(tx, r.id, 'CANCELLED');
    await auditCustomerChange(tx, actor, login.role, 'CONTACT_CHANGE_CANCELLED', 'SUCCESS', { kind: r.kind, requestId: r.request_uuid });
  });
}

export async function confirmContactChange(db: DatabaseClient, actor: CustomerActor, givenCode: unknown): Promise<{ kind: ContactKind; newMasked: string; otherSessionsSignedOut: number }> {
  await assertReady(db);
  const login = await loadCustomerLogin(db, actor.authUserId);
  const code = String(givenCode ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) throw new Error('INVALID_DETAILS: Enter the 6-digit code.');
  // Count the try first, in its own statement, so parallel guesses can't get extra tries.
  const req = (await db.query(
    `UPDATE contact_change_requests SET attempts = attempts + 1
      WHERE participant_id = $1 AND status = 'PENDING' AND code_expires_at > NOW() AND attempts < $2 RETURNING *;`, [login.participantId, MAX_CODE_TRIES])).rows[0] as any;
  if (!req) {
    await pendingRow(db, login.participantId);
    throw new Error('NO_PENDING_CHANGE: This code has expired or was already used. Start the change again.');
  }
  if (!sameHash(String(req.code_hash), hashCode(req.request_uuid, code))) {
    const left = MAX_CODE_TRIES - Number(req.attempts);
    await auditCustomerChange(db, actor, login.role, 'CONTACT_CHANGE_CODE_WRONG', 'FAILED', { kind: req.kind, requestId: req.request_uuid, triesLeft: left });
    if (left <= 0) {
      await finish(db, req.id, 'LOCKED');
      throw new Error('CODE_LOCKED: Too many wrong codes. This change was stopped; nothing on your account changed. Start again.');
    }
    throw new Error('WRONG_CODE: That code is not right. Check it and try again.');
  }

  const kind = req.kind as ContactKind;
  const value = String(req.new_value);
  let result: { oldValue: string | null; warnOld: boolean; signedOut: number };
  try {
    result = await inTx(db, async (tx) => {
      const open = (await tx.query(`SELECT id FROM contact_change_requests WHERE id = $1 AND status = 'PENDING' FOR UPDATE;`, [req.id])).rows[0];
      if (!open) throw new Error('NO_PENDING_CHANGE: This code has expired or was already used. Start the change again.');
      await tx.query(`SELECT id FROM participants WHERE id = $1 FOR UPDATE;`, [login.participantId]);
      const before = await mobileOnFile(tx, login.participantId);
      const taken = kind === 'MOBILE'
        ? await tx.query(`SELECT 1 FROM participants WHERE mobile_number = $1 AND id <> $2 LIMIT 1;`, [value, login.participantId])
        : await tx.query(
          `SELECT 1 FROM auth_users WHERE LOWER(email) = $1 AND id <> $2
           UNION ALL SELECT 1 FROM participants WHERE LOWER(email) = $1 AND id <> $3 LIMIT 1;`, [value, login.authUserId, login.participantId]);
      if (taken.rows.length) throw new Error(`CONTACT_NOT_AVAILABLE: ${NOT_AVAILABLE}`);
      let signedOut = 0;
      if (kind === 'MOBILE') {
        await tx.query(
          `UPDATE participants SET mobile_number = $1, mobile_source = 'CONTACT_CHANGE', mobile_confirmed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`,
          [value, login.participantId]);
      } else {
        await tx.query(`UPDATE auth_users SET email = $1, email_verified = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`, [value, login.authUserId]);
        await tx.query(`UPDATE participants SET email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`, [value, login.participantId]);
        // Links already sent to the old address must stop working.
        await tx.query(`UPDATE auth_recovery_tokens SET used_at = CURRENT_TIMESTAMP WHERE auth_user_id = $1 AND used_at IS NULL;`, [login.authUserId]);
        await tx.query(`UPDATE auth_email_verification_tokens SET used_at = CURRENT_TIMESTAMP WHERE auth_user_id = $1 AND used_at IS NULL;`, [login.authUserId]);
        signedOut = await new AccountSecurityService(tx).signOutOthers(login.authUserId, actor.sessionId, 'EMAIL_CHANGED', false);
      }
      const oldValue = kind === 'MOBILE' ? before.number : login.email;
      await tx.query(`UPDATE contact_change_requests SET status = 'CONFIRMED', new_value = NULL, code_hash = NULL, finished_at = NOW() WHERE id = $1;`, [req.id]);
      await auditCustomerChange(tx, actor, login.role, kind === 'MOBILE' ? 'MOBILE_NUMBER_CHANGED' : 'EMAIL_CHANGED', 'SUCCESS', {
        previousMasked: kind === 'MOBILE' ? maskIndianMobile(oldValue) : maskEmailAddress(login.email), nextMasked: req.new_value_masked,
        confirmed: true, requestId: req.request_uuid, ...(kind === 'EMAIL' ? { otherSessionsSignedOut: signedOut } : {}),
      });
      // Never text a number the customer did not give us: it may be a stranger's.
      return { oldValue, warnOld: !!oldValue && oldValue !== value && (kind === 'EMAIL' || before.givenByCustomer), signedOut };
    });
  } catch (e: any) {
    if (isDuplicate(e) || String(e?.message).startsWith('CONTACT_NOT_AVAILABLE:')) {
      await finish(db, req.id, 'CANCELLED');
      await auditCustomerChange(db, actor, login.role, 'CONTACT_CHANGE_REFUSED', 'DENIED', { kind, requestId: req.request_uuid, reason: 'CONTACT_IN_USE' });
      throw new Error(`CONTACT_NOT_AVAILABLE: ${NOT_AVAILABLE}`);
    }
    throw e;
  }
  if (result.warnOld) {
    await warnOldContact(db, { kind, oldValue: result.oldValue!, newMasked: req.new_value_masked, participantId: login.participantId, key: `contact-warn:${req.request_uuid}`, lang: await languageForParticipant(login.participantId, db) });
  }
  await notify(kind === 'MOBILE' ? 'MOBILE_CHANGED' : 'EMAIL_CHANGED', [login.participantId], { entityKey: `contact:${req.request_uuid}`, reference: req.new_value_masked, actionUrl: actionUrl(login) }, db);
  return { kind, newMasked: req.new_value_masked, otherSessionsSignedOut: result.signedOut };
}
