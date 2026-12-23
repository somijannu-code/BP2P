// =============================================================================
// Staging release preflight (Phase 64) — pure evaluator, secret-free output.
// Reports PASS / WARN / FAIL per check with a reason; NEVER includes a configuration value.
// =============================================================================

import { databaseRegion } from '../infra/data-residency';

export const LIVE_FLAGS = [
  'LIVE_ESCROW_ENABLED', 'LIVE_DISBURSEMENT_ENABLED', 'LIVE_COLLECTIONS_ENABLED', 'LIVE_ESIGN_ENABLED',
  'LIVE_FINERACT_POSTING_ENABLED', 'LIVE_AADHAAR_KYC_ENABLED', 'LIVE_PAN_VERIFICATION_ENABLED',
  'LIVE_BUREAU_PULL_ENABLED', 'LIVE_SANCTIONS_SCREENING_ENABLED', 'LIVE_CKYCR_ENABLED', 'LIVE_REGULATORY_REPORTING_ENABLED',
] as const;

export type CheckStatus = 'PASS' | 'WARN' | 'FAIL';
export interface PreflightCheck { id: string; status: CheckStatus; reason: string }
export interface PreflightReport { outcome: 'GO' | 'NO_GO'; checks: PreflightCheck[]; failed: number; warnings: number }

// Placeholder markers anywhere in a value (templates embed them, e.g. REPLACE_WITH_RANDOM_SECRET,
// or inside URL credentials).
const PLACEHOLDER = /(REPLACE[-_ ]?(WITH|ME)|CHANGE[-_ ]?ME|YOUR[-_][A-Z0-9_-]*[-_]HERE|PLACEHOLDER|<[^>]+>|\$\{[^}]+\}|^(todo|example|xxx+)$)/i;

function host(url: string): string | null {
  try { return new URL(url).host.toLowerCase(); } catch { return null; }
}

