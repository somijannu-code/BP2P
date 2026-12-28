// =============================================================================
// Owner-run: apply pending migrations to the Neon SANDBOX database, with a verified
// encrypted backup first. Used for migration 040 (Phase 58, ADR-001) and 041 (Phase 62).
//
// Run from the repo root on the owner's Mac (needs PostgreSQL 18 client tools):
//   npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=041
//
// Refuses to run unless: FINANCIAL_ENVIRONMENT=sandbox, all 11 LIVE_*_ENABLED=false,
// APP_ENV != production, the target is the Neon `neondb` database (or, after the Phase 86 move, a database in
// an Indian region), DATABASE_URL is not
// PROD_DATABASE_URL, and the ONLY pending migration(s) are the ones passed in --expect.
// Never prints connection strings or secrets. Backup key is written OUTSIDE the repo.
// =============================================================================

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { Client } from 'pg';
import { withStrictSslMode } from '../../src/db/strict-ssl-url';
import { MigrationRunner } from '../../src/db/migrate';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';
import { databaseRegion } from '../../src/lib/infra/data-residency';

const REPO = path.resolve(__dirname, '../..');
const MIGRATIONS_DIR = path.join(REPO, 'src/db/migrations');
const BACKUP_DIR = path.join(REPO, '.staging-backups', 'neon');
const KEY_DIR = path.join(os.homedir(), '.bankscart-backup-keys');
function evidenceFileFor(expected: string[]): string {
  const key = expected.join('-');
  return key === '040'
    ? path.join(REPO, 'docs/implementation/phase-58/neon-migration-040-evidence.json')
    : path.join(REPO, `docs/implementation/migrations/neon-migration-${key}-evidence.json`);
}
let EVIDENCE_FILE = evidenceFileFor(['040']);
const LIVE_FLAGS = [
  'LIVE_ESCROW_ENABLED', 'LIVE_DISBURSEMENT_ENABLED', 'LIVE_COLLECTIONS_ENABLED', 'LIVE_ESIGN_ENABLED',
  'LIVE_FINERACT_POSTING_ENABLED', 'LIVE_AADHAAR_KYC_ENABLED', 'LIVE_PAN_VERIFICATION_ENABLED',
  'LIVE_BUREAU_PULL_ENABLED', 'LIVE_SANCTIONS_SCREENING_ENABLED', 'LIVE_CKYCR_ENABLED', 'LIVE_REGULATORY_REPORTING_ENABLED',
];

