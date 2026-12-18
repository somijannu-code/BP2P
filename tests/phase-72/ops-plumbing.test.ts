// Phase 72: scheduled-job endpoint, UN sanctions refresh, operator alerts, Redis fallback status.
// All network calls are stubbed; nothing here reaches the UN site or a webhook.
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import {
  parseUnConsolidatedXml, refreshUnSanctionsList, findSanctionsMatches, setSanctionsFetcherForTesting,
} from '../../src/lib/compliance/un-sanctions-refresh';
import { sendAlert, setAlertSenderForTesting, alertsConfigured } from '../../src/lib/infra/alerts';
import { RedisService } from '../../src/lib/infra/redis';
import { POST as cronPost } from '../../src/app/api/v1/internal/cron/run/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

function unXml(n: number, extra = '') {
  const people = Array.from({ length: n }, (_, i) =>
    `<INDIVIDUAL><DATAID>${1000 + i}</DATAID><FIRST_NAME>Testperson${i}</FIRST_NAME><SECOND_NAME>Sanctioned</SECOND_NAME>` +
    `<UN_LIST_TYPE>Al-Qaida</UN_LIST_TYPE><REFERENCE_NUMBER>QDi.${i}</REFERENCE_NUMBER>` +
    `<INDIVIDUAL_ALIAS><ALIAS_NAME>Alias Number${i}</ALIAS_NAME></INDIVIDUAL_ALIAS></INDIVIDUAL>`).join('');
  return `<?xml version="1.0"?><CONSOLIDATED_LIST dateGenerated="2026-12-01T00:00:00Z"><INDIVIDUALS>${people}${extra}</INDIVIDUALS><ENTITIES/></CONSOLIDATED_LIST>`;
}
const ok = (body: string, headers: Record<string, string> = {}) => new Response(body, { status: 200, headers });

