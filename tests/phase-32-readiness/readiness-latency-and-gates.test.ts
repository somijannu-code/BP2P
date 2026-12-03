// =============================================================================
// Phase 32 Readiness Latency, Bounded Retry & Fail-Closed Diagnostics Suite
// Verifies:
//   - Healthy DB probe succeeds on attempt 1 -> 200 READY
//   - Transient DB connection hiccup recovers on bounded 1x retry -> 200 READY
//   - Sustained DB outage fails closed -> 503 NOT_READY (database: DOWN)
// =============================================================================

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { GET as getReady } from '../../src/app/api/ready/route';

export async function runPhase32ReadinessLatencyTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 32: Readiness Bounded Retry & Sustained Failure Fail-Closed Suite');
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

  await test('P32-READY-01: Normal database probe returns 200 READY without retry note', async () => {
    const res = await getReady(new NextRequest('http://localhost:3000/api/ready'));
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.status, 'READY');
    assert.strictEqual(json.checks.database.status, 'UP');
    assert(!json.checks.database.notes.includes('recovered on retry'));
  });

  await test('P32-READY-02: Single transient SELECT 1 failure recovers on bounded retry -> 200 READY', async () => {
    const client = await PostgresConnectionManager.getClient(false);
    const origQuery = client.query.bind(client);
    let selectOneCalls = 0;

    (client as any).query = async (sql: string, params?: any[]) => {
      if (sql.trim() === 'SELECT 1;') {
        selectOneCalls++;
        if (selectOneCalls === 1) {
          throw new Error('ECONNRESET: transient idle socket reset');
        }
      }
      return origQuery(sql, params);
    };

    try {
      const res = await getReady(new NextRequest('http://localhost:3000/api/ready'));
      assert.strictEqual(res.status, 200);
      const json = await res.json();
      assert.strictEqual(json.status, 'READY');
      assert.strictEqual(json.checks.database.status, 'UP');
      assert(json.checks.database.notes.includes('recovered on retry 2/2'));
      assert.strictEqual(selectOneCalls, 2);
    } finally {
      (client as any).query = origQuery;
    }
  });

  await test('P32-READY-03: Sustained database outage fails closed -> 503 NOT_READY with database DOWN', async () => {
    const client = await PostgresConnectionManager.getClient(false);
    const origQuery = client.query.bind(client);

    (client as any).query = async (sql: string, params?: any[]) => {
      if (sql.trim() === 'SELECT 1;') {
        throw new Error('ECONNREFUSED: database unreachable');
      }
      return origQuery(sql, params);
    };

    try {
      const res = await getReady(new NextRequest('http://localhost:3000/api/ready'));
      assert.strictEqual(res.status, 503);
      const json = await res.json();
      assert.strictEqual(json.status, 'NOT_READY');
      assert.strictEqual(json.checks.database.status, 'DOWN');
      assert.strictEqual(json.checks.migrations.status, 'DOWN');
    } finally {
      (client as any).query = origQuery;
    }
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase32ReadinessLatencyTests()
    .then((res) => {
      console.log(`\nPhase 32 Readiness Test Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 32 test error:', err);
      process.exit(1);
    });
}
