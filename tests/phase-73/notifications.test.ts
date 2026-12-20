// Phase 73: loan-journey notifications (in-app + email when configured), preferences, de-duplication,
// post-commit safety and the daily customer-reminders job. Email transport is stubbed; nothing leaves
// the machine.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { PostgresConnectionManager } from '../../src/db/client';
import { notify, deliverNotification, LIFECYCLE_TEMPLATES, formatRupees, type LifecycleEvent } from '../../src/lib/notifications/lifecycle';
import { LifecycleHooks } from '../../src/lib/notifications/lifecycle-hooks';
import { runCustomerRemindersJob, CUSTOMER_REMINDERS_JOB } from '../../src/lib/jobs/customer-reminders-job';
import { KNOWN_JOBS } from '../../src/lib/jobs/job-runner';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { StructuredLogger } from '../../src/lib/infra/structured-logger';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const EMAIL_KEYS = ['EMAIL_PROVIDER_NAME', 'EMAIL_PROVIDER_API_URL', 'EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM_ADDRESS'];
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), 'utf8');

export async function runPhase73NotificationTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 73: lifecycle notifications and reminders');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`73N ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 200)}`); console.log(`  ✗ ${name}`); }
  };
  const saved = { ...process.env };
  const realFetch = globalThis.fetch;
  const sent: any[] = [];
  const db: any = await PostgresConnectionManager.getClient();
  try {
    const tag = crypto.randomBytes(4).toString('hex');
    const mk = async (n: number, role: 'BORROWER' | 'LENDER', verified: boolean) => {
      const p = await db.query(
        `INSERT INTO participants (id, participant_type, mobile_number, email, status)
         VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), $1, $2, $3, 'PENDING_VERIFICATION') RETURNING id;`,
        [role === 'LENDER' ? 'INDIVIDUAL_LENDER' : 'BORROWER', `9${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p73.${n}.${tag}@sandbox.test`]
      );
      const pid = Number(p.rows[0].id);
      const a = await db.query(
        `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
         VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM auth_users), $1, 'h', 's', $2, $3, $4, 'ACTIVE') RETURNING id;`,
        [`p73.${n}.${tag}@sandbox.test`, role, pid, verified]
      );
      // Rows were inserted with explicit ids: move the id sequences past them so later suites that rely on the defaults don't collide.
      for (const t of ['participants', 'auth_users']) {
        await db.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT MAX(id) FROM ${t}));`).catch(() => undefined);
      }
      return { pid, uid: Number(a.rows[0].id) };
    };
    const B = await mk(1, 'BORROWER', true);
    const L = await mk(2, 'LENDER', true);
    const U = await mk(3, 'LENDER', false);
    const count = async (pid: number, like: string) =>
      Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE $2;`, [pid, like])).rows[0].n);

    // ---- Templates --------------------------------------------------------------------------
    const events = Object.keys(LIFECYCLE_TEMPLATES) as LifecycleEvent[];
    const all = events.map((e) => { const t = LIFECYCLE_TEMPLATES[e]; const d = { entityKey: 'x', reference: 'BKC-1', amountPaise: '1234500', dueDate: '2027-01-05', daysPastDue: 12 }; return `${t.title(d)} ${t.body(d)} ${t.url}`; });
    check('73N.1 every event has a plain-language template with an in-app link', events.length >= 24
      && events.every((e) => LIFECYCLE_TEMPLATES[e].url.startsWith('/')) && all.every((s) => !/RBI|Paragraph|Direction|undefined|null/.test(s)), all.find((s) => /RBI|undefined|null/.test(s)));
    check('73N.2 amounts in Indian format', formatRupees('1234500') === '₹12,345' && formatRupees('10000000050') === '₹10,00,00,000.50' && formatRupees(null) === '');

    // ---- In-app + de-duplication ---------------------------------------------------------------
    for (const k of EMAIL_KEYS) delete process.env[k];
    const r1 = await notify('EMI_RECEIVED', [B.pid], { entityKey: `collection:t${tag}`, reference: 'BKC-T', amountPaise: 500000 });
    const r2 = await notify('EMI_RECEIVED', [B.pid, B.pid], { entityKey: `collection:t${tag}`, reference: 'BKC-T', amountPaise: 500000 });
    check('73N.3 an event creates one in-app notification', r1[0]?.inApp === 'CREATED' && r1[0]?.email === 'NOT_CONFIGURED', r1);
    check('73N.4 repeating the event (or listing the recipient twice) does not duplicate it', r2.length === 1 && r2[0].inApp === 'DUPLICATE'
      && (await count(B.pid, `EMI_RECEIVED:collection:t${tag}`)) === 1, r2);
    const row = (await db.query(`SELECT title, message, category, action_url FROM in_app_notifications WHERE recipient_id = $1 AND event_key = $2;`, [B.pid, `EMI_RECEIVED:collection:t${tag}`])).rows[0];
    check('73N.5 stored with the journey category, amount and the right page', row?.category === 'REPAYMENT' && /₹5,000/.test(row?.message) && row?.action_url === '/borrower/loans', row);

    // ---- Email --------------------------------------------------------------------------------
    process.env.EMAIL_PROVIDER_NAME = 'resend';
    process.env.EMAIL_PROVIDER_API_KEY = 're_test_key';
    process.env.EMAIL_FROM_ADDRESS = 'Bankscart <no-reply@example.test>';
    (globalThis as any).fetch = async (url: any, init: any) => {
      sent.push({ url: String(url), body: JSON.parse(init?.body || '{}') });
      return new Response(JSON.stringify({ id: `stub-${sent.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const e1 = await notify('PAYIN_REQUESTED', [L.pid, U.pid], { entityKey: `payin:t${tag}`, reference: 'BKC-T', amountPaise: 1000000, dueDate: '2027-01-05' });
    const lr = e1.find((x) => x.recipientId === String(L.pid));
    const ur = e1.find((x) => x.recipientId === String(U.pid));
    check('73N.6 email goes to a verified address with a link back to the app', lr?.email === 'SENT' && sent.length === 1
      && /\/lender/.test(sent[0].body.text || '') && /₹10,000/.test(sent[0].body.text || ''), { lr, n: sent.length });
    check('73N.7 no email to an unverified address; in-app still created', ur?.email === 'NO_VERIFIED_EMAIL' && ur?.inApp === 'CREATED', ur);
    const e2 = await notify('PAYIN_REQUESTED', [L.pid], { entityKey: `payin:t${tag}`, reference: 'BKC-T', amountPaise: 1000000 });
    check('73N.8 a retried event sends no second email', e2[0]?.email === 'DUPLICATE' && sent.length === 1, e2);
    check('73N.9 email text carries no full account or PAN-like numbers', !/\b[A-Z]{5}[0-9]{4}[A-Z]\b|\b\d{9,18}\b/.test(sent[0].body.text || ''));

    // ---- Preferences --------------------------------------------------------------------------
    await db.query(
      `INSERT INTO notification_preferences (auth_user_id, category, channel, enabled) VALUES ($1, 'PERIODIC_SUMMARIES', 'EMAIL', FALSE)
       ON CONFLICT (auth_user_id, category, channel) DO UPDATE SET enabled = FALSE;`, [L.uid]);
    const m = await notify('REPAYMENT_PAID_OUT', [L.pid], { entityKey: `payout:t${tag}`, amountPaise: 41000 });
    check('73N.10 required messages (repayments) are always emailed, whatever optional settings say', m[0]?.email === 'SENT' && m[0]?.inApp === 'CREATED', m);
    const opt = await deliverNotification(db, { recipientId: L.pid, eventKey: `SUMMARY:t${tag}`, prefCategory: 'PERIODIC_SUMMARIES', inAppCategory: 'SERVICING', title: 'Monthly summary', body: 'Your monthly summary.', actionUrl: '/lender', templateCode: 'TEST_SUMMARY' });
    check('73N.11 an optional category switched off for email skips the email but keeps in-app', opt.email === 'SKIPPED_BY_PREFERENCE' && opt.inApp === 'CREATED', opt);

    // ---- Failure isolation ----------------------------------------------------------------------
    let threw = false;
    let bad: any[] = [];
    try { bad = await notify('LOAN_OVERDUE', [987654321], { entityKey: `agreement:t${tag}`, daysPastDue: 3 }); } catch { threw = true; }
    check('73N.12 a failing notification never throws to the caller', !threw && bad[0]?.inApp === 'FAILED', bad);
    let hookThrew = false;
    const warnings: any[] = [];
    const realWarn = StructuredLogger.warn;
    (StructuredLogger as any).warn = (msg: string, ctx?: any) => { if (/hook failed/.test(msg)) warnings.push(ctx); };
    try {
      await LifecycleHooks.listingPublished(999999999);
      await LifecycleHooks.commitmentConfirmed(999999999);
      await LifecycleHooks.agreementPublished(999999999);
      await LifecycleHooks.disbursementSettled(999999999);
      await LifecycleHooks.loanClosed(999999999);
      await LifecycleHooks.payoutsPaid(['999999999']);
    } catch { hookThrew = true; }
    check('73N.13 hooks are safe for unknown ids (and their queries are valid)', !hookThrew && warnings.length === 0, warnings);
    // A committed business change stays committed even when its notification fails afterwards.
    const marker = `p73-${tag}`;
    const run = async (c: any) => { await c.query(`INSERT INTO scheduled_job_runs (job_name, business_date, status) VALUES ($1, '2020-01-01', 'SUCCEEDED');`, [marker]); };
    if (db.withTransaction) await db.withTransaction(run); else await run(db);
    await notify('LOAN_NPA', [987654321], { entityKey: `agreement:t${tag}:npa` });
    const kept = (await db.query(`SELECT COUNT(*)::int AS n FROM scheduled_job_runs WHERE job_name = $1;`, [marker])).rows[0].n;
    check('73N.14 notification failure does not roll back the business action', kept === 1, kept);

    // ---- Services call the hooks after commit -------------------------------------------------
    const lc = read('src/lib/lender-commitment/service.ts');
    const ag = read('src/lib/agreements/agreement-service.ts');
    const pi = read('src/lib/funding/payin-service.ts');
    const ds = read('src/lib/disbursement/disbursement-service.ts');
    const cs = read('src/lib/collections/collection-service.ts');
    const cl = read('src/lib/servicing/p2p-closure.ts');
    check('73N.15 hooks run after the transaction returns, not inside it',
      /await LifecycleHooks\.commitmentConfirmed\(commitmentId\);\n\s+return confirmed;/.test(lc)
      && /\}, dbClient\);\n\s+if \(!dbClient\) await LifecycleHooks\.agreementPublished/.test(ag)
      && /\}\);\n\s+if \(!opened\.isExisting\) await LifecycleHooks\.fundingCallOpened/.test(pi)
      && /if \(!outcome\.isExisting\) await LifecycleHooks\.disbursementSettled/.test(ds)
      && /\}\);\n\s+if \(!paid\.isExisting\) await LifecycleHooks\.collectionReceived/.test(cs)
      && /\}\);\n\s+if \(decided\?\.status === 'CLOSED'\) await LifecycleHooks\.loanClosed/.test(cl));

    // ---- Reminders job ------------------------------------------------------------------------
    check('73N.16 customer reminders is a known scheduled job', (KNOWN_JOBS as readonly string[]).includes(CUSTOMER_REMINDERS_JOB));
    const today = istBusinessDate(new Date());
    await db.query(`DELETE FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [CUSTOMER_REMINDERS_JOB, today]);
    const j1: any = await runCustomerRemindersJob({ host: 'test' });
    const j2: any = await runCustomerRemindersJob({ host: 'test' });
    check('73N.17 reminders run once per business date', j1.outcome === 'SUCCEEDED' && typeof j1.summary?.emiDueSoon === 'number' && j2.outcome === 'ALREADY_SUCCEEDED', { j1, j2 });
    let future = '';
    try { await runCustomerRemindersJob({ businessDate: '2999-01-01' }); } catch (e: any) { future = String(e?.message || ''); }
    check('73N.18 a future business date is refused', /FUTURE_BUSINESS_DATE_REFUSED/.test(future));
    const dn = await LifecycleHooks.delinquencyNotices();
    await LifecycleHooks.payinsRefunded(['999999999']);
    await LifecycleHooks.fundingCallOpened(999999999);
    await LifecycleHooks.collectionReceived(999999999);
    (StructuredLogger as any).warn = realWarn;
    check('73N.19 reminder, delinquency and refund queries run without error', typeof dn.overdue === 'number' && typeof dn.npa === 'number' && warnings.length === 0, warnings);
    const cron = read('src/app/api/v1/internal/cron/run/route.ts');
    check('73N.20 the DAILY schedule includes reminders', /DAILY_DELINQUENCY_JOB, CUSTOMER_REMINDERS_JOB[\],]/.test(cron));
  } catch (e: any) {
    errors.push(`73N suite crashed: ${String(e?.stack || e).slice(0, 400)}`);
    console.log('  ✗ suite crashed', e);
  } finally {
    (globalThis as any).fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  return { passed, failed: errors.length, errors };
}
