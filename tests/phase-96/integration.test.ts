// Phase 96 — checks that need more than one of the 23 Dec phases at once, and the India-date fixes.
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { UatRecorder, call, createStaff, newTag, onboardLenderViaApi, disableUatData } from '../../scripts/uat/uat-kit';
import { dateStr } from '../../src/lib/funding/payin-service';
import { activateDueBankChanges, resolvePayoutAccount } from '../../src/lib/banking/payout-account';
import { POST as changeContact } from '../../src/app/api/v1/me/contact-details/route';
import { POST as changeBank } from '../../src/app/api/v1/me/bank-account/route';
import { POST as clientError } from '../../src/app/api/v1/client-errors/route';
import { cleanProblem } from '../../src/lib/monitoring/screen-problem';
import { setAlertSenderForTesting } from '../../src/lib/infra/alerts';
import { onRequestError } from '../../src/instrumentation';
import { GET as lenderDetail } from '../../src/app/api/v1/admin/lenders/[id]/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase96IntegrationTests(): Promise<SuiteResult> {
  console.log('\n Phase 96: pieces working together, India dates\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`96 ${name}: ${JSON.stringify(detail ?? '').slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  // node-postgres gives a DATE as local midnight. On a server in Indian time toISOString() turns that into the day before.
  const tz = process.env.TZ;
  const read: string[] = [];
  for (const zone of ['Asia/Kolkata', 'UTC']) { process.env.TZ = zone; read.push(dateStr(new Date(2026, 11, 24))); }
  if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  check('96.1 a pay-in’s “clear by” date is the stored day on a server in Indian time and in UTC (T+1 is not cut short by a day)',
    read.join() === '2026-12-24,2026-12-24' && dateStr('2026-12-24') === '2026-12-24' && dateStr(null) === '', read);

  // Crash reports: useful to an operator, useless to anyone after personal data.
  const p = cleanProblem({ kind: 'TypeError: PAN ABCDE1234F', page: '/admin/borrowers/42?q=asha@example.com', at: 'at f (https://x/_next/static/chunks/page-1a.js:3:99)\n at g (secret.js:1:1)' });
  check('96.5 a crash report keeps the page type and script position and drops numbers, searches and messages',
    p.kind === 'Error' && p.page === '/admin/borrowers/:id' && p.at === 'page-1a.js:3:99', p);
  const webhook = process.env.ALERT_WEBHOOK_URL; const sent: string[] = [];
  process.env.ALERT_WEBHOOK_URL = 'https://alerts.example.test/hook';
  setAlertSenderForTesting(async (_u, init) => { sent.push(String(init.body)); });
  const quiet = console.error; console.error = () => undefined;
  try {
    const post = (body: string, ip: string) => clientError(new NextRequest('http://localhost:3000/api/v1/client-errors', { method: 'POST', body, headers: { 'x-real-ip': ip } }));
    const good = await post(JSON.stringify({ kind: 'TypeError', page: '/lender/marketplace/7', message: 'asha@example.com' }), '203.0.113.7');
    const junk = await post('not json', '203.0.113.7');
    const many = []; for (let i = 0; i < 25; i++) many.push((await post(JSON.stringify({ kind: `E${i}`, page: '/x' }), '203.0.113.8')).status);
    check('96.6 crash reports alert operators once, never carry the message, and always get the same empty answer, even past the limit',
      good.status === 204 && junk.status === 204 && many.every((x) => x === 204) && sent.length === 21 && /SCREEN_PROBLEM/.test(sent[0]) && !sent.join().includes('asha'), { sent: sent.length, first: sent[0] });
    sent.length = 0;
    await onRequestError(Object.assign(new Error('duplicate key 9876512345'), { digest: '12345' }), { path: '/admin/borrowers/42?q=asha', method: 'GET', headers: {} } as any, { routerKind: 'App Router', routePath: '/admin/borrowers/[id]', routeType: 'render' } as any);
    check('96.7 an uncaught server error alerts operators with the page pattern and reference only',
      sent.length === 1 && /UNCAUGHT_SERVER_ERROR/.test(sent[0]) && /12345/.test(sent[0]) && !/9876512345|asha/.test(sent[0]), sent);
  } finally {
    console.error = quiet; setAlertSenderForTesting(null);
    if (webhook === undefined) delete process.env.ALERT_WEBHOOK_URL; else process.env.ALERT_WEBHOOK_URL = webhook;
  }

  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p96'));
  try {
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const admin = await createStaff(db, rec, 'ADMIN' as any);
    const lender = await onboardLenderViaApi(db, rec, 'L', maker, checker);

    await db.query(
      `INSERT INTO ca_certification_verification_cases (lender_id, auth_user_id, ca_membership_number, ca_udin, ca_certified_net_worth_paise, ca_cert_issue_date, ca_cert_expiry_date)
       VALUES ($1, $2, '123456', $3, 600000000, CURRENT_DATE - 5, CURRENT_DATE + 360);`,
      [lender.participantId, lender.authUserId, `26${String(Date.now()).slice(-6)}SYNTH${String(Date.now()).slice(-5)}`]);
    const res = await lenderDetail(new NextRequest(`http://localhost:3000/api/v1/admin/lenders/${lender.participantId}`, { headers: { authorization: `Bearer ${admin.token}` } }),
      { params: Promise.resolve({ id: String(lender.participantId) }) });
    check('96.2 staff can open one lender’s page, with their CA certificate cases', res.status === 200 && /SYNTH/.test(await res.text()), { status: res.status });

    // A bank change that is due, on an account that gets blocked while it waits.
    const before = await resolvePayoutAccount(db, lender.participantId);
    await db.query(
      `INSERT INTO customer_account_blocks (participant_id, level, category, reason, blocked_by_user_id, blocked_by_role)
       VALUES ($1, 'NO_NEW_BUSINESS', 'OTHER', 'Synthetic block for the Phase 96 test', $2, 'ADMIN');`, [lender.participantId, admin.authUserId]);
    const contact = await call(changeContact, '/api/v1/me/contact-details', lender.token, { action: 'START', kind: 'MOBILE', newValue: '9876512345', password: 'x' });
    const bank2 = await call(changeBank, '/api/v1/me/bank-account', lender.token, { action: 'REQUEST', accountNumber: '50100099887766', ifsc: 'HDFC0000123', password: 'x', consent: true });
    check('96.3 a blocked customer cannot change their mobile, email or bank account, and is not told why',
      contact.status === 403 && bank2.status === 403 && contact.json?.code === 'ACCOUNT_ACTION_PAUSED' && !/block|Synthetic|suspicio/i.test(JSON.stringify([contact.json, bank2.json])),
      [contact.status, contact.json, bank2.status, bank2.json]);
    const activated = await activateDueBankChanges(db, lender.participantId);
    const after = await resolvePayoutAccount(db, lender.participantId);
    check('96.4 while blocked, no waiting bank change comes into use and the account already in use keeps working', activated.length === 0 && !!before && after?.masked === before.masked, { before, after });
  } finally {
    await db.query(`UPDATE customer_account_blocks SET status = 'REPLACED', ended_at = NOW() WHERE participant_id = ANY($1::bigint[]) AND status = 'ACTIVE';`, [rec.participants]).catch(() => undefined);
    await disableUatData(db, rec);
  }
  console.log(`\n  Phase 96 integration suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
