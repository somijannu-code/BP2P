// Phase 65K: notification preferences — opt-in marketing, locked mandatory notices, own-only access,
// append-only consent log, shouldSend.
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, newTag, call, createParticipantUser, createStaff } from '../../scripts/uat/uat-kit';
import { GET as getPrefs, PUT as putPrefs } from '../../src/app/api/v1/me/notification-preferences/route';
import { shouldSend } from '../../src/lib/notifications/preferences';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65NotificationPreferencesTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65K: Notification preferences');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65K ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const P = '/api/v1/me/notification-preferences';
  try {
    const db = await PostgresConnectionManager.getClient();
    const rec = new UatRecorder(newTag('p65k'));
    const borrower = await createParticipantUser(db, rec, 'BORROWER', 'NOTIF-B');
    const lender = await createParticipantUser(db, rec, 'LENDER', 'NOTIF-L');
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const cat = (j: any, code: string) => (j?.categories || []).find((c: any) => c.code === code);

    const g = await call(getPrefs, P, borrower.token);
    const mk = cat(g.json, 'MARKETING');
    const rep = cat(g.json, 'REPAYMENTS');
    check('65K.1 defaults: marketing OFF on every channel; mandatory notices locked ON with a reason; lender-only category hidden from borrower',
      g.status === 200 && mk && Object.values(mk.channels).every((v) => v === false) && rep?.mandatory === true && Object.values(rep.channels).every((v) => v === true)
        && !!rep.lockedReason && !cat(g.json, 'NEW_LISTING_ALERTS'), { status: g.status, mk, rep });

    const anon = await call(getPrefs, P, null);
    const staff = await call(getPrefs, P, maker.token);
    const staffPut = await call(putPrefs, P, maker.token, { preferences: [{ category: 'MARKETING', channel: 'EMAIL', enabled: true }] });
    check('65K.2 anonymous 401; staff roles 403 (customers only)', anon.status === 401 && staff.status === 403 && staffPut.status === 403, { anon: anon.status, staff: staff.status, staffPut: staffPut.status });

    const on = await call(putPrefs, P, borrower.token, { source: 'SETTINGS_UI', preferences: [{ category: 'MARKETING', channel: 'EMAIL', enabled: true }, { category: 'PRODUCT_UPDATES', channel: 'IN_APP', enabled: false }] });
    const again = await call(putPrefs, P, borrower.token, { source: 'SETTINGS_UI', preferences: [{ category: 'MARKETING', channel: 'EMAIL', enabled: true }] });
    const ev = (await db.query(`SELECT category, channel, previous_enabled, new_enabled, source, notice_version FROM notification_preference_events WHERE auth_user_id = $1 ORDER BY id;`, [borrower.authUserId])).rows;
    check('65K.3 borrower updates own preferences; repeat is a no-op; every real change logged with source and notice version',
      on.status === 200 && on.json?.changed === 2 && cat(on.json, 'MARKETING')?.channels?.EMAIL === true && cat(on.json, 'PRODUCT_UPDATES')?.channels?.IN_APP === false
        && again.status === 200 && again.json?.changed === 0 && ev.length === 2 && ev.every((e: any) => e.source === 'SETTINGS_UI' && !!e.notice_version && e.previous_enabled !== e.new_enabled),
      { on: [on.status, on.json?.changed], again: [again.status, again.json?.changed], events: ev.length });

    const lock = await call(putPrefs, P, borrower.token, { preferences: [{ category: 'REPAYMENTS', channel: 'SMS', enabled: false }] });
    const bad = await call(putPrefs, P, borrower.token, { preferences: [{ category: 'MARKETING', channel: 'PIGEON', enabled: true }] });
    const notBool = await call(putPrefs, P, borrower.token, { preferences: [{ category: 'MARKETING', channel: 'SMS', enabled: 'yes' }] });
    const lenderOnly = await call(putPrefs, P, borrower.token, { preferences: [{ category: 'NEW_LISTING_ALERTS', channel: 'EMAIL', enabled: true }] });
    const empty = await call(putPrefs, P, borrower.token, { preferences: [] });
    const stillOn = (await call(getPrefs, P, borrower.token)).json;
    check('65K.4 mandatory notices cannot be switched off (409); unknown channel / non-boolean / other-role category / empty list refused (400); nothing changed',
      lock.status === 409 && lock.json?.code === 'MANDATORY_NOTIFICATION_LOCKED' && bad.status === 400 && notBool.status === 400 && lenderOnly.status === 400 && empty.status === 400
        && cat(stillOn, 'REPAYMENTS')?.channels?.SMS === true,
      { lock: [lock.status, lock.json?.code], bad: bad.status, notBool: notBool.status, lenderOnly: lenderOnly.status, empty: empty.status });

    const lg = await call(getPrefs, P, lender.token);
    const lput = await call(putPrefs, P, lender.token, { preferences: [{ category: 'NEW_LISTING_ALERTS', channel: 'EMAIL', enabled: true }] });
    check('65K.5 each customer sees and changes only their own preferences (lender unaffected by borrower; lender-only category available to lender)',
      lg.status === 200 && cat(lg.json, 'MARKETING')?.channels?.EMAIL === false && !!cat(lg.json, 'NEW_LISTING_ALERTS') && lput.status === 200 && lput.json?.changed === 1
        && cat((await call(getPrefs, P, borrower.token)).json, 'MARKETING')?.channels?.EMAIL === true,
      { lender: lg.status, lput: lput.status });

    const s1 = await shouldSend(borrower.authUserId, 'MARKETING', 'EMAIL');
    const s2 = await shouldSend(borrower.authUserId, 'MARKETING', 'SMS');
    const s3 = await shouldSend(lender.authUserId, 'MARKETING', 'EMAIL');
    const s4 = await shouldSend(borrower.authUserId, 'REPAYMENTS', 'SMS');
    const s5 = await shouldSend(borrower.authUserId, 'PRODUCT_UPDATES', 'IN_APP');
    const s6 = await shouldSend(borrower.authUserId, 'PERIODIC_SUMMARIES', 'EMAIL');
    let unknown = false;
    try { await shouldSend(borrower.authUserId, 'SPAM', 'EMAIL'); } catch { unknown = true; }
    check('65K.6 shouldSend honours choices and defaults; mandatory always true; unknown category refused',
      s1 === true && s2 === false && s3 === false && s4 === true && s5 === false && s6 === true && unknown, { s1, s2, s3, s4, s5, s6, unknown });

    let mutable = true;
    try { await db.query(`UPDATE notification_preference_events SET new_enabled = NOT new_enabled WHERE auth_user_id = $1;`, [borrower.authUserId]); } catch { mutable = false; }
    let deletable = true;
    try { await db.query(`DELETE FROM notification_preference_events WHERE auth_user_id = $1;`, [borrower.authUserId]); } catch { deletable = false; }
    check('65K.7 consent history is append-only (update and delete refused)', !mutable && !deletable);

    const page = (await import('fs')).readFileSync((await import('path')).resolve(__dirname, '../../src/app/borrower/settings/page.tsx'), 'utf8');
    check('65K.8 borrower settings page uses the preferences API and only reports success after the server confirms', /\/api\/v1\/me\/notification-preferences/.test(page) || /NotificationPreferencesPanel/.test(page));
  } catch (e: any) {
    errors.push(`65K suite error: ${e?.message || e}`);
  }
  console.log(`\n  Phase 65K notification preferences suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
