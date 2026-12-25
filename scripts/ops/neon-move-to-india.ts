// =============================================================================
// Phase 86 — owner-run: copy the Neon SANDBOX database into a PostgreSQL database in India, then prove the
// copy matches table by table and rupee by rupee.
// Why: RBI (NBFC – Peer to Peer Lending Platform) Directions, 2025, para 22(10) — all data relating to the
// platform's activities and participants must be stored and processed on hardware located within India.
// Neon has no Indian region and a Neon project's region cannot be changed, so the target is another
// provider's PostgreSQL (17 or newer) in an Indian region. Full steps: docs/operations/DATA_RESIDENCY_INDIA.md
//
//   1. Create the new database in an Indian region (Supabase Mumbai, AWS RDS Mumbai/Hyderabad, Azure Central
//      India, Google Cloud SQL Mumbai/Delhi or Oracle Cloud Mumbai/Hyderabad).
//   2. In .env.local add TARGET_DATABASE_URL (and, only if needed, TARGET_DATABASE_REGION and
//      TARGET_DATABASE_CA_FILE — see the runbook).
//   3. Stop the dev server, so nothing writes while the copy runs.
//   4. npx tsx scripts/ops/neon-move-to-india.ts --copy        (needs PostgreSQL 18 client tools)
//
// Refuses unless: FINANCIAL_ENVIRONMENT=sandbox, all 11 LIVE_*_ENABLED=false, APP_ENV is not production, the
// source is the Neon sandbox, the target is in India and empty, the two are different databases and neither is
// PROD_DATABASE_URL. The source is only read. The target's TLS certificate is checked before any data is sent.
// The script never edits .env.local, never deletes anything and never prints a connection string, host name,
// user or password.
// =============================================================================

import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import { Client } from 'pg';
import { withStrictSslMode } from '../../src/db/strict-ssl-url';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';
import { planIndiaMove } from '../../src/lib/infra/india-move-plan';
import { verifyDatabaseCopy, tableRowCounts, changedTables } from '../../src/lib/infra/db-copy-verify';
import { closeWebAccess, openToWeb } from '../../src/lib/infra/provider-web-access';
import { LIVE_FLAGS } from '../../src/lib/ops/staging-release-preflight';

const REPO = path.resolve(__dirname, '../..');
const BACKUP_DIR = path.join(REPO, '.staging-backups', 'neon');
const KEY_DIR = path.join(os.homedir(), '.bankscart-backup-keys');
const EVIDENCE_FILE = path.join(REPO, 'docs/implementation/phase-86/neon-move-to-india-evidence.json');

