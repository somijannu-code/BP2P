// Phase 100: company and complaint officer details (two people), registered text messages, daily backups.
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { call, issueSession, newTag } from '../../scripts/uat/uat-kit';
import { hashPassword } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { GET as configGet, PATCH as configPatch } from '../../src/app/api/v1/admin/config/route';
import { GET as requestsGet } from '../../src/app/api/v1/admin/access-requests/route';
import { POST as decisionPost } from '../../src/app/api/v1/admin/access-requests/[id]/decision/route';
import { GET as companyGet } from '../../src/app/api/v1/public/company/route';
import { grievanceContact } from '../../src/lib/public/grievance-contact';
import { COMPANY_KEY, OFFICER_KEY, normalizeDetails, registeredNameLine } from '../../src/lib/company/details';
import { NotificationProviderService } from '../../src/lib/notifications/provider';
import { SMS_TEMPLATES, dltText, smsRegistration, smsText } from '../../src/lib/notifications/sms-templates';
import { backupKey, backupRefusals, backupsToRemove, takeBackup } from '../../src/lib/infra/daily-backup';
import { LIVE_FLAGS } from '../../src/lib/ops/staging-release-preflight';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const WHY = 'Synthetic test reason, written in full.';
const OFFICER = { name: 'Synthetic Officer', designation: 'Grievance Redressal Officer', email: 'complaints@bankscart.com', phone: '080 4123 4567', address: '1 Sample Road, Bengaluru 560001', appointedOn: '2026-12-01', boardAppointed: true };
const COMPANY = { legalName: 'Synthetic Lending Private Limited', cin: 'u65999ka2024ptc123456', registeredOffice: '1 Sample Road, Bengaluru 560001', supportEmail: 'Support@bankscart.com', supportPhone: '' };

