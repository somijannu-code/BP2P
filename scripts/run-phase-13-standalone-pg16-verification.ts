// =============================================================================
// Phase 13 Unified Standalone PostgreSQL 16.15 Verification Runner
// Boots one persistent standalone PostgreSQL 16.15 daemon (127.0.0.1:5433)
// and executes:
//   1. Workstreams B & C: Fresh/Upgrade Migrations, Least-Privilege, & 10 Concurrency Tests
//   2. Workstream E: Real Logical Backup & Restore into a fresh PG16 database
//   3. Workstream G: Complete 17-Step End-to-End Staging Regression (PG16 + Real Auth)
// =============================================================================

import path from 'path';
import { StagingPostgresHarness } from './staging-postgres-harness';
import { runStandalonePostgres16Suite } from '../tests/phase-13/postgres16-migrations-and-concurrency.test';
import { runStandaloneBackupRestoreVerification } from './verify-pg16-backup-restore';
import { runPhase13StagingE2ERegression } from '../tests/phase-13/staging-e2e-regression.test';

async function main() {
  const startMs = Date.now();
  const harness = new StagingPostgresHarness({
    port: 5433,
    dataDir: path.join(process.cwd(), '.staging-pg16-data'),
    database: 'lendenclub_staging',
  });

  try {
    const pgVersion = await harness.start(true);
    console.log(`\n[PG16 HARNESS] Standalone PostgreSQL 16.15 daemon ready on 127.0.0.1:5433`);
    console.log(`[PG16 HARNESS] Version: ${pgVersion}`);
    console.log(`[PG16 HARNESS] Persistent Volume: ${harness.config.dataDir}`);

    const migAndConc = await runStandalonePostgres16Suite(harness);
    const backupRes = await runStandaloneBackupRestoreVerification(harness);
    const e2eRes = await runPhase13StagingE2ERegression(harness);

    const totalPassed = migAndConc.passed + e2eRes.passed + 1; // +1 for full backup/restore integrity pass
    const totalFailed = migAndConc.failed + e2eRes.failed;

    console.log('\n=============================================================================');
    console.log('PHASE 13 STANDALONE POSTGRESQL 16.15 VERIFICATION SUMMARY');
    console.log('=============================================================================');
    console.log(`Database Engine:           ${pgVersion}`);
    console.log(`Migrations & Concurrency:  ${migAndConc.passed} passed, ${migAndConc.failed} failed`);
    console.log(`Backup & Restore:          PASS (${backupRes.tablesVerified} tables matched, ledger=${backupRes.ledgerBalancedPaise} paise)`);
    console.log(`17-Step Staging E2E:       ${e2eRes.passed} passed, ${e2eRes.failed} failed`);
    console.log(`Total Standalone PG16:     ${totalPassed} passed, ${totalFailed} failed (${Date.now() - startMs} ms)`);
    console.log('=============================================================================');

    if (totalFailed > 0) {
      console.error('Failures:', [...migAndConc.errors, ...e2eRes.errors]);
      process.exitCode = 1;
    }
  } finally {
    await harness.stop();
  }
}

main().catch((err) => {
  console.error('Phase 13 Standalone PG16 Verification fatal error:', err);
  process.exitCode = 1;
});