const evidence: Record<string, unknown> = { startedAt: new Date().toISOString(), steps: [] as unknown[] };
const step = (name: string, status: 'PASS' | 'FAIL' | 'INFO', detail?: unknown) => {
  (evidence.steps as unknown[]).push({ at: new Date().toISOString(), name, status, detail });
  console.log(`[${status}] ${name}${detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
};
// Never print a connection string or a host name, whatever a tool's error message contains.
const redact = (s: string) =>
  s.replace(/postgres(ql)?:\/\/\S+/gi, '<redacted-url>')
    .replace(/password=\S+/gi, 'password=<redacted>')
    .replace(/[a-z0-9-]+(\.[a-z0-9-]+)*\.(neon\.tech|supabase\.(co|com)|amazonaws\.com|azure\.com|oraclecloud\.com)/gi, '<db-host>')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>');
const tmpFiles: string[] = [];
const cleanup = () => { for (const f of tmpFiles) fs.rmSync(f, { force: true }); };
const writeEvidence = () => {
  evidence.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(EVIDENCE_FILE), { recursive: true });
  fs.writeFileSync(EVIDENCE_FILE, JSON.stringify(evidence, null, 2) + '\n');
};
let restored = false;
const fail = (msg: string): never => {
  cleanup();
  step('STOPPED', 'FAIL', redact(msg));
  evidence.outcome = restored ? 'COPIED_BUT_NOT_VERIFIED' : 'STOPPED_NOTHING_COPIED';
  writeEvidence();
  console.error(
    restored
      ? '\nThe copy finished but did NOT verify. Do not switch DATABASE_URL. Empty the target database (drop and recreate it in the provider console) and run this script again.'
      : '\nStopped before copying anything. Your current database is unchanged.'
  );
  console.error(`Evidence: ${path.relative(REPO, EVIDENCE_FILE)}`);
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

const pgEnvFor = (u: URL, tls: { mode: 'require' | 'verify-full'; rootCert?: string }) => ({
  ...process.env,
  PGHOST: u.hostname,
  PGPORT: u.port || '5432',
  PGUSER: decodeURIComponent(u.username),
  PGPASSWORD: decodeURIComponent(u.password),
  PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, '')),
  PGSSLMODE: tls.mode,
  ...(tls.rootCert ? { PGSSLROOTCERT: tls.rootCert } : {}),
});

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes('--copy')) {
    console.error('Usage: npx tsx scripts/ops/neon-move-to-india.ts --copy   (read docs/operations/DATA_RESIDENCY_INDIA.md first)');
    process.exit(2);
  }

  // 1. Safety gates and regions (regions and providers only are recorded — never hosts)
  require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });
  const plan = planIndiaMove(process.env);
  if (!plan.ok) fail(plan.refusals.join('; '));
  const caFile = (process.env.TARGET_DATABASE_CA_FILE || '').trim();
  if (caFile && !fs.existsSync(caFile)) fail('TARGET_DATABASE_CA_FILE does not point at a file');
  step('SAFETY_GATES', 'PASS', { financialEnvironment: 'sandbox', liveFlagsFalse: LIVE_FLAGS.length, appEnv: process.env.APP_ENV || '(unset)' });
  step('REGIONS', 'PASS', {
    source: { provider: plan.source.provider, region: plan.source.region, inIndia: plan.source.inIndia },
    target: { provider: plan.target.provider, region: plan.target.region, inIndia: true, basis: plan.target.basis },
  });

  // Source: the Neon direct endpoint (an exported snapshot and pg_dump must not go through the -pooler).
  const source = new URL(String(process.env.DATABASE_URL).trim());
  source.hostname = source.hostname.replace('-pooler.', '.');
  const target = new URL(String(process.env.TARGET_DATABASE_URL).trim());
  // Target, for node-postgres: certificate and host name always checked; the provider's CA file when given.
  const targetForNode = new URL(target.toString());
  for (const k of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) targetForNode.searchParams.delete(k);
  targetForNode.searchParams.set('sslmode', 'verify-full');
  if (caFile) targetForNode.searchParams.set('sslrootcert', caFile);
  const targetTls = caFile ? { mode: 'verify-full' as const, rootCert: caFile } : { mode: 'require' as const };

  const pgDump = findPgTool('pg_dump');
  const pgRestore = findPgTool('pg_restore');
  const src = new Client({ connectionString: withStrictSslMode(source.toString()), ssl: { rejectUnauthorized: true }, connectionTimeoutMillis: 15000 });
  await src.connect();
  const tgt = new Client({ connectionString: targetForNode.toString(), connectionTimeoutMillis: 15000 });
  try {
    await tgt.connect();
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (/self[- ]signed|local issuer|unable to verify|certificate/i.test(m)) {
      fail("The target's TLS certificate is not trusted by default. Download your provider's CA certificate (AWS RDS: global-bundle.pem; Supabase: Database settings → SSL; Google Cloud SQL: server-ca.pem) and add TARGET_DATABASE_CA_FILE=<its path> to .env.local.");
    }
    fail(`Could not connect to the target: ${m}`);
  }
  try {
    // 2. Identity, versions, empty target, open sessions
    const sid = (await src.query("SELECT current_database() AS db, current_setting('server_version_num')::int AS ver")).rows[0];
    const tid = (await tgt.query("SELECT current_database() AS db, current_setting('server_version_num')::int AS ver")).rows[0];
    if (sid.db !== 'neondb') fail(`Unexpected source database '${sid.db}' (expected neondb)`);
    if (sid.ver < 180000) fail(`Unexpected source server version ${sid.ver}`);
    // PostgreSQL 18 dumps set transaction_timeout, which servers before 17 do not have.
    if (tid.ver < 170000) fail(`The target runs PostgreSQL ${Math.floor(tid.ver / 10000)}: create it with PostgreSQL 17 or newer (18 preferred)`);
    if (Math.floor(tid.ver / 10000) < Math.floor(sid.ver / 10000)) {
      step('TARGET_VERSION', 'INFO', `The target runs PostgreSQL ${Math.floor(tid.ver / 10000)}, older than the source's ${Math.floor(sid.ver / 10000)}. PostgreSQL does not promise that a newer dump loads into an older server, so every table is checked after the restore.`);
    }
    const objects = (await tgt.query(`
      SELECT COUNT(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f');`)).rows[0].n;
    if (objects > 0) fail(`The target database is not empty (${objects} objects in its public schema). This script only copies into an empty database.`);
    const others = (await src.query(`
      SELECT COUNT(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid() AND backend_type = 'client backend';`)).rows[0].n;
    step('DATABASES', 'PASS', { sourceDatabase: sid.db, sourceVersionNum: sid.ver, targetVersionNum: tid.ver, targetEmpty: true, targetCertificateVerified: true, otherSourceSessions: others });
    if (others > 0) step('OPEN_SESSIONS', 'INFO', `${others} other session(s) are open on the source. If the dev server or daily jobs are running, writes during the copy will make the final check fail.`);

    // 3. One snapshot for the dump AND the source side of the check, so both see exactly the same data.
    //    --no-statistics: PostgreSQL 17 targets cannot load PostgreSQL 18 planner statistics; ANALYZE rebuilds them.
    await src.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;');
    const snapshot = String((await src.query('SELECT pg_export_snapshot() AS s;')).rows[0].s);
    const t0 = Date.now();
    const dump = spawnSync(pgDump, ['-Fc', '--no-owner', '--no-privileges', '--no-statistics', `--snapshot=${snapshot}`], { env: pgEnvFor(source, { mode: 'require' }), maxBuffer: 1024 * 1024 * 1024 });
    if (dump.status !== 0 || !dump.stdout || dump.stdout.length === 0) fail(`pg_dump failed: ${redact(String(dump.stderr || ''))}`);
    const plain: Buffer = dump.stdout as Buffer;

    // 4. Encrypted backup of the source first (key kept outside the repo), with a decrypt round-trip
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `neondb-pre-india-move-${stamp}.dump.enc`;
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
      plaintextSha256: artifact.plaintextSha256,
      ciphertextSha256: artifact.ciphertextSha256,
      dumpMs: Date.now() - t0,
    });

    // Phase 99: before any data arrives, stop the provider's web API roles getting rights on new tables.
    const webRolesFound = await closeWebAccess(tgt);

    // 5. Restore into the empty target in one transaction (all or nothing)
    const tmpDump = path.join(os.tmpdir(), `bankscart-india-move-${process.pid}.dump`);
    tmpFiles.push(tmpDump);
    fs.writeFileSync(tmpDump, plain, { mode: 0o600 });
    const t1 = Date.now();
    const targetDb = decodeURIComponent(target.pathname.replace(/^\//, '')) || 'postgres';
    const res = spawnSync(pgRestore, ['--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', '--dbname', targetDb, tmpDump], {
      env: pgEnvFor(target, targetTls), encoding: 'utf8', maxBuffer: 1024 * 1024 * 64,
    });
    cleanup();
    if (res.status !== 0) fail(`pg_restore failed (the target was left empty: the restore runs in one transaction): ${redact(String(res.stderr || '')).slice(0, 800)}`);
    restored = true;
    step('RESTORE', 'PASS', { restoreMs: Date.now() - t1, singleTransaction: true, targetTls: targetTls.mode });

    await closeWebAccess(tgt);
    const open = await openToWeb(tgt);
    if (open.length > 0) fail(`The provider's web API can still reach ${open.length} table(s) in the new database, for example ${open.slice(0, 3).join(', ')}. Turn the Data API off in the provider console NOW, then empty the target database.`);
    step('WEB_ACCESS_CLOSED', 'PASS', webRolesFound.length ? { rolesWithoutAccess: webRolesFound } : 'This provider has no web API roles');

    // 6. Verify: tables, rows, migrations + checksums, every *_paise total, every sequence, trigger, constraint and index
    const t2 = Date.now();
    const check = await verifyDatabaseCopy(src, tgt);
    const snapshotCounts = await tableRowCounts(src);
    await src.query('ROLLBACK;');
    if (!check.ok) {
      evidence.verification = check;
      fail(`The copy does not match the source: ${check.mismatches.slice(0, 5).join('; ')}`);
    }
    step('VERIFY', 'PASS', { ...check, mismatches: undefined, verifyMs: Date.now() - t2 });

    // 7. Did anything write to the source while the copy ran? (live counts against the snapshot)
    const liveCounts = await tableRowCounts(src);
    const changed = changedTables(snapshotCounts, liveCounts);
    if (changed.length > 0) fail(`The source changed while the copy ran (${changed.length} table(s), e.g. ${changed.slice(0, 5).join(', ')}). Stop the dev server, empty the target database, and run again.`);
    step('NO_WRITES_DURING_COPY', 'PASS', { tablesCompared: liveCounts.size });

    // 8. Planner statistics for the new database (changes no data)
    await tgt.query('ANALYZE;');
    step('ANALYZE_TARGET', 'PASS');

    evidence.outcome = 'COPIED_AND_VERIFIED';
    writeEvidence();
    const declared = plan.target.basis === 'DECLARED';
    console.log(`
Copy verified: ${check.tables} tables, ${check.rows} rows, ${check.migrations} migrations, ${check.moneyColumns} money columns, ${check.sequences} sequences and ${check.rules} triggers, constraints and indexes match.
Your sandbox data is now also in ${plan.target.region} (India). The old database is unchanged.

Next steps (you do these; this script never edits .env.local):
  1. In .env.local, rename DATABASE_URL to OLD_DATABASE_URL (keep it for rollback),
     then rename TARGET_DATABASE_URL to DATABASE_URL.${declared ? `
     Your provider's host name does not show the region, so also rename TARGET_DATABASE_REGION to DATABASE_REGION.` : ''}${caFile ? `
     Keep TARGET_DATABASE_CA_FILE's certificate: the app needs it too (see the runbook, "If your provider needs a CA file").` : ''}
${plan.target.provider === 'SUPABASE' ? `  Supabase only: check that the Data API is off (Integrations > Data API). The app never uses it.
` : ''}  2. Start the app and open http://localhost:3000/api/ready — it should show "databaseInIndia": true.
  3. Sign in once as a borrower, a lender and staff, and open each dashboard.
  4. Redis: create an Upstash database with its primary region in Mumbai (ap-south-1) and no read regions
     outside India, then replace REDIS_URL, UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN. Nothing needs copying.
  5. After 7 days without problems, delete the old Neon project so no copy stays outside India,
     and remove OLD_DATABASE_URL from .env.local.
Evidence: ${path.relative(REPO, EVIDENCE_FILE)}
`);
  } finally {
    cleanup();
    await src.end().catch(() => undefined);
    await tgt.end().catch(() => undefined);
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
