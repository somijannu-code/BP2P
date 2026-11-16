// =============================================================================
// Double-Entry Financial Ledger Automated Test Suite
// Verifies: Balanced debits/credits, unbalanced rejection, idempotency, and trial balances
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { LedgerService } from '../../src/lib/financial/ledger';
import path from 'path';

export async function runLedgerTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Double-Entry Financial Ledger Tests ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Test 1: Post Valid Balanced Journal Entry (Lender Deposit ₹50,000)
  try {
    const entry = await LedgerService.postJournalEntry({
      transactionUuid: 'tx_dep_001',
      idempotencyKey: 'idemp_dep_001',
      sourceEventType: 'LENDER_DEPOSIT',
      sourceEventRef: 'dep_101',
      description: 'Lender deposit of ₹50,000 into Escrow 1',
      lines: [
        { accountCode: '1001', direction: 'DEBIT', amountPaise: 5000000n },   // Bank Asset: Escrow 1
        { accountCode: '2001', direction: 'CREDIT', amountPaise: 5000000n },  // Lender Payable: Escrow 1
      ],
    }, db);

    assert(entry.id > 0n, `Balanced journal entry posted with ID: ${entry.id}`);
    assert(entry.totalAmountPaise === 5000000n, 'Total amount recorded as 5,000,000 paise');

    // Verify lines in DB
    const lines = await db.query('SELECT * FROM journal_lines WHERE entry_id = $1;', [entry.id.toString()]);
    assert(lines.rows.length === 2, 'Journal entry has exactly 2 lines');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Unbalanced Journal Entry MUST Be Rejected
  try {
    let rejectionTriggered = false;
    try {
      await LedgerService.postJournalEntry({
        transactionUuid: 'tx_unbalanced_001',
        idempotencyKey: 'idemp_unbalanced_001',
        sourceEventType: 'TEST',
        sourceEventRef: 'test_ref',
        description: 'Unbalanced entry attempt',
        lines: [
          { accountCode: '1001', direction: 'DEBIT', amountPaise: 5000000n },
          { accountCode: '2001', direction: 'CREDIT', amountPaise: 4999900n }, // 100 paise discrepancy!
        ],
      }, db);
    } catch (err: any) {
      if (err.message.includes('Double-Entry Balance Violation')) {
        rejectionTriggered = true;
      }
    }
    assert(rejectionTriggered, 'LedgerService rejects unbalanced journal entry (Debits !== Credits)');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Idempotent Replay (Duplicate Submission)
  try {
    const entry2 = await LedgerService.postJournalEntry({
      transactionUuid: 'tx_dep_001_replay',
      idempotencyKey: 'idemp_dep_001', // Reusing same idempotency key
      sourceEventType: 'LENDER_DEPOSIT',
      sourceEventRef: 'dep_101',
      description: 'Lender deposit replay',
      lines: [
        { accountCode: '1001', direction: 'DEBIT', amountPaise: 5000000n },
        { accountCode: '2001', direction: 'CREDIT', amountPaise: 5000000n },
      ],
    }, db);

    assert(entry2.id === 1n, 'Idempotent replay returns original entry ID 1 without inserting duplicate');

    // Check count in journal_entries
    const countRes = await db.query<any>('SELECT COUNT(*) as c FROM journal_entries;');
    assert(parseInt(countRes.rows[0].c, 10) === 1, 'Exactly 1 entry exists in journal_entries table');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Multi-Leg Loan Disbursement Posting
  try {
    // ₹1,00,000 Loan Disbursement with ₹2,360 upfront platform fee
    // Dr: 1010 Loan Principal Outstanding (₹1,00,000)
    // Cr: 1001 Escrow 1 Bank Asset (Disbursed to borrower: ₹97,640)
    // Cr: 4001 Platform Fee Revenue (₹2,360)
    const disbEntry = await LedgerService.postJournalEntry({
      transactionUuid: 'tx_disb_001',
      idempotencyKey: 'idemp_disb_001',
      sourceEventType: 'LOAN_DISBURSEMENT',
      sourceEventRef: 'loan_101',
      description: 'Disbursement of Loan #101',
      lines: [
        { accountCode: '1010', direction: 'DEBIT', amountPaise: 10000000n }, // Loan Asset (+₹1,00,000)
        { accountCode: '1001', direction: 'CREDIT', amountPaise: 9764000n },  // Escrow 1 Outflow (-₹97,640)
        { accountCode: '4001', direction: 'CREDIT', amountPaise: 236000n },   // Platform Revenue (+₹2,360)
      ],
    }, db);

    assert(disbEntry.id > 1n, 'Multi-leg disbursement journal entry posted');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 5: Trial Balance Invariant
  try {
    const tb = await LedgerService.generateTrialBalance(db);
    assert(tb.isBalanced, `Trial balance is globally balanced: Total Debits (${tb.totalDebitsPaise}) === Total Credits (${tb.totalCreditsPaise})`);
    assert(tb.totalDebitsPaise === 15000000n, 'Total trial balance volume equals 15,000,000 paise (₹1,50,000)');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}
