// =============================================================================
// Phase 3 Master Automated Test Suite Runner
// Aggregates: Money math, PostgreSQL schema, double-entry ledger, P2P subledger,
// idempotency guards, security/crypto, and Fineract client contract tests
// =============================================================================

import { runMoneyTests } from './financial/money.test';
import { runSchemaTests } from './database/schema.test';
import { runLedgerTests } from './financial/ledger.test';
import { runSubledgerTests } from './financial/subledger.test';
import { runIdempotencyTests } from './infra/idempotency.test';
import { runSecurityTests } from './database/security.test';
import { runFineractClientTests } from './fineract/client.test';

async function main() {
  console.log('=============================================================================');
  console.log('PHASE 3: DATABASE FOUNDATION & FINANCIAL SYSTEMS AUTOMATED TEST SUITE');
  console.log('=============================================================================');

  const startTime = Date.now();
  let totalPassed = 0;
  let totalFailed = 0;
  const allErrors: string[] = [];

  const suites = [
    { name: 'Financial Precision & Money Model', fn: runMoneyTests },
    { name: 'Database Schema & Migrations', fn: runSchemaTests },
    { name: 'Double-Entry Financial Ledger', fn: runLedgerTests },
    { name: 'P2P Participant Subledger', fn: runSubledgerTests },
    { name: 'Idempotency & Transactional Outbox', fn: runIdempotencyTests },
    { name: 'Database Security & Aadhaar Masking', fn: runSecurityTests },
    { name: 'Apache Fineract REST Client Contract', fn: runFineractClientTests },
  ];

  for (const suite of suites) {
    try {
      const res = await suite.fn();
      totalPassed += res.passed;
      totalFailed += res.failed;
      if (res.errors.length > 0) {
        allErrors.push(...res.errors);
      }
    } catch (err: any) {
      totalFailed++;
      allErrors.push(`Suite '${suite.name}' threw unhandled exception: ${err.message}`);
      console.error(`Suite '${suite.name}' failed with error:`, err);
    }
  }

  const durationMs = Date.now() - startTime;

  console.log('\n=============================================================================');
  console.log('TEST SUMMARY RESULTS');
  console.log('=============================================================================');
  console.log(`Total Assertions Passed: ${totalPassed}`);
  console.log(`Total Assertions Failed: ${totalFailed}`);
  console.log(`Execution Duration:      ${durationMs} ms`);

  if (totalFailed > 0) {
    console.error('\nFAILURE DETAILS:');
    allErrors.forEach((e, idx) => console.error(`  ${idx + 1}. ${e}`));
    process.exit(1);
  } else {
    console.log('\nALL PHASE 3 AUTOMATED TESTS PASSED CLEANLY (100% SUCCESS)!');
    process.exit(0);
  }
}

main().catch(err => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
