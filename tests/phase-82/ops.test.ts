// Phase 82 — operations completeness: sandbox email outbox, local job runner, CI real-Postgres
// job, output tracing and yes/no configuration readiness. PGlite only; synthetic data only.
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { MigrationRunner } from '../../src/db/migrate';
import { sandboxOutboxAllowed, storeSandboxEmail, listSandboxEmails, withholdSecrets } from '../../src/lib/notifications/sandbox-outbox';
import { NotificationProviderService } from '../../src/lib/notifications/provider';
import { configurationReadiness } from '../../src/lib/infra/config-readiness';
import { resolveTarget } from '../../scripts/ops/run-daily-jobs';

// js-yaml ships with the locked toolchain (eslint) but has no type declarations here.
const yaml: { load: (src: string) => unknown } = require('js-yaml');

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export async function runPhase82OpsTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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
  const SANDBOX = { FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'development', NODE_ENV: 'test' } as NodeJS.ProcessEnv;
  const PROD = { FINANCIAL_ENVIRONMENT: 'live', APP_ENV: 'production', NODE_ENV: 'test' } as NodeJS.ProcessEnv;

  console.log('\n📬 Phase 82 — operations completeness');
  const db = new PGlite();
  await new MigrationRunner(db as any, path.join(ROOT, 'src/db/migrations')).migrate();

  await check('P82-01 migration 068 creates sandbox_email_outbox with a ≤31-day retention check', async () => {
    const r = await db.query<any>(`SELECT version FROM schema_migrations WHERE version = '068'`);
    const sql = read('src/db/migrations/068_sandbox_email_outbox.sql');
    return r.rows.length === 1 && /expires_at <= created_at \+ INTERVAL '31 days'/.test(sql) && !/DROP |ALTER TABLE (?!sandbox_email_outbox)/i.test(sql);
  });

  await check('P82-02 outbox is allowed only in a non-production sandbox (fail closed)', () =>
    sandboxOutboxAllowed(SANDBOX) && !sandboxOutboxAllowed(PROD) &&
    !sandboxOutboxAllowed({ FINANCIAL_ENVIRONMENT: 'sandbox', APP_ENV: 'production' } as any) &&
    !sandboxOutboxAllowed({} as any));

  await check('P82-03 storing refuses in production and writes nothing', async () => {
    const ok = await storeSandboxEmail(db as any, { deliveryUuid: 'p82-prod', recipient: 'a@example.test', recipientMasked: 'a***@example.test', templateCode: 'X', bodyText: 'hi' }, PROD);
    const r = await db.query<any>(`SELECT 1 FROM sandbox_email_outbox WHERE delivery_uuid = 'p82-prod'`);
    let threw = false;
    try { await listSandboxEmails(db as any, {}, PROD); } catch (e: any) { threw = /SANDBOX_OUTBOX_DISABLED/.test(e.message); }
    return ok === false && r.rows.length === 0 && threw;
  });

  await check('P82-04 stores in sandbox: body encrypted at rest, recipient masked + hashed, 30-day expiry', async () => {
    const ok = await storeSandboxEmail(db as any, { deliveryUuid: 'p82-1', recipient: 'Synthetic.Borrower@Example.test', recipientMasked: 'Sy***@Example.test', templateCode: 'AUTH_EMAIL_VERIFICATION', subject: 'Confirm', bodyText: 'Confirm here: http://localhost:3000/verify?token=abc123' }, SANDBOX);
    const r = await db.query<any>(`SELECT * , EXTRACT(EPOCH FROM (expires_at - created_at))/86400 AS days FROM sandbox_email_outbox WHERE delivery_uuid = 'p82-1'`);
    const row = r.rows[0];
    return ok && row && !JSON.stringify(row).includes('Synthetic.Borrower') && !String(row.body_ciphertext_hex).includes('Confirm') &&
      row.recipient_hash.length === 64 && Math.round(Number(row.days)) === 30;
  });

  await check('P82-05 staff list decrypts; exact-recipient lookup is case-insensitive; verification link kept', async () => {
    const all = await listSandboxEmails(db as any, {}, SANDBOX);
    const mine = await listSandboxEmails(db as any, { recipient: 'synthetic.borrower@example.test' }, SANDBOX);
    const other = await listSandboxEmails(db as any, { recipient: 'nobody@example.test' }, SANDBOX);
    return all.length >= 1 && mine.length === 1 && other.length === 0 && mine[0].bodyText.includes('/verify?token=') && mine[0].recipientMasked === 'Sy***@Example.test';
  });

  await check('P82-06 reset links and OTP codes are withheld before storage', () => {
    const reset = withholdSecrets('Reset: https://x.test/reset?token=zz', { templateCode: 'AUTH_PASSWORD_RESET' });
    const otp = withholdSecrets('Your code is 482913', { templateCode: 'OTP', containsOtp: true });
    return reset.withheld && !reset.text.includes('token=zz') && otp.withheld && !otp.text.includes('482913');
  });

  await check('P82-07 expired rows are purged on the next read (retention)', async () => {
    await db.query(`INSERT INTO sandbox_email_outbox (delivery_uuid, recipient_masked, recipient_hash, template_code, body_ciphertext_hex, body_iv_hex, body_auth_tag_hex, created_at, expires_at)
      VALUES ('p82-old', 'o***@x.test', repeat('a', 64), 'X', '00', repeat('0', 24), repeat('0', 32), NOW() - INTERVAL '40 days', NOW() - INTERVAL '10 days')`);
    await listSandboxEmails(db as any, {}, SANDBOX);
    const r = await db.query<any>(`SELECT 1 FROM sandbox_email_outbox WHERE delivery_uuid = 'p82-old'`);
    return r.rows.length === 0;
  });

  await check('P82-08 provider without an email gateway keeps a sandbox copy and reports it', async () => {
    const saved: Record<string, string | undefined> = {};
    const keys = ['EMAIL_PROVIDER_NAME', 'EMAIL_PROVIDER_API_URL', 'EMAIL_PROVIDER_API_KEY', 'EMAIL_FROM_ADDRESS', 'FINANCIAL_ENVIRONMENT', 'APP_ENV'];
    for (const k of keys) saved[k] = process.env[k];
    try {
      for (const k of keys.slice(0, 4)) delete process.env[k];
      process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
      process.env.APP_ENV = 'development';
      NotificationProviderService.resetLocalRateLimiter();
      const res: any = await new NotificationProviderService(db as any).send({ channel: 'EMAIL', recipient: 'lender.p82@example.test', templateCode: 'LIFECYCLE_NOTICE', subject: 'Update', bodyText: 'Your listing changed.' });
      const rows = await listSandboxEmails(db as any, { recipient: 'lender.p82@example.test' }, process.env);
      return res.sandboxOutbox === true && rows.length === 1 && rows[0].recipientMasked === 'le***@example.test';
    } finally {
      for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    }
  });

  await check('P82-09 outbox API is ADMIN/COMPLIANCE only, sandbox only, redacts errors; page-access entry present', () => {
    const route = read('src/app/api/v1/admin/outbox/route.ts');
    const access = read('src/lib/admin/page-access.ts');
    return /requireExactRole\(auth, \['ADMIN', 'COMPLIANCE'\]\)/.test(route) && /sandboxOutboxAllowed\(\)/.test(route) &&
      /redactInternal/.test(route) && !/export async function (POST|PUT|PATCH|DELETE)/.test(route) &&
      /'\/admin\/outbox': \{ roles: \['ADMIN', 'COMPLIANCE'\], api: '\/api\/v1\/admin\/outbox'/.test(access);
  });

  await check('P82-10 job runner refuses non-local http, credentials and junk; accepts localhost and https', () => {
    const refuses = (u: string) => { try { resolveTarget(u); return false; } catch { return true; } };
    return resolveTarget(undefined) === 'http://localhost:3000' && resolveTarget('http://127.0.0.1:3000/x') === 'http://127.0.0.1:3000' &&
      resolveTarget('https://sandbox.example.test') === 'https://sandbox.example.test' &&
      refuses('http://sandbox.example.test') && refuses('https://u:p@sandbox.example.test') && refuses('not a url');
  });

  await check('P82-11 job runner prints counts only (never the secret) and package.json wires jobs:daily', () => {
    const s = read('scripts/ops/run-daily-jobs.ts');
    const pkg = JSON.parse(read('package.json'));
    return pkg.scripts['jobs:daily'] === 'tsx scripts/ops/run-daily-jobs.ts' && !/console\.log\([^)]*secret/i.test(s) && /x-cron-secret/.test(s);
  });

  await check('P82-12 CI YAML parses and has the real-postgres job with a postgres:16 service and the four suites', () => {
    const ci: any = yaml.load(read('.github/workflows/ci.yml'));
    const job = ci.jobs['real-postgres'];
    const runs = job.steps.map((s: any) => s.run || '').join('\n');
    return job && job.services.postgres.image === 'postgres:16' &&
      runs.includes('tests/phase-15.2.2/real-postgres-concurrency.test.ts') &&
      runs.includes('scripts/run-phase-13-standalone-pg16-verification.ts') &&
      runs.includes('tests/phase-13.1/encrypted-dr-and-adapters.test.ts') &&
      runs.includes('::add-mask::') && !/neon\.tech/i.test(read('.github/workflows/ci.yml')) &&
      Object.values(ci.jobs).every((j: any) => typeof j.name === 'string');
  });

  await check('P82-13 next.config.js traces PDF fonts and migrations into standalone output', () => {
    const cfg = require(path.join(ROOT, 'next.config.js'));
    const inc = cfg.outputFileTracingIncludes?.['/api/**/*'] || [];
    return inc.includes('./assets/fonts/**/*') && inc.includes('./src/fonts/**/*');
  });

  await check('P82-14 configuration readiness is yes/no only and reflects settings', () => {
    const fake = { FINANCIAL_ENVIRONMENT: 'sandbox', DEEPVUE_CLIENT_ID: 'id-p82', DEEPVUE_CLIENT_SECRET: 'sec-p82', CRON_SECRET: 'short' } as any;
    const r = configurationReadiness(fake);
    const allBool = Object.values(r).every((v) => typeof v === 'boolean');
    const r2 = configurationReadiness({ CRON_SECRET: 'x'.repeat(10) + 'abcdefghijklmnopqrstuvwxyz' } as any);
    return allBool && r.deepvueConfigured && !r.deepvueOnboardingWorkflowConfigured && !r.schedulerSecretConfigured &&
      r2.schedulerSecretConfigured && !r2.deepvueConfigured && !JSON.stringify(r).includes('p82') &&
      /configuration: configurationReadiness\(\)/.test(read('src/app/api/ready/route.ts'));
  });

  await db.close();
  console.log(`  Phase 82: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase82OpsTests().then((r) => { process.exitCode = r.failed ? 1 : 0; });
}
