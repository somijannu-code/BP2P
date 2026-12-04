// =============================================================================
// Phase 56: Disaster Recovery Backup & Isolated Restore Drill CLI
// Executes encrypted AES-256-GCM backup, SHA-256 verification, isolated
// PGlite migration (39/39) + row-count restore verification, and RPO/RTO timing.
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { DrOrchestrator } from '../../src/lib/infra/dr-orchestrator';

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bankscart-p56-dr-'));
  try {
    const migrationsDir = path.join(__dirname, '../../src/db/migrations');
    const sourceDb = new PGlite();
    await new MigrationRunner(sourceDb as any, migrationsDir).migrate();

    await sourceDb.query(
      `INSERT INTO participants (participant_type, mobile_number, email, status)
       VALUES ('BORROWER', '9876543210', 'dr_borrower1@bankscart.test', 'ACTIVE'),
              ('BORROWER', '9876543211', 'dr_borrower2@bankscart.test', 'ACTIVE');`
    );

    const participantsRes = await sourceDb.query(
      `SELECT id, participant_type, mobile_number, email, status FROM participants;`
    );

    const payload = Buffer.from(JSON.stringify({ tables: { participants: participantsRes.rows } }), 'utf8');
    const key32 = crypto.randomBytes(32);

    const targetDb = new PGlite();
    const report = await DrOrchestrator.executeIsolatedRestoreDrill({
      outputDir: workDir,
      fileName: 'p56_dr_drill.bak.enc',
      snapshotPayload: payload,
      key32,
      expectedRowCounts: { participants: participantsRes.rows.length },
      migrationsDir,
      isolatedTargetDb: targetDb as any,
      retentionDays: 30,
      rpoTargetSeconds: 900,
    });

    console.log(JSON.stringify(report, null, 2));
    await sourceDb.close();
    await targetDb.close();
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('DR_DRILL_FAILED:', err.message);
  process.exit(1);
});
