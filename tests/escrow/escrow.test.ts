// =============================================================================
// Automated Escrow Integration & 3-Way Reconciliation Test Suite
// Verifies: Dual escrow accounts, transfer execution, idempotency, safety gate,
//           and automated reconciliation with exception detection.
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { SandboxEscrowProvider } from '../../src/lib/escrow/sandbox-provider';
import { EscrowReconciliationEngine } from '../../src/lib/escrow/reconciliation';
import { FinancialExecutionGate, FinancialSecurityException } from '../../src/lib/safety/execution-gate';
import { EscrowTransferInstruction } from '../../src/lib/escrow/types';
import crypto from 'crypto';

export async function runEscrowTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Escrow Provider & Reconciliation Tests ---');

  const client = await PostgresConnectionManager.getClient();
  const provider = new SandboxEscrowProvider(client);
  const reconEngine = new EscrowReconciliationEngine(client);

  try {
    // 1. Account Info Retrieval
    const disbAcc = await provider.getAccountInfo('ESC_DISB_01');
    assert(disbAcc.accountType === 'DISBURSEMENT', 'Disbursement escrow account type verified');
    assert(disbAcc.trusteeName.includes('ICICI Trusteeship'), 'ICICI Trusteeship assigned as trustee');

    const collAcc = await provider.getAccountInfo('ESC_COLL_01');
    assert(collAcc.accountType === 'COLLECTION', 'Collection escrow account type verified');

    // 2. Sandbox Transfer Execution & Idempotency
    const idempotencyKey = `IDEM_ESC_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const instruction: EscrowTransferInstruction = {
      transferType: 'DISBURSEMENT_TO_BORROWER',
      sourceAccountId: 1n,
      beneficiaryName: 'Ramesh Sharma',
      beneficiaryAccount: '50100222333444',
      beneficiaryIfsc: 'HDFC0000060',
      amountPaise: 5000000n, // ₹50,000.00
      idempotencyKey,
      notes: 'Test loan disbursal to Ramesh Sharma',
    };

    const transferRes = await provider.initiateTransfer(instruction);
    assert(transferRes.status === 'SUCCESS', 'Sandbox transfer executed with status SUCCESS');
    assert(!!transferRes.utrNumber && transferRes.utrNumber.length > 8, 'UTR number generated for transfer');
    assert(transferRes.environment === 'sandbox', 'Transfer explicitly tagged with sandbox environment');

    // Idempotent retry with identical key
    const duplicateRes = await provider.initiateTransfer(instruction);
    assert(duplicateRes.requestUuid === transferRes.requestUuid, 'Idempotent request returned identical requestUuid');
    assert(duplicateRes.utrNumber === transferRes.utrNumber, 'Idempotent request returned identical UTR');

    // 3. Fail-Closed Financial Execution Gate Check
    const origEnv = process.env.FINANCIAL_ENVIRONMENT;
    const origGate = process.env.LIVE_ESCROW_ENABLED;
    try {
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      process.env.LIVE_ESCROW_ENABLED = 'false';

      let blocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
      } catch (err: any) {
        if (err instanceof FinancialSecurityException) {
          blocked = true;
        }
      }
      assert(blocked, 'Execution gate blocks ESCROW_TRANSFER when LIVE_ESCROW_ENABLED=false in production');
    } finally {
      process.env.FINANCIAL_ENVIRONMENT = origEnv;
      process.env.LIVE_ESCROW_ENABLED = origGate;
    }

    // 4. Automated 3-Way Daily Reconciliation
    const testDate = new Date().toISOString().split('T')[0];

    // Seed test bank statement lines
    // 4a. A matching line for the successful transfer above
    await client.query(
      `INSERT INTO escrow_statement_lines (
        escrow_account_id, statement_date, transaction_date, value_date, ref_number,
        narration, debit_paise, credit_paise, balance_paise
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        1,
        testDate,
        `${testDate} 10:00:00Z`,
        testDate,
        transferRes.utrNumber,
        'DISBURSEMENT TO RAMESH SHARMA',
        5000000,
        0,
        4995000000,
      ]
    );

    // 4b. An unexpected bank debit (Missing in application records)
    await client.query(
      `INSERT INTO escrow_statement_lines (
        escrow_account_id, statement_date, transaction_date, value_date, ref_number,
        narration, debit_paise, credit_paise, balance_paise
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
      [
        1,
        testDate,
        `${testDate} 11:00:00Z`,
        testDate,
        'UTR_UNKNOWN_BANK_TXN_001',
        'UNIDENTIFIED ESCROW DEBIT',
        2500000,
        0,
        4992500000,
      ]
    );

    // 4c. An application transfer with NO bank line (Missing in Bank)
    const missingAppUuid = crypto.randomUUID();
    await client.query(
      `INSERT INTO escrow_transfer_requests (
        request_uuid, transfer_type, source_escrow_account_id, beneficiary_name,
        beneficiary_account, beneficiary_ifsc, amount_paise,
        status, utr_number, idempotency_key, environment, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);`,
      [
        missingAppUuid,
        'DISBURSEMENT_TO_BORROWER',
        1,
        'Pooja Nair',
        'XXXX-XXXX-1222',
        'SBIN0001234',
        10000000, // ₹1,00,000
        'SUCCESS',
        'UTR_ORPHAN_APP_TXN_002',
        `IDEM_ORPHAN_${Date.now()}`,
        'sandbox',
        `${testDate} 10:00:00Z`,
      ]
    );

    // Run reconciliation for testDate
    const batchSummary = await reconEngine.runDailyReconciliation(testDate);
    assert(batchSummary.reconciliationDate === testDate, 'Reconciliation batch executed for target date');
    assert(batchSummary.matchedCount >= 1, 'At least 1 transaction successfully matched');
    assert(batchSummary.unmatchedCount >= 2, 'Unmatched discrepancies correctly identified');
    assert(batchSummary.status === 'DISCREPANCY_FLAGGED', 'Batch flagged with status DISCREPANCY_FLAGGED');

    const missingInBank = batchSummary.exceptions.find((e) => e.type === 'MISSING_IN_BANK');
    assert(!!missingInBank, 'MISSING_IN_BANK exception detected for orphan app transfer');

    const missingInApp = batchSummary.exceptions.find((e) => e.type === 'MISSING_IN_APP');
    assert(!!missingInApp, 'MISSING_IN_APP exception detected for unknown bank debit');

    // Verify exception was written to database
    const dbExRes = await client.query(
      `SELECT e.* FROM reconciliation_exceptions e
       JOIN escrow_reconciliation_batches b ON e.batch_id = b.id
       WHERE b.batch_uuid = $1;`,
      [batchSummary.batchUuid]
    );
    assert(dbExRes.rows.length >= 2, 'Reconciliation exceptions persisted to reconciliation_exceptions table');

  } catch (err: any) {
    failed++;
    errors.push(`Escrow test failed: ${err.message}`);
    console.error('Escrow test suite error:', err);
  }

  return { passed, failed, errors };
}
