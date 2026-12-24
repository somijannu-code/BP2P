// Phase 89B — customers change their own mobile, email and bank account. Runs through the real route handlers on
// the shared PGlite database with synthetic accounts. No provider is configured, so codes are read where staff
// would read them in the sandbox: the encrypted outbox. Nothing here makes a network call.
import * as fs from 'fs';
import * as path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { OnboardingService } from '../../src/lib/onboarding/onboarding-service';
import { SecurityRateLimiter } from '../../src/lib/security/rate-limiter';
import { SecurityCrypto } from '../../src/lib/security/crypto';
import { listSandboxEmails } from '../../src/lib/notifications/sandbox-outbox';
import { LIFECYCLE_TEMPLATES } from '../../src/lib/notifications/lifecycle';
import { LIFECYCLE_TEMPLATES_HI } from '../../src/lib/notifications/lifecycle-hi';
import { resolvePayoutAccount } from '../../src/lib/banking/payout-account';
import { contactOverview, startContactChange } from '../../src/lib/customer/contact-change';
import { blockCustomer } from '../../src/lib/compliance/account-blocks';
import { saveOnboardingMobile } from '../../src/lib/customer/profile-mobile';
import { bankOverview, requestBankChange, runDueBankChanges } from '../../src/lib/customer/bank-change';
import { DisbursementService } from '../../src/lib/disbursement/disbursement-service';
import { LenderPayinService } from '../../src/lib/funding/payin-service';
import { buildServicingRegister, summarizeRegister } from '../../src/lib/bcp/servicing-register';
import { GET as getDetails, POST as postContact } from '../../src/app/api/v1/me/contact-details/route';
import { POST as postBank } from '../../src/app/api/v1/me/bank-account/route';
import { GET as getLenderProfile } from '../../src/app/api/v1/lender/profile/route';
import { verifiedBank } from '../../src/lib/collections/collection-service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const PW = 'Sandbox-Pass-2026';
const OLD_ACCT = '50100099990001';
const NEW_ACCT = '30200011112222';

