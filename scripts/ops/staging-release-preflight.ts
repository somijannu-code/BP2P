// =============================================================================
// Staging release preflight (Phase 64) — owner-run, read-only, secret-free.
//   npx tsx scripts/ops/staging-release-preflight.ts --env-file /etc/bankscart/bankscart.env
//   npx tsx scripts/ops/staging-release-preflight.ts --env-file .env.staging --db   # also checks the database
// Prints check ids, PASS/WARN/FAIL and reasons only — never a configuration value.
// --db: connects with DATABASE_URL (read-only queries) to report applied vs pending migrations.
// Exit code 0 = GO, 1 = NO_GO. Writes docs/implementation/phase-64/staging-preflight-evidence.json.
// =============================================================================

import fs from 'fs';
import path from 'path';
import { evaluateStagingConfig, PreflightCheck } from '../../src/lib/ops/staging-release-preflight';

const REPO = path.resolve(__dirname, '../..');

function parseEnvFile(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    let val = t.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    out[t.slice(0, i).trim()] = val;
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const fileIdx = args.indexOf('--env-file');
  if (fileIdx < 0 || !args[fileIdx + 1]) {
    console.error('Usage: npx tsx scripts/ops/staging-release-preflight.ts --env-file <path> [--db]');
    process.exit(2);
  }
  const env = parseEnvFile(args[fileIdx + 1]);
  const migDir = path.join(REPO, 'src/db/migrations');
  const files = fs.readdirSync(migDir).filter((f) => /^\d{3}_.*\.sql$/.test(f));
  const versions = files.map((f) => f.slice(0, 3));
  const report = evaluateStagingConfig(env, { migrationVersions: versions });
  const checks: PreflightCheck[] = [...report.checks];

  if (args.includes('--db')) {
    try {
      const { Client } = await import('pg');
      const client = new Client({ connectionString: env.DATABASE_URL });
      await client.connect();
      const applied = (await client.query('SELECT version FROM schema_migrations ORDER BY version;')).rows.map((r: any) => String(r.version));
      await client.end();
      const pending = versions.filter((x) => !applied.includes(x));
      checks.push({ id: 'DB_MIGRATIONS', status: pending.length === 0 ? 'PASS' : 'WARN', reason: pending.length === 0 ? `database is at ${applied[applied.length - 1]}` : `pending migrations to apply with backup: ${pending.join(', ')}` });
    } catch (e: any) {
      checks.push({ id: 'DB_MIGRATIONS', status: 'FAIL', reason: `could not query the database (${String(e?.code || 'connection error')})` });
    }
  }

  const failed = checks.filter((c) => c.status === 'FAIL').length;
  const outcome = failed === 0 ? 'GO' : 'NO_GO';
  for (const c of checks) console.log(`${c.status.padEnd(4)} ${c.id.padEnd(22)} ${c.reason}`);
  console.log(`\nStaging release preflight: ${outcome} (${failed} failed, ${checks.filter((c) => c.status === 'WARN').length} warnings)`);
  const evidence = path.join(REPO, 'docs/implementation/phase-64/staging-preflight-evidence.json');
  fs.mkdirSync(path.dirname(evidence), { recursive: true });
  fs.writeFileSync(evidence, JSON.stringify({ generatedAt: new Date().toISOString(), outcome, checks }, null, 2) + '\n');
  process.exit(outcome === 'GO' ? 0 : 1);
}

main().catch((e) => {
  console.error('Preflight aborted:', String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>'));
  process.exit(1);
});