const evidence: Record<string, unknown> = { startedAt: new Date().toISOString(), steps: [] as unknown[] };
const step = (name: string, status: 'PASS' | 'FAIL' | 'INFO', detail: unknown) => {
  (evidence.steps as unknown[]).push({ at: new Date().toISOString(), name, status, detail });
  console.log(`[${status}] ${name}${detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
};
const redact = (s: string) => s.replace(/postgres(ql)?:\/\/\S+/gi, '<redacted-url>').replace(/password=\S+/gi, 'password=<redacted>');
const writeEvidence = () => {
  evidence.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(EVIDENCE_FILE), { recursive: true });
  // Never overwrite the record of a successful run (a re-run once replaced 070's record with its own abort):
  // anything after a success is written beside it with a timestamp.
  let file = EVIDENCE_FILE;
  try {
    const prior = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8'));
    if (prior?.outcome === 'APPLIED_AND_VERIFIED') file = EVIDENCE_FILE.replace(/\.json$/, `.rerun-${String(evidence.startedAt).replace(/[:.]/g, '-')}.json`);
  } catch { /* no prior record */ }
  fs.writeFileSync(file, JSON.stringify(evidence, null, 2) + '\n');
  EVIDENCE_FILE = file;
};
let changesApplied = false;
const fail = (msg: string): never => {
  step('ABORTED', 'FAIL', redact(msg));
  // Once the runner has run, schema changes may have been committed: never claim otherwise.
  evidence.outcome = changesApplied ? 'APPLIED_UNEXPECTED_SET_CHECK_EVIDENCE' : 'ABORTED_NO_CHANGES_APPLIED';
  writeEvidence();
  console.error(
    changesApplied
      ? `\nStopped AFTER applying migrations: the applied set differs from --expect. Review the evidence and the pre-migration backup. Evidence: ${path.relative(REPO, EVIDENCE_FILE)}`
      : `\nAborted. No migration was applied. Evidence: ${path.relative(REPO, EVIDENCE_FILE)}`
  );
  process.exit(1);
};

function findPgTool(tool: 'pg_dump' | 'pg_restore'): string {
  const candidates = [`/opt/homebrew/opt/postgresql@18/bin/${tool}`, `/usr/local/opt/postgresql@18/bin/${tool}`, tool];
  for (const c of candidates) {
    const r = spawnSync(c, ['--version'], { encoding: 'utf8' });
    const m = /(\d+)\.(\d+)/.exec(r.stdout || '');
    if (r.status === 0 && m && Number(m[1]) >= 18) return c;
  }
  return fail(`${tool} version 18+ not found (install with: brew install postgresql@18)`);
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const expected = (args.find((a) => a.startsWith('--expect=')) || '').replace('--expect=', '').split(',').filter(Boolean).sort();
  if (!apply || expected.length === 0) {
    console.error('Usage: npx tsx scripts/ops/neon-migrate-with-backup.ts --apply --expect=041');
    process.exit(2);
  }
  evidence.expectedMigrations = expected;
  EVIDENCE_FILE = evidenceFileFor(expected);

  // 1. Environment safety gates
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  const env = process.env;
  if ((env.FINANCIAL_ENVIRONMENT || '').trim().toLowerCase() !== 'sandbox') fail('FINANCIAL_ENVIRONMENT is not sandbox');
  const liveOn = LIVE_FLAGS.filter((f) => (env[f] || '').trim().toLowerCase() === 'true');
  if (liveOn.length > 0) fail(`LIVE flags enabled: ${liveOn.join(', ')}`);
  if ((env.APP_ENV || '').trim().toLowerCase() === 'production') fail('APP_ENV is production');
  const rawUrl = (env.DATABASE_URL || '').trim();
  if (!rawUrl) fail('DATABASE_URL missing in .env.local');
  if (env.PROD_DATABASE_URL && env.PROD_DATABASE_URL.trim() === rawUrl) fail('DATABASE_URL equals PROD_DATABASE_URL');
  step('ENVIRONMENT_GATES', 'PASS', { financialEnvironment: 'sandbox', liveFlagsFalse: LIVE_FLAGS.length, appEnv: env.APP_ENV || '(unset)' });

  // 2. Direct (unpooled) Neon endpoint — never pg_dump through -pooler (Phase 56.5 finding).
  // Phase 86: after the move to India (docs/operations/DATA_RESIDENCY_INDIA.md) the sandbox is no longer on Neon,
  // so a database in an Indian region is accepted too (DATABASE_REGION when the host name does not show it).
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return fail('DATABASE_URL is not a valid URL');
  }
  const isNeon = url.hostname.endsWith('.neon.tech');
  if (!isNeon && databaseRegion(rawUrl, env.DATABASE_REGION).inIndia !== true) {
    fail('Target is neither the Neon sandbox nor a database in an Indian region (set DATABASE_REGION if the host name does not show the region)');
  }
  if (isNeon) url.hostname = url.hostname.replace('-pooler.', '.');
  const rootCert = url.searchParams.get('sslrootcert') || '';
  const directUrl = url.toString();
  const where = databaseRegion(rawUrl, env.DATABASE_REGION);
  step('TARGET', 'INFO', { provider: where.provider, region: where.region, regionBasis: where.basis, pooler: false });

  const client = new Client({ connectionString: withStrictSslMode(directUrl), ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    const id = (await client.query("SELECT current_database() AS db, current_user AS usr, current_setting('server_version_num')::int AS ver")).rows[0];
    if (isNeon && id.db !== 'neondb') fail(`Unexpected database '${id.db}' (expected neondb)`);
    // Neon runs 18. After the move to India the database may be on 17 (Supabase): the version-18 tools read both.
    if (id.ver < (isNeon ? 180000 : 170000)) fail(`Unexpected server version ${id.ver}`);
    const counts = (await client.query('SELECT (SELECT COUNT(*) FROM participants)::int AS participants, (SELECT COUNT(*) FROM auth_users)::int AS auth_users')).rows[0];
    step('DATABASE_IDENTITY', 'PASS', { database: id.db, serverVersionNum: id.ver, ...counts });

    // 3. Pending migrations must be exactly the expected set; applied checksums must match files
    const applied = new Map<string, string>(
      (await client.query('SELECT version, checksum FROM schema_migrations ORDER BY version')).rows.map((r: any) => [r.version, r.checksum])
    );
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const pending: string[] = [];
    const preflightSums = new Map<string, string>();
    for (const f of files) {
      const v = f.split('_')[0];
      const sum = crypto.createHash('sha256').update(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).digest('hex');
      if (applied.has(v)) {
        if (applied.get(v) !== sum) fail(`Checksum mismatch for applied migration ${f}`);
      } else {
        pending.push(v);
        preflightSums.set(f, sum);
      }
    }
    step('MIGRATION_PREFLIGHT', 'PASS', { appliedCount: applied.size, pending });
    // Running the same command again is a no-op: nothing pending and every expected migration already applied
    // (its checksum was just checked above). Leave the earlier evidence untouched.
    if (pending.length === 0 && expected.every((v) => applied.has(v))) {
      console.log(`\nNothing to do: ${expected.join(', ')} already applied (checksums match). The evidence from the run that applied it is unchanged.`);
      return;
    }
    if (JSON.stringify(pending.sort()) !== JSON.stringify(expected)) {
      fail(`Pending migrations ${JSON.stringify(pending)} differ from expected ${JSON.stringify(expected)}`);
    }

    // 4. Encrypted, verified backup BEFORE any change
    const pgDump = findPgTool('pg_dump');
    const pgRestore = findPgTool('pg_restore');
    const pgEnv = {
      ...process.env,
      PGHOST: url.hostname,
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: url.pathname.replace(/^\//, ''),
      // With the provider's CA file (sslrootcert in DATABASE_URL) libpq checks the certificate and host name too.
      PGSSLMODE: rootCert ? 'verify-full' : 'require',
      ...(rootCert ? { PGSSLROOTCERT: rootCert } : {}),
    };
    const t0 = Date.now();
    const dump = spawnSync(pgDump, ['-Fc', '--no-owner', '--no-privileges'], { env: pgEnv, maxBuffer: 1024 * 1024 * 512 });
    if (dump.status !== 0 || !dump.stdout || dump.stdout.length === 0) fail(`pg_dump failed: ${redact(String(dump.stderr || ''))}`);
    const plain: Buffer = dump.stdout as Buffer;
    const tmpDump = path.join(os.tmpdir(), `bankscart-neon-${process.pid}.dump`);
    fs.writeFileSync(tmpDump, plain, { mode: 0o600 });
    const list = spawnSync(pgRestore, ['--list', tmpDump], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 64 });
    fs.rmSync(tmpDump, { force: true });
    const tocEntries = (list.stdout || '').split('\n').filter((l) => /^\d+;/.test(l)).length;
    if (list.status !== 0 || tocEntries === 0) fail('pg_restore --list could not read the dump');

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `neondb-pre-${expected.join('-')}-${stamp}.dump.enc`;
    const key32 = crypto.randomBytes(32);
    const artifact = CloudBackupService.writeEncryptedBackupFile({ outputDir: BACKUP_DIR, fileName, plaintext: plain, key32, prefix: 'bankscart/sandbox/neon' });
    fs.mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
    const keyPath = path.join(KEY_DIR, `${fileName}.key`);
    fs.writeFileSync(keyPath, key32.toString('hex') + '\n', { mode: 0o600 });
    const roundTrip = CloudBackupService.decryptPayload(fs.readFileSync(artifact.filePath), Buffer.from(fs.readFileSync(keyPath, 'utf8').trim(), 'hex'));
    if (!roundTrip.equals(plain)) fail('Backup decrypt round-trip mismatch');
    step('BACKUP', 'PASS', {
      file: path.relative(REPO, artifact.filePath),
      keyFile: keyPath.replace(os.homedir(), '~'),
      plaintextBytes: artifact.plaintextBytes,
      ciphertextSha256: artifact.ciphertextSha256,
      plaintextSha256: artifact.plaintextSha256,
      tocEntries,
      durationMs: Date.now() - t0,
      decryptRoundTrip: true,
    });

    // 5. Apply via the project's checksum-validated, transactional MigrationRunner
    // The backup can take minutes: if migration files appeared or changed meanwhile, stop before applying anything.
    const filesNow = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const pendingNow = filesNow.map((f) => f.split('_')[0]).filter((v) => !applied.has(v)).sort();
    if (JSON.stringify(pendingNow) !== JSON.stringify(expected)) {
      fail(`Migration files changed during the backup: pending is now ${JSON.stringify(pendingNow)}, expected ${JSON.stringify(expected)}`);
    }
    for (const f of filesNow.filter((x) => expected.includes(x.split('_')[0]))) {
      const sum = crypto.createHash('sha256').update(fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8')).digest('hex');
      if (preflightSums.get(f) !== sum) fail(`Migration file ${f} changed during the backup`);
    }
    const runner = new MigrationRunner({ query: (sql: string, params?: any[]) => client.query(sql, params) as any } as any, MIGRATIONS_DIR);
    changesApplied = true;
    const appliedNow = await runner.migrate();
    const appliedVersions = appliedNow.map((f) => f.split('_')[0]).sort();
    if (JSON.stringify(appliedVersions) !== JSON.stringify(expected)) fail(`Runner applied ${JSON.stringify(appliedNow)} (expected ${expected})`);
    step('APPLY', 'PASS', { applied: appliedNow });

    // 6. Post-verification
    const post = (await client.query(
      `SELECT
         (SELECT COUNT(*) FROM schema_migrations)::int AS migrations,
         (SELECT MAX(version) FROM schema_migrations) AS latest,
         (SELECT to_regclass('public.identity_verification_decisions') IS NOT NULL) AS decisions_table,
         (SELECT COUNT(*) FROM pg_indexes WHERE indexname IN ('uq_identity_records_participant','uq_compliance_cases_one_open_per_type'))::int AS new_indexes,
         (SELECT COUNT(*) FROM pg_trigger WHERE tgname IN ('trg_identity_decisions_immutability','trg_identity_decisions_truncate'))::int AS triggers,
         (SELECT is_nullable FROM information_schema.columns WHERE table_name='identity_records' AND column_name='aadhaar_masked') AS aadhaar_nullable,
         (SELECT COUNT(*) FROM participants)::int AS participants`
    )).rows[0];
    const ok = post.latest === expected[expected.length - 1] && post.decisions_table && post.new_indexes === 2 && post.triggers === 2 && post.aadhaar_nullable === 'YES';
    step('POST_VERIFY', ok ? 'PASS' : 'FAIL', post);
    evidence.outcome = ok ? 'APPLIED_AND_VERIFIED' : 'APPLIED_VERIFY_FAILED';
    evidence.rollback =
      'Migration is additive. To roll back, restore the encrypted pre-040 backup into a NEW Neon branch, verify, then repoint DATABASE_URL (owner-approved).';
  } finally {
    await client.end();
  }
  writeEvidence();
  console.log(`\nDone: ${evidence.outcome}. Evidence: ${path.relative(REPO, EVIDENCE_FILE)}`);
  process.exit(evidence.outcome === 'APPLIED_AND_VERIFIED' ? 0 : 1);
}

main().catch((e) => fail(String(e?.message || e)));
