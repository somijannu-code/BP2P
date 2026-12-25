// Phase 86 — data stored in India (RBI NBFC-P2P Directions 2025, para 22(10)) and the verified move tool.
// The copy check runs on two PGlite databases with the full migrated schema; synthetic data only.
import { poolSize } from '../../src/db/pool-size';
import { closeWebAccess, openToWeb } from '../../src/lib/infra/provider-web-access';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { databaseRegion, dataResidencyReport, sandboxDatabaseCheck } from '../../src/lib/infra/data-residency';
import { verifyDatabaseCopy, tableRowCounts, changedTables } from '../../src/lib/infra/db-copy-verify';
import { planIndiaMove } from '../../src/lib/infra/india-move-plan';
import { evaluateStagingConfig, LIVE_FLAGS } from '../../src/lib/ops/staging-release-preflight';
import { configurationReadiness } from '../../src/lib/infra/config-readiness';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Synthetic connection strings (no real hosts or passwords).
const US = 'postgresql://owner:P86pwUS@ep-quiet-sky-a1b2c3-pooler.c-2.us-east-2.aws.neon.tech/neondb?sslmode=require';
const NEON_SG = 'postgresql://owner:P86pwSG@ep-dry-leaf-g7h8i9-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';
const RDS_MUMBAI = 'postgresql://bankscart:P86pwRDS@bk-sandbox.c9xk2abcd.ap-south-1.rds.amazonaws.com:5432/bankscart?sslmode=verify-full';
const RDS_US = 'postgresql://bankscart:P86pwRDS@bk-sandbox.c9xk2abcd.us-east-1.rds.amazonaws.com:5432/bankscart?sslmode=verify-full';
const SUPA_SESSION = 'postgresql://postgres.abcdefghijkl:P86pwSB@aws-0-ap-south-1.pooler.supabase.com:5432/postgres?sslmode=require';
const SUPA_TXN = 'postgresql://postgres.abcdefghijkl:P86pwSB@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require';
const OCI_MUMBAI = 'postgresql://admin:P86pwOCI@primary.abc123.postgresql.ap-mumbai-1.oci.oraclecloud.com:5432/postgres?sslmode=require';
const AZURE = 'postgresql://bkadmin:P86pwAZ@bankscart-sbx.postgres.database.azure.com:5432/postgres?sslmode=require';

