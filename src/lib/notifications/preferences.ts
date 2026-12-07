// =============================================================================
// Notification preferences (Phase 65K).
// Optional categories are chosen per channel by the customer; mandatory categories are always sent
// and are never stored (so they cannot be switched off by any route or bug). Marketing is opt-in.
// `shouldSend` is the single check a sender must make before sending a categorised message.
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '@/db/client';

export const NOTIFICATION_CHANNELS = ['EMAIL', 'SMS', 'IN_APP'] as const;
export type NotificationPrefChannel = (typeof NOTIFICATION_CHANNELS)[number];
export const PREFERENCES_NOTICE_VERSION = 'NOTIF_PREFS_2026_12_V1';

type Role = 'BORROWER' | 'LENDER';
interface CategoryDef {
  code: string;
  label: string;
  description: string;
  mandatory: boolean;
  lockedReason?: string;
  roles: Role[];
  defaults?: Record<NotificationPrefChannel, boolean>;
}

const LOCK_TRANSACTIONAL = 'Required to operate your account and by RBI / IT Act rules — cannot be switched off.';

export const NOTIFICATION_CATEGORIES: CategoryDef[] = [
  { code: 'ACCOUNT_SECURITY', label: 'Security alerts', description: 'Sign-ins, password and session changes.', mandatory: true, lockedReason: 'Protects your account — cannot be switched off.', roles: ['BORROWER', 'LENDER'] },
  { code: 'KYC_AND_ONBOARDING', label: 'KYC and onboarding', description: 'Verification requests and outcomes.', mandatory: true, lockedReason: LOCK_TRANSACTIONAL, roles: ['BORROWER', 'LENDER'] },
  { code: 'AGREEMENTS', label: 'Loan agreements', description: 'Agreements to accept and executed copies.', mandatory: true, lockedReason: LOCK_TRANSACTIONAL, roles: ['BORROWER', 'LENDER'] },
  { code: 'DISBURSEMENT', label: 'Disbursement and funding', description: 'Payments due into escrow, payouts and refunds.', mandatory: true, lockedReason: LOCK_TRANSACTIONAL, roles: ['BORROWER', 'LENDER'] },
  { code: 'REPAYMENTS', label: 'Repayment due dates and receipts', description: 'EMI reminders, receipts and lender payouts.', mandatory: true, lockedReason: LOCK_TRANSACTIONAL, roles: ['BORROWER', 'LENDER'] },
  { code: 'GRIEVANCE', label: 'Complaints and grievances', description: 'Updates on complaints you have raised.', mandatory: true, lockedReason: LOCK_TRANSACTIONAL, roles: ['BORROWER', 'LENDER'] },
  { code: 'REGULATORY_NOTICES', label: 'Regulatory notices', description: 'Notices the platform must send by law.', mandatory: true, lockedReason: LOCK_TRANSACTIONAL, roles: ['BORROWER', 'LENDER'] },
  { code: 'PERIODIC_SUMMARIES', label: 'Monthly summaries', description: 'A monthly summary of your loans or investments.', mandatory: false, roles: ['BORROWER', 'LENDER'], defaults: { EMAIL: true, SMS: false, IN_APP: true } },
  { code: 'NEW_LISTING_ALERTS', label: 'New loan listings', description: 'Alerts when new listings are published — you still choose each loan yourself.', mandatory: false, roles: ['LENDER'], defaults: { EMAIL: false, SMS: false, IN_APP: true } },
  { code: 'PRODUCT_UPDATES', label: 'Product updates', description: 'New features and changes to the service.', mandatory: false, roles: ['BORROWER', 'LENDER'], defaults: { EMAIL: false, SMS: false, IN_APP: true } },
  { code: 'MARKETING', label: 'Offers and promotions', description: 'Promotional messages. Off unless you turn them on.', mandatory: false, roles: ['BORROWER', 'LENDER'], defaults: { EMAIL: false, SMS: false, IN_APP: false } },
];

const byCode = new Map(NOTIFICATION_CATEGORIES.map((c) => [c.code, c]));

export interface PreferenceChange { category: string; channel: string; enabled: boolean }

async function rows(db: DatabaseClient, authUserId: number) {
  const r = (await db.query(`SELECT category, channel, enabled FROM notification_preferences WHERE auth_user_id = $1;`, [authUserId])).rows;
  return new Map(r.map((x: any) => [`${x.category}|${x.channel}`, Boolean(x.enabled)]));
}

function effective(def: CategoryDef, ch: NotificationPrefChannel, stored: Map<string, boolean>) {
  if (def.mandatory) return true;
  const v = stored.get(`${def.code}|${ch}`);
  return v === undefined ? Boolean(def.defaults?.[ch]) : v;
}