const digits = () => `7${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

export async function runPhase89BContactChangeTests(): Promise<SuiteResult> {
  console.log('\n📇 Phase 89B — customer contact and bank changes');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => unknown | Promise<unknown>) => {
    try {
      const r = await fn();
      if (r !== true) throw new Error(typeof r === 'string' ? r : `got ${JSON.stringify(r)?.slice(0, 400)}`);
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (e: any) {
      failed++;
      errors.push(`${name}: ${e?.message || e}`);
      console.log(`  ✗ ${name}: ${e?.message || e}`);
    }
  };
  const env = { fin: process.env.FINANCIAL_ENVIRONMENT, app: process.env.APP_ENV };
  process.env.FINANCIAL_ENVIRONMENT = 'sandbox';

  const db = await PostgresConnectionManager.getClient();
  const auth = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  interface Person { uid: number; pid: string; email: string; token: string; mobile: string | null }
  const signUp = async (role: 'BORROWER' | 'LENDER', label: string, mobile?: string): Promise<Person> => {
    const email = `p89b.${label}.${tag}@sandbox.test`;
    const r = await auth.registerCustomer({ email, password: PW, role, emailVerified: true, mobileNumber: mobile });
    const l = await auth.login({ email, password: PW });
    return { uid: r.user.id, pid: String(r.user.participant_id), email, token: l.token!, mobile: mobile || null };
  };
  const giveBank = async (p: Person, legalName: string) => {
    await db.query(
      `INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
       VALUES ($1, $2, 'ABCDE****F', decode('00', 'hex'), 'XXXX-XXXX-1234', 'hash', 'ref', $3, '1990-01-01');`, [p.pid, `p89b-${p.pid}-${tag}`, legalName]);
    await db.query(
      `INSERT INTO verification_cases (auth_user_id, participant_id, verification_type, provider_name, status, input_identifier_masked, blind_index, encrypted_data, normalized_result, completed_at)
       VALUES ($1, $2, 'BANK_ACCOUNT', 'SANDBOX_PENNY_DROP_MOCK', 'VERIFIED', $3, $4, $5, $6, CURRENT_TIMESTAMP);`,
      [p.uid, p.pid, `XXXX-XXXX-${OLD_ACCT.slice(-4)}`, SecurityCrypto.generateBlindIndex(OLD_ACCT), JSON.stringify(SecurityCrypto.encrypt(OLD_ACCT)), JSON.stringify({ ifscCode: 'HDFC0000123', status: 'SUCCESS' })]);
  };
  const req = async (handler: any, url: string, token: string | null, body?: unknown, cookie = false) => {
    SecurityRateLimiter.reset(`account-security:${-1}`);
    const r = new NextRequest(new URL(url, 'http://localhost:3000'), {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'content-type': 'application/json', ...(token ? (cookie ? { cookie: `bankscart_session=${token}` } : { authorization: `Bearer ${token}` }) : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const res: Response = await handler(r);
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text), cache: res.headers.get('cache-control') };
  };
  const contact = (p: Person, body: unknown) => req(postContact, '/api/v1/me/contact-details', p.token, body);
  const bank = (p: Person, body: unknown) => req(postBank, '/api/v1/me/bank-account', p.token, body);
  const details = (p: Person) => req(getDetails, '/api/v1/me/contact-details', p.token);
  const inbox = (to: string) => listSandboxEmails(db as any, { recipient: to, limit: 20 });
  const codeFor = async (to: string) => (/\b(\d{6})\b/.exec((await inbox(to)).find((m) => m.templateCode.endsWith('CONTACT_CHANGE_CODE'))?.bodyText || '') || [])[1] || '';
  const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  const participant = async (p: Person) => (await db.query<any>(`SELECT mobile_number, mobile_source, mobile_confirmed_at, email FROM participants WHERE id = $1;`, [p.pid])).rows[0];
  const audits = async (p: Person, type: string) => (await db.query<any>(`SELECT outcome, details_json FROM auth_audit_events WHERE auth_user_id = $1 AND event_type = $2 ORDER BY id;`, [p.uid, type])).rows;
  const alerts = async (p: Person, key: string) => (await db.query<any>(`SELECT title, message, action_url FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE $2;`, [p.pid, `${key}:%`])).rows;
  /** Lets the 24 hours pass for this customer's waiting change. */
  const wait24h = (p: Person) => db.query(`UPDATE bank_account_changes SET requested_at = requested_at - INTERVAL '25 hours', effective_at = effective_at - INTERVAL '25 hours' WHERE participant_id = $1 AND status = 'WAITING';`, [p.pid]);

  try {
    // ---- Migration 076: carrying over typed numbers and marking invented ones ------------------------------------
    await check('89B.01 the migration carries typed numbers over, keeps customer-changed ones, and marks invented ones unconfirmed without deleting them', async () => {
      const old: any = new PGlite();
      const dir = path.join(ROOT, 'src/db/migrations');
      const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'p89b-mig-'));
      for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql') && x < '072')) fs.copyFileSync(path.join(dir, f), path.join(tmp, f));
      await new MigrationRunner(old, tmp).migrate();
      const mk = async (n: number, stored: string | null, typed: string | null) => {
        await old.query(`INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES ($1, 'BORROWER', $2, $3, 'ACTIVE');`, [n, stored, `m${n}@sandbox.test`]);
        await old.query(`INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status) VALUES ($1, $2, 'x', 'x', 'BORROWER', $1, 'ACTIVE');`, [n, `m${n}@sandbox.test`]);
        if (typed) await old.query(`INSERT INTO onboarding_progress (auth_user_id, selected_role, state, step_data) VALUES ($1, 'BORROWER', 'PROFILE_COMPLETED', $2);`, [n, JSON.stringify({ mobileNumber: typed, basicProfile: { mobileNumber: typed } })]);
      };
      await mk(9001, '9912345678', '7000000001'); // invented; typed another
      await mk(9002, '9812345679', null); //          invented; nobody typed one
      await mk(9003, null, '7000000003'); //          none; typed one
      await mk(9004, '7000000004', '7000000004'); //  the typed one already stored
      await mk(9005, '7000000005', '7000000055'); //  customer later used a different real number: keep it
      await mk(9006, '9912345680', '7000000004'); //  typed a number someone else holds: leave alone
      await mk(9007, '9912345681', '7000000077'); //  changed in Profile after the owner's fix: keep it
      await old.query(`INSERT INTO auth_audit_events (event_type, auth_user_id, outcome) VALUES ('MOBILE_NUMBER_CHANGED', 9007, 'SUCCESS');`);
      const sql = read('src/db/migrations/076_customer_contact_and_bank_changes.sql');
      await old.exec(sql);
      await old.exec(sql); // safe to run twice
      const rows = (await old.query(`SELECT id::int AS id, mobile_number, mobile_source, mobile_confirmed_at FROM participants WHERE id BETWEEN 9001 AND 9007 ORDER BY id;`)).rows;
      const carried = (await old.query(`SELECT details_json::text AS d FROM auth_audit_events WHERE event_type = 'MOBILE_NUMBER_CARRIED_OVER';`)).rows;
      await old.close();
      fs.rmSync(tmp, { recursive: true, force: true });
      const got = rows.map((r: any) => `${r.id}:${r.mobile_number}:${r.mobile_source}`).join(' ');
      const want = '9001:7000000001:ONBOARDING 9002:9812345679:UNKNOWN 9003:7000000003:ONBOARDING 9004:7000000004:ONBOARDING 9005:7000000005:UNKNOWN 9006:9912345680:UNKNOWN 9007:9912345681:PROFILE';
      return got === want && rows.every((r: any) => r.mobile_confirmed_at === null) && carried.length === 2 && !carried.some((c: any) => /7000000001/.test(c.d)) ? true : got;
    });

    const B = await signUp('BORROWER', 'b');
    const L = await signUp('LENDER', 'l', digits());
    const other = await signUp('BORROWER', 'other', digits());

    await check('89B.02 a number given at sign-up is recorded as such and unconfirmed; none given stays empty', async () => {
      const l = await participant(L);
      const b = await participant(B);
      return l.mobile_source === 'SIGN_UP' && l.mobile_confirmed_at === null && b.mobile_number === null && b.mobile_source === null;
    });

    // ---- Before migration 076 ------------------------------------------------------------------------------------
    await check('89B.03 before migration 076 the details still show and every change says a database update is needed', async () => {
      const bare: any = {
        query: (sql: string, params?: any[]) => (/to_regclass\('public\.(contact_change_requests|bank_account_changes)'\)/.test(sql) ? Promise.resolve({ rows: [{ ok: false }] }) : db.query(sql, params)),
      };
      const o = await contactOverview(bare, L.uid);
      const b = await bankOverview(bare, L.pid);
      const e1 = await startContactChange(bare, { authUserId: L.uid }, { kind: 'MOBILE', newValue: digits(), password: PW }).catch((e) => e.message);
      const e2 = await requestBankChange(bare, { authUserId: L.uid }, { accountNumber: NEW_ACCT, ifsc: 'ICIC0000011', password: PW, consent: true }).catch((e) => e.message);
      return o.ready === false && o.mobile.number === L.mobile && o.pending === null && b.canChange === false && /^UPDATE_NEEDED:.*migration 076/.test(e1) && /^UPDATE_NEEDED:.*migration 076/.test(e2);
    });

    // ---- Who may use it, and proving it is you -------------------------------------------------------------------
    await check('89B.04 staff, signed-out visitors and cookie requests without the CSRF token are refused', async () => {
      const s = await auth.provisionPrivilegedAccount({ email: `p89b.staff.${tag}@sandbox.test`, password: PW, role: 'ADMIN', enableMfa: true, allowBootstrap: true });
      const st = (await auth.login({ email: s.user.email, password: PW, totpCode: TotpMfa.generateCode(s.mfaSecret!) })).token!;
      const a = await Promise.all([req(getDetails, '/api/v1/me/contact-details', st), req(postContact, '/api/v1/me/contact-details', st, { action: 'CANCEL' }), req(postBank, '/api/v1/me/bank-account', st, { action: 'CANCEL' })]);
      const none = await Promise.all([req(getDetails, '/api/v1/me/contact-details', null), req(postContact, '/api/v1/me/contact-details', null, {}), req(postBank, '/api/v1/me/bank-account', null, {})]);
      const csrf = await Promise.all([req(postContact, '/api/v1/me/contact-details', B.token, { action: 'CANCEL' }, true), req(postBank, '/api/v1/me/bank-account', B.token, { action: 'CANCEL' }, true)]);
      return a.every((x) => x.status === 403) && none.every((x) => x.status === 401) && csrf.every((x) => x.status === 403 && x.json.code === 'CSRF_VALIDATION_FAILED')
        || JSON.stringify([a, none, csrf].map((g) => g.map((x) => [x.status, x.json.code])));
    });
    const mob = digits();
    await check('89B.05 a bad number, a wrong password and an unknown action are refused, and the wrong password is audited', async () => {
      const bad = await contact(B, { action: 'START', kind: 'MOBILE', newValue: 'not-a-number', password: PW });
      const pw = await contact(B, { action: 'START', kind: 'MOBILE', newValue: mob, password: 'Wrong-Pass-2026' });
      const act = await contact(B, { action: 'NOPE' });
      return bad.status === 400 && pw.status === 400 && pw.json.code === 'WRONG_PASSWORD' && act.status === 400 && (await audits(B, 'DETAILS_CHANGE_DENIED')).length === 1 && (await participant(B)).mobile_number === null;
    });

    // ---- Mobile: code, tries, confirmation -----------------------------------------------------------------------
    let code = '';
    await check('89B.06 starting sends a code to the new number, which staff can read in the sandbox marked as a text that was not sent; the response and the database never hold the code', async () => {
      const r = await contact(B, { action: 'START', kind: 'MOBILE', newValue: `+91 ${mob}`, password: PW });
      const m = (await inbox(mob))[0];
      code = await codeFor(mob);
      const row = (await db.query<any>(`SELECT * FROM contact_change_requests WHERE participant_id = $1 AND status = 'PENDING';`, [B.pid])).rows[0];
      const logs = (await db.query<any>(`SELECT * FROM notification_delivery_logs WHERE participant_id = $1;`, [B.pid])).rows;
      const minutes = (new Date(row.code_expires_at).getTime() - Date.now()) / 60000;
      return r.status === 200 && r.json.delivery === 'SANDBOX_OUTBOX' && r.cache === 'no-store' && /^\d{6}$/.test(code) && /NOT sent/.test(m.bodyText) && /not sent/.test(m.subject || '')
        && !r.text.includes(code) && !r.text.includes(mob) && !JSON.stringify(row).includes(`"${code}"`) && /^[0-9a-f]{64}$/.test(row.code_hash) && !JSON.stringify(logs).includes(code) && minutes > 8 && minutes <= 10.1
        && (await participant(B)).mobile_number === null || JSON.stringify({ r: r.json, m, minutes });
    });
    await check('89B.07 only one change can wait at a time, and a new code cannot be asked for within a minute', async () => {
      const again = await contact(B, { action: 'START', kind: 'EMAIL', newValue: `p89b.new.${tag}@sandbox.test`, password: PW });
      const soon = await contact(B, { action: 'RESEND' });
      return again.status === 409 && again.json.code === 'CHANGE_ALREADY_PENDING' && soon.status === 429 && soon.json.code === 'RESEND_TOO_SOON';
    });
    await check('89B.08 another customer cannot use the code', async () => {
      const r = await contact(L, { action: 'CONFIRM', code });
      return r.status === 409 && r.json.code === 'NO_PENDING_CHANGE' && (await participant(L)).mobile_number === L.mobile;
    });
    await check('89B.09 a wrong code changes nothing; the right one confirms the number, audits it with masked values and alerts the customer', async () => {
      const w = await contact(B, { action: 'CONFIRM', code: wrong(code) });
      const mid = await participant(B);
      const ok = await contact(B, { action: 'CONFIRM', code: `${code.slice(0, 3)} ${code.slice(3)}` });
      const after = await participant(B);
      const a = await audits(B, 'MOBILE_NUMBER_CHANGED');
      const n = await alerts(B, 'MOBILE_CHANGED');
      const row = (await db.query<any>(`SELECT * FROM contact_change_requests WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [B.pid])).rows[0];
      const d = (await details(B)).json;
      return w.status === 400 && w.json.code === 'WRONG_CODE' && mid.mobile_number === null && ok.status === 200 && after.mobile_number === mob && after.mobile_source === 'CONTACT_CHANGE' && !!after.mobile_confirmed_at
        && a.length === 1 && !JSON.stringify(a).includes(mob) && JSON.stringify(a).includes(mob.slice(-4)) && n.length === 1 && n[0].action_url === '/borrower/profile'
        && row.status === 'CONFIRMED' && row.new_value === null && row.code_hash === null && d.mobile.confirmedAt !== null && d.pending === null || JSON.stringify({ w: w.json, ok: ok.json, after, row });
    });
    await check('89B.10 a used code does not work twice', async () => (await contact(B, { action: 'CONFIRM', code })).json.code === 'NO_PENDING_CHANGE');
    await check('89B.11 onboarding cannot replace a confirmed number', async () => {
      await OnboardingService.initializeProgress(B.uid, 'BORROWER', 'BASIC_PROFILE', db);
      await db.query(`UPDATE onboarding_progress SET state = 'PROFILE_INCOMPLETE' WHERE auth_user_id = $1;`, [B.uid]);
      const e = await OnboardingService.saveBasicProfile(B.uid, { fullName: 'Synthetic Person', mobileNumber: digits() }).then(() => 'saved', (x) => String(x.message));
      const state = (await db.query<any>(`SELECT state FROM onboarding_progress WHERE auth_user_id = $1;`, [B.uid])).rows[0].state;
      return /already confirmed/.test(e) && state === 'PROFILE_INCOMPLETE' && (await participant(B)).mobile_number === mob || `${e} ${state}`;
    });
    await check('89B.12 onboarding refuses a number another customer has, without saying so, and records a free one as typed there', async () => {
      const p = await signUp('BORROWER', 'onb');
      await OnboardingService.initializeProgress(p.uid, 'BORROWER', 'BASIC_PROFILE', db);
      await db.query(`UPDATE onboarding_progress SET state = 'PROFILE_INCOMPLETE' WHERE auth_user_id = $1;`, [p.uid]);
      const e = await OnboardingService.saveBasicProfile(p.uid, { fullName: 'Synthetic Person', mobileNumber: mob }).then(() => 'saved', (x) => String(x.message));
      const mine = digits();
      await OnboardingService.saveBasicProfile(p.uid, { fullName: 'Synthetic Person', mobileNumber: mine });
      const row = await participant(p);
      return /could not use this mobile number/.test(e) && !/another|registered|exists/i.test(e) && row.mobile_number === mine && row.mobile_source === 'ONBOARDING' && row.mobile_confirmed_at === null || `${e} ${JSON.stringify(row)}`;
    });
    await check('89B.13 five wrong codes stop the change, even if the right code follows; codes expire after 10 minutes', async () => {
      const n = digits();
      await contact(L, { action: 'START', kind: 'MOBILE', newValue: n, password: PW });
      const c = await codeFor(n);
      const got: string[] = [];
      for (let i = 0; i < 5; i++) got.push((await contact(L, { action: 'CONFIRM', code: wrong(c) })).json.code);
      const late = await contact(L, { action: 'CONFIRM', code: c });
      const n2 = digits();
      await contact(L, { action: 'START', kind: 'MOBILE', newValue: n2, password: PW });
      const c2 = await codeFor(n2);
      await db.query(`UPDATE contact_change_requests SET code_expires_at = NOW() - INTERVAL '1 second' WHERE participant_id = $1 AND status = 'PENDING';`, [L.pid]);
      const expired = await contact(L, { action: 'CONFIRM', code: c2 });
      return got.join() === 'WRONG_CODE,WRONG_CODE,WRONG_CODE,WRONG_CODE,CODE_LOCKED' && late.json.code === 'NO_PENDING_CHANGE' && expired.json.code === 'NO_PENDING_CHANGE' && (await participant(L)).mobile_number === L.mobile
        || JSON.stringify({ got, late: late.json, expired: expired.json });
    });
    await check('89B.14 a number another customer has gets the same answer at the start; it is refused only after its code proves the person holds it', async () => {
      const free = await contact(L, { action: 'START', kind: 'MOBILE', newValue: digits(), password: PW });
      await contact(L, { action: 'CANCEL' });
      const taken = await contact(L, { action: 'START', kind: 'MOBILE', newValue: other.mobile, password: PW });
      const shape = (j: any) => JSON.stringify({ s: Object.keys(j), p: Object.keys(j.pending), d: j.delivery });
      const end = await contact(L, { action: 'CONFIRM', code: await codeFor(other.mobile!) });
      return free.status === 200 && taken.status === 200 && shape(free.json) === shape(taken.json) && end.status === 409 && end.json.code === 'CONTACT_NOT_AVAILABLE' && !end.text.includes(other.email)
        && (await participant(L)).mobile_number === L.mobile && (await participant(other)).mobile_number === other.mobile || JSON.stringify({ free: free.json, taken: taken.json, end: end.json });
    });
    await check('89B.15 after five changes in a day the next is refused', async () => {
      await contact(L, { action: 'START', kind: 'MOBILE', newValue: digits(), password: PW });
      await contact(L, { action: 'CANCEL' });
      const r = await contact(L, { action: 'START', kind: 'MOBILE', newValue: digits(), password: PW });
      return r.status === 429 && r.json.code === 'TOO_MANY_CHANGES' || JSON.stringify(r.json);
    });
    await check('89B.16 replacing a number warns the old one, but never a number the customer did not give us', async () => {
      const p = await signUp('LENDER', 'warn', digits());
      const stranger = await signUp('LENDER', 'inv');
      const invented = `99${digits().slice(2)}`;
      await db.query(`UPDATE participants SET mobile_number = $1, mobile_source = 'UNKNOWN' WHERE id = $2;`, [invented, stranger.pid]);
      for (const x of [p, stranger]) {
        const n = digits();
        await contact(x, { action: 'START', kind: 'MOBILE', newValue: n, password: PW });
        const r = await contact(x, { action: 'CONFIRM', code: await codeFor(n) });
        if (r.status !== 200) return JSON.stringify(r.json);
      }
      const warned = await inbox(p.mobile!);
      return warned.length === 1 && warned[0].templateCode === 'SMS_CONTACT_CHANGED_OLD' && /was changed to XXXXXX/.test(warned[0].bodyText) && (await inbox(invented)).length === 0 || JSON.stringify(warned);
    });
    await check('89B.17 outside the sandbox, with no SMS provider, a mobile change is refused before anything is stored', async () => {
      const p = await signUp('BORROWER', 'closed');
      process.env.FINANCIAL_ENVIRONMENT = 'staging-live';
      try {
        const o = await contactOverview(db, p.uid);
        const e = await startContactChange(db, { authUserId: p.uid }, { kind: 'MOBILE', newValue: digits(), password: PW }).catch((x) => x.message);
        const b = await requestBankChange(db, { authUserId: p.uid }, { accountNumber: NEW_ACCT, ifsc: 'ICIC0000011', password: PW, consent: true }).catch((x) => x.message);
        const n = (await db.query<any>(`SELECT COUNT(*)::int AS n FROM contact_change_requests WHERE participant_id = $1;`, [p.pid])).rows[0].n;
        return o.mobile.canChange === false && /^CONTACT_CHANNEL_UNAVAILABLE:/.test(e) && /^BANK_CHECK_UNAVAILABLE:/.test(b) && n === 0 || `${e} | ${b}`;
      } finally {
        process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
      }
    });

    await check('89B.17a a block cancels a waiting bank change and a pending contact change; lifting it later does not bring the new account into use', async () => {
      const p = await signUp('LENDER', 'takeover');
      await giveBank(p, 'Takeover Test Lender');
      const staff = Number((await db.query<any>(`INSERT INTO auth_users (email, password_hash, password_salt, role, status) VALUES ($1, 'x', 'x', 'COMPLIANCE', 'ACTIVE') RETURNING id;`, [`p89b.block.${tag}@sandbox.test`])).rows[0].id);
      const ids = (await db.query<any>(
        `INSERT INTO bank_account_changes (participant_id, auth_user_id, status, new_account_masked, new_ifsc, new_blind_index, new_account_encrypted, requested_at, effective_at)
         VALUES ($1, $2, 'WAITING', 'XXXXXX2222', 'ICIC0000011', repeat('a', 64), '{}'::jsonb, NOW(), NOW() + INTERVAL '24 hours') RETURNING id;`, [p.pid, p.uid])).rows[0];
      await db.query(
        `INSERT INTO contact_change_requests (participant_id, auth_user_id, kind, new_value, new_value_masked, code_hash, code_expires_at) VALUES ($1, $2, 'MOBILE', '7000000001', 'XXXXXX0001', repeat('b', 64), NOW() + INTERVAL '10 minutes');`, [p.pid, p.uid]);
      const actor = { userId: staff, auth: { role: 'COMPLIANCE', userId: String(staff), authUserId: staff, isAuthenticated: true } } as any;
      await blockCustomer({ actor, participantId: p.pid, level: 'NO_SIGN_IN', category: 'ACCOUNT_TAKEOVER', reason: 'Synthetic takeover report for a test.' });
      const change = (await db.query<any>(`SELECT status, new_account_encrypted FROM bank_account_changes WHERE id = $1;`, [ids.id])).rows[0];
      const contactRow = (await db.query<any>(`SELECT status, code_hash FROM contact_change_requests WHERE participant_id = $1;`, [p.pid])).rows[0];
      const viaOnboarding = await saveOnboardingMobile(db, p.uid, Number(p.pid), digits()).then(() => 'saved', (e) => String(e.message).split(':')[0]);
      await db.query(`UPDATE customer_account_blocks SET status = 'LIFTED', ended_at = NOW() WHERE participant_id = $1;`, [p.pid]).catch(() => undefined);
      await wait24h(p).catch(() => undefined);
      await runDueBankChanges(db).catch(() => undefined);
      const now = (await db.query<any>(`SELECT status FROM bank_account_changes WHERE id = $1;`, [ids.id])).rows[0].status;
      return change.status === 'CANCELLED' && change.new_account_encrypted === null && contactRow.status === 'CANCELLED' && contactRow.code_hash === null && now === 'CANCELLED' && viaOnboarding !== 'saved'
        || JSON.stringify({ change, contactRow, now, viaOnboarding });
    });

    // ---- Email ---------------------------------------------------------------------------------------------------
    await check('89B.18 an email change needs the authenticator code when two-step is on, changes both records, signs out other devices, kills old links and warns the old address', async () => {
      const p = await signUp('BORROWER', 'mail');
      const secret = TotpMfa.generateSecret();
      await db.query(`UPDATE auth_users SET mfa_enabled = TRUE, mfa_totp_secret = $1 WHERE id = $2;`, [secret, p.uid]);
      const second = (await auth.login({ email: p.email, password: PW, totpCode: TotpMfa.generateCode(secret) })).token!;
      const link = await auth.requestPasswordRecovery(p.email);
      const next = `p89b.mail.new.${tag}@sandbox.test`;
      const no = await contact(p, { action: 'START', kind: 'EMAIL', newValue: next, password: PW });
      const start = await contact(p, { action: 'START', kind: 'EMAIL', newValue: next.toUpperCase(), password: PW, twoStepCode: TotpMfa.generateCode(secret) });
      const c = await codeFor(next);
      const done = await contact(p, { action: 'CONFIRM', code: c });
      const u = (await db.query<any>(`SELECT email, email_verified FROM auth_users WHERE id = $1;`, [p.uid])).rows[0];
      const mine = await details(p);
      const others = await req(getDetails, '/api/v1/me/contact-details', second);
      const oldLink = await auth.completePasswordRecovery(link.recoveryToken!, 'Another-Pass-2026').then(() => 'worked', () => 'refused');
      const oldLogin = await auth.login({ email: p.email, password: PW, totpCode: TotpMfa.generateCode(secret) });
      const warned = (await inbox(p.email)).find((m) => m.templateCode === 'CONTACT_CHANGED_OLD');
      return no.json.code === 'TWO_STEP_CODE_REQUIRED' && start.status === 200 && !start.text.includes(c) && done.status === 200 && done.json.otherSessionsSignedOut === 1 && u.email === next && u.email_verified === true
        && (await participant(p)).email === next && mine.status === 200 && mine.json.email.address === next && others.status === 401 && oldLink === 'refused' && !oldLogin.success
        && /was changed to p8\*\*\*@sandbox\.test/.test(warned?.bodyText || '') && (await audits(p, 'EMAIL_CHANGED')).length === 1 && (await alerts(p, 'EMAIL_CHANGED')).length === 1
        || JSON.stringify({ no: no.json, start: start.json, done: done.json, u, mine: mine.status, others: others.status, oldLink, warned });
    });
    await check('89B.19 if the audit event cannot be written, the change does not happen', async () => {
      const p = await signUp('BORROWER', 'atomic');
      const n = digits();
      await contact(p, { action: 'START', kind: 'MOBILE', newValue: n, password: PW });
      const c = await codeFor(n);
      await db.query(`CREATE OR REPLACE FUNCTION p89b_block() RETURNS trigger AS $f$ BEGIN IF NEW.event_type = 'MOBILE_NUMBER_CHANGED' THEN RAISE EXCEPTION 'blocked'; END IF; RETURN NEW; END $f$ LANGUAGE plpgsql;`);
      await db.query(`CREATE TRIGGER p89b_block BEFORE INSERT ON auth_audit_events FOR EACH ROW EXECUTE FUNCTION p89b_block();`);
      const r = await contact(p, { action: 'CONFIRM', code: c });
      await db.query(`DROP TRIGGER p89b_block ON auth_audit_events;`);
      await db.query(`DROP FUNCTION p89b_block();`);
      return r.status === 500 && !/blocked/.test(r.json.error) && (await participant(p)).mobile_number === null || JSON.stringify(r.json);
    });

    // ---- Bank account --------------------------------------------------------------------------------------------
    await giveBank(L, 'Asha Synthetic Lender');
    await giveBank(B, 'Ravi Synthetic Borrower');
    const good = { action: 'REQUEST', accountNumber: NEW_ACCT, ifsc: 'icic0000011', password: PW, consent: true };
    await check('89B.20 a wrong password, missing consent, bad details, the same account and an unverified customer are refused', async () => {
      const r = [
        await bank(L, { ...good, password: 'Wrong-Pass-2026' }), await bank(L, { ...good, consent: false }), await bank(L, { ...good, ifsc: 'ICIC1' }), await bank(L, { ...good, accountNumber: '123' }),
        await bank(L, { ...good, accountNumber: OLD_ACCT, ifsc: 'HDFC0000123' }), await bank(other, good),
      ].map((x) => x.json.code);
      return r.join() === 'WRONG_PASSWORD,INVALID_DETAILS,INVALID_DETAILS,INVALID_DETAILS,SAME_ACCOUNT,BANK_NOT_VERIFIED_YET' || r.join();
    });
    await check('89B.21 a name that does not match, or only partly matches, is refused with a clear message, recorded and never used', async () => {
      const a = await bank(L, { ...good, accountNumber: '30200011110000' });
      const joint = await bank(L, { ...good, accountNumber: '30200011118888' });
      const rows = (await db.query<any>(`SELECT status, refusal_code, new_account_encrypted, effective_at FROM bank_account_changes WHERE participant_id = $1;`, [L.pid])).rows;
      return a.status === 400 && a.json.code === 'NAME_MISMATCH' && /does not match your verified name/.test(a.json.error) && joint.json.code === 'NAME_MISMATCH' && rows.length === 2
        && rows.every((x) => x.status === 'REFUSED' && x.new_account_encrypted === null && x.effective_at === null) && (await audits(L, 'BANK_ACCOUNT_CHANGE_REFUSED')).length === 2
        && (await resolvePayoutAccount(db, L.pid))?.masked === 'XXXX-XXXX-0001' || JSON.stringify([a.json, joint.json, rows]);
    });
    await check('89B.22 a matching account waits 24 hours: the full number is only stored encrypted, the old account stays in use everywhere, and the customer is alerted', async () => {
      const r = await bank(L, good);
      const row = (await db.query<any>(`SELECT * FROM bank_account_changes WHERE participant_id = $1 AND status = 'WAITING';`, [L.pid])).rows[0];
      const all = JSON.stringify([row, (await db.query(`SELECT * FROM bank_verification_requests WHERE participant_id = $1;`, [L.pid])).rows, await audits(L, 'BANK_ACCOUNT_CHANGE_REQUESTED')]);
      const hours = (new Date(row.effective_at).getTime() - new Date(row.requested_at).getTime()) / 3600000;
      const enc = typeof row.new_account_encrypted === 'string' ? JSON.parse(row.new_account_encrypted) : row.new_account_encrypted;
      const d = (await details(L)).json.bank;
      const prof = (await req(getLenderProfile, '/api/v1/lender/profile', L.token)).json.profile.bankAccount;
      const again = await bank(L, { ...good, accountNumber: '30200011113333' });
      return r.status === 200 && !r.text.includes(NEW_ACCT) && !all.includes(NEW_ACCT) && hours === 24 && SecurityCrypto.decrypt(enc) === NEW_ACCT && d.current.accountMasked === 'XXXX-XXXX-0001' && d.waiting.accountMasked === 'XXXX-XXXX-2222'
        && prof.accountNumberMasked === 'XXXX-XXXX-0001' && prof.ifscCode === 'HDFC0000123' && (await verifiedBank(db, L.pid))?.masked === 'XXXX-XXXX-0001' && (await alerts(L, 'BANK_CHANGE_REQUESTED')).length === 1
        && again.json.code === 'CHANGE_ALREADY_WAITING' || JSON.stringify({ r: r.json, hours, d, prof, again: again.json });
    });
    await check('89B.23 the database itself refuses a waiting period under 24 hours or a second waiting change', async () => {
      const ins = (h: number, status: string) => db.query(
        `INSERT INTO bank_account_changes (participant_id, auth_user_id, status, new_account_masked, new_ifsc, new_blind_index, requested_at, effective_at) VALUES ($1, $2, $3, 'XXXX-XXXX-1111', 'HDFC0000123', $4, NOW(), NOW() + ($5 || ' hours')::interval);`,
        [h === 24 ? L.pid : other.pid, L.uid, status, 'a'.repeat(64), String(h)]).then(() => 'ok', () => 'refused');
      return (await ins(1, 'WAITING')) === 'refused' && (await ins(24, 'WAITING')) === 'refused';
    });
    await check('89B.24 cancelling during the wait keeps the old account and forgets the new number', async () => {
      const r = await bank(L, { action: 'CANCEL' });
      const row = (await db.query<any>(`SELECT status, new_account_encrypted FROM bank_account_changes WHERE participant_id = $1 ORDER BY id DESC LIMIT 1;`, [L.pid])).rows[0];
      await wait24h(L);
      return r.status === 200 && row.status === 'CANCELLED' && row.new_account_encrypted === null && (await resolvePayoutAccount(db, L.pid))?.masked === 'XXXX-XXXX-0001' && (await alerts(L, 'BANK_CHANGE_CANCELLED')).length === 1
        && (await bank(L, { action: 'CANCEL' })).json.code === 'NOTHING_TO_CANCEL';
    });
    await check('89B.25 after 24 hours the new account is used, the change is audited, the number moves to the verification record and the customer is alerted once', async () => {
      const r = await bank(L, good);
      await wait24h(L);
      const used = await resolvePayoutAccount(db, L.pid);
      const vc = (await db.query<any>(`SELECT encrypted_data, blind_index FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'BANK_ACCOUNT';`, [L.uid])).rows[0];
      const enc = typeof vc.encrypted_data === 'string' ? JSON.parse(vc.encrypted_data) : vc.encrypted_data;
      const active = (await db.query<any>(`SELECT account_number_masked FROM bank_verification_requests WHERE participant_id = $1 AND is_active;`, [L.pid])).rows;
      await details(L);
      await runDueBankChanges(db);
      const late = await bank(L, { action: 'CANCEL' });
      return r.status === 200 && used?.masked === 'XXXX-XXXX-2222' && used.ifsc === 'ICIC0000011' && SecurityCrypto.decrypt(enc) === NEW_ACCT && vc.blind_index === SecurityCrypto.generateBlindIndex(NEW_ACCT)
        && active.length === 1 && active[0].account_number_masked === 'XXXX-XXXX-2222' && (await audits(L, 'BANK_ACCOUNT_CHANGED')).length === 1 && (await alerts(L, 'BANK_CHANGE_ACTIVE')).length === 1 && late.json.code === 'NOTHING_TO_CANCEL'
        || JSON.stringify({ r: r.json, used, active, late: late.json });
    });
    await check('89B.26 a suspended customer’s change does not go live', async () => {
      await bank(B, good);
      await wait24h(B);
      await db.query(`UPDATE participants SET status = 'SUSPENDED' WHERE id = $1;`, [B.pid]);
      const held = await resolvePayoutAccount(db, B.pid);
      await db.query(`UPDATE participants SET status = 'ACTIVE' WHERE id = $1;`, [B.pid]);
      const live = await runDueBankChanges(db);
      return held?.masked === 'XXXX-XXXX-0001' && live.activated === 1 && live.alerted === 1 && (await resolvePayoutAccount(db, B.pid))?.masked === 'XXXX-XXXX-2222' || JSON.stringify({ held, live });
    });

    // ---- Money paths ---------------------------------------------------------------------------------------------
    await check('89B.27 disbursements, pay-ins, refunds, repayments, payouts and cooling-off settlements all use the one resolver', () => {
      const direct = ['src/lib/disbursement/disbursement-service.ts', 'src/lib/funding/payin-service.ts', 'src/lib/collections/collection-service.ts', 'src/lib/borrower/cooling-off.ts'];
      return direct.every((f) => /resolvePayoutAccount|verifiedBank/.test(read(f)) && !/verification_type = 'BANK_ACCOUNT'/.test(read(f)));
    });
    await check('89B.28 a payment requested to the old account is refused at approval once the new one is in use; with no verified account nothing goes out', async () => {
      const p = await signUp('BORROWER', 'pay');
      await giveBank(p, 'Pay Synthetic Borrower');
      const maker = await auth.provisionPrivilegedAccount({ email: `p89b.mk.${tag}@sandbox.test`, password: PW, role: 'OPERATIONS_MAKER', enableMfa: false, allowBootstrap: true });
      const checker = await auth.provisionPrivilegedAccount({ email: `p89b.ck.${tag}@sandbox.test`, password: PW, role: 'OPERATIONS_CHECKER', enableMfa: false, allowBootstrap: true });
      const queries: string[] = [];
      const fake = { id: 1, status: 'REQUESTED', maker_user_id: maker.user.id, borrower_id: p.pid, agreement_id: 1, beneficiary_account_masked: 'XXXX-XXXX-0001', beneficiary_ifsc: 'HDFC0000123' };
      const real = db.query.bind(db);
      const realTx = db.withTransaction!;
      const stub: any = {
        query: (sql: string, params?: any[]) => {
          queries.push(sql);
          if (/FROM p2p_disbursements WHERE id/.test(sql)) return Promise.resolve({ rows: [fake] });
          if (/FROM p2p_loan_agreements WHERE id/.test(sql)) return Promise.resolve({ rows: [{ status: 'PRE_DISBURSEMENT_READY', is_pre_disbursement_ready: true }] });
          return real(sql, params);
        },
      };
      db.withTransaction = ((fn: any) => fn(stub)) as any;
      const attempt = () => DisbursementService.approve({ disbursementId: '1', checkerUserId: checker.user.id, checkerRole: 'OPERATIONS_CHECKER', notes: 'Checked the amount' }).then(() => 'approved', (e) => String(e.message).split(':')[0]);
      try {
        const before = await attempt(); // passes the bank check, then stops on funding (no funding call exists)
        await requestBankChange(db, { authUserId: p.uid }, { accountNumber: NEW_ACCT, ifsc: 'ICIC0000011', password: PW, consent: true }).catch(() => null);
        db.withTransaction = realTx;
        await requestBankChange(db, { authUserId: p.uid }, { accountNumber: NEW_ACCT, ifsc: 'ICIC0000011', password: PW, consent: true }).catch(() => null);
        await wait24h(p);
        db.withTransaction = ((fn: any) => fn(stub)) as any;
        const after = await attempt();
        await db.query(`UPDATE verification_cases SET status = 'EXPIRED' WHERE auth_user_id = $1 AND verification_type = 'BANK_ACCOUNT';`, [p.uid]);
        const none = await attempt();
        return before === 'FUNDING_NOT_RECEIVED' && after === 'BORROWER_BANK_CHANGED' && none === 'BORROWER_BANK_NOT_VERIFIED' || `${before} ${after} ${none}`;
      } finally {
        db.withTransaction = realTx;
      }
    });
    await check('89B.29 the refund sweep still runs with the new destination rule', async () => typeof (await LenderPayinService.sweep()).refunded === 'number');

    // ---- Continuity register, copy and screens -------------------------------------------------------------------
    await check('89B.30 the continuity register counts a contact as complete only when the mobile is confirmed, and lists the rest', async () => {
      const src = read('src/lib/bcp/servicing-register.ts');
      const reg = await buildServicingRegister(db as any, { purpose: 'BCP_DRILL' });
      const open = reg.participants.filter((p) => !p.mobileConfirmed);
      const s = summarizeRegister(reg);
      const withNumber = open.filter((p) => p.mobile && /^[6-9]\d{9}$/.test(p.mobile));
      return s.contactsNotConfirmed === open.length && (withNumber.length === 0 || reg.header.reconciliation.notes.some((n) => /^mobile not confirmed for/.test(n) && withNumber.every((p) => n.includes(p.participantId))))
        && src.includes('is_active IS NOT FALSE') || JSON.stringify(s);
    });
    await check('89B.31 every alert exists in English and Hindi and goes to the always-on security category', () =>
      (['EMAIL_CHANGED', 'MOBILE_CHANGED', 'BANK_CHANGE_REQUESTED', 'BANK_CHANGE_ACTIVE', 'BANK_CHANGE_CANCELLED'] as const).every((k) => LIFECYCLE_TEMPLATES[k].pref === 'ACCOUNT_SECURITY' && /[\u0900-\u097F]/.test(LIFECYCLE_TEMPLATES_HI[k]!.title({ entityKey: 'x' }))));
    await check('89B.32 both profile pages show the section and no longer have a free-text mobile field', () =>
      ['src/app/borrower/profile/page.tsx', 'src/app/lender/profile/page.tsx'].every((f) => read(f).includes('<ContactAndBankDetails') && !/id="[bl]p-phone"/.test(read(f)) && !/\bphone\b,/.test(read(f))));
  } catch (e: any) {
    failed++;
    errors.push(`89B UNEXPECTED: ${String(e?.stack || e).slice(0, 400)}`);
    console.log(`  ✗ unexpected error: ${String(e?.stack || e).slice(0, 400)}`);
  } finally {
    if (env.fin === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = env.fin;
  }
  console.log(`\nPhase 89B: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}