export async function runPhase86DataResidencyTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 86: data stored in India (RBI P2P Directions 2025 para 22(10)) and the verified move tool');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`86 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  // --- Regions from host names, and declared regions ------------------------------------------------
  const seen = [US, NEON_SG, RDS_MUMBAI, SUPA_SESSION, OCI_MUMBAI].map((u) => databaseRegion(u));
  check('86.1 host names give provider and region: Neon Ohio and Singapore are outside India; RDS, Supabase pooler and Oracle Cloud Mumbai are inside',
    JSON.stringify(seen.map((r) => [r.provider, r.region, r.inIndia, r.basis])) === JSON.stringify([
      ['NEON', 'us-east-2', false, 'HOST_NAME'], ['NEON', 'ap-southeast-1', false, 'HOST_NAME'], ['AWS_RDS', 'ap-south-1', true, 'HOST_NAME'],
      ['SUPABASE', 'ap-south-1', true, 'HOST_NAME'], ['OCI', 'ap-mumbai-1', true, 'HOST_NAME'],
    ]), seen);
  const azureBare = databaseRegion(AZURE);
  const azureDeclared = databaseRegion(AZURE, 'centralindia');
  check('86.2 a host that hides its region is unknown until declared; a declaration never overrides the host name; a non-Indian or mistyped declaration fails closed',
    databaseRegion('').provider === 'LOCAL' && databaseRegion('postgresql://a:b@localhost:5432/x').inIndia === null &&
    azureBare.provider === 'AZURE' && azureBare.inIndia === null &&
    azureDeclared.inIndia === true && azureDeclared.basis === 'DECLARED' && azureDeclared.region === 'centralindia' &&
    databaseRegion(AZURE, 'eu-west-1').inIndia === false && databaseRegion(AZURE, 'mumbai').inIndia === false &&
    databaseRegion(RDS_US, 'ap-south-1').inIndia === false && databaseRegion(RDS_US, 'ap-south-1').basis === 'HOST_NAME' &&
    databaseRegion(AZURE, 'aws-ap-south-1').inIndia === true, [azureBare, azureDeclared]);

  // --- Readiness (yes/no only) ------------------------------------------------------------------------
  const ready = (over: Record<string, string>) => configurationReadiness({ ...process.env, DATABASE_REGION: '', ...over });
  const rUs = ready({ DATABASE_URL: US });
  const rRds = ready({ DATABASE_URL: RDS_MUMBAI });
  const rAz = ready({ DATABASE_URL: AZURE, DATABASE_REGION: 'southindia' });
  const rLocal = ready({ DATABASE_URL: '' });
  const residency = dataResidencyReport({ DATABASE_URL: US, REDIS_URL: 'rediss://default:P86redisTk@apt-cat-1.upstash.io:6379' });
  const serialized = JSON.stringify([rUs, rRds, rAz, residency]);
  check('86.3 /api/ready says whether the database is in India in yes/no answers only — never the host or a password',
    [rUs, rRds, rAz, rLocal].every((r) => Object.values(r).every((x) => typeof x === 'boolean')) &&
    rUs.databaseOutsideIndia && !rUs.databaseInIndia && rRds.databaseInIndia && !rRds.databaseRegionDeclaredByOperator &&
    rAz.databaseInIndia && rAz.databaseRegionDeclaredByOperator && !rLocal.databaseInIndia && !rLocal.databaseOutsideIndia &&
    residency.redis.configured && residency.redis.regionVisible === false &&
    !/neon\.tech|upstash\.io|amazonaws|azure\.com|P86pw|P86redisTk/.test(serialized), serialized.slice(0, 300));

  // --- Staging release preflight -------------------------------------------------------------------
  const migrations = fs.readdirSync(path.join(ROOT, 'src/db/migrations')).filter((f) => /^\d{3}_/.test(f)).map((f) => f.slice(0, 3));
  const good: Record<string, string> = {
    APP_ENV: 'staging', NODE_ENV: 'production', FINANCIAL_ENVIRONMENT: 'sandbox', SESSION_SECRET: crypto.randomBytes(48).toString('hex'),
    APP_BASE_URL: 'https://app-staging.bankscart.com', SESSION_COOKIE_SECURE: 'true', CORS_ALLOWED_ORIGINS: 'https://app-staging.bankscart.com',
    DATABASE_URL: 'postgresql://app:P86pwDB@db.staging.internal:5432/bankscart?sslmode=require',
    PROD_DATABASE_URL: 'postgresql://app:x@db.prod.internal:5432/bankscart?sslmode=require',
    REDIS_URL: 'rediss://default:abc@redis.staging.internal:6379',
  };
  for (const f of LIVE_FLAGS) good[f] = 'false';
  const pf = (env: Record<string, string>) => evaluateStagingConfig(env, { migrationVersions: migrations });
  const find = (r: ReturnType<typeof pf>, id: string) => r.checks.find((c) => c.id === id);
  const repUs = pf({ ...good, DATABASE_URL: US });
  const repRds = pf({ ...good, DATABASE_URL: RDS_MUMBAI });
  const usCheck = find(repUs, 'DATA_RESIDENCY_INDIA');
  check('86.4 the staging preflight fails a database outside India and names the region and the RBI paragraph',
    usCheck?.status === 'FAIL' && repUs.outcome === 'NO_GO' && /us-east-2/.test(usCheck.reason) && /22\(10\)/.test(usCheck.reason) &&
    find(pf({ ...good, DATABASE_URL: AZURE, DATABASE_REGION: 'westeurope' }), 'DATA_RESIDENCY_INDIA')?.status === 'FAIL', usCheck);
  check('86.5 an Indian region shown by the host passes; a declared one or a hidden one is a warning to confirm, not a pass',
    find(repRds, 'DATA_RESIDENCY_INDIA')?.status === 'PASS' && repRds.outcome === 'GO' &&
    find(pf({ ...good, DATABASE_URL: AZURE, DATABASE_REGION: 'centralindia' }), 'DATA_RESIDENCY_INDIA')?.status === 'WARN' &&
    find(pf(good), 'DATA_RESIDENCY_INDIA')?.status === 'WARN' && pf(good).outcome === 'GO',
    repRds.checks.filter((c) => c.status !== 'PASS'));
  check('86.6 a remote Redis must be confirmed as hosted in India; a local Redis needs nothing',
    find(repRds, 'REDIS_RESIDENCY_INDIA')?.status === 'WARN' && /no read regions outside India/.test(find(repRds, 'REDIS_RESIDENCY_INDIA')?.reason || '') &&
    !find(pf({ ...good, REDIS_URL: 'redis://localhost:6379' }), 'REDIS_RESIDENCY_INDIA'));
  const pfText = JSON.stringify([repUs, repRds]);
  check('86.7 preflight reasons never contain a host name or password', !/neon\.tech|amazonaws|P86pw/.test(pfText));

  // --- Move tool preconditions --------------------------------------------------------------------
  const base: Record<string, string> = { FINANCIAL_ENVIRONMENT: 'sandbox', DATABASE_URL: US, TARGET_DATABASE_URL: RDS_MUMBAI };
  for (const f of LIVE_FLAGS) base[f] = 'false';
  const plan = planIndiaMove(base);
  const planAz = planIndiaMove({ ...base, TARGET_DATABASE_URL: AZURE, TARGET_DATABASE_REGION: 'centralindia' });
  check('86.8 the move tool may copy the Neon sandbox into an Indian database (shown by the host, or declared when the host hides it)',
    plan.ok && plan.source.provider === 'NEON' && plan.source.region === 'us-east-2' && plan.target.provider === 'AWS_RDS' && plan.target.region === 'ap-south-1' &&
    planAz.ok && planAz.target.basis === 'DECLARED' && planIndiaMove({ ...base, TARGET_DATABASE_URL: SUPA_SESSION }).ok, [plan, planAz]);
  const refuses = (over: Record<string, string>, re: RegExp) => {
    const p = planIndiaMove({ ...base, ...over });
    return !p.ok && p.refusals.some((r) => re.test(r));
  };
  const cases: Array<[string, Record<string, string>, RegExp]> = [
    ['not sandbox', { FINANCIAL_ENVIRONMENT: 'production' }, /not sandbox/],
    ['live switch on', { LIVE_DISBURSEMENT_ENABLED: 'true' }, /LIVE flags enabled: LIVE_DISBURSEMENT_ENABLED/],
    ['production app', { APP_ENV: 'production' }, /APP_ENV is production/],
    ['target outside India (Neon Singapore)', { TARGET_DATABASE_URL: NEON_SG }, /not in India \(ap-southeast-1\)/],
    ['target outside India (RDS US)', { TARGET_DATABASE_URL: RDS_US, TARGET_DATABASE_REGION: 'ap-south-1' }, /not in India \(us-east-1\)/],
    ['region hidden and not declared', { TARGET_DATABASE_URL: AZURE }, /not shown by its host name/],
    ['local target', { TARGET_DATABASE_URL: 'postgresql://a:b@localhost:5432/x' }, /local database/],
    ['Supabase transaction pooler', { TARGET_DATABASE_URL: SUPA_TXN }, /transaction pooler \(port 6543\)/],
    ['source not the Neon sandbox', { DATABASE_URL: RDS_MUMBAI, TARGET_DATABASE_URL: OCI_MUMBAI }, /not the Neon sandbox/],
    ['same database', { TARGET_DATABASE_URL: US.replace('-pooler', '') }, /same database/],
    ['production database', { PROD_DATABASE_URL: RDS_MUMBAI }, /production database/],
    ['not a postgres URL', { TARGET_DATABASE_URL: 'mysql://a:b@db.ap-south-1.rds.amazonaws.com/x' }, /not a postgres:\/\/ connection string/],
    ['target missing', { TARGET_DATABASE_URL: '' }, /TARGET_DATABASE_URL is missing/],
  ];
  const failedCases = cases.filter(([, over, re]) => !refuses(over, re)).map(([n]) => n);
  check('86.9 the move tool refuses: not sandbox, live switch, production, target outside India, hidden region, local, transaction pooler, wrong source, same or production database, bad URL, no target',
    failedCases.length === 0, failedCases);
  const refusalText = JSON.stringify(cases.map(([, over]) => planIndiaMove({ ...base, ...over }).refusals));
  check('86.10 move-tool refusals never contain a host name or password', !/neon\.tech|amazonaws|supabase\.com|azure\.com|oraclecloud|P86pw/.test(refusalText), refusalText.slice(0, 300));

  // --- Copy verification on the real schema ---------------------------------------------------------
  const src = new PGlite();
  let copy: PGlite | null = null;
  try {
    await new MigrationRunner(src).migrate();
    await src.exec(`
      CREATE TABLE p86_ledger (id BIGSERIAL PRIMARY KEY, amount_paise BIGINT NOT NULL, note TEXT);
      INSERT INTO p86_ledger (amount_paise, note) VALUES (987654321, 'P86-PRIVATE-NOTE'), (275050, 'b'), (99, 'c');`);
    const image = await src.dumpDataDir('none');
    copy = new PGlite({ loadDataDir: image });
    await copy.waitReady;
    // A physical clone resumes sequences up to 32 values ahead (as after a crash), which the check rightly
    // flags. pg_restore — what the move script uses — sets every sequence exactly with setval(), so do the same.
    const seqs = (await src.query<{ name: string }>(
      "SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind = 'S' AND n.nspname = 'public';")).rows;
    for (const { name } of seqs) {
      const quoted = `public."${name.replace(/"/g, '""')}"`;
      const st = (await src.query<{ v: string; c: boolean }>(`SELECT last_value::text AS v, is_called AS c FROM ${quoted};`)).rows[0];
      await copy.query(`SELECT setval($1::regclass, $2::bigint, $3::boolean);`, [quoted, st.v, st.c]);
    }
    const exact = await verifyDatabaseCopy(src, copy);
    check('86.11 an exact copy of the full schema verifies: tables, rows, migrations and checksums, money totals, sequences',
      exact.ok && exact.tables >= 50 && exact.migrations === migrations.length && exact.moneyColumns >= 10 && exact.sequences >= 5, exact);

    const tamper = async (sql: string) => {
      await copy!.exec('BEGIN;');
      try {
        await copy!.exec(sql);
        return await verifyDatabaseCopy(src, copy!);
      } finally {
        await copy!.exec('ROLLBACK;');
      }
    };
    const paisa = await tamper(`UPDATE p86_ledger SET amount_paise = amount_paise + 1 WHERE note = 'b';`);
    check('86.12 one paisa changed in one row is caught, though the row count is the same',
      !paisa.ok && paisa.mismatches.some((m) => /money total differs in p86_ledger\.amount_paise/.test(m)), paisa.mismatches);
    const lost = await tamper(`DELETE FROM p86_ledger WHERE note = 'c';`);
    check('86.13 a missing row is caught', !lost.ok && lost.mismatches.some((m) => /row count differs in p86_ledger: source 3, target 2/.test(m)), lost.mismatches);
    const migr = await tamper(`UPDATE schema_migrations SET checksum = repeat('0', 64) WHERE version = (SELECT MAX(version) FROM schema_migrations);`);
    check('86.14 a changed migration checksum is caught', !migr.ok && migr.mismatches.some((m) => /applied migrations differ/.test(m)), migr.mismatches);
    const extra = await tamper('CREATE TABLE p86_stray (id INT);');
    const missing = await tamper('DROP TABLE p86_ledger;');
    check('86.15 an extra table or a missing table is caught',
      !extra.ok && extra.mismatches.some((m) => /extra tables in target: p86_stray/.test(m)) &&
      !missing.ok && missing.mismatches.some((m) => /tables missing in target: .*p86_ledger/.test(m)), [extra.mismatches, missing.mismatches]);
    // Sequences are not transactional, so this case runs last.
    await copy.query("SELECT nextval('p86_ledger_id_seq');");
    const seq = await verifyDatabaseCopy(src, copy);
    check('86.16 a sequence that differs is caught (new rows would get different ids)', !seq.ok && seq.mismatches.some((m) => /sequence p86_ledger_id_seq differs/.test(m)), seq.mismatches);
    const shown = JSON.stringify([exact, paisa, lost, seq]);
    check('86.17 the check reports counts and names only, never row contents or amounts',
      !shown.includes('P86-PRIVATE-NOTE') && !shown.includes('987654321') && !shown.includes('987654322'));

    const before = await tableRowCounts(src);
    await src.exec(`INSERT INTO p86_ledger (amount_paise, note) VALUES (1, 'late write');`);
    const after = await tableRowCounts(src);
    check('86.18 a write to the source during the copy is detected', JSON.stringify(changedTables(before, after)) === JSON.stringify(['p86_ledger']), changedTables(before, after));
  } catch (e) {
    check('86.11-18 copy verification ran', false, e instanceof Error ? e.message : String(e));
  } finally {
    await copy?.close().catch(() => undefined);
    await src.close().catch(() => undefined);
  }

  // --- Phase 99: a provider's web API must not reach the tables ------------------------------------------------
  try {
    const { PGlite } = await import('@electric-sql/pglite');
    const w: any = new PGlite();
    const none = await closeWebAccess(w);
    await w.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
      CREATE TABLE before_close (id BIGSERIAL PRIMARY KEY, pan TEXT);`);
    const exposed = await openToWeb(w);
    const found = await closeWebAccess(w);
    await w.exec(`CREATE TABLE after_close (id BIGSERIAL PRIMARY KEY, pan TEXT); INSERT INTO after_close (pan) VALUES ('x');`);
    const closed = await openToWeb(w);
    await w.exec(`GRANT SELECT (pan) ON after_close TO PUBLIC;`);
    const column = await openToWeb(w);
    check('86.25 tables a provider would publish are found, closed for old and new tables alike, and one open column is still caught',
      none.length === 0 && exposed.length === 2 && found.length === 3 && closed.length === 0 && column.join() === 'after_close', { none, exposed, found, closed, column });
    await w.close();
  } catch (e) {
    check('86.25 web access checks ran', false, e instanceof Error ? e.message : String(e));
  }
  const pooler = 'postgres://u:p@aws-1-ap-south-1.pooler.supabase.com:5432/postgres';
  check('86.26 the app stays under the Supabase session pooler limit, and keeps its own setting everywhere else',
    poolSize(pooler, undefined) === 12 && poolSize(pooler, '50') === 12 && poolSize(pooler, '5') === 5 &&
    poolSize('postgres://u:p@db.example.com/x', undefined) === 20 && poolSize('postgres://u:p@db.example.com/x', '1') === 2 && poolSize('not a url', 'abc') === 20);
  const mover = read('scripts/ops/neon-move-to-india.ts');
  check('86.27 the move closes web access before the restore and checks it again after, before it says the copy is good',
    mover.indexOf('const webRolesFound = await closeWebAccess(tgt)') < mover.indexOf("spawnSync(pgRestore") &&
    mover.indexOf("spawnSync(pgRestore") < mover.indexOf('await openToWeb(tgt)') && mover.indexOf('await openToWeb(tgt)') < mover.indexOf("evidence.outcome = 'COPIED_AND_VERIFIED'"));

  // --- The owner-run script, the runbook, the staff screen and the other owner tools ------------------------
  const script = read('scripts/ops/neon-move-to-india.ts');
  check('86.19 the move script checks first, verifies the target certificate, snapshots, backs up, restores in one transaction, verifies, and never edits .env.local',
    /planIndiaMove\(process\.env\)/.test(script) && /pg_export_snapshot\(\)/.test(script) && /--snapshot=\$\{snapshot\}/.test(script) &&
    /'--no-statistics'/.test(script) && /writeEncryptedBackupFile/.test(script) && /'--single-transaction'/.test(script) && /'--exit-on-error'/.test(script) &&
    /verifyDatabaseCopy\(src, tgt\)/.test(script) && /changedTables\(snapshotCounts, liveCounts\)/.test(script) &&
    /target database is not empty/.test(script) && /PostgreSQL 17 or newer/.test(script) && /TARGET_DATABASE_CA_FILE/.test(script) &&
    /searchParams\.set\('sslmode', 'verify-full'\)/.test(script) && script.indexOf('await tgt.connect()') < script.indexOf('pg_export_snapshot') &&
    !/writeFileSync\([^)]*env/i.test(script));
  check('86.20 the move script redacts connection strings, provider host names and IP addresses in everything it prints',
    /<redacted-url>/.test(script) && /<db-host>/.test(script) && /<ip>/.test(script) && /supabase\\\.\(co\|com\)\|amazonaws/.test(script) &&
    /step\('REGIONS'/.test(script) && !/console\.log\([^)]*hostname/.test(script));
  const runbook = read('docs/operations/DATA_RESIDENCY_INDIA.md');
  check('86.21 the runbook covers the RBI rule, why not Neon, the Indian providers, CA files, the switch-over, Redis, rollback and deleting the old copy',
    /para 22\(10\)/.test(runbook) && /Neon has no region in India/.test(runbook) && /South Asia \(Mumbai\)/.test(runbook) && /ap-south-2/.test(runbook) &&
    /Central India/.test(runbook) && /transaction pooler/.test(runbook) && /TARGET_DATABASE_CA_FILE/.test(runbook) && /sslrootcert=/.test(runbook) &&
    /OLD_DATABASE_URL/.test(runbook) && /primary region in Mumbai/.test(runbook) && /UPSTASH_REDIS_REST_TOKEN/.test(runbook) &&
    /## Rolling back/.test(runbook) && /delete the old Neon project/.test(runbook));
  const api = read('src/app/api/v1/admin/integrations/route.ts');
  const page = read('src/app/admin/integrations/page.tsx');
  check('86.22 staff see where data is stored on Admin → Integrations (provider and region names only)',
    /dataResidency: dataResidencyReport\(\)/.test(api) && /Where data is stored/.test(page) && /outside India \(/.test(page) && /declared as/.test(page));
  const migrate = read('scripts/ops/neon-migrate-with-backup.ts');
  const uats = ['59', '60', '61'].map((n) => read(`scripts/ops/sandbox-uat-phase${n}.ts`));
  check('86.23 the migration tool and the sandbox UAT scripts keep working after the move (a database in India), and still insist on neondb on Neon',
    /databaseRegion\(rawUrl, env\.DATABASE_REGION\)\.inIndia !== true/.test(migrate) && /isNeon && id\.db !== 'neondb'/.test(migrate) &&
    /PGSSLROOTCERT: rootCert/.test(migrate) && !/hostSuffix/.test(migrate) &&
    uats.every((u) => /sandboxDatabaseCheck\(env\)/.test(u) && /where\.neon && id\.db !== 'neondb'/.test(u) && !/includes\('\.neon\.tech'\)/.test(u)));
  const sc = [US, RDS_MUMBAI, RDS_US, AZURE].map((u) => sandboxDatabaseCheck({ DATABASE_URL: u }));
  check('86.24 owner scripts accept the Neon sandbox or a database in India, and nothing else',
    sc[0].ok && sc[0].neon && sc[1].ok && !sc[1].neon && !sc[2].ok && !sc[3].ok && sandboxDatabaseCheck({ DATABASE_URL: AZURE, DATABASE_REGION: 'centralindia' }).ok, sc);

  console.log(`\n  Phase 86 data residency suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
