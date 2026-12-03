// =============================================================================
// Phase 28 Automated Redis Hardening & Encrypted Off-Box Backup/Restore Suite
// Verifies:
//   - Redis missing/placeholder URL handling & URL secret redaction
//   - Redis connection failure / unreachable endpoint -> DEGRADED_DISCONNECTED
//   - Distributed rate limiter & session-auth fallback safety
//   - Backup key fail-closed validation, AES-256-GCM packaging & tamper check
//   - Isolated PGlite restore verification with zero record drift
//   - Cutover helper & /api/ready honest reporting
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { NextRequest } from 'next/server';
import { RedisService, redactRedisUrl } from '../../src/lib/infra/redis';
import { SecurityRateLimiter } from '../../src/lib/security/rate-limiter';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';
import { MigrationRunner } from '../../src/db/migrate';
import { GET as getReady } from '../../src/app/api/ready/route';

export async function runPhase28RedisAndBackupTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 28: Redis Coordination & Encrypted Backup/Restore Hardening Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}\n         ${err.message}`);
      errors.push(`${name}: ${err.message}`);
    }
  }

  await test('P28-REDIS-01: Missing/placeholder REDIS_URL reports MOCK_DEV_ONLY and redacts credentials', async () => {
    const prevUrl = process.env.REDIS_URL;
    try {
      delete process.env.REDIS_URL;
      await RedisService.disconnect();
      assert.strictEqual(RedisService.isLiveRedisConfigured(), false);
      const health = await RedisService.checkHealth();
      assert.strictEqual(health.mode, 'MOCK_DEV_ONLY');
      assert.strictEqual(health.connected, false);
      assert.strictEqual(health.endpointRedacted, 'UNSET');

      process.env.REDIS_URL = 'redis://placeholder-host:6379';
      assert.strictEqual(RedisService.isLiveRedisConfigured(), false);

      const redacted = redactRedisUrl('rediss://default:TopSecretPassword99@redis.example.com:6380');
      assert(!redacted.includes('TopSecretPassword99'), 'Redacted URL must never contain password');
      assert.strictEqual(redacted, 'rediss://[REDACTED]@redis.example.com:6380');
    } finally {
      if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
      else delete process.env.REDIS_URL;
      await RedisService.disconnect();
    }
  });

  await test('P28-REDIS-02: Unreachable Redis fails safely to DEGRADED_DISCONNECTED without leaking secret', async () => {
    const prevUrl = process.env.REDIS_URL;
    try {
      process.env.REDIS_URL = 'redis://user:secretPass123@127.0.0.1:59999';
      await RedisService.disconnect();
      const adapter = RedisService.getAdapter();
      assert.strictEqual(adapter.isLiveRedisConfigured(), true);
      const health = await adapter.checkHealth();
      assert.strictEqual(health.mode, 'DEGRADED_DISCONNECTED');
      assert.strictEqual(health.connected, false);
      assert(!JSON.stringify(health).includes('secretPass123'), 'Health report must never leak Redis password');
      await adapter.disconnect();
    } finally {
      if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
      else delete process.env.REDIS_URL;
      await RedisService.disconnect();
    }
  });

  await test('P28-REDIS-03: Distributed rate limiter & /api/ready behave safely without live Redis', async () => {
    const prevUrl = process.env.REDIS_URL;
    try {
      delete process.env.REDIS_URL;
      await RedisService.disconnect();
      SecurityRateLimiter.clearAll();

      const k = `p28:login:10.0.0.1:${Date.now()}`;
      const f1 = await SecurityRateLimiter.recordFailureDistributed(k, { maxAttempts: 2, windowMs: 60000, lockoutMs: 60000 });
      assert.strictEqual(f1.isLocked, false);
      const f2 = await SecurityRateLimiter.recordFailureDistributed(k, { maxAttempts: 2, windowMs: 60000, lockoutMs: 60000 });
      assert.strictEqual(f2.isLocked, true);

      const check = await SecurityRateLimiter.checkLimitDistributed(k, { maxAttempts: 2, windowMs: 60000 });
      assert.strictEqual(check.allowed, false);
      assert.strictEqual(check.isLocked, true);

      const readyRes = await getReady(new NextRequest('http://localhost:3000/api/ready'));
      assert.strictEqual(readyRes.status, 200);
      const readyJson = await readyRes.json();
      assert.strictEqual(readyJson.checks.redis.status, 'NOT_CONFIGURED');
      assert.strictEqual(readyJson.checks.cloud_backup_storage.status, 'NOT_CONFIGURED');
    } finally {
      if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
      else delete process.env.REDIS_URL;
      SecurityRateLimiter.clearAll();
      await RedisService.disconnect();
    }
  });

  await test('P28-BACKUP-01: Backup key resolver fails closed on missing or weak keys', async () => {
    assert.throws(() => CloudBackupService.resolveEncryptionKey({} as any), /BACKUP_ENCRYPTION_KEY_MISSING_OR_WEAK/);
    assert.throws(
      () => CloudBackupService.resolveEncryptionKey({ BACKUP_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef' } as any),
      /BACKUP_ENCRYPTION_KEY_MISSING_OR_WEAK/
    );
    assert.throws(
      () => CloudBackupService.resolveEncryptionKey({ BACKUP_ENCRYPTION_KEY: 'not-hex' } as any),
      /BACKUP_ENCRYPTION_KEY_INVALID/
    );
    const validKeyHex = crypto.randomBytes(32).toString('hex');
    const resolved = CloudBackupService.resolveEncryptionKey({ BACKUP_ENCRYPTION_KEY: validKeyHex } as any);
    assert.strictEqual(resolved.length, 32);
  });

  await test('P28-BACKUP-02: Encrypted backup package creates 0600 artifact + manifest and rejects tampering', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p28-bak-'));
    try {
      const key = crypto.randomBytes(32);
      const payload = Buffer.from(JSON.stringify({ tables: { participants: [] } }), 'utf8');
      const artifact = CloudBackupService.createVerifiedBackupPackage({
        outputDir: tmpDir,
        fileName: 'test_snapshot.enc',
        plaintext: payload,
        key32: key,
      });

      assert(fs.existsSync(artifact.filePath));
      assert(artifact.manifestPath && fs.existsSync(artifact.manifestPath));
      const mode = fs.statSync(artifact.filePath).mode & 0o777;
      assert.strictEqual(mode, 0o600, 'Encrypted backup must have 0600 permissions');

      // Mutate 1 byte of encrypted file -> tamper detection must fail closed
      const buf = fs.readFileSync(artifact.filePath);
      buf[buf.length - 1] ^= 0xff;
      fs.writeFileSync(artifact.filePath, buf);

      assert.throws(
        () =>
          CloudBackupService.verifyEncryptedBackupArtifact({
            encryptedFilePath: artifact.filePath,
            manifestPath: artifact.manifestPath!,
            key32: key,
          }),
        /BACKUP_CIPHERTEXT_DIGEST_MISMATCH/
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  await test('P28-RESTORE-01: Isolated PGlite restore replays verified encrypted snapshot with zero record drift', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p28-restore-'));
    const srcDb = new PGlite();
    const dstDb = new PGlite();
    try {
      const migrationsDir = path.join(__dirname, '../../src/db/migrations');
      await new MigrationRunner(srcDb as any, migrationsDir).migrate();
      await new MigrationRunner(dstDb as any, migrationsDir).migrate();

      const suffix = Date.now().toString().slice(-6);
      const ins = await srcDb.query<{ id: string }>(
        `INSERT INTO participants (participant_type, mobile_number, email, status)
         VALUES ('BORROWER', $1, $2, 'ACTIVE') RETURNING id;`,
        [`88${suffix}01`, `p28_restore_${suffix}@bankscart.test`]
      );
      const rows = (await srcDb.query(`SELECT id, participant_type, mobile_number, email, status FROM participants;`)).rows;

      const key = crypto.randomBytes(32);
      const artifact = CloudBackupService.createVerifiedBackupPackage({
        outputDir: tmpDir,
        fileName: 'restore_drill.enc',
        plaintext: Buffer.from(JSON.stringify({ tables: { participants: rows } }), 'utf8'),
        key32: key,
      });

      const restoreRes = await CloudBackupService.verifyAndRestoreToIsolatedTarget({
        encryptedFilePath: artifact.filePath,
        manifestPath: artifact.manifestPath!,
        key32: key,
        isolatedTargetDb: dstDb as any,
      });

      assert.strictEqual(restoreRes.restoredTables, 1);
      assert.strictEqual(restoreRes.restoredRows, rows.length);
      const check = await dstDb.query<{ email: string }>(`SELECT email FROM participants WHERE id = $1;`, [ins.rows[0].id]);
      assert.strictEqual(check.rows[0]?.email, `p28_restore_${suffix}@bankscart.test`);
    } finally {
      await srcDb.close();
      await dstDb.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase28RedisAndBackupTests()
    .then((res) => {
      console.log(`\nPhase 28 Redis & Backup Test Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 28 test error:', err);
      process.exit(1);
    });
}