export async function runPhase100Tests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 100: published company details, registered text messages, daily backups');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`100 ${name}: ${JSON.stringify(detail ?? '').slice(0, 500)}`); console.log(`  ✗ ${name}`, JSON.stringify(detail ?? '').slice(0, 400)); }
  };
  const refused = (key: string, v: any) => { try { normalizeDetails(key, v, '2026-12-28'); return ''; } catch (e: any) { return String(e.message); } };
  const db: any = await PostgresConnectionManager.getClient();
  const tag = newTag('p100');
  const ids: number[] = [];
  const staff = async (role: string, label: string) => {
    const { hash, salt } = hashPassword('Own-Choice-Pass-100');
    const id = Number((await db.query(
      `INSERT INTO auth_users (email, password_hash, password_salt, role, status, email_verified, mfa_enabled, mfa_totp_secret) VALUES ($1, $2, $3, $4, 'ACTIVE', TRUE, TRUE, $5) RETURNING id;`,
      [`${label}.${tag}@uat.bankscart.test`, hash, salt, role, TotpMfa.generateSecret()])).rows[0].id);
    ids.push(id);
    return issueSession(db, id, String(id), role);
  };
  const send = async (h: any, method: string, url: string, token: string | null, body?: unknown) => {
    const r = await h(new NextRequest(`http://localhost:3000${url}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }));
    return { status: r.status as number, json: await r.json() as any };
  };
  const ask = (t: string, configKey: string, configValue: unknown) => send(configPatch, 'PATCH', '/api/v1/admin/config', t, { configKey, configValue, reason: WHY });
  const decide = (t: string, id: string, decision = 'APPROVE') => call(decisionPost, `/api/v1/admin/access-requests/${id}/decision`, t, { decision, reason: WHY }, { id });
  const pub = async () => (await send(companyGet, 'GET', '/api/v1/public/company', null)).json;
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p100-'));

  try {
    // ---- Checks ----------------------------------------------------------------------------------------------
    const once = normalizeDetails(OFFICER_KEY, OFFICER, '2026-12-28');
    const co = normalizeDetails(COMPANY_KEY, COMPANY, '2026-12-28');
    check('100.1 real details pass, are tidied, and checking them twice changes nothing',
      JSON.stringify(normalizeDetails(OFFICER_KEY, once, '2026-12-28')) === JSON.stringify(once) && JSON.stringify(normalizeDetails(COMPANY_KEY, co, '2026-12-28')) === JSON.stringify(co)
      && co.cin === 'U65999KA2024PTC123456' && co.supportEmail === 'support@bankscart.com', [once, co]);
    const wrong: Array<[string, any]> = [
      [OFFICER_KEY, { ...OFFICER, boardAppointed: false }], [OFFICER_KEY, { ...OFFICER, boardAppointed: 'true' }], [OFFICER_KEY, { ...OFFICER, appointedOn: '2026-12-29' }],
      [OFFICER_KEY, { ...OFFICER, appointedOn: '2026-02-30' }], [OFFICER_KEY, { ...OFFICER, name: 'To be appointed' }], [OFFICER_KEY, { ...OFFICER, email: 'grievance@example.invalid' }],
      [OFFICER_KEY, { ...OFFICER, email: 'g@lendenclub.internal' }], [OFFICER_KEY, { ...OFFICER, phone: '+91-22-0000-0000' }], [OFFICER_KEY, { ...OFFICER, name: 'A <b>B</b>' }],
      [OFFICER_KEY, { ...OFFICER, name: 'Asha\u202E Rao' }], [OFFICER_KEY, { name: 'Asha Rao' }], [COMPANY_KEY, { ...COMPANY, cin: 'U123' }],
      [COMPANY_KEY, { ...COMPANY, legalName: 'Bankscart RBI Registered NBFC' }], [COMPANY_KEY, { ...COMPANY, legalName: 'Bankscart (R.B.I approved)' }], ['rbi_p2p_exposure_caps', COMPANY],
    ];
    const let_ = wrong.filter(([k, v]) => !refused(k, v));
    check('100.2 placeholders, sample addresses, future or false dates, an unconfirmed appointment, hidden characters and claims of registration are refused', let_.length === 0, let_);
    check('100.3 ordinary phone formats are accepted', ['9845012345', '+91 98450 12345', '022 4123 4567', '1800 123 4567'].every((phone) => !refused(OFFICER_KEY, { ...OFFICER, phone })));

    // ---- Two people --------------------------------------------------------------------------------------------
    const A = await staff('ADMIN', 'a');
    const C = await staff('COMPLIANCE', 'c');
    const O = await staff('OPERATIONS', 'o');
    const before = await pub();
    const byOps = await ask(O, OFFICER_KEY, OFFICER);
    const asked = await ask(A, OFFICER_KEY, OFFICER);
    const waiting = await pub();
    const self = await decide(A, asked.json.request.id);
    const listed = (await send(requestsGet, 'GET', '/api/v1/admin/access-requests', C)).json.requests.find((r: any) => r.id === asked.json.request.id);
    const ok = await decide(C, asked.json.request.id);
    const after = await pub();
    const contact = await grievanceContact();
    check('100.4 nothing is published until a different person approves, and they see every detail first',
      before.officer === null && byOps.status === 403 && asked.status === 202 && waiting.officer === null && self.status === 403 && listed.change.length === 6 && listed.change.some((x: any) => x.to === OFFICER.name) && ok.status === 200
      && after.officer?.name === OFFICER.name && contact.configured && contact.email === OFFICER.email && contact.address === OFFICER.address, [before, byOps.status, asked.json, waiting, self.json, listed, ok.json, after, contact]);
    check('100.5 the public answer never says who entered or approved the details, or when the board acted', !/user|approv|appointedOn|boardAppointed/i.test(JSON.stringify(after)), after);
    const evidence = (await db.query(`SELECT ombudsman_eligible, appointed_on::text AS d FROM grievance_governance_config WHERE id = 1;`)).rows[0];
    check('100.6 publishing an officer does not switch on the RBI Ombudsman or any other approval', evidence.ombudsman_eligible === false && evidence.d === '2026-12-01', evidence);

    const c1 = await ask(A, COMPANY_KEY, COMPANY);
    await decide(C, c1.json.request.id);
    const named = await pub();
    const line = registeredNameLine(named.company);
    check('100.7 the company line gives the name and number and still says it is not registered with the RBI', /Synthetic Lending Private Limited \(CIN U65999KA2024PTC123456\)/.test(line) && /Not yet registered with the RBI/.test(line) && /to be updated after RBI registration/.test(registeredNameLine(null)), line);

    const off = await ask(A, OFFICER_KEY, { remove: true });
    const no = await decide(C, off.json.request.id, 'REJECT');
    const still = (await pub()).officer;
    const off2 = await ask(A, OFFICER_KEY, { remove: true });
    await decide(C, off2.json.request.id);
    const gone = await grievanceContact();
    check('100.8 taking details down also needs two people; afterwards the officer is shown as to be appointed', no.status === 200 && still?.name === OFFICER.name && !gone.configured && gone.email === null && (await pub()).officer === null, [no.json, still, gone]);
    const cfg = (await send(configGet, 'GET', '/api/v1/admin/config', A)).json;
    check('100.9 the settings screen gets a form for both, and RBI limits stay locked', cfg.settings.filter((s: any) => s.form).length === 2 && cfg.settings.find((s: any) => s.key === 'rbi_p2p_exposure_caps').canChange === false);

    // ---- Text messages -------------------------------------------------------------------------------------------
    const guide = read('docs/operations/SMS_SETUP.md');
    check('100.10 the guide lists exactly the texts that are sent', SMS_TEMPLATES.every((t) => (['en', 'hi'] as const).every((l) => guide.includes(dltText(t, l)) && guide.includes(`${t.code}.${l}`))));
    const sent: any[] = [];
    globalThis.fetch = (async (_u: any, init: any) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: 'm1' }), { status: 200 }); }) as any;
    process.env.SMS_PROVIDER_API_URL = 'https://sms.invalid/send';
    process.env.SMS_PROVIDER_API_KEY = 'synthetic-key';
    for (const k of ['SMS_DLT_ENTITY_ID', 'SMS_SENDER_ID', 'SMS_DLT_TEMPLATES']) delete process.env[k];
    const svc = new NotificationProviderService(db);
    const sms = (language: 'en' | 'hi', to: string) => svc.send({ channel: 'OTP_SMS', recipient: to, templateCode: 'CONTACT_CHANGE_CODE', bodyText: smsText('CONTACT_CHANGE_CODE', language, { code: '123456' }), containsOtp: true, language, maxAttempts: 1 });
    const without = await sms('en', '+919000010001');
    const statusBefore = NotificationProviderService.getProviderStatus().sms.configured;
    process.env.SMS_DLT_ENTITY_ID = '1101234567890123456';
    process.env.SMS_SENDER_ID = 'bnkcrt';
    process.env.SMS_DLT_TEMPLATES = 'CONTACT_CHANGE_CODE.en=1107000000000000001';
    const english = await sms('en', '+919000010002');
    const hindi = await sms('hi', '+919000010003');
    const partial = NotificationProviderService.getProviderStatus().sms.configured;
    process.env.SMS_DLT_TEMPLATES = SMS_TEMPLATES.flatMap((t) => ['en', 'hi'].map((l, i) => `${t.code}.${l}=110700000000000001${i}`)).join(',');
    check('100.11 a text goes out only with its entity ID, header and its own template ID; an unregistered one is refused, never sent',
      without.status === 'NOT_CONFIGURED' && /SMS_TEMPLATE_NOT_REGISTERED/.test(without.failureReason || '') && !statusBefore && english.status === 'DELIVERED' && hindi.status === 'NOT_CONFIGURED' && !partial
      && sent.length === 1 && sent[0].senderId === 'BNKCRT' && sent[0].dltEntityId === '1101234567890123456' && sent[0].dltTemplateId === '1107000000000000001'
      && NotificationProviderService.getProviderStatus().sms.configured && smsRegistration().missing.length === 0, [without, english, hindi, sent]);
    globalThis.fetch = realFetch;

    // ---- Backups ---------------------------------------------------------------------------------------------------
    const good: Record<string, string> = { FINANCIAL_ENVIRONMENT: 'sandbox', DATABASE_URL: 'postgresql://u:p@ep-x.us-east-2.aws.neon.tech/neondb' };
    check('100.12 a backup runs for the sandbox on Neon or in India, and refuses anything live, production or unknown',
      backupRefusals(good).length === 0 && backupRefusals({ ...good, DATABASE_URL: 'postgresql://u:p@aws-1-ap-south-1.pooler.supabase.com:5432/postgres' }).length === 0
      && [{ FINANCIAL_ENVIRONMENT: 'live' }, { [LIVE_FLAGS[0]]: 'true' }, { APP_ENV: 'production' }, { DATABASE_URL: '' }, { DATABASE_URL: 'postgresql://u:p@db.elsewhere.com/x' }, { PROD_DATABASE_URL: good.DATABASE_URL }].every((x) => backupRefusals({ ...good, ...x } as any).length > 0));
    const name = (d: string) => `bankscart-daily-${d}T07-45-00-000Z.dump.enc`;
    const days: string[] = [];
    for (let t = Date.UTC(2026, 3, 1); t <= Date.UTC(2026, 11, 28); t += 86_400_000) days.push(name(new Date(t).toISOString().slice(0, 10)));
    const others = ['neondb-pre-085.dump.enc', 'last-backup.json', 'notes.txt', `${name('2026-04-02')}.not-verified`];
    const drop = new Set(backupsToRemove([...days, ...others], new Date('2026-12-28T08:00:00Z')));
    const kept = days.filter((n) => !drop.has(n));
    check('100.13 the last 14 days and the first copy of each of 6 months are kept; other files are never touched; a lone old copy is kept',
      kept.length === 15 + 6 && kept[0] === name('2026-07-01') && !drop.has(name('2026-12-28')) && others.every((n) => !drop.has(n)) && backupsToRemove([name('2020-01-01')], new Date()).length === 0, kept);

    const tool = (n: string, body: string) => { const f = path.join(tmp, n); fs.writeFileSync(f, `#!/bin/sh\n${body}\n`, { mode: 0o755 }); return f; };
    const dumpOk = tool('dump', 'echo "synthetic dump"');
    const listOk = tool('list', 'cat >/dev/null; echo "1; 0 1 TABLE DATA public schema_migrations x"');
    const dir = path.join(tmp, 'b');
    const base = { databaseUrl: 'postgresql://someone:hidden-word@127.0.0.1:1/x', dir, keyDir: path.join(tmp, 'k'), pgDump: dumpOk, pgRestore: listOk };
    const first = takeBackup(base);
    const second = takeBackup({ ...base, now: new Date(Date.now() + 5000) });
    check('100.14 a backup is encrypted, readable only by its owner, and every backup opens with the same key',
      first.keyCreated && !second.keyCreated && !fs.readFileSync(first.file).includes('synthetic dump') && (fs.statSync(first.file).mode & 0o77) === 0 && (fs.statSync(first.keyFile).mode & 0o77) === 0 && backupKey(base.keyDir).key.length === 32);
    fs.writeFileSync(path.join(dir, name('2020-01-01')), 'old');
    let failures = 0;
    for (const p of [{ pgRestore: tool('empty', 'cat >/dev/null; echo nothing') }, { pgDump: tool('bad', 'echo "connection to postgresql://someone:hidden-word@h failed" >&2; exit 1') }]) {
      try { takeBackup({ ...base, ...p, now: new Date(Date.now() + 9000) }); } catch (e: any) { if (!/hidden-word|someone/.test(e.message)) failures++; }
    }
    check('100.15 a failed or unreadable backup is reported without secrets, is not kept as good, and removes nothing older',
      failures === 2 && fs.existsSync(path.join(dir, name('2020-01-01'))) && fs.readdirSync(dir).filter((n) => n.endsWith('.not-verified')).length === 1 && fs.readdirSync(dir).filter((n) => n.endsWith('.enc')).length === 3, fs.readdirSync(dir));
    fs.writeFileSync(first.keyFile, 'damaged');
    let damaged = '';
    try { takeBackup(base); } catch (e: any) { damaged = e.message; }
    check('100.16 a damaged key stops the backup instead of being replaced', /damaged/.test(damaged) && fs.readFileSync(first.keyFile, 'utf8') === 'damaged', damaged);

    const migrate = read('scripts/ops/neon-migrate-with-backup.ts');
    check('100.17 the migration tool accepts PostgreSQL 17 once the database is in India, and still expects 18 on Neon', /isNeon \? 180000 : 170000/.test(migrate));
  } catch (e) {
    check('100 suite ran to the end', false, e instanceof Error ? e.stack : String(e));
  } finally {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
    await db.query(`UPDATE platform_system_config SET config_value = '{}'::jsonb, updated_by_user_id = NULL WHERE config_key = ANY($1::text[]);`, [[COMPANY_KEY, OFFICER_KEY]]);
    await db.query(`UPDATE grievance_governance_config SET config_status = 'PENDING_BOARD_APPOINTMENT', officer_name = NULL, designation = NULL, office_address = NULL, telephone = NULL, email = NULL, appointed_on = NULL WHERE id = 1;`);
    if (ids.length) await db.query(`UPDATE auth_users SET status = 'DISABLED' WHERE id = ANY($1::bigint[]);`, [ids]);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return { passed, failed: errors.length, errors };
}
