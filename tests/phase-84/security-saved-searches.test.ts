// Phase 84 — customer account security, lender saved searches / watchlist / alerts, diversification.
// Fresh PGlite with all migrations; synthetic sandbox data only.
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { MigrationRunner } from '../../src/db/migrate';
import { hashPassword } from '../../src/lib/auth/staging-auth-service';
import { AccountSecurityService, alertIfNewDevice, describeDevice, maskIp, sessionRef } from '../../src/lib/auth/account-security';
import { TotpMfa } from '../../src/lib/auth/totp';
import { normaliseCriteria, listingMatches, SavedSearchService, WatchlistService, MAX_SAVED_SEARCHES } from '../../src/lib/lender/saved-searches';
import { diversification } from '../../src/lib/lender/diversification';
import { LIFECYCLE_TEMPLATES } from '../../src/lib/notifications/lifecycle';
import { LIFECYCLE_TEMPLATES_HI } from '../../src/lib/notifications/lifecycle-hi';

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export async function runPhase84Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => unknown | Promise<unknown>) => {
    try {
      const ok = await fn();
      if (ok === false) throw new Error('assertion returned false');
      passed++;
      console.log(`  ✅ ${name}`);
    } catch (e: any) {
      failed++;
      errors.push(`${name}: ${e?.message || e}`);
      console.log(`  ❌ ${name}: ${e?.message || e}`);
    }
  };
  const throwsCode = async (fn: () => Promise<unknown>, code: string) => {
    try { await fn(); return false; } catch (e: any) { return String(e?.message || '').startsWith(`${code}:`); }
  };

  console.log('\n🔐 Phase 84 — account security, saved searches, diversification');
  const db: any = new PGlite();
  await new MigrationRunner(db, path.join(ROOT, 'src/db/migrations')).migrate();

  const PW = 'Sandbox-Pass-2026';
  const mkUser = async (n: number, role: string) => {
    const p = await db.query(`INSERT INTO participants (participant_type, mobile_number, email, status) VALUES ($1, $2, $3, 'ACTIVE') RETURNING id;`,
      [role === 'LENDER' ? 'INDIVIDUAL_LENDER' : role === 'BORROWER' ? 'BORROWER' : 'EMPLOYEE', `90000000${n}${n}`, `p84.${n}@sandbox.test`]);
    const { hash, salt } = hashPassword(PW);
    const a = await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, email_verified, status) VALUES ($1, $2, $3, $4, $5, TRUE, 'ACTIVE') RETURNING id;`,
      [`p84.${n}@sandbox.test`, hash, salt, role, p.rows[0].id]);
    return { pid: String(p.rows[0].id), uid: Number(a.rows[0].id) };
  };
  const mkSession = async (uid: number, id: string, ua: string, ip = '203.0.113.7') =>
    db.query(`INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, expires_at, ip_address, user_agent)
              VALUES ($1, $2, '1', 'LENDER', 'x', NOW() + INTERVAL '1 hour', $3, $4);`, [id, uid, ip, ua]);
  const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

  const L = await mkUser(1, 'LENDER');
  const B = await mkUser(2, 'BORROWER');
  const S = await mkUser(3, 'ADMIN');
  const svc = new AccountSecurityService(db);
  await mkSession(L.uid, 'sess-current-aaaaaaaa', CHROME_MAC);
  await mkSession(L.uid, 'sess-phone-bbbbbbbb', SAFARI_IPHONE, '2001:db8:85a3::8a2e:370:7334');
  await mkSession(L.uid, 'sess-old-cccccccc', SAFARI_IPHONE);

  // ---- helpers -------------------------------------------------------------------------------------
  await check('P84-01 device names are plain words; IPs are masked; session refs are short hashes', () =>
    describeDevice(CHROME_MAC) === 'Chrome on macOS' && describeDevice(SAFARI_IPHONE) === 'Safari on iOS' && describeDevice(null) === 'Unknown device'
    && maskIp('203.0.113.7') === '203.0.x.x' && maskIp('::1') === 'Local' && maskIp('::ffff:203.0.113.7') === '203.0.x.x' && maskIp('2001:db8:85a3::1') === '2001:db8:…' && maskIp('') === 'Unknown'
    && /^[0-9a-f]{16}$/.test(sessionRef('abc')) && sessionRef('abc') !== 'abc');

  // ---- overview ------------------------------------------------------------------------------------
  await check('P84-02 overview lists own active sessions without session ids, marks this device', async () => {
    const o = await svc.overview(L.uid, 'sess-current-aaaaaaaa');
    const json = JSON.stringify(o);
    return o.sessions.length === 3 && o.sessions.filter((s) => s.current).length === 1 && !json.includes('sess-') && !json.includes('203.0.113.7') && o.twoStepEnabled === false;
  });
  await check('P84-03 staff accounts are refused (staff MFA is admin-managed)', () => throwsCode(() => svc.overview(S.uid, null), 'STAFF_ACCOUNT'));

  // ---- sign out --------------------------------------------------------------------------------------
  await check('P84-04 sign out one session by ref; unknown ref is refused', async () => {
    const r = await svc.signOutSession(L.uid, 'sess-current-aaaaaaaa', sessionRef('sess-old-cccccccc'));
    const revoked = (await db.query(`SELECT revoked_at FROM auth_sessions WHERE session_id = 'sess-old-cccccccc'`)).rows[0].revoked_at;
    return r.signedOutCurrent === false && !!revoked && (await throwsCode(() => svc.signOutSession(L.uid, null, '0000000000000000'), 'INVALID_SESSION'));
  });
  await check('P84-05 another user cannot sign out my session', async () =>
    throwsCode(() => svc.signOutSession(B.uid, null, sessionRef('sess-phone-bbbbbbbb')), 'INVALID_SESSION'));

  // ---- password --------------------------------------------------------------------------------------
  await check('P84-06 wrong current password is refused and audited; weak and same passwords refused', async () => {
    const wrong = await throwsCode(() => svc.changePassword({ authUserId: L.uid, currentSessionId: 'sess-current-aaaaaaaa', currentPassword: 'nope', newPassword: 'New-Sandbox-2027' }), 'WRONG_PASSWORD');
    const weak = await throwsCode(() => svc.changePassword({ authUserId: L.uid, currentSessionId: 'sess-current-aaaaaaaa', currentPassword: PW, newPassword: 'short' }), 'WEAK_PASSWORD');
    const same = await throwsCode(() => svc.changePassword({ authUserId: L.uid, currentSessionId: 'sess-current-aaaaaaaa', currentPassword: PW, newPassword: PW }), 'SAME_PASSWORD');
    const audited = (await db.query(`SELECT COUNT(*)::int n FROM auth_audit_events WHERE auth_user_id = $1 AND event_type = 'PASSWORD_CHANGE_DENIED'`, [L.uid])).rows[0].n;
    return wrong && weak && same && audited === 1;
  });
  await check('P84-07 password change keeps this session, signs out the others, alerts the customer', async () => {
    const r = await svc.changePassword({ authUserId: L.uid, currentSessionId: 'sess-current-aaaaaaaa', currentPassword: PW, newPassword: 'New-Sandbox-2027' });
    const active = (await db.query(`SELECT session_id FROM auth_sessions WHERE auth_user_id = $1 AND revoked_at IS NULL`, [L.uid])).rows.map((x: any) => x.session_id);
    const alert = (await db.query(`SELECT category FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE 'PASSWORD_CHANGED:%'`, [L.pid])).rows;
    return r.otherSessionsSignedOut === 1 && active.length === 1 && active[0] === 'sess-current-aaaaaaaa' && alert.length === 1 && alert[0].category === 'SECURITY';
  });

  // ---- two-step ----------------------------------------------------------------------------------------
  let secret = '';
  await check('P84-08 two-step: start keeps it off until a valid code confirms it', async () => {
    const s1 = await svc.startTwoStep(L.uid);
    secret = s1.secret;
    const before = (await db.query(`SELECT mfa_enabled FROM auth_users WHERE id = $1`, [L.uid])).rows[0].mfa_enabled;
    const bad = await throwsCode(() => svc.confirmTwoStep(L.uid, null, '000000'), 'INVALID_CODE');
    await svc.confirmTwoStep(L.uid, null, TotpMfa.generateCode(secret));
    const after = (await db.query(`SELECT mfa_enabled FROM auth_users WHERE id = $1`, [L.uid])).rows[0].mfa_enabled;
    return before === false && bad && after === true && s1.otpauthUri.startsWith('otpauth://totp/') && (await svc.overview(L.uid, null)).twoStepEnabled;
  });
  await check('P84-09 two-step off needs the password and a current code', async () => {
    const noPw = await throwsCode(() => svc.disableTwoStep({ authUserId: L.uid, currentSessionId: null, password: 'x', code: TotpMfa.generateCode(secret) }), 'WRONG_PASSWORD');
    const noCode = await throwsCode(() => svc.disableTwoStep({ authUserId: L.uid, currentSessionId: null, password: 'New-Sandbox-2027', code: '000000' }), 'INVALID_CODE');
    await svc.disableTwoStep({ authUserId: L.uid, currentSessionId: null, password: 'New-Sandbox-2027', code: TotpMfa.generateCode(secret) });
    const row = (await db.query(`SELECT mfa_enabled, mfa_totp_secret FROM auth_users WHERE id = $1`, [L.uid])).rows[0];
    return noPw && noCode && row.mfa_enabled === false && row.mfa_totp_secret === null;
  });
  await check('P84-10 activity shows sign-in security events only for this user', async () => {
    const o = await svc.overview(L.uid, null);
    const events = o.activity.map((a) => a.event);
    return events.includes('PASSWORD_CHANGED') && events.includes('TWO_STEP_ENABLED') && events.includes('TWO_STEP_DISABLED') && !JSON.stringify(o.activity).includes('203.0.113.7');
  });

  // ---- new-device alert --------------------------------------------------------------------------------
  await check('P84-11 new-device alert: none on first sign-in or a known device; one for a new device', async () => {
    const first = await mkUser(4, 'BORROWER');
    await mkSession(first.uid, 'first-session-1111', CHROME_MAC);
    await alertIfNewDevice(db, { authUserId: first.uid, sessionId: 'first-session-1111', role: 'BORROWER', userAgent: CHROME_MAC });
    await mkSession(first.uid, 'second-session-2222', CHROME_MAC);
    await alertIfNewDevice(db, { authUserId: first.uid, sessionId: 'second-session-2222', role: 'BORROWER', userAgent: CHROME_MAC });
    const none = (await db.query(`SELECT COUNT(*)::int n FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE 'NEW_DEVICE_SIGN_IN:%'`, [first.pid])).rows[0].n;
    await mkSession(first.uid, 'third-session-3333', SAFARI_IPHONE);
    await alertIfNewDevice(db, { authUserId: first.uid, sessionId: 'third-session-3333', role: 'BORROWER', userAgent: SAFARI_IPHONE });
    const one = (await db.query(`SELECT message AS body FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE 'NEW_DEVICE_SIGN_IN:%'`, [first.pid])).rows;
    return none === 0 && one.length === 1 && one[0].body.includes('Safari on iOS') && !one[0].body.includes('third-session');
  });

  // ---- saved searches ------------------------------------------------------------------------------------
  await check('P84-12 criteria: unknown keys dropped, ranges validated, ALL means no filter', () => {
    const c = normaliseCriteria({ riskGrade: 'GRADE_A', tenureMonths: '12', minRateBps: 1200, purposeCategory: 'ALL', autoInvest: true, sql: "'; DROP" });
    const bad = (() => { try { normaliseCriteria({ minRateBps: 2000, maxRateBps: 1000 }); return false; } catch (e: any) { return /INVALID_CRITERIA/.test(e.message); } })();
    const badGrade = (() => { try { normaliseCriteria({ riskGrade: 'GRADE_Z' }); return false; } catch { return true; } })();
    return JSON.stringify(c) === JSON.stringify({ riskGrade: 'GRADE_A', tenureMonths: 12, minRateBps: 1200 }) && bad && badGrade;
  });
  await check('P84-13 matching uses every saved filter', () => {
    const l = { riskGrade: 'GRADE_A', tenureMonths: 12, rateBps: 1400, amountPaise: 2500000, incomeBracket: null, purposeCategory: 'Medical Emergency' };
    return listingMatches({ riskGrade: 'GRADE_A', tenureMonths: 12, minRateBps: 1200 }, l)
      && !listingMatches({ riskGrade: 'GRADE_B' }, l) && !listingMatches({ maxRateBps: 1300 }, l)
      && !listingMatches({ incomeBracket: '₹50,000 - ₹75,000' }, l) && listingMatches({}, l);
  });
  await check('P84-14 save, list, alerts toggle, delete — own searches only; limit enforced', async () => {
    const s1 = await SavedSearchService.create(db, L.pid, { name: ' Grade A ', criteria: { riskGrade: 'GRADE_A' } });
    const empty = await throwsCode(() => SavedSearchService.create(db, L.pid, { name: 'x', criteria: {} }), 'EMPTY_SEARCH');
    const other = await throwsCode(() => SavedSearchService.setAlerts(db, B.pid, s1.id, false), 'NOT_FOUND');
    const off = await SavedSearchService.setAlerts(db, L.pid, s1.id, false);
    for (let i = 1; i < MAX_SAVED_SEARCHES; i++) await SavedSearchService.create(db, L.pid, { name: `s${i}`, criteria: { tenureMonths: 12 } });
    const full = await throwsCode(() => SavedSearchService.create(db, L.pid, { name: 'one more', criteria: { tenureMonths: 6 } }), 'TOO_MANY_SEARCHES');
    await SavedSearchService.remove(db, L.pid, s1.id);
    const list = await SavedSearchService.list(db, L.pid);
    return s1.name === 'Grade A' && s1.alertsEnabled && empty && other && off.alertsEnabled === false && full && list.length === MAX_SAVED_SEARCHES - 1 && !list.some((x) => x.id === s1.id);
  });
  await check('P84-15 watchlist refuses listings that do not exist', async () =>
    (await throwsCode(() => WatchlistService.add(db, L.pid, '999999'), 'NOT_FOUND')) && (await WatchlistService.list(db, L.pid)).length === 0);

  // ---- Model A and wiring --------------------------------------------------------------------------------
  await check('P84-16 Model A: saved searches never touch commitments; alerts say the lender still chooses', () => {
    const src = read('src/lib/lender/saved-searches.ts');
    const t = LIFECYCLE_TEMPLATES.LISTING_MATCHES_SEARCH;
    return !/lender-commitment|commitments|investments\/commit|INSERT INTO lender_commitments/i.test(src.replace(/\/\/.*$/gm, ''))
      && t.pref === 'NEW_LISTING_ALERTS' && /nothing is invested unless you choose it and confirm/.test(t.body({ entityKey: 'x', reference: '#1' }));
  });
  await check('P84-17 alert hook runs after a listing is published', () =>
    /listingPublished[\s\S]{0,700}alertLendersForListing\(c, l\.id\)/.test(read('src/lib/notifications/lifecycle-hooks.ts')));
  await check('P84-18 login triggers the new-device check without throwing', () =>
    /await alertIfNewDevice\(db, \{/.test(read('src/app/api/v1/auth/login/route.ts'))
      && /catch \(e: any\)/.test(read('src/lib/auth/account-security.ts').split('export async function alertIfNewDevice')[1] || ''));
  await check('P84-19 security routes: customer roles, CSRF on POST, rate-limited password and code checks', () => {
    const r = read('src/app/api/v1/me/security/route.ts');
    return r.includes("requireExactRole(auth, ['BORROWER', 'LENDER'])") && r.includes('requireCsrfForCookieMutation') && r.includes('TOO_MANY_ATTEMPTS') && !/session_id/.test(r);
  });
  await check('P84-20 saved-search and watchlist routes: lender only, CSRF on writes, lender id from session', () => {
    const a = read('src/app/api/v1/lender/saved-searches/route.ts');
    const b = read('src/app/api/v1/lender/watchlist/route.ts');
    return [a, b].every((s) => (s.match(/requireCsrfForCookieMutation/g) || []).length >= 2 && s.includes('lenderOnly(') && s.includes('ctx.lenderId') && !/body\??\.lenderId/.test(s));
  });
  await check('P84-21 every new notification has Hindi and uses the SECURITY or alert category', () =>
    (['LISTING_MATCHES_SEARCH', 'PASSWORD_CHANGED', 'TWO_STEP_ENABLED', 'TWO_STEP_DISABLED', 'NEW_DEVICE_SIGN_IN'] as const).every((e) => !!(LIFECYCLE_TEMPLATES_HI as any)[e])
    && ['PASSWORD_CHANGED', 'TWO_STEP_ENABLED', 'TWO_STEP_DISABLED', 'NEW_DEVICE_SIGN_IN'].every((e) => (LIFECYCLE_TEMPLATES as any)[e].inApp === 'SECURITY' && (LIFECYCLE_TEMPLATES as any)[e].pref === 'ACCOUNT_SECURITY'));

  // ---- diversification ----------------------------------------------------------------------------------
  await check('P84-22 diversification: shares of outstanding principal, factual notes, closed loans ignored', () => {
    const rows = [
      { agreementId: '1', borrowerCode: 'B1', riskGrade: 'GRADE_A', purpose: 'Medical Emergency', outstandingPrincipalPaise: '600000', status: 'ON_TIME' },
      { agreementId: '2', borrowerCode: 'B2', riskGrade: 'GRADE_B', purpose: 'Medical Emergency', outstandingPrincipalPaise: '300000', status: 'OVERDUE' },
      { agreementId: '3', borrowerCode: 'B3', riskGrade: null, purpose: null, outstandingPrincipalPaise: '100000', status: 'ON_TIME' },
      { agreementId: '4', borrowerCode: 'B4', riskGrade: 'GRADE_A', purpose: 'X', outstandingPrincipalPaise: '0', status: 'ON_TIME' },
    ];
    const d = diversification(rows);
    const empty = diversification([]);
    return d.activeLoans === 3 && d.outstandingPaise === '1000000' && d.largestShareBps === 6000 && d.largestBorrowerCode === 'B1'
      && d.top5ShareBps === 10000 && d.byGrade[0].key === 'GRADE_A' && d.byGrade.some((s) => s.key === 'NOT_GRADED')
      && d.notes.some((n) => n.code === 'LARGEST_SHARE' && n.pct === '60') && d.notes.some((n) => n.code === 'BEHIND_ON_PAYMENTS' && n.pct === '30.0')
      && empty.activeLoans === 0 && empty.notes.length === 0;
  });
  await check('P84-23 diversification is information only (no suggested loans or amounts)', () => {
    const src = read('src/lib/lender/diversification.ts') + read('src/components/lender/DiversificationPanel.tsx');
    return !/recommend|you should|invest more|suggested|top up/i.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''));
  });
  await check('P84-24 migration 069 is additive and keeps every earlier notification category', () => {
    const sql = read('src/db/migrations/069_lender_saved_searches_and_security_alerts.sql');
    return /CREATE TABLE IF NOT EXISTS lender_saved_searches/.test(sql) && /CREATE TABLE IF NOT EXISTS lender_watchlist/.test(sql)
      && ['APPLICATION', 'UNDERWRITING', 'MARKETPLACE', 'INVESTMENT', 'COMPLIANCE', 'AGREEMENT', 'FUNDING', 'REPAYMENT', 'SERVICING', 'SECURITY'].every((c) => sql.includes(`'${c}'`))
      && !/DROP TABLE|DELETE FROM|TRUNCATE/i.test(sql);
  });

  await db.close?.();
  console.log(`\n  Phase 84 suite: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}
