// =============================================================================
// Owner-run: Phase 60 formation → agreement → pre-disbursement UAT against the Neon SANDBOX.
//   npx tsx scripts/ops/sandbox-uat-phase60.ts
// Refuses unless FINANCIAL_ENVIRONMENT=sandbox, all 11 LIVE_*_ENABLED=false, APP_ENV is not
// production, the database is Neon `neondb`, and migration 040 is applied.
// Creates clearly tagged synthetic records (…@uat.bankscart.test), runs the flow through the
// real API route handlers, then DISABLES everything it created (audit logs are immutable, so
// nothing is deleted). Writes a secret-free evidence file. No money moves: disbursement stays locked
// (LIVE_DISBURSEMENT_ENABLED=false); the flow stops at pre-disbursement readiness.
// =============================================================================

import fs from 'fs';
import path from 'path';
import { sandboxDatabaseCheck } from '../../src/lib/infra/data-residency';

const REPO = path.resolve(__dirname, '../..');
require('dotenv').config({ path: path.join(REPO, '.env.local'), quiet: true });

const LIVE_FLAGS = [
  'LIVE_ESCROW_ENABLED', 'LIVE_DISBURSEMENT_ENABLED', 'LIVE_COLLECTIONS_ENABLED', 'LIVE_ESIGN_ENABLED',
  'LIVE_FINERACT_POSTING_ENABLED', 'LIVE_AADHAAR_KYC_ENABLED', 'LIVE_PAN_VERIFICATION_ENABLED',
  'LIVE_BUREAU_PULL_ENABLED', 'LIVE_SANCTIONS_SCREENING_ENABLED', 'LIVE_CKYCR_ENABLED', 'LIVE_REGULATORY_REPORTING_ENABLED',
];
const EVIDENCE = path.join(REPO, 'docs/implementation/phase-60/neon-uat-evidence.json');
const redact = (s: string) => s.replace(/postgres(ql)?:\/\/\S+/gi, '<redacted-url>').replace(/rediss?:\/\/\S+/gi, '<redacted-url>');

async function main() {
  const env = process.env;
  const refuse = (why: string) => {
    console.error(`Refused: ${why}. Nothing was created.`);
    process.exit(2);
  };
  if ((env.FINANCIAL_ENVIRONMENT || '').toLowerCase() !== 'sandbox') refuse('FINANCIAL_ENVIRONMENT is not sandbox');
  const on = LIVE_FLAGS.filter((f) => (env[f] || '').toLowerCase() === 'true');
  if (on.length) refuse(`LIVE flags enabled: ${on.join(', ')}`);
  if ((env.APP_ENV || '').toLowerCase() === 'production') refuse('APP_ENV is production');
  const where = sandboxDatabaseCheck(env);
  if (!where.ok) refuse(where.reason || 'DATABASE_URL is not the sandbox database');

  const { PostgresConnectionManager } = await import('../../src/db/client');
  const db = await PostgresConnectionManager.getClient();
  const id = (await db.query("SELECT current_database() AS db, (SELECT MAX(version) FROM schema_migrations) AS latest")).rows[0];
  if (where.neon && id.db !== 'neondb') refuse(`unexpected database ${id.db}`);
  if (id.latest < '040') refuse(`migration 040 not applied (latest ${id.latest})`);

  const { runPhase60AgreementUat } = await import('../uat/phase60-agreement-flow');
  const startedAt = new Date().toISOString();
  const runs = [];
  for (const [mode, opts] of [['ALL_ACCEPT', {}], ['LENDER_REJECTS', { lenderRejects: true }]] as const) {
    runs.push({ mode, ...(await runPhase60AgreementUat({ label: `neon-sandbox-${mode}`, ...opts })) });
  }
  const outcome = runs.every((r) => r.outcome === 'PASS') ? 'PASS' : 'FAIL';
  const evidence = {
    startedAt,
    finishedAt: new Date().toISOString(),
    target: { database: id.db, latestMigration: id.latest, financialEnvironment: 'sandbox', liveFlagsFalse: LIVE_FLAGS.length },
    outcome,
    runs,
    note: 'Synthetic, tagged sandbox data (…@uat.bankscart.test). Records disabled, not deleted (immutable audit trail).',
  };
  fs.mkdirSync(path.dirname(EVIDENCE), { recursive: true });
  fs.writeFileSync(EVIDENCE, redact(JSON.stringify(evidence, null, 2)) + '\n');
  console.log(`\nPhase 60 UAT on Neon sandbox: ${outcome}. Cleanup: ${JSON.stringify(runs.map((r) => r.cleanup))}`);
  console.log(`Evidence: ${path.relative(REPO, EVIDENCE)}`);
  process.exit(outcome === 'PASS' ? 0 : 1);
}

main().catch((e) => {
  console.error('UAT aborted:', redact(String(e?.message || e)));
  process.exit(1);
});
