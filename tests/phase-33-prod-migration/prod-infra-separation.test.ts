// =============================================================================
// Phase 33 Production Infrastructure Separation & Fail-Closed Financial Gate Suite
// Verifies:
//   - Production infra config (NODE_ENV=production, APP_ENV=production) validates
//     with strong secrets while FINANCIAL_ENVIRONMENT=sandbox keeps live banking locked
//   - Missing RBI CoR / NOF compliance keeps FinancialExecutionGate fail-closed
//     even when APP_ENV=production or FINANCIAL_ENVIRONMENT=production
//   - getAppConfig resolves production infra mode without unlocking financial execution
//   - Staging configuration (APP_ENV=staging) remains backward-compatible
// =============================================================================

import assert from 'assert';
import { EnvironmentSecurityValidator } from '../../src/lib/security/env-validator';
import { FinancialExecutionGate } from '../../src/lib/safety/execution-gate';
import { getAppConfig } from '../../src/config/environment';

const STRONG_HEX_64 = 'a'.repeat(64);
const STRONG_SECRET = 'p33_strong_secret_key_for_unit_test_only_1234567890';

function buildProdSandboxEnv(overrides: Partial<NodeJS.ProcessEnv> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    APP_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pass@ep-prod-example.neon.tech/bankscart?sslmode=require',
    SESSION_SECRET: STRONG_SECRET,
    CSRF_SECRET: STRONG_SECRET,
    ENCRYPTION_MASTER_KEY: STRONG_HEX_64,
    BLIND_INDEX_SALT: STRONG_HEX_64,
    DOCUMENT_VAULT_MASTER_KEY: STRONG_HEX_64,
    DOCUMENT_VAULT_TOKEN_SECRET: STRONG_SECRET,
    FINANCIAL_ENVIRONMENT: 'sandbox',
    LIVE_ESCROW_ENABLED: 'false',
    LIVE_DISBURSEMENT_ENABLED: 'false',
    LIVE_COLLECTIONS_ENABLED: 'false',
    ...overrides,
  } as NodeJS.ProcessEnv;
}

export async function runPhase33ProdInfraTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 33: Production Infrastructure Separation & Financial Gate Suite');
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

  await test('P33-INFRA-01: Production APP_ENV validates with strong secrets and keeps liveBankingAllowed=false in sandbox', () => {
    const env = buildProdSandboxEnv();
    const res = EnvironmentSecurityValidator.validate(env);
    assert.strictEqual(
      res.isValid,
      true,
      `Expected isValid=true, got missing=[${res.missingRequired.join(', ')}] weak=[${res.weakKeys.join(', ')}]`
    );
    assert.strictEqual(res.environment, 'production');
    assert.strictEqual(res.appEnvironment, 'production');
    assert.strictEqual(res.executionGateStatus.financialEnvironment, 'sandbox');
    assert.strictEqual(res.executionGateStatus.liveBankingAllowed, false);
    assert.strictEqual(res.executionGateStatus.isRbiRegistrationGranted, false);
  });

  await test('P33-INFRA-02: Missing RBI CoR/NOF keeps FinancialExecutionGate fail-closed even under APP_ENV=production', () => {
    const prodSandboxEnv = buildProdSandboxEnv();
    assert.strictEqual(FinancialExecutionGate.getEnvironment(prodSandboxEnv), 'sandbox');
    assert.strictEqual(FinancialExecutionGate.isRbiRegistrationGranted(), false);
    assert.strictEqual(FinancialExecutionGate.isNetOwnedFundCompliant(), false);
    assert.strictEqual(FinancialExecutionGate.isLiveEscrowAllowed(), false);
    assert.strictEqual(FinancialExecutionGate.isLiveDisbursementAllowed(), false);
    assert.strictEqual(FinancialExecutionGate.isLiveCollectionsAllowed(), false);

    // Even if FINANCIAL_ENVIRONMENT=production is passed without RBI CoR & NOF approval,
    // all live financial gates remain fail-closed.
    const attemptedProdFinanceEnv = buildProdSandboxEnv({
      FINANCIAL_ENVIRONMENT: 'production',
      LIVE_ESCROW_ENABLED: 'true',
      LIVE_DISBURSEMENT_ENABLED: 'true',
      LIVE_COLLECTIONS_ENABLED: 'true',
    });
    assert.strictEqual(FinancialExecutionGate.getEnvironment(attemptedProdFinanceEnv), 'production');
    assert.strictEqual(FinancialExecutionGate.isLiveEscrowAllowed(), false);
    assert.strictEqual(FinancialExecutionGate.isLiveDisbursementAllowed(), false);
    assert.strictEqual(FinancialExecutionGate.isLiveCollectionsAllowed(), false);
  });

  await test('P33-INFRA-03: getAppConfig resolves APP_ENV=production without unlocking financial execution', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAppEnv = process.env.APP_ENV;
    const prevFinEnv = process.env.FINANCIAL_ENVIRONMENT;
    try {
      (process.env as any).NODE_ENV = 'production';
      process.env.APP_ENV = 'production';
      process.env.FINANCIAL_ENVIRONMENT = 'sandbox';

      const cfg = getAppConfig();
      assert.strictEqual(cfg.appEnv, 'production');
      assert.strictEqual(cfg.isProduction, true);
      assert.strictEqual(cfg.isStaging, false);
      assert.strictEqual(FinancialExecutionGate.getEnvironment(), 'sandbox');
      assert.strictEqual(FinancialExecutionGate.isLiveEscrowAllowed(), false);
      assert.strictEqual(FinancialExecutionGate.isLiveDisbursementAllowed(), false);
      assert.strictEqual(FinancialExecutionGate.isLiveCollectionsAllowed(), false);
    } finally {
      if (prevNodeEnv === undefined) delete (process.env as any).NODE_ENV;
      else (process.env as any).NODE_ENV = prevNodeEnv;
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevFinEnv === undefined) delete process.env.FINANCIAL_ENVIRONMENT;
      else process.env.FINANCIAL_ENVIRONMENT = prevFinEnv;
    }
  });

  await test('P33-INFRA-04: Staging configuration (APP_ENV=staging) remains backward-compatible', () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevAppEnv = process.env.APP_ENV;
    try {
      (process.env as any).NODE_ENV = 'production';
      process.env.APP_ENV = 'staging';

      const cfg = getAppConfig();
      assert.strictEqual(cfg.appEnv, 'staging');
      assert.strictEqual(cfg.isStaging, true);
      assert.strictEqual(cfg.isProduction, false);

      const stagingEnv = buildProdSandboxEnv({ APP_ENV: 'staging' });
      const res = EnvironmentSecurityValidator.validate(stagingEnv);
      assert.strictEqual(
        res.isValid,
        true,
        `Expected staging env isValid=true, got missing=[${res.missingRequired.join(', ')}] weak=[${res.weakKeys.join(', ')}]`
      );
      assert.strictEqual(res.appEnvironment, 'staging');
      assert.strictEqual(res.executionGateStatus.financialEnvironment, 'sandbox');
      assert.strictEqual(res.executionGateStatus.liveBankingAllowed, false);
    } finally {
      if (prevNodeEnv === undefined) delete (process.env as any).NODE_ENV;
      else (process.env as any).NODE_ENV = prevNodeEnv;
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
    }
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase33ProdInfraTests()
    .then((res) => {
      console.log(`\nPhase 33 Prod Infra Test Result: ${res.passed} passed, ${res.failed} failed.`);
      process.exit(res.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal Phase 33 test error:', err);
      process.exit(1);
    });
}
