// =============================================================================
// Phase 75: a customer's saved language (participants.preferred_language, migration 065).
// Works before migration 065 is applied: reads fall back to English and writes report
// `persisted: false` instead of failing, so the cookie-based choice still works.
// =============================================================================
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { normaliseLang, type Lang } from './index';

async function hasColumn(db: DatabaseClient): Promise<boolean> {
  try {
    const r = await db.query<any>(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'participants' AND column_name = 'preferred_language' LIMIT 1;`
    );
    return r.rows.length > 0;
  } catch {
    return false;
  }
}

/** Saved language for a participant; English when unknown. Never throws. */
export async function languageForParticipant(participantId: string | number | bigint | null | undefined, client?: DatabaseClient): Promise<Lang> {
  try {
    if (participantId === null || participantId === undefined || String(participantId).trim() === '') return 'en';
    const db = client || (await PostgresConnectionManager.getClient());
    if (!(await hasColumn(db))) return 'en';
    const r = await db.query<any>(`SELECT preferred_language FROM participants WHERE id = $1;`, [String(participantId)]);
    return normaliseLang(r.rows[0]?.preferred_language);
  } catch {
    return 'en';
  }
}

/** Participant behind a borrower/lender login, or null. */
async function participantOf(db: DatabaseClient, authUserId: number): Promise<string | null> {
  const r = await db.query<any>(`SELECT participant_id FROM auth_users WHERE id = $1 AND role IN ('BORROWER', 'LENDER');`, [authUserId]);
  return r.rows[0]?.participant_id ? String(r.rows[0].participant_id) : null;
}

export async function getLanguageForUser(authUserId: number, client?: DatabaseClient): Promise<{ language: Lang; persisted: boolean }> {
  const db = client || (await PostgresConnectionManager.getClient());
  const pid = await participantOf(db, authUserId);
  if (!pid || !(await hasColumn(db))) return { language: 'en', persisted: false };
  return { language: await languageForParticipant(pid, db), persisted: true };
}

export async function setLanguageForUser(authUserId: number, language: unknown, client?: DatabaseClient): Promise<{ language: Lang; persisted: boolean }> {
  const raw = String(language ?? '').trim().toLowerCase();
  if (raw !== 'en' && raw !== 'hi') throw new Error('INVALID_LANGUAGE: language must be "en" or "hi".');
  const lang = normaliseLang(raw);
  const db = client || (await PostgresConnectionManager.getClient());
  const pid = await participantOf(db, authUserId);
  if (!pid || !(await hasColumn(db))) return { language: lang, persisted: false };
  await db.query(`UPDATE participants SET preferred_language = $1 WHERE id = $2;`, [lang, pid]);
  return { language: lang, persisted: true };
}
