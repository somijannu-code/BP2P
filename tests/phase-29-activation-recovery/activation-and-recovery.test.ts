// =============================================================================
// Phase 29 Operational Recovery & Infrastructure Activation Readiness Suite
// Verifies:
//   - Real ioredis TCP coordination lifecycle (REAL_REDIS -> DEGRADED_DISCONNECTED -> REAL_REDIS)
//   - Distributed rate limiting over live TCP socket + safe disconnect/shutdown
//   - AWS SigV4 backup request signing without exposing secretAccessKey
//   - Encrypted backup creation + isolated PGlite restore verification
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { PGlite } from '@electric-sql/pglite';
import { RedisService } from '../../src/lib/infra/redis';
import { SecurityRateLimiter } from '../../src/lib/security/rate-limiter';
import { CloudBackupService } from '../../src/lib/infra/cloud-backup';
import { MigrationRunner } from '../../src/db/migrate';

function parseRespCommands(buffer: Buffer): string[][] {
  const text = buffer.toString('utf8');
  const lines = text.split('\r\n');
  const commands: string[][] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('*')) {
      const count = parseInt(line.slice(1), 10);
      const args: string[] = [];
      i++;
      for (let j = 0; j < count && i < lines.length; j++) {
        if (lines[i].startsWith('$')) {
          i++;
          args.push(lines[i] ?? '');
          i++;
        } else {
          i++;
        }
      }
      if (args.length > 0) commands.push(args);
    } else {
      i++;
    }
  }
  return commands;
}

function startEphemeralRespServer(port = 0): Promise<{
  server: net.Server;
  port: number;
  close: () => Promise<void>;
}> {
  const kv = new Map<string, string>();
  return new Promise((resolve) => {
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const cmds = parseRespCommands(chunk);
        for (const args of cmds) {
          const cmd = (args[0] || '').toUpperCase();
          if (cmd === 'PING') {
            socket.write('+PONG\r\n');
          } else if (cmd === 'QUIT') {
            socket.write('+OK\r\n');
            socket.end();
          } else if (cmd === 'CLIENT' || cmd === 'HELLO' || cmd === 'SELECT') {
            socket.write('+OK\r\n');
          } else if (cmd === 'GET') {
            const v = kv.get(args[1]);
            socket.write(v === undefined ? '$-1\r\n' : `$${Buffer.byteLength(v)}\r\n${v}\r\n`);
          } else if (cmd === 'SET') {
            kv.set(args[1], args[2] ?? '');
            socket.write('+OK\r\n');
          } else if (cmd === 'INCR') {
            const next = (parseInt(kv.get(args[1]) || '0', 10) || 0) + 1;
            kv.set(args[1], String(next));
            socket.write(`:${next}\r\n`);
          } else if (cmd === 'EXPIRE') {
            socket.write(':1\r\n');
          } else if (cmd === 'DEL') {
            let deleted = 0;
            for (const k of args.slice(1)) {
              if (kv.delete(k)) deleted++;
            }
            socket.write(`:${deleted}\r\n`);
          } else {
            socket.write('+OK\r\n');
          }
        }
      });
    });

    server.listen(port, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve({
        server,
        port: addr.port,
        close: () =>
          new Promise<void>((res) => {
            server.close(() => res());
          }),
      });
    });
  });
}

export async function runPhase29ActivationRecoveryTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 29: Operational Recovery & Dependency Activation Readiness Suite');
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

  await test('P29-REDIS-TCP-01: Live TCP Redis connects (REAL_REDIS), handles failure (DEGRADED_DISCONNECTED), and recovers', async () => {
    const prevUrl = process.env.REDIS_URL;
    let tcp = await startEphemeralRespServer(0);
    const boundPort = tcp.port;

    try {
      process.env.REDIS_URL = `redis://127.0.0.1:${boundPort}`;
      await RedisService.disconnect();

      const h1 = await RedisService.checkHealth();
      assert.strictEqual(h1.mode, 'REAL_REDIS');
      assert.strictEqual(h1.connected, true);

      const rlKey = `p29:tcp:${Date.now()}`;
      const f1 = await SecurityRateLimiter.recordFailureDistributed(rlKey, { maxAttempts: 2, windowMs: 60000, lockoutMs: 60000 });
      assert.strictEqual(f1.mode, 'REAL_REDIS');
      assert.strictEqual(f1.isLocked, false);
      const f2 = await SecurityRateLimiter.recordFailureDistributed(rlKey, { maxAttempts: 2, windowMs: 60000, lockoutMs: 60000 });
      assert.strictEqual(f2.mode, 'REAL_REDIS');
      assert.strictEqual(f2.isLocked, true);

      // Simulate Redis outage -> must degrade cleanly without throwing
      await RedisService.disconnect();
      await tcp.close();
      const hDown = await RedisService.checkHealth();
      assert.strictEqual(hDown.mode, 'DEGRADED_DISCONNECTED');
      assert.strictEqual(hDown.connected, false);

      // Restart TCP server on same port -> must recover cleanly to REAL_REDIS
      tcp = await startEphemeralRespServer(boundPort);
      await RedisService.disconnect();
      const hRecovered = await RedisService.checkHealth();
      assert.strictEqual(hRecovered.mode, 'REAL_REDIS');
      assert.strictEqual(hRecovered.connected, true);
    } finally {
      await RedisService.disconnect();
      await tcp.close().catch(() => {});
      if (prevUrl !== undefined) process.env.REDIS_URL = prevUrl;
      else delete process.env.REDIS_URL;
    }
  });

  await test('P29-BACKUP-SIGV4-01: CloudBackupService AWS SigV4 signing & isolated restore DR validation', async () => {
    const headers = CloudBackupService.signS3Request({
      method: 'PUT',
      url: new URL('https://s3.ap-south-1.amazonaws.com/bankscart-dr/test.enc'),
      region: 'ap-south-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      payloadSha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    });

    assert(headers.authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/'));
    assert(!headers.authorization.includes('wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY'), 'SigV4 must never expose secretAccessKey');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p29-dr-'));
    const db = new PGlite();
    try {
      await new MigrationRunner(db as any, path.join(__dirname, '../../src/db/migrations')).migrate();
      const key = crypto.randomBytes(32);
      const artifact = CloudBackupService.createVerifiedBackupPackage({
        outputDir: tmpDir,
        fileName: 'p29_dr.enc',
        plaintext: Buffer.from(JSON.stringify({ tables: { participants: [] } }), 'utf8'),
        key32: key,
      });
      const restore = await CloudBackupService.verifyAndRestoreToIsolatedTarget({
        encryptedFilePath: artifact.filePath,
        manifestPath: artifact.manifestPath!,
        key32: key,
        isolatedTargetDb: db as any,
      });
      assert.strictEqual(restore.restoredTables, 1);
      assert.strictEqual(restore.restoredRows, 0);
    } finally {
      await db.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase29ActivationRecoveryTests()
    .then((res) => {
      console.log(`\nPhase 29 Activation & Recovery Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 29 test error:', err);
      process.exit(1);
    });
}
