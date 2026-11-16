// =============================================================================
// Live Financial Execution Gate Automated Test Suite
// Verifies: Strict fail-closed safety policy, missing env handling,
//           unrecognized values, and assertion exception mechanics.
// =============================================================================

import { FinancialExecutionGate, FinancialSecurityException } from '../../src/lib/safety/execution-gate';

export async function runExecutionGateTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      console.log(`  ✓ ${testName}`);
    } else {
      failed++;
      errors.push(`Assertion failed: ${testName}`);
      console.error(`  ✗ ${testName}`);
    }
  }

  console.log('\n--- Running Central Financial Execution Gate Tests ---');

  // Preserve initial environment
  const originalEnv = { ...process.env };

  try {
    // 1. Test Default Configuration: Complete Lockout
    delete process.env.FINANCIAL_ENVIRONMENT;
    delete process.env.LIVE_ESCROW_ENABLED;
    delete process.env.LIVE_DISBURSEMENT_ENABLED;
    delete process.env.LIVE_COLLECTIONS_ENABLED;
    delete process.env.LIVE_ESIGN_ENABLED;
    delete process.env.LIVE_FINERACT_POSTING_ENABLED;

    const defaultStatus = FinancialExecutionGate.getGateStatus();
    assert(defaultStatus.environment === 'sandbox', 'Default environment is sandbox');
    assert(defaultStatus.liveEscrowEnabled === false, 'Live escrow is disabled by default');
    assert(defaultStatus.liveDisbursementEnabled === false, 'Live disbursement is disabled by default');
    assert(defaultStatus.liveCollectionsEnabled === false, 'Live collections are disabled by default');
    assert(defaultStatus.liveESignEnabled === false, 'Live eSign is disabled by default');
    assert(defaultStatus.liveFineractPostingEnabled === false, 'Live Fineract posting is disabled by default');
    assert(defaultStatus.isCompletelyLocked === true, 'Financial gate is 100% completely locked by default');

    // 2. Test Assertion Mechanics (Must Throw FinancialSecurityException)
    let escrowBlocked = false;
    try {
      FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
    } catch (err: any) {
      if (err instanceof FinancialSecurityException && err.code === 'LIVE_FINANCIAL_EXECUTION_BLOCKED') {
        escrowBlocked = true;
      }
    }
    assert(escrowBlocked, 'assertOperationAllowed(ESCROW_TRANSFER) threw FinancialSecurityException');

    let disbBlocked = false;
    try {
      FinancialExecutionGate.assertOperationAllowed('DISBURSEMENT');
    } catch (err: any) {
      if (err instanceof FinancialSecurityException) disbBlocked = true;
    }
    assert(disbBlocked, 'assertOperationAllowed(DISBURSEMENT) threw FinancialSecurityException');

    let collBlocked = false;
    try {
      FinancialExecutionGate.assertOperationAllowed('COLLECTION');
    } catch (err: any) {
      if (err instanceof FinancialSecurityException) collBlocked = true;
    }
    assert(collBlocked, 'assertOperationAllowed(COLLECTION) threw FinancialSecurityException');

    let esignBlocked = false;
    try {
      FinancialExecutionGate.assertOperationAllowed('ESIGN');
    } catch (err: any) {
      if (err instanceof FinancialSecurityException) esignBlocked = true;
    }
    assert(esignBlocked, 'assertOperationAllowed(ESIGN) threw FinancialSecurityException');

    let finBlocked = false;
    try {
      FinancialExecutionGate.assertOperationAllowed('FINERACT_POSTING');
    } catch (err: any) {
      if (err instanceof FinancialSecurityException) finBlocked = true;
    }
    assert(finBlocked, 'assertOperationAllowed(FINERACT_POSTING) threw FinancialSecurityException');

    // 3. Test Fail-Closed on Unrecognized Environment Value
    process.env.FINANCIAL_ENVIRONMENT = 'staging_invalid_value';
    assert(FinancialExecutionGate.getEnvironment() === 'unknown', 'Unrecognized env returns "unknown"');
    assert(FinancialExecutionGate.isLiveEscrowAllowed() === false, 'Live escrow fails closed under unrecognized env');
    assert(FinancialExecutionGate.isLiveDisbursementAllowed() === false, 'Live disbursement fails closed under unrecognized env');

    // 4. Test Fail-Closed in Sandbox Even If Individual Flags Are True
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    process.env.LIVE_ESCROW_ENABLED = 'true';
    process.env.LIVE_DISBURSEMENT_ENABLED = 'true';
    assert(FinancialExecutionGate.isLiveEscrowAllowed() === false, 'Live escrow strictly disabled in sandbox even if flag=true');
    assert(FinancialExecutionGate.isLiveDisbursementAllowed() === false, 'Live disbursement strictly disabled in sandbox even if flag=true');

    // 5. Test Synthetic Data Permission
    process.env.ALLOW_SYNTHETIC_FINANCIAL_DATA = 'true';
    assert(FinancialExecutionGate.isSyntheticDataAllowed() === true, 'Synthetic financial data is permitted in sandbox');

  } catch (err: any) {
    failed++;
    errors.push(`Execution gate test error: ${err.message}`);
  } finally {
    // Restore original environment
    process.env = originalEnv;
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runExecutionGateTests().then(({ passed, failed, errors }) => {
    console.log(`\nExecution Gate Test Results: ${passed} Passed, ${failed} Failed`);
    if (failed > 0) {
      console.error('Errors:', errors);
      process.exit(1);
    }
  });
}