export function evaluateStagingConfig(env: Record<string, string | undefined>, repo: { migrationVersions: string[] }): PreflightReport {
  const checks: PreflightCheck[] = [];
  const add = (id: string, status: CheckStatus, reason: string) => checks.push({ id, status, reason });
  const v = (k: string) => (env[k] || '').trim();

  add('APP_ENV', v('APP_ENV') === 'staging' ? 'PASS' : 'FAIL', v('APP_ENV') === 'staging' ? 'APP_ENV is staging' : 'APP_ENV must be "staging" for a staging release');
  add('NODE_ENV', v('NODE_ENV') === 'production' ? 'PASS' : 'WARN', v('NODE_ENV') === 'production' ? 'optimised production runtime' : 'NODE_ENV should be "production" on staging servers');
  add('FINANCIAL_ENVIRONMENT', v('FINANCIAL_ENVIRONMENT').toLowerCase() === 'sandbox' ? 'PASS' : 'FAIL', 'FINANCIAL_ENVIRONMENT must be "sandbox"');

  const live = LIVE_FLAGS.filter((f) => v(f).toLowerCase() === 'true');
  add('LIVE_FLAGS', live.length === 0 ? 'PASS' : 'FAIL', live.length === 0 ? `all ${LIVE_FLAGS.length} LIVE_* flags are off` : `live flags enabled: ${live.join(', ')}`);

  const secret = v('SESSION_SECRET');
  const secretOk = secret.length >= 32 && !PLACEHOLDER.test(secret) && new Set(secret).size >= 10;
  add('SESSION_SECRET', secretOk ? 'PASS' : 'FAIL', secretOk ? 'present, ≥32 chars, not a placeholder' : 'missing, shorter than 32 characters, low-entropy or a placeholder');

  const baseUrl = v('APP_BASE_URL') || v('STAGING_BASE_URL');
  const https = baseUrl.startsWith('https://');
  add('BASE_URL_HTTPS', https ? 'PASS' : 'FAIL', https ? 'public base URL uses https' : 'APP_BASE_URL/STAGING_BASE_URL must be an https:// URL');
  add('SESSION_COOKIE_SECURE', v('SESSION_COOKIE_SECURE') === 'true' ? 'PASS' : 'FAIL', 'SESSION_COOKIE_SECURE must be "true" behind HTTPS');

  const cors = v('CORS_ALLOWED_ORIGINS');
  const corsBad = cors.split(',').map((s) => s.trim()).filter(Boolean).filter((o) => o === '*' || !o.startsWith('https://'));
  add('CORS', corsBad.length === 0 ? 'PASS' : 'FAIL', corsBad.length === 0 ? 'no wildcard or non-https origins' : `${corsBad.length} wildcard/non-https origin(s) in CORS_ALLOWED_ORIGINS`);

  add('PERSONA_SWITCH', v('ENABLE_DEV_PERSONA_SWITCH').toLowerCase() === 'true' ? 'WARN' : 'PASS', 'persona switch is retired in code; the flag should be unset');

  const db = v('DATABASE_URL');
  const dbHost = host(db);
  if (!db || !dbHost) add('DATABASE_URL', 'FAIL', 'DATABASE_URL missing or not a valid URL');
  else {
    const local = /^(localhost|127\.0\.0\.1|postgres)(:\d+)?$/.test(dbHost);
    const tls = /sslmode=(require|verify-full|verify-ca)/.test(db);
    add('DATABASE_URL', local || tls ? 'PASS' : 'FAIL', local ? 'local/compose database' : tls ? 'remote database with TLS (sslmode)' : 'remote database without sslmode=require');
    const prodHost = host(v('PROD_DATABASE_URL'));
    add('DATABASE_ISOLATION', prodHost && prodHost === dbHost ? 'FAIL' : 'PASS', prodHost && prodHost === dbHost ? 'staging DATABASE_URL points at the production database host' : 'staging database is not the production database host');
    // Phase 86: RBI P2P Directions 2025 para 22(10) — data must be stored and processed on hardware in India.
    // Outside India fails. A region the host name does not show is a warning: declare it (DATABASE_REGION) and keep
    // the provider's confirmation on file; a declared region is still only a warning, because nothing here can check it.
    const residency = databaseRegion(db, v('DATABASE_REGION'));
    const declared = residency.basis === 'DECLARED';
    add('DATA_RESIDENCY_INDIA',
      residency.inIndia === false ? 'FAIL' : (residency.inIndia === true && !declared) || residency.provider === 'LOCAL' ? 'PASS' : 'WARN',
      residency.inIndia === false
        ? `database is in ${residency.region}${declared ? ' (declared)' : ''}, outside India (RBI P2P Directions 2025 para 22(10)): move it first, see docs/operations/DATA_RESIDENCY_INDIA.md`
        : residency.inIndia === true && !declared ? `database is in an Indian region (${residency.region})`
        : residency.inIndia === true ? `database region declared as ${residency.region} (the host name does not show it): keep the provider's confirmation on file`
        : residency.provider === 'LOCAL' ? 'local database (it is wherever this server is)'
        : 'database region is not visible from the host name: confirm with the provider that it is in India and set DATABASE_REGION');
  }
  add('REDIS', v('REDIS_URL') || v('UPSTASH_REDIS_REST_URL') ? 'PASS' : 'WARN', v('REDIS_URL') || v('UPSTASH_REDIS_REST_URL') ? 'shared revocation/rate-limit store configured' : 'no Redis configured: revocation falls back to PostgreSQL, rate limits are per-instance');
  // Rate-limit keys include IP addresses and sign-in names, so the Redis store must be in India too. No common
  // Redis host name shows its region, so a remote Redis is always a confirmation item.
  const redisHost = host(v('REDIS_URL') || v('UPSTASH_REDIS_REST_URL'));
  if (redisHost && !/^(localhost|127\.0\.0\.1|redis)(:\d+)?$/.test(redisHost)) {
    add('REDIS_RESIDENCY_INDIA', 'WARN', 'confirm the Redis store is hosted in India (Upstash: primary region Mumbai, ap-south-1, and no read regions outside India)');
  }

  const placeholders = Object.entries(env).filter(([k, val]) => /^[A-Z0-9_]+$/.test(k) && val && PLACEHOLDER.test(val.trim())).map(([k]) => k);
  add('PLACEHOLDERS', placeholders.length === 0 ? 'PASS' : 'FAIL', placeholders.length === 0 ? 'no placeholder values' : `placeholder values in: ${placeholders.join(', ')}`);

  const versions = [...repo.migrationVersions].sort();
  const contiguous = versions.every((ver, i) => Number(ver) === i + 1);
  add('MIGRATION_INVENTORY', contiguous && versions.length > 0 ? 'PASS' : 'FAIL', `${versions.length} forward-only migrations, latest ${versions[versions.length - 1] || 'none'}${contiguous ? '' : ' (gap detected)'}`);

  const failed = checks.filter((c) => c.status === 'FAIL').length;
  const warnings = checks.filter((c) => c.status === 'WARN').length;
  return { outcome: failed === 0 ? 'GO' : 'NO_GO', checks, failed, warnings };
}