export class NotificationPreferenceService {
  static async get(authUserId: number, role: Role, client?: DatabaseClient) {
    const db = client || (await PostgresConnectionManager.getClient());
    const stored = await rows(db, authUserId);
    const updated = (await db.query(`SELECT MAX(updated_at) AS t FROM notification_preferences WHERE auth_user_id = $1;`, [authUserId])).rows[0]?.t || null;
    return {
      channels: [...NOTIFICATION_CHANNELS],
      noticeVersion: PREFERENCES_NOTICE_VERSION,
      updatedAt: updated,
      categories: NOTIFICATION_CATEGORIES.filter((c) => c.roles.includes(role)).map((c) => ({
        code: c.code, label: c.label, description: c.description, mandatory: c.mandatory, lockedReason: c.lockedReason || null,
        channels: Object.fromEntries(NOTIFICATION_CHANNELS.map((ch) => [ch, effective(c, ch, stored)])),
      })),
    };
  }

  /** Applies only real changes (idempotent); each change is logged. Mandatory categories cannot be switched off. */
  static async update(authUserId: number, role: Role, changes: PreferenceChange[], source: 'SETTINGS_UI' | 'API') {
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > 60) throw new Error('INVALID_PREFERENCES: preferences must be a non-empty list (at most 60 entries).');
    for (const ch of changes) {
      const def = byCode.get(String(ch?.category));
      if (!def || !def.roles.includes(role)) throw new Error(`INVALID_PREFERENCES: unknown category '${String(ch?.category).slice(0, 40)}'.`);
      if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(String(ch.channel))) throw new Error(`INVALID_PREFERENCES: unknown channel '${String(ch.channel).slice(0, 20)}'.`);
      if (typeof ch.enabled !== 'boolean') throw new Error('INVALID_PREFERENCES: enabled must be true or false.');
      if (def.mandatory && ch.enabled === false) throw new Error(`MANDATORY_NOTIFICATION_LOCKED: '${def.label}' cannot be switched off. ${def.lockedReason}`);
    }
    const root = await PostgresConnectionManager.getClient();
    const run = async (c: DatabaseClient) => {
      const stored = await rows(c, authUserId);
      let changed = 0;
      for (const ch of changes) {
        const def = byCode.get(ch.category)!;
        if (def.mandatory) continue;
        const channel = ch.channel as NotificationPrefChannel;
        const current = effective(def, channel, stored);
        if (current === ch.enabled) continue;
        await c.query(
          `INSERT INTO notification_preferences (auth_user_id, category, channel, enabled, updated_at) VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
           ON CONFLICT (auth_user_id, category, channel) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = CURRENT_TIMESTAMP;`,
          [authUserId, def.code, channel, ch.enabled]);
        await c.query(
          `INSERT INTO notification_preference_events (auth_user_id, category, channel, previous_enabled, new_enabled, source, notice_version)
           VALUES ($1, $2, $3, $4, $5, $6, $7);`,
          [authUserId, def.code, channel, current, ch.enabled, source, PREFERENCES_NOTICE_VERSION]);
        stored.set(`${def.code}|${channel}`, ch.enabled);
        changed++;
      }
      return changed;
    };
    let changed: number;
    if (root.withTransaction) changed = await root.withTransaction(run);
    else {
      await root.query('BEGIN;');
      try { changed = await run(root); await root.query('COMMIT;'); } catch (e) { await root.query('ROLLBACK;').catch(() => {}); throw e; }
    }
    return { changed, preferences: await this.get(authUserId, role) };
  }
}

/**
 * The single check before sending a categorised message. Mandatory categories → always true.
 * Optional categories → the customer's choice, or the default (marketing: false). Unknown → error.
 */
export async function shouldSend(authUserId: number, category: string, channel: NotificationPrefChannel, client?: DatabaseClient): Promise<boolean> {
  const def = byCode.get(category);
  if (!def) throw new Error(`UNKNOWN_NOTIFICATION_CATEGORY: ${category}`);
  if (def.mandatory) return true;
  if (!(NOTIFICATION_CHANNELS as readonly string[]).includes(channel)) throw new Error(`UNKNOWN_NOTIFICATION_CHANNEL: ${channel}`);
  const db = client || (await PostgresConnectionManager.getClient());
  const r = (await db.query(`SELECT enabled FROM notification_preferences WHERE auth_user_id = $1 AND category = $2 AND channel = $3;`, [authUserId, category, channel])).rows[0];
  return r ? Boolean(r.enabled) : Boolean(def.defaults?.[channel]);
}
