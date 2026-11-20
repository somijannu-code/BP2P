// =============================================================================
// Phase 15.2.3: Financial Exception Resolution & Final Closure Audit Test Suite
// Verifies:
// 1. Critical Waiver Source-of-Funds Reconciliation & Model A Principal Protection
// 2. Loan Closure vs Lender Payout Status End-to-End Lifecycle
// 3. Database-Level Audit Immutability (Migration 018 Trigger Verification)
// 4. Standalone PostgreSQL Concurrency Test Harness Readiness
// 5. Comprehensive Financial Invariants (Zero Drift, Escrow Reconciled, GL Balanced)
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { LoanSettlementService } from '../../src/lib/servicing/settlement';
import { RepaymentAllocationService } from '../../src/lib/servicing/allocation';
import { LedgerService } from '../../src/lib/financial/ledger';
import { Money } from '../../src/lib/financial/money';

export async function runPhase15_2_3FinancialExceptionResolutionTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 15.2.3 FINANCIAL EXCEPTION RESOLUTION & FINAL CLOSURE AUDIT');
  console.log('=============================================================================');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();
  await LoanSettlementService.ensureWaiverTableExists(db);

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${name}: ${err.message}`);
      failed++;
      errors.push(`${name}: ${err.message}`);
    }
  }

  // Setup test participants
  await db.query(`
    INSERT INTO participants (id, participant_type, status, email, mobile_number)
    VALUES
      (101, 'BORROWER', 'ACTIVE', 'borrower101@bankscart.test', '+919876543101'),
      (201, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender201@bankscart.test', '+919876543201'),
      (202, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender202@bankscart.test', '+919876543202')
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';
  `);

  async function seedTestLoan(loanId: number, principalPaise: bigint = 5000000n) {
    await db.query(`
      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
      VALUES (${loanId}, 101, 'PERSONAL_P2P', ${principalPaise}, 12, 'Test Loan ${loanId}', 'APPROVED')
      ON CONFLICT (id) DO UPDATE SET status = 'APPROVED';
    `);

    await db.query(`
      INSERT INTO loans (
        id, application_id, borrower_id, principal_amount_paise, interest_rate_bps,
        apr_bps, tenure_months, monthly_emi_paise, status
      ) VALUES
        (${loanId}, ${loanId}, 101, ${principalPaise}, 1200, 1400, 12, 888488, 'ACTIVE')
      ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';
    `);

    await db.query(`
      INSERT INTO loan_servicing_accounts (
        id, loan_id, account_number, current_principal_outstanding_paise, current_interest_outstanding_paise,
        total_principal_paid_paise, total_interest_paid_paise, current_dpd, dpd_bucket, status
      ) VALUES
        (${loanId}, ${loanId}, 'LDC-SRV-${loanId}', ${principalPaise}, 192115, 0, 0, 0, 'CURRENT', 'ACTIVE')
      ON CONFLICT (id) DO UPDATE SET
        current_principal_outstanding_paise = ${principalPaise},
        current_interest_outstanding_paise = 192115,
        total_principal_paid_paise = 0,
        total_interest_paid_paise = 0,
        status = 'ACTIVE';
    `);

    const halfPrincipal = principalPaise / 2n;
    const remainderPrincipal = principalPaise - halfPrincipal;

    await db.query(`DELETE FROM repayment_schedules WHERE loan_id = ${loanId};`);
    await db.query(`
      INSERT INTO repayment_schedules (
        loan_id, installment_number, due_date, principal_due_paise,
        interest_due_paise, total_installment_paise, principal_paid_paise, interest_paid_paise, status
      ) VALUES
        (${loanId}, 1, CURRENT_DATE + INTERVAL '30 days', ${halfPrincipal}, 100000, ${halfPrincipal + 100000n}, 0, 0, 'PENDING'),
        (${loanId}, 2, CURRENT_DATE + INTERVAL '60 days', ${remainderPrincipal}, 92115, ${remainderPrincipal + 92115n}, 0, 0, 'PENDING');
    `);
  }

  // ===========================================================================
  // SECTION 1: Waiver Source-of-Funds Reconciliation & Model A Principal Protection
  // ===========================================================================
  console.log('\n--- Section 1: Waiver Source-of-Funds Reconciliation & Model A Protection ---');

  await test('SEC-1.1: Case 6 deep ledger and GL source-of-funds audit', async () => {
    const loanId = 9701;
    await seedTestLoan(loanId, 5000000n);

    // Co-funding: L201: ₹30,000 (60%), L202: ₹20,000 (40%)
    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise)
      VALUES (${loanId}, 201, 3000000), (${loanId}, 202, 2000000)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Propose waiver of ₹500 (50,000 paise)
    const { quote, proposal } = await LoanSettlementService.proposeSettlementWaiver({
      loanId,
      waiverPaise: 50000n,
      waiverReason: 'Contractual prepayment concession',
      makerUserId: '501',
    });

    await LoanSettlementService.decideSettlementWaiver({
      proposalUuid: proposal.proposal_uuid,
      decision: 'APPROVE',
      checkerUserId: '502',
    });

    // Execute settlement
    const settleResult = await LoanSettlementService.executeFinalSettlement(
      loanId,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-AUDIT-CASE-6-RECON'
    );

    assert.strictEqual(settleResult.success, true);

    // 1. Realized Amount in Repayments table
    const repRes = await db.query(
      `SELECT amount_realized_paise, bank_utr FROM repayments WHERE loan_id = $1 ORDER BY id DESC LIMIT 1`,
      [loanId]
    );
    const amountRealized = BigInt(repRes.rows[0].amount_realized_paise);
    assert.strictEqual(
      amountRealized,
      5142115n,
      'Actual money received from borrower must be ₹51,421.15 (100% principal + remaining interest after waiver)'
    );

    // 2. Double-Entry GL Journal Lines
    const glRes = await db.query(
      `SELECT jl.account_code, jl.direction, jl.amount_paise
       FROM journal_lines jl
       JOIN journal_entries je ON jl.entry_id = je.id
       WHERE je.source_event_ref = $1`,
      [`SETTLE_${quote.quote_uuid}`]
    );

    let debit1002 = 0n; // Escrow 2 Bank Account
    let credit1010 = 0n; // Principal Receivable
    let credit2010 = 0n; // Lender Payable Collections

    for (const line of glRes.rows) {
      const amt = BigInt(line.amount_paise);
      if (line.account_code === '1002' && line.direction === 'DEBIT') debit1002 += amt;
      if (line.account_code === '1010' && line.direction === 'CREDIT') credit1010 += amt;
      if (line.account_code === '2010' && line.direction === 'CREDIT') credit2010 += amt;
    }

    assert.strictEqual(debit1002, 5142115n, 'Escrow 2 debited with exact money received (₹51,421.15)');
    assert.strictEqual(credit1010, 5000000n, 'Principal receivable credited with 100% of principal (₹50,000.00)');
    assert.strictEqual(credit2010, 142115n, 'Lender payable credited with net interest (₹1,421.15 = ₹1,921.15 - ₹500)');
    assert.strictEqual(debit1002, credit1010 + credit2010, 'GL strictly balances (Total Debits === Total Credits)');

    // 3. Subledger Allocations
    const allocRes = await db.query(
      `SELECT lender_id, principal_share_paise, interest_share_paise, net_payout_to_lender_paise, payout_status
       FROM repayment_allocations WHERE loan_id = $1 ORDER BY lender_id ASC`,
      [loanId]
    );

    const l1 = allocRes.rows[0];
    const l2 = allocRes.rows[1];

    assert.strictEqual(BigInt(l1.principal_share_paise), 3000000n, 'Lender 1 receives 100% of ₹30,000 principal');
    assert.strictEqual(BigInt(l2.principal_share_paise), 2000000n, 'Lender 2 receives 100% of ₹20,000 principal');
    assert.strictEqual(BigInt(l1.interest_share_paise), 85269n, 'Lender 1 receives pro-rata interest ₹852.69');
    assert.strictEqual(BigInt(l2.interest_share_paise), 56846n, 'Lender 2 receives pro-rata interest ₹568.46');

    const totalDistributed = BigInt(l1.net_payout_to_lender_paise) + BigInt(l2.net_payout_to_lender_paise);
    assert.strictEqual(totalDistributed, amountRealized, 'Total distributed equals exact cash received in Escrow 2');
  });

  await test('SEC-1.2: Waiver exceeding accrued interest is strictly blocked (Zero Principal Haircut)', async () => {
    const loanId = 9702;
    await seedTestLoan(loanId, 5000000n);

    // Remaining contractual interest is 192,115 paise (₹1,921.15)
    // Requesting a waiver of ₹2,500.00 (250,000 paise) cuts into principal by ₹578.85
    let waiverBlocked = false;
    try {
      await LoanSettlementService.generateSettlementQuote(loanId, 250000n, 7);
    } catch (err: any) {
      if (err.message.includes('Waiver Exceeds Accrued Interest Breach')) {
        waiverBlocked = true;
      }
    }

    assert.strictEqual(waiverBlocked, true, 'Waiver exceeding accrued interest must fail closed');
  });

  await test('SEC-1.3: Unbalanced GL journal rejected by LedgerService', async () => {
    const dbClient = await PostgresConnectionManager.getClient();

    let unbalancedBlocked = false;
    try {
      await LedgerService.postJournalEntry(
        {
          transactionUuid: crypto.randomUUID(),
          idempotencyKey: 'test_unbalanced_entry_49500_vs_50000',
          sourceEventType: 'TEST_UNBALANCED',
          sourceEventRef: 'TEST_UNBALANCED_01',
          description: 'Simulated unbalanced entry: 49500 cash vs 50000 principal without funding source',
          lines: [
            { accountCode: '1002', direction: 'DEBIT', amountPaise: 4950000n },
            { accountCode: '1010', direction: 'CREDIT', amountPaise: 5000000n },
          ],
        },
        dbClient,
        { inTransaction: false }
      );
    } catch (err: any) {
      if (err.message.includes('Double-Entry Balance Violation') || err.message.includes('Total Debits')) {
        unbalancedBlocked = true;
      }
    }

    assert.strictEqual(
      unbalancedBlocked,
      true,
      'General ledger engine must reject unbalanced journal entries (Debits !== Credits)'
    );
  });

  // ===========================================================================
  // SECTION 2: Loan Closure vs Lender Payout Status End-to-End Lifecycle
  // ===========================================================================
  console.log('\n--- Section 2: Complete Loan Closure vs Lender Payout Lifecycle ---');

  await test('SEC-2.1: Full lifecycle: Settlement -> Pending Payout -> Borrower NOC -> Payout Confirmation', async () => {
    const loanId = 9703;
    await seedTestLoan(loanId, 5000000n);

    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise)
      VALUES (${loanId}, 201, 3000000), (${loanId}, 202, 2000000);
    `);

    const quote = await LoanSettlementService.generateSettlementQuote(loanId, 0n, 7);
    await LoanSettlementService.executeFinalSettlement(
      loanId,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-LIFECYCLE-END-TO-END'
    );

    // Stage 1: Payout status is PENDING
    const allocs1 = await db.query(
      `SELECT id, lender_id, payout_status, payout_utr, paid_at FROM repayment_allocations WHERE loan_id = $1 ORDER BY lender_id ASC`,
      [loanId]
    );
    assert.strictEqual(allocs1.rows[0].payout_status, 'PENDING');
    assert.strictEqual(allocs1.rows[1].payout_status, 'PENDING');
    assert.strictEqual(allocs1.rows[0].payout_utr, null);
    assert.strictEqual(allocs1.rows[1].payout_utr, null);

    // Stage 2: Strict closure gate blocks closure because payouts are pending
    let strictBlocked = false;
    try {
      await LoanSettlementService.issueClosureCertificate(loanId, 'EARLY_SETTLEMENT', '501', {
        requireAllLenderPayoutsDispatched: true,
      });
    } catch (err: any) {
      if (err.message.includes('Pending Lender Payout Breach')) {
        strictBlocked = true;
      }
    }
    assert.strictEqual(strictBlocked, true, 'Strict closure gate must block while payouts are pending');

    // Stage 3: Standard borrower NOC issues with truthful pending metadata
    const borrowerNoc = await LoanSettlementService.issueClosureCertificate(loanId, 'EARLY_SETTLEMENT', '501');
    assert.strictEqual(borrowerNoc.noc_document_json.lender_payout_status, 'PENDING_ESCROW_DISPATCH');
    assert.strictEqual(borrowerNoc.noc_document_json.pending_payouts_count, 2);

    // Stage 4: Dispatch lender payouts (PROCESSING)
    await RepaymentAllocationService.dispatchLenderPayout(Number(allocs1.rows[0].id));
    await RepaymentAllocationService.dispatchLenderPayout(Number(allocs1.rows[1].id));

    const allocs2 = await db.query(
      `SELECT payout_status FROM repayment_allocations WHERE loan_id = $1`,
      [loanId]
    );
    assert.strictEqual(allocs2.rows[0].payout_status, 'PROCESSING');
    assert.strictEqual(allocs2.rows[1].payout_status, 'PROCESSING');

    // Stage 5: Confirm lender payouts with bank UTRs and post balanced GL journals
    const conf1 = await RepaymentAllocationService.confirmLenderPayout(
      Number(allocs1.rows[0].id),
      'BANK-NEFT-PAYOUT-201-OK'
    );
    const conf2 = await RepaymentAllocationService.confirmLenderPayout(
      Number(allocs1.rows[1].id),
      'BANK-NEFT-PAYOUT-202-OK'
    );

    assert.strictEqual(conf1.payout_status, 'PAID_TO_LENDER');
    assert.strictEqual(conf2.payout_status, 'PAID_TO_LENDER');
    assert.strictEqual(conf1.payout_utr, 'BANK-NEFT-PAYOUT-201-OK');
    assert.strictEqual(conf2.payout_utr, 'BANK-NEFT-PAYOUT-202-OK');
    assert(conf1.paid_at !== null);
    assert(conf2.paid_at !== null);

    // Verify GL journals posted for payouts:
    // Debit 2010 (Lender Payable), Credit 1002 (Escrow 2 Bank Account)
    const glPayout1 = await db.query(
      `SELECT jl.account_code, jl.direction, jl.amount_paise
       FROM journal_lines jl
       JOIN journal_entries je ON jl.entry_id = je.id
       WHERE je.source_event_ref = $1`,
      [`PAYOUT_CONFIRM_${allocs1.rows[0].id}`]
    );
    assert.strictEqual(glPayout1.rows.length, 2);
    assert.strictEqual(glPayout1.rows[0].account_code, '2010');
    assert.strictEqual(glPayout1.rows[0].direction, 'DEBIT');
    assert.strictEqual(glPayout1.rows[1].account_code, '1002');
    assert.strictEqual(glPayout1.rows[1].direction, 'CREDIT');
    assert.strictEqual(glPayout1.rows[0].amount_paise, glPayout1.rows[1].amount_paise);

    // Stage 6: Now that all payouts are confirmed, strict closure gate passes cleanly
    const finalClosure = await LoanSettlementService.issueClosureCertificate(loanId, 'EARLY_SETTLEMENT', '501', {
      requireAllLenderPayoutsDispatched: true,
    });
    assert.strictEqual(finalClosure.noc_document_json.lender_payout_status, 'DISPATCHED_TO_LENDERS');
    assert.strictEqual(finalClosure.noc_document_json.pending_payouts_count, 0);
  });

  // ===========================================================================
  // SECTION 3: Database-Level Audit Immutability (Migration 018 Verification)
  // ===========================================================================
  console.log('\n--- Section 3: Database-Level Audit Immutability (Migration 018) ---');

  await test('SEC-3.1: Migration 018 applied cleanly in schema_migrations', async () => {
    const migRes = await db.query(
      `SELECT version, name FROM schema_migrations WHERE version = '018'`
    );
    assert.strictEqual(migRes.rows.length, 1, 'Migration 018 must be recorded in schema_migrations');
    assert.strictEqual(migRes.rows[0].name, 'audit_events_immutability');
  });

  await test('SEC-3.2: Application INSERT into audit_events works cleanly', async () => {
    const insertRes = await db.query(
      `INSERT INTO audit_events (
         actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address
       ) VALUES (501, 'OPERATIONS', 'TEST_IMMUTABLE_INSERT', 'LOAN', '9701', '127.0.0.1')
       RETURNING id`
    );
    assert(Number(insertRes.rows[0].id) > 0, 'INSERT must succeed cleanly');
  });

  await test('SEC-3.3: Direct SQL UPDATE on audit_events is blocked by trigger', async () => {
    let updateBlocked = false;
    try {
      await db.query(
        `UPDATE audit_events SET action_type = 'TAMPERED_ACTION' WHERE action_type = 'TEST_IMMUTABLE_INSERT'`
      );
    } catch (err: any) {
      if (err.message.includes('IMMUTABLE_AUDIT_LOG')) {
        updateBlocked = true;
      }
    }
    assert.strictEqual(updateBlocked, true, 'Direct SQL UPDATE on audit_events must be blocked by trigger');
  });

  await test('SEC-3.4: Direct SQL DELETE on audit_events is blocked by trigger', async () => {
    let deleteBlocked = false;
    try {
      await db.query(
        `DELETE FROM audit_events WHERE action_type = 'TEST_IMMUTABLE_INSERT'`
      );
    } catch (err: any) {
      if (err.message.includes('IMMUTABLE_AUDIT_LOG')) {
        deleteBlocked = true;
      }
    }
    assert.strictEqual(deleteBlocked, true, 'Direct SQL DELETE on audit_events must be blocked by trigger');
  });

  // ===========================================================================
  // SECTION 4: PostgreSQL Concurrency Test Harness Verification
  // ===========================================================================
  console.log('\n--- Section 4: PostgreSQL Concurrency Test Harness Readiness ---');

  await test('SEC-4.1: Standalone PostgreSQL concurrency harness truthful reporting', async () => {
    const { runRealPostgresConcurrencyTests } = await import('../phase-15.2.2/real-postgres-concurrency.test');
    const result = await runRealPostgresConcurrencyTests();

    // In local sandbox without DATABASE_URL, must report skipped: true and NOT claim false pass
    assert.strictEqual(result.skipped, true);
    assert.strictEqual(result.passed, 0);
    assert.strictEqual(result.failed, 0);
    assert(result.reason?.includes('unavailable') || result.reason?.includes('DATABASE_URL'));
  });

  // ===========================================================================
  // SECTION 5: Comprehensive Financial Reconciliation Invariants
  // ===========================================================================
  console.log('\n--- Section 5: Comprehensive Financial Invariant Reconciliation ---');

  await test('SEC-5.1: Mathematical pro-rata distribution preserves exact paise without loss', async () => {
    // 3 co-lenders with odd weights: [3333333, 3333333, 3333334]
    const weights = [3333333n, 3333333n, 3333334n];
    const totalDues = 10000001n; // ₹100,000.01

    const shares = Money.distributeProRata(totalDues, weights);
    const sum = shares.reduce((a, b) => a + b, 0n);

    assert.strictEqual(sum, totalDues, 'Pro-rata shares must sum exactly to total dues');
    assert.strictEqual(shares[0], 3333333n);
    assert.strictEqual(shares[1], 3333333n);
    assert.strictEqual(shares[2], 3333335n); // Absorbs 1 remainder paisa
  });

  await test('SEC-5.2: Double-entry trial balance check on realized settlement', async () => {
    // Sum of all debits across the entire ledger must equal sum of all credits
    const trialBalance = await db.query(
      `SELECT direction, SUM(amount_paise) as total_paise
       FROM journal_lines
       GROUP BY direction`
    );

    let totalDebits = 0n;
    let totalCredits = 0n;

    for (const row of trialBalance.rows) {
      if (row.direction === 'DEBIT') totalDebits += BigInt(row.total_paise);
      if (row.direction === 'CREDIT') totalCredits += BigInt(row.total_paise);
    }

    assert.strictEqual(totalDebits, totalCredits, 'Complete double-entry general ledger is in exact balance');
  });

  console.log('\n=============================================================================');
  console.log(`PHASE 15.2.3 TEST RESULTS: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase15_2_3FinancialExceptionResolutionTests()
    .then(({ failed }) => {
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch(err => {
      console.error('Fatal test runner error:', err);
      process.exit(1);
    });
}
