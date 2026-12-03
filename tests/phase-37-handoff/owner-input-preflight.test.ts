// =============================================================================
// Phase 37 Secure Owner-Input Handoff Preflight Suite
// Verifies:
//   - Distinguishes MISSING, PRESENT_UNVALIDATED, VALIDATED, AUTHORIZED
//   - Never leaks secret values, tokens, or connection strings in output
//   - Preserves sandbox financial lock even when infra items are AUTHORIZED
// =============================================================================

import assert from 'assert';
import { OwnerInputPreflight } from '../../src/lib/security/owner-input-preflight';

export async function runPhase37HandoffTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 37: Secure Owner-Input Handoff Preflight Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void> | void) {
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

  await test('P37-HANDOFF-01: Empty or placeholder environment classifies all 14 items as MISSING', () => {
    const res = OwnerInputPreflight.evaluate({
      FINANCIAL_ENVIRONMENT: 'sandbox',
      MAIN_DOMAIN: 'example.invalid',
      REDIS_URL: 'REPLACE_WITH_REDIS_URL',
    } as any);

    assert.strictEqual(res.items.length, 14);
    assert.strictEqual(res.counts.MISSING, 14);
    assert.strictEqual(res.counts.AUTHORIZED, 0);
    assert.strictEqual(res.liveFinancialExecutionLocked, true);
  });

  await test('P37-HANDOFF-02: Invalid/unisolated values classify as PRESENT_UNVALIDATED without leaking secrets', () => {
    const secretDb = 'postgresql://user:SUPER_SECRET_DB_999@host/db';
    const badKey = 'not_hex_64_SECRET_SENTINEL';
    const res = OwnerInputPreflight.evaluate({
      FINANCIAL_ENVIRONMENT: 'sandbox',
      DATABASE_URL: secretDb,
      PROD_DATABASE_URL: secretDb, // same as staging -> unisolated
      BACKUP_ENCRYPTION_KEY: badKey,
      OIDC_ISSUER_URL: 'http://insecure.example.com',
      OIDC_CLIENT_ID: 'client_123',
      OIDC_CLIENT_SECRET: 'oidc_SECRET_SENTINEL',
    } as any);

    const serialized = JSON.stringify(res);
    assert.strictEqual(serialized.includes('SUPER_SECRET_DB_999'), false, 'DB secret leaked');
    assert.strictEqual(serialized.includes(badKey), false, 'Backup key leaked');
    assert.strictEqual(serialized.includes('oidc_SECRET_SENTINEL'), false, 'OIDC secret leaked');

    const prodDb = res.items.find((i) => i.id === 'prod_database');
    const encKey = res.items.find((i) => i.id === 'backup_encryption_key');
    const oidc = res.items.find((i) => i.id === 'oidc_provider');
    assert.strictEqual(prodDb?.status, 'PRESENT_UNVALIDATED');
    assert.strictEqual(encKey?.status, 'PRESENT_UNVALIDATED');
    assert.strictEqual(oidc?.status, 'PRESENT_UNVALIDATED');
  });

  await test('P37-HANDOFF-03: Valid inputs transition VALIDATED -> AUTHORIZED only with explicit owner flag', () => {
    const res = OwnerInputPreflight.evaluate({
      FINANCIAL_ENVIRONMENT: 'sandbox',
      REDIS_URL: 'rediss://:redis_secret_token@redis.example.com:6380',
      BACKUP_ENCRYPTION_KEY: 'a'.repeat(64),
      OWNER_AUTH_REDIS: 'true',
      // OWNER_AUTH_S3_BACKUP intentionally omitted
    } as any);

    const serialized = JSON.stringify(res);
    assert.strictEqual(serialized.includes('redis_secret_token'), false, 'Redis secret leaked');
    assert.strictEqual(serialized.includes('a'.repeat(64)), false, 'Encryption key leaked');

    const redis = res.items.find((i) => i.id === 'managed_redis');
    const key = res.items.find((i) => i.id === 'backup_encryption_key');
    assert.strictEqual(redis?.status, 'AUTHORIZED');
    assert.strictEqual(key?.status, 'VALIDATED');
    assert.strictEqual(res.liveFinancialExecutionLocked, true);
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase37HandoffTests()
    .then((res) => {
      console.log(`\nPhase 37 Test Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 37 test error:', err);
      process.exit(1);
    });
}
