// Phase 64: staging release preflight evaluator (pure, secret-free).
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { evaluateStagingConfig, LIVE_FLAGS } from '../../src/lib/ops/staging-release-preflight';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.resolve(__dirname, '../..');

function parse(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || t.indexOf('=') <= 0) continue;
    out[t.slice(0, t.indexOf('=')).trim()] = t.slice(t.indexOf('=') + 1).trim();
  }
  return out;
}

export async function runPhase64PreflightTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 64: Staging Release Preflight');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`64P ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const migrations = fs.readdirSync(path.join(ROOT, 'src/db/migrations')).filter((f) => /^\d{3}_/.test(f)).map((f) => f.slice(0, 3));
  const secret = crypto.randomBytes(48).toString('hex');
  const dbPassword = crypto.randomBytes(18).toString('hex');
  const good: Record<string, string> = {
    APP_ENV: 'staging', NODE_ENV: 'production', FINANCIAL_ENVIRONMENT: 'sandbox', SESSION_SECRET: secret,
    APP_BASE_URL: 'https://app-staging.bankscart.com', SESSION_COOKIE_SECURE: 'true',
    CORS_ALLOWED_ORIGINS: 'https://app-staging.bankscart.com',
    DATABASE_URL: `postgresql://app:${dbPassword}@db.staging.internal:5432/bankscart?sslmode=require`,
    PROD_DATABASE_URL: 'postgresql://app:x@db.prod.internal:5432/bankscart?sslmode=require',
    REDIS_URL: 'rediss://default:abc@redis.staging.internal:6379',
  };
  for (const f of LIVE_FLAGS) good[f] = 'false';
  const fails = (env: Record<string, string>, id: string) => evaluateStagingConfig(env, { migrationVersions: migrations }).checks.find((c) => c.id === id)?.status === 'FAIL';

  const ok = evaluateStagingConfig(good, { migrationVersions: migrations });
  check('64P.1 a correct staging configuration is GO with no failures', ok.outcome === 'GO' && ok.failed === 0, ok.checks.filter((c) => c.status !== 'PASS'));
  const tpl = evaluateStagingConfig(parse(path.join(ROOT, '.env.staging.example')), { migrationVersions: migrations });
  check('64P.2 the unfilled template is NO_GO (placeholder secrets detected)', tpl.outcome === 'NO_GO' && tpl.checks.some((c) => c.id === 'PLACEHOLDERS' && c.status === 'FAIL'), tpl.failed);
  check('64P.3 any LIVE_* flag set to true is a failure', fails({ ...good, LIVE_DISBURSEMENT_ENABLED: 'true' }, 'LIVE_FLAGS'));
  check('64P.4 FINANCIAL_ENVIRONMENT other than sandbox is a failure', fails({ ...good, FINANCIAL_ENVIRONMENT: 'production' }, 'FINANCIAL_ENVIRONMENT'));
  check('64P.5 staging pointed at the production database host is a failure', fails({ ...good, PROD_DATABASE_URL: 'postgresql://a:b@db.staging.internal:5432/other' }, 'DATABASE_ISOLATION'));
  check('64P.6 remote database without TLS is a failure', fails({ ...good, DATABASE_URL: 'postgresql://a:b@db.staging.internal:5432/x' }, 'DATABASE_URL'));
  check('64P.7 wildcard CORS is a failure', fails({ ...good, CORS_ALLOWED_ORIGINS: '*' }, 'CORS'));
  check('64P.8 weak session secret is a failure', fails({ ...good, SESSION_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, 'SESSION_SECRET'));
  check('64P.9 http base URL / insecure cookies are failures', fails({ ...good, APP_BASE_URL: 'http://x.test' }, 'BASE_URL_HTTPS') && fails({ ...good, SESSION_COOKIE_SECURE: 'false' }, 'SESSION_COOKIE_SECURE'));
  check('64P.10 a gap in the migration inventory is a failure', evaluateStagingConfig(good, { migrationVersions: ['001', '002', '004'] }).checks.find((c) => c.id === 'MIGRATION_INVENTORY')?.status === 'FAIL');
  const serialized = JSON.stringify([ok, tpl, evaluateStagingConfig({ ...good, LIVE_ESCROW_ENABLED: 'true' }, { migrationVersions: migrations })]);
  check('64P.11 report never contains a configuration value (secret, password, URL)', !serialized.includes(secret) && !serialized.includes(dbPassword) && !serialized.includes('db.staging.internal') && !serialized.includes('postgresql://'));

  console.log(`\n  Phase 64 preflight suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