export async function runPhase72OpsTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 72: scheduled jobs, sanctions refresh, alerts, Redis fallback');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`72K ${name}: ${JSON.stringify(detail ?? '').slice(0, 200)}`); console.log(`  ✗ ${name}`); }
  };
  const saved = { ...process.env };
  const db: any = await PostgresConnectionManager.getClient();
  try {
    const parsed = parseUnConsolidatedXml(unXml(3));
    check('72K.1 parses names, aliases and reference numbers', parsed.entries.length === 3 && parsed.entries[0].referenceNumber === 'QDi.0'
      && parsed.entries[0].aliases.includes('Alias Number0'), parsed.entries[0]);

    setSanctionsFetcherForTesting(async () => ok(unXml(120)));
    const r1 = await refreshUnSanctionsList();
    check('72K.2 refresh loads the list in one go', r1.outcome === 'SUCCEEDED' && r1.entriesLoaded === 120, r1);
    const hit = await findSanctionsMatches('Sanctioned Testperson7', db);
    check('72K.3 screening finds a listed name with the words reversed', hit.some((h) => h.reference_number === 'QDi.7'), hit);
    const alias = await findSanctionsMatches('alias number9', db);
    check('72K.4 screening finds an alias', alias.length === 1, alias);

    setSanctionsFetcherForTesting(async () => { throw new Error('network down'); });
    const r2 = await refreshUnSanctionsList();
    const still = await findSanctionsMatches('Sanctioned Testperson7', db);
    check('72K.5 a failed download keeps the previous list', r2.outcome === 'FAILED' && still.length === 1, r2);

    setSanctionsFetcherForTesting(async () => ok('x', { 'content-length': String(80 * 1024 * 1024) }));
    const r3 = await refreshUnSanctionsList();
    check('72K.6 oversized downloads are refused', r3.outcome === 'FAILED' && /TOO_LARGE/.test(r3.error || ''), r3);

    setSanctionsFetcherForTesting(async () => ok(unXml(5)));
    const r4 = await refreshUnSanctionsList();
    check('72K.7 a suspiciously small list is refused', r4.outcome === 'FAILED' && /MALFORMED/.test(r4.error || ''), r4);

    // Alerts
    delete process.env.ALERT_WEBHOOK_URL;
    const sent: any[] = [];
    setAlertSenderForTesting(async (_u, init) => { sent.push(JSON.parse(String(init.body))); return new Response('ok'); });
    check('72K.8 alerts are a no-op when not configured', !alertsConfigured() && sendAlert({ kind: 'API_INTERNAL_ERROR', key: 'X', summary: 's' }) === false);
    process.env.ALERT_WEBHOOK_URL = 'https://alerts.example.test/hook';
    const a1 = sendAlert({ kind: 'SCHEDULED_JOB_FAILED', key: 'JOB', summary: 'Job failed for user@example.com', detail: 'PAN ABCDE1234F' });
    const a2 = sendAlert({ kind: 'SCHEDULED_JOB_FAILED', key: 'JOB', summary: 'again' });
    await new Promise((r) => setTimeout(r, 10));
    check('72K.9 alerts send once per event window', a1 === true && a2 === false && sent.length === 1, sent);
    check('72K.10 alert text strips characters used in emails and markup', !/@/.test(JSON.stringify(sent[0] || {})), sent[0]);
    setAlertSenderForTesting(null);
    delete process.env.ALERT_WEBHOOK_URL;

    // Cron endpoint
    const call = (headers: Record<string, string>, body: unknown) =>
      cronPost(new NextRequest('http://localhost/api/v1/internal/cron/run', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
    delete process.env.CRON_SECRET;
    const c1 = await call({}, { job: 'DAILY' });
    check('72K.11 cron endpoint is off (503) without CRON_SECRET', c1.status === 503, c1.status);
    process.env.CRON_SECRET = 'test-cron-secret-0123456789abcdef';
    const c2 = await call({ 'x-cron-secret': 'wrong' }, { job: 'DAILY' });
    const c3 = await call({}, { job: 'DAILY' });
    check('72K.12 wrong or missing secret is refused (401)', c2.status === 401 && c3.status === 401, [c2.status, c3.status]);
    const c4 = await call({ 'x-cron-secret': 'test-cron-secret-0123456789abcdef' }, { job: 'NOPE' });
    check('72K.13 unknown job is refused (400)', c4.status === 400, c4.status);
    setSanctionsFetcherForTesting(async () => ok(unXml(150)));
    const c5 = await call({ 'x-cron-secret': 'test-cron-secret-0123456789abcdef' }, { job: 'UN_SANCTIONS_REFRESH' });
    const j5: any = await c5.json();
    const run = (await db.query(`SELECT status, host FROM scheduled_job_runs WHERE job_name = 'UN_SANCTIONS_REFRESH' ORDER BY started_at DESC LIMIT 1;`)).rows[0];
    check('72K.14 the right secret runs the job and records the run', c5.status === 200 && j5.results?.UN_SANCTIONS_REFRESH?.outcome === 'SUCCEEDED'
      && run?.status === 'SUCCEEDED' && run?.host === 'cron', { status: c5.status, j5, run });
    const audit = (await db.query(`SELECT actor_role FROM audit_events WHERE action_type = 'SCHEDULED_JOB_RUN' ORDER BY id DESC LIMIT 1;`)).rows[0];
    check('72K.15 scheduled runs are audited as SYSTEM', audit?.actor_role === 'SYSTEM', audit);

    // Redis
    delete process.env.REDIS_URL; delete process.env.UPSTASH_REDIS_REST_URL;
    check('72K.16 no fallback episode is reported when Redis is not configured', RedisService.isUsingFallback() === false);
  } catch (e: any) {
    errors.push(`72K suite crashed: ${String(e?.message || e).slice(0, 300)}`);
  } finally {
    setSanctionsFetcherForTesting(null);
    setAlertSenderForTesting(null);
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
  return { passed, failed: errors.length, errors };
}
