// Phase 89B: the rules for the mobile number outside the "change it with a code" flow.
import { NextResponse } from 'next/server';
import { assertContactChangeAllowed } from '@/lib/compliance/account-blocks';
import { normalizeIndianMobile } from '@/lib/validation/indian-mobile';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

/** False until migration 076 is applied: where a number came from can't be recorded yet. */
async function sourceColumnsReady(db: Db): Promise<boolean> {
  return (await db.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'participants' AND column_name = 'mobile_source';`)).rows.length > 0;
}

/** The customer typed this number (at sign-up or in onboarding). It stays unconfirmed until a code proves it. */
export async function recordMobileSource(db: Db, participantId: string | number, source: 'SIGN_UP' | 'ONBOARDING'): Promise<void> {
  if (!(await sourceColumnsReady(db))) return;
  await db.query(`UPDATE participants SET mobile_source = $1, mobile_confirmed_at = NULL WHERE id = $2;`, [source, String(participantId)]);
}

/**
 * Saves the number typed in onboarding. A number already confirmed with a code is never replaced here.
 * The refusal does not say that another customer has the number.
 */
export async function saveOnboardingMobile(db: Db, authUserId: number, participantId: number | null, mobile: string): Promise<void> {
  const pid = participantId ?? (await db.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [authUserId])).rows[0]?.participant_id;
  if (!pid) return;
  const now = (await db.query(`SELECT mobile_number, to_jsonb(p)->>'mobile_confirmed_at' AS confirmed_at FROM participants p WHERE id = $1 FOR UPDATE;`, [String(pid)])).rows[0];
  if (!now) return;
  if (now.mobile_number === mobile) {
    if (!now.confirmed_at) await recordMobileSource(db, String(pid), 'ONBOARDING');
    return;
  }
  if (now.confirmed_at) throw new Error('VALIDATION_ERROR: Your mobile number is already confirmed. To change it, open your profile and use Contact and bank details.');
  await assertContactChangeAllowed(db as any, { participantId: String(pid) });
  const refused = 'VALIDATION_ERROR: We could not use this mobile number. Check it, or enter a different one. If it is your number, contact support.';
  if ((await db.query(`SELECT 1 FROM participants WHERE mobile_number = $1 AND id <> $2 LIMIT 1;`, [mobile, String(pid)])).rows.length) throw new Error(refused);
  try {
    await db.query(`UPDATE participants SET mobile_number = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2;`, [mobile, String(pid)]);
  } catch (e: any) {
    if (e?.code === '23505' || String(e?.message || '').includes('participants_mobile_number_key')) throw new Error(refused);
    throw e;
  }
  await recordMobileSource(db, String(pid), 'ONBOARDING');
  await db.query(
    `INSERT INTO auth_audit_events (auth_user_id, event_type, outcome, actor_role, details_json) SELECT id, 'MOBILE_CHANGED_IN_ONBOARDING', 'SUCCESS', role, $2::jsonb FROM auth_users WHERE id = $1;`,
    [authUserId, JSON.stringify({ hadNumber: Boolean(now.mobile_number), lastDigits: mobile.slice(-2) })]);
}

/** For the profile save: a 400 response when the request tries to change the mobile, otherwise null. */
export async function refuseMobileChange(db: Db, participantId: string | number | bigint, phone: unknown): Promise<NextResponse | null> {
  if (phone === undefined || phone === null || String(phone).trim() === '') return null;
  const typed = normalizeIndianMobile(String(phone));
  if (!typed) return NextResponse.json({ success: false, code: 'VALIDATION_ERROR', error: 'Enter a valid 10-digit Indian mobile number.' }, { status: 400 });
  const onFile = (await db.query(`SELECT mobile_number FROM participants WHERE id = $1;`, [String(participantId)])).rows[0]?.mobile_number || null;
  if (onFile === typed) return null;
  return NextResponse.json(
    { success: false, code: 'USE_CONTACT_CHANGE', error: 'To change your mobile number, use Contact and bank details in your profile. We confirm the new number with a code.' },
    { status: 400 }
  );
}
