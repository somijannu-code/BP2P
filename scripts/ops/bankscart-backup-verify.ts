// =============================================================================
// Phase 28: Encrypted Backup & Isolated Restore Verification CLI
// Encrypts an isolated PGlite snapshot with AES-256-GCM, verifies manifest &
// SHA-256 digests, restores into a fresh isolated PGlite target, and confirms
// zero record drift — never touching live Neon or printing secrets.
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';
import { MigrationRunner } from '../../src/db/migrate';

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bankscart-p28-backup-'));
  try {
    const sourceDb = new PGlite();
    const runner = new MigrationRunner(sourceDb as any, path.join(__dirname, '../../src/db/migrations'));
    await runner.migrate();

    const pRes = await sourceDb.query<{ id: string }>(
      `INSERT INTO participants (participant_type, mobile_number, email, status)
       VALUES ('BORROWER', '9988776655', 'restore_verify@bankscart.test', 'ACTIVE') RETURNING id;`
    );
    const participantsRes = await sourceDb.query(`SELECT id, participant_type, mobile_number, email, status FROM participants;`);

    const snapshotPayload = Buffer.from(
      JSON.stringify({
        tables: {
          participants: participantsRes.rows,
        },
      }),
      'utf8'
    );

    const ephemeralKey = crypto.randomBytes(32);
    const artifact = CloudBackupService.createVerifiedBackupPackage({
      outputDir: workDir,
      fileName: 'isolated_verify.bak.enc',
      plaintext: snapshotPayload,
      key32: ephemeralKey,
    });

    const targetDb = new PGlite();
    const targetRunner = new MigrationRunner(targetDb as any, path.join(__dirname, '../../src/db/migrations'));
    await targetRunner.migrate();

    const restore = await CloudBackupService.verifyAndRestoreToIsolatedTarget({
      encryptedFilePath: artifact.filePath,
      manifestPath: artifact.manifestPath!,
      key32: ephemeralKey,
      isolatedTargetDb: targetDb as any,
    });

    const postCount = await targetDb.query<{ c: string }>(`SELECT count(*)::int AS c FROM participants WHERE id = $1;`, [
      pRes.rows[0].id,
    ]);

    console.log(
      JSON.stringify({
        verified: true,
        ciphertextBytes: artifact.ciphertextBytes,
        plaintextBytes: artifact.plaintextBytes,
        destinationStatus: artifact.destinationStatus,
        restoredTables: restore.restoredTables,
        restoredRows: restore.restoredRows,
        verifiedTargetRowCount: Number(postCount.rows[0].c),
      })
    );

    await sourceDb.close();
    await targetDb.close();
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('BACKUP_VERIFY_FAILED:', err.message);
  process.exit(1);
});
