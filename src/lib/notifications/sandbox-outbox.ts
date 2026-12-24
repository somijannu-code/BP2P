// =============================================================================
// Phase 82: sandbox email outbox.
// With no email provider configured, the sandbox keeps a copy of each outgoing email so staff
// (ADMIN / COMPLIANCE) can read what the customer would have received. Rules:
// - Sandbox only: refuses unless FINANCIAL_ENVIRONMENT=sandbox and APP_ENV is not production.
// - Body encrypted at rest (AES-256-GCM, ENCRYPTION_MASTER_KEY); recipient stored masked plus a
//   keyed hash for lookup — never in clear.
// - Password-reset links and one-time codes are withheld before storage, so nobody reading the
//   outbox can take over an account. Email-verification links are kept (tokens stay single-use
//   and expire under the existing rules). So are codes that confirm a new mobile or email (Phase 89B):
//   they work only inside the customer's own signed-in session, after their password, and sign nobody in.
// - Kept 30 days; expired rows are purged on every write and on every read.
// =============================================================================
import { SecurityCrypto } from '../security/crypto';

const RETENTION_DAYS = 30;
/** Codes that only confirm a new contact (see above). Every other one-time code is withheld. */
const CONTACT_CODE_TEMPLATES = new Set(['CONTACT_CHANGE_CODE']);
const SECRET_TEMPLATES = new Set(['AUTH_PASSWORD_RESET', 'AUTH_RECOVERY', 'PASSWORD_RESET']);

export function sandboxOutboxAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  const fin = String(env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase();
  const app = String(env.APP_ENV || '').trim().toLowerCase();
  return fin === 'sandbox' && app !== 'production' && app !== 'prod';
}

/** Removes anything that would let a reader act as the customer: reset links, tokens and one-time codes. */
export function withholdSecrets(body: string, opts: { templateCode: string; containsOtp?: boolean }): { text: string; withheld: boolean } {
  let text = body;
  let withheld = false;
  if (SECRET_TEMPLATES.has(opts.templateCode) || /reset/i.test(opts.templateCode)) {
    const next = text.replace(/https?:\/\/\S+/g, '[link withheld in the sandbox outbox]');
    withheld = withheld || next !== text;
    text = next;
  }
  // Any URL carrying a token-like query parameter (except email verification, which is single-use).
  if (!/VERIFICATION/i.test(opts.templateCode)) {
    const next = text.replace(/https?:\/\/\S*[?&#](token|code|otp|key|sig|signature)=\S+/gi, '[link withheld in the sandbox outbox]');
    withheld = withheld || next !== text;
    text = next;
  }
  if (opts.containsOtp && !CONTACT_CODE_TEMPLATES.has(opts.templateCode)) {
    const next = text.replace(/\b\d{4,8}\b/g, '[code withheld]');
    withheld = withheld || next !== text;
    text = next;
  }
  return { text, withheld };
}

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export async function storeSandboxEmail(
  db: Db,
  p: { deliveryUuid: string; participantId?: number | null; recipient: string; recipientMasked: string; templateCode: string; subject?: string; bodyText: string; containsOtp?: boolean },
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  if (!sandboxOutboxAllowed(env)) return false;
  const { text, withheld } = withholdSecrets(p.bodyText || '', { templateCode: p.templateCode, containsOtp: p.containsOtp });
  const enc = SecurityCrypto.encrypt(text);
  const hash = SecurityCrypto.generateBlindIndex(p.recipient.trim().toLowerCase());
  await db.query(`DELETE FROM sandbox_email_outbox WHERE expires_at <= NOW();`);
  await db.query(
    `INSERT INTO sandbox_email_outbox (delivery_uuid, participant_id, recipient_masked, recipient_hash, template_code, subject,
       body_ciphertext_hex, body_iv_hex, body_auth_tag_hex, secrets_withheld, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW() + ($11 || ' days')::interval)
     ON CONFLICT (delivery_uuid) DO NOTHING;`,
    [p.deliveryUuid, p.participantId ?? null, p.recipientMasked, hash, p.templateCode, (p.subject || '').slice(0, 500) || null,
      enc.ciphertextHex, enc.ivHex, enc.authTagHex, withheld, String(RETENTION_DAYS)]
  );
  return true;
}

/** A text message that could not be sent because no SMS provider is set up. Sandbox only; marked as not sent. */
export async function storeSandboxSms(
  db: Db,
  p: { deliveryUuid: string; participantId?: number | null; recipient: string; recipientMasked: string; templateCode: string; bodyText: string },
  env: NodeJS.ProcessEnv = process.env
): Promise<boolean> {
  return storeSandboxEmail(db, {
    ...p,
    templateCode: `SMS_${p.templateCode}`,
    subject: 'Text message (SMS), not sent',
    bodyText: `[This text message was NOT sent. No SMS provider is set up, so the sandbox keeps a copy here.]\n\n${p.bodyText}`,
  }, env);
}

export interface OutboxEntry {
  deliveryUuid: string;
  recipientMasked: string;
  templateCode: string;
  subject: string | null;
  bodyText: string;
  secretsWithheld: boolean;
  createdAt: string;
  expiresAt: string;
}

/** Staff read view (sandbox only). Optional exact recipient filter uses the keyed hash. */
export async function listSandboxEmails(db: Db, opts: { limit?: number; recipient?: string } = {}, env: NodeJS.ProcessEnv = process.env): Promise<OutboxEntry[]> {
  if (!sandboxOutboxAllowed(env)) throw new Error('SANDBOX_OUTBOX_DISABLED: The email outbox exists only in the sandbox.');
  await db.query(`DELETE FROM sandbox_email_outbox WHERE expires_at <= NOW();`);
  const limit = Math.min(Math.max(Number(opts.limit) || 50, 1), 200);
  const params: any[] = [limit];
  let where = '';
  if (opts.recipient && opts.recipient.trim()) {
    params.push(SecurityCrypto.generateBlindIndex(opts.recipient.trim().toLowerCase()));
    where = 'WHERE recipient_hash = $2';
  }
  const r = await db.query(
    `SELECT delivery_uuid, recipient_masked, template_code, subject, body_ciphertext_hex, body_iv_hex, body_auth_tag_hex,
            secrets_withheld, created_at, expires_at
     FROM sandbox_email_outbox ${where} ORDER BY created_at DESC, id DESC LIMIT $1;`,
    params
  );
  return mapOutboxRows(r.rows);
}

/** Decrypts stored messages for the staff view. */
export function mapOutboxRows(rows: any[]): OutboxEntry[] {
  return rows.map((row) => {
    let bodyText = '';
    try {
      bodyText = SecurityCrypto.decrypt({ ciphertextHex: row.body_ciphertext_hex, ivHex: row.body_iv_hex, authTagHex: row.body_auth_tag_hex });
    } catch {
      bodyText = '[could not be decrypted with the current key]';
    }
    return {
      deliveryUuid: row.delivery_uuid,
      recipientMasked: row.recipient_masked,
      templateCode: row.template_code,
      subject: row.subject,
      bodyText,
      secretsWithheld: Boolean(row.secrets_withheld),
      createdAt: new Date(row.created_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
    };
  });
}
