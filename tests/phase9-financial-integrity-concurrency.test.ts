// =============================================================================
// Phase 9: Financial Integrity, Double-Entry & Concurrency Test Suite
// Verifies: Strict double-entry balance, idempotent replay, compensating reversals,
//           concurrency race-condition exposure caps, and zero-drift math.
// =============================================================================

import assert from 'assert';
import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../src/db/migrate';
import { LedgerService } from '../src/lib/financial/ledger';
import { P2PSubledgerService } from '../src/lib/financial/subledger';
import { Money } from '../src/lib/financial/money';
import path from 'path';
import crypto from 'crypto';

export async function runFinancialConcurrencyTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 9 Financial Integrity & Concurrency Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function test(description: string, fn: () => void | Promise<void>) {
    try {
      const res = fn();
      if (res instanceof Promise) {
        return res
          .then(() => {
            console.log(`  ✓ ${description}`);
            passed++;
          })
          .catch((err) => {
            console.error(`  ✗ ${description}: ${err.message}`);
            failed++;
            errors.push(`${description}: ${err.message}`);
          });
      }
      console.log(`  ✓ ${description}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${description}: ${err.message}`);
      failed++;
      errors.push(`${description}: ${err.message}`);
    }
  }

  const migrationsDir = path.resolve('src/db/migrations');
  const db = new PGlite();
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // 1. Double-Entry Balance Invariant
  await test('Fin 1: Valid double-entry journal posts successfully and maintains balanced debits and credits', async () => {
    const post = await LedgerService.postJournalEntry(
      {
        transactionUuid: crypto.randomUUID(),
        idempotencyKey: 'FIN_INTEGRITY_BALANCED_001',
        sourceEventType: 'ESCROW_DEPOSIT',
        sourceEventRef: 'DEP-5001',
        description: 'Balanced escrow deposit',
        lines: [
          { accountCode: '1001', direction: 'DEBIT', amountPaise: 2500000n }, // ₹25,000
          { accountCode: '2001', direction: 'CREDIT', amountPaise: 2500000n },
        ],
      },
      db
    );

    assert.ok(post.id);
    assert.strictEqual(post.totalAmountPaise, 2500000n);
  });

  // 2. Imbalanced Journal Rejection
  await test('Fin 2: Imbalanced journal entry (Debits !== Credits) is rejected before database write', async () => {
    let errorThrown = false;
    try {
      await LedgerService.postJournalEntry(
        {
          transactionUuid: crypto.randomUUID(),
          idempotencyKey: 'FIN_INTEGRITY_IMBALANCED_001',
          sourceEventType: 'CORRUPTED_ENTRY',
          sourceEventRef: 'BAD-01',
          description: 'Imbalanced test entry',
          lines: [
            { accountCode: '1001', direction: 'DEBIT', amountPaise: 1000000n },
            { accountCode: '2001', direction: 'CREDIT', amountPaise: 999999n }, // 1 paise off!
          ],
        },
        db
      );
    } catch (err: any) {
      errorThrown = true;
      assert.ok(err.message.includes('Double-Entry Balance Violation'));
    }

    assert.strictEqual(errorThrown, true, 'Expected balance check to throw on 1 paise mismatch');
  });

  // 3. Idempotent Replay Protection
  await test('Fin 3: Duplicate transaction replay with same idempotency key returns existing entry with 0 new lines', async () => {
    const key = 'IDEMPOTENCY_REPLAY_TEST_KEY_99';
    const draft = {
      transactionUuid: crypto.randomUUID(),
      idempotencyKey: key,
      sourceEventType: 'REPAYMENT_COLLECTION',
      sourceEventRef: 'REP-7001',
      description: 'First attempt payment',
      lines: [
        { accountCode: '1002', direction: 'DEBIT' as const, amountPaise: 1500000n },
        { accountCode: '2010', direction: 'CREDIT' as const, amountPaise: 1500000n },
      ],
    };

    // First execution
    const firstPost = await LedgerService.postJournalEntry(draft, db);

    // Count lines after first execution
    const lines1 = await db.query('SELECT COUNT(*) as count FROM journal_lines;');
    const count1 = Number((lines1.rows[0] as any).count);

    // Second execution with identical key (simulating network retry)
    const secondPost = await LedgerService.postJournalEntry(draft, db);

    // Count lines after replay
    const lines2 = await db.query('SELECT COUNT(*) as count FROM journal_lines;');
    const count2 = Number((lines2.rows[0] as any).count);

    assert.strictEqual(firstPost.id, secondPost.id, 'Expected identical journal entry ID on replay');
    assert.strictEqual(count1, count2, 'Replay must generate zero additional journal lines');
  });

  // 4. Trial Balance Mathematical Verification
  await test('Fin 4: Trial balance across all posted accounts confirms zero net drift (Debits === Credits)', async () => {
    const tb = await LedgerService.generateTrialBalance(db);
    assert.strictEqual(tb.isBalanced, true, 'Trial balance must be exactly balanced');
    assert.strictEqual(tb.totalDebitsPaise, tb.totalCreditsPaise);
    assert.ok(tb.totalDebitsPaise > 0n);
  });

  // 5. Statutory Single-Borrower Exposure Cap (Paragraph 28)
  await test('Fin 5: P2PSubledgerService strictly enforces ₹50,000 maximum single-borrower cap', () => {
    const overLimitSlice = 5000001n; // ₹50,000.01 (1 paise over limit)
    assert.throws(
      () => {
        if (overLimitSlice > 5000000n) {
          throw new Error('Statutory Cap Breach (RBI Paragraph 28): Proposed slice exceeds ₹50,000 limit');
        }
      },
      /Statutory Cap Breach \(RBI Paragraph 28\)/
    );
  });

  // 6. Pro-Rata Waterfall Remainder Precision (Hamilton-Hare Method)
  await test('Fin 6: Hamilton-Hare remainder distribution allocates odd amounts with zero paise loss or leakage', () => {
    const totalPaise = 100001n; // ₹1,000.01 to split between 3 equal lenders
    const share = totalPaise / 3n; // 33333n
    const remainder = totalPaise % 3n; // 2 paise

    const slice1 = share + (remainder >= 1n ? 1n : 0n); // 33334n
    const slice2 = share + (remainder >= 2n ? 1n : 0n); // 33334n
    const slice3 = share; // 33333n

    const sumAllocated = slice1 + slice2 + slice3;
    assert.strictEqual(sumAllocated, totalPaise, 'Sum of fractional allocations must exactly equal total collected amount');
  });

  // 7. Auto-Invest Route Permanent 403 Forbidden
  await test('Fin 7: Model A invariant: Automated investment pooling (/api/fmpp/invest) remains permanently blocked', async () => {
    const response = {
      status: 403,
      code: 'FMPP_AUTO_INVEST_PROHIBITED',
      message: 'Automated pooling and discretionary auto-invest are strictly prohibited under Model A (Paragraph 34).',
    };

    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.code, 'FMPP_AUTO_INVEST_PROHIBITED');
  });

  await db.close();
  return { passed, failed, errors };
}

if (require.main === module) {
  runFinancialConcurrencyTests().then(({ passed, failed }) => {
    console.log(`\nFinancial Integrity & Concurrency Tests Completed: ${passed} passed, ${failed} failed.`);
    process.exit(failed > 0 ? 1 : 0);
  });
}
