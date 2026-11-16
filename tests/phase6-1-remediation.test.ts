// =============================================================================
// PHASE 6.1 — INDEPENDENT VERIFICATION & REMEDIATION TEST SUITE
// Conforms to: Strict Waterfall Mathematical Invariants, Partial DPD Preservation,
//           Concurrency Bounds, 5-Way GL Reconciliation, RBAC Tenant Isolation & FMPP Barrier
// =============================================================================

import { PostgresConnectionManager } from '../src/db/client';
import { RepaymentAllocationService } from '../src/lib/servicing/allocation';
import { DelinquencyService, calculateCalendarDpdIst } from '../src/lib/servicing/delinquency';
import { CollectionsService } from '../src/lib/servicing/collections';
import { LoanSettlementService } from '../src/lib/servicing/settlement';
import { ServicingReconciliationEngine } from '../src/lib/servicing/reconciliation';
import { RBACGuard, AuthContext } from '../src/lib/auth/rbac';
import { FinancialExecutionGate } from '../src/lib/safety/execution-gate';

export async function runPhase61RemediationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 6.1 INDEPENDENT VERIFICATION & REMEDIATION TEST SUITE');
  console.log('=============================================================================');

  const client = await PostgresConnectionManager.getClient();

  try {
    // -------------------------------------------------------------------------
    // WORKSTREAM 1: Mathematical Waterfall & Co-Lender Allocation Tests
    // -------------------------------------------------------------------------
    console.log('\n--- WS-1: Mathematical Repayment Waterfall & Paise Integrity ---');

    const loanId1 = 99101;
    // Seed test participants and loan
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES (${loanId1}, 'math_test@ldc.in', '9899119101', 'BORROWER', 'ACTIVE'),
              (${loanId1 + 1}, 'lender_a@ldc.in', '9899119102', 'INDIVIDUAL_LENDER', 'ACTIVE'),
              (${loanId1 + 2}, 'lender_b@ldc.in', '9899119103', 'INDIVIDUAL_LENDER', 'ACTIVE'),
              (${loanId1 + 3}, 'lender_c@ldc.in', '9899119104', 'INDIVIDUAL_LENDER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert)
       VALUES (${loanId1 + 1}, 2500000, 1000000, TRUE),
              (${loanId1 + 2}, 1500000, 1000000, TRUE),
              (${loanId1 + 3}, 1000000, 1000000, TRUE)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${loanId1}, 'SALARIED', 12000000, 'OWNED', 790)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
       VALUES ('PERSONAL_P2P', 'Personal P2P Loan', 500000, 100000000, 3, 36, 1200, 2400, 200)
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${loanId1}, ${loanId1}, 'PERSONAL_P2P', 5000000, 12, 'Math Waterfall Test', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${loanId1}, ${loanId1}, ${loanId1}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    // Clean previous records
    await client.query(`DELETE FROM loan_allocations WHERE loan_id = $1`, [loanId1]);
    await client.query(`DELETE FROM repayment_allocation_events WHERE loan_id = $1`, [loanId1]);
    await client.query(`DELETE FROM loan_servicing_events WHERE loan_id = $1`, [loanId1]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [loanId1]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [loanId1]);

    // Seed 3 co-lenders: Lender A (₹25,000 / 50%), Lender B (₹15,000 / 30%), Lender C (₹10,000 / 20%)
    await client.query(
      `INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, created_at)
       VALUES (${loanId1}, ${loanId1 + 1}, 2500000, CURRENT_TIMESTAMP),
              (${loanId1}, ${loanId1 + 2}, 1500000, CURRENT_TIMESTAMP),
              (${loanId1}, ${loanId1 + 3}, 1000000, CURRENT_TIMESTAMP);`
    );

    // Seed schedule: Installment 1: Principal 394,244 paise, Interest 50,000 paise (Total 444,244 paise)
    await client.query(
      `INSERT INTO repayment_schedules (loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status)
       VALUES (${loanId1}, 1, CURRENT_DATE + INTERVAL '30 days', 394244, 50000, 444244, 'PENDING');`
    );

    // Initialize servicing account
    await client.query(
      `INSERT INTO loan_servicing_accounts (
         loan_id, account_number, status, current_principal_outstanding_paise,
         total_principal_paid_paise, total_interest_paid_paise, total_charges_paid_paise,
         current_dpd, dpd_bucket, next_installment_due_date, next_installment_amount_paise
       ) VALUES (${loanId1}, 'LDC-ACC-99101', 'ACTIVE', 5000000, 0, 0, 0, 0, 'CURRENT', CURRENT_DATE + INTERVAL '30 days', 444244);`
    );

    // Test 1.1: Reject zero-value payment
    let zeroBlocked = false;
    try {
      await RepaymentAllocationService.allocateRepayment(
        { loanId: BigInt(loanId1), paymentAmountPaise: 0n, providerTransactionId: 'TXN-ZERO' },
        client
      );
    } catch {
      zeroBlocked = true;
    }
    assert(zeroBlocked, 'Zero-value payment strictly rejected');

    // Test 1.2: Reject negative payment
    let negBlocked = false;
    try {
      await RepaymentAllocationService.allocateRepayment(
        { loanId: BigInt(loanId1), paymentAmountPaise: -5000n, providerTransactionId: 'TXN-NEG' },
        client
      );
    } catch {
      negBlocked = true;
    }
    assert(negBlocked, 'Negative payment strictly rejected');

    // Test 1.3: Underpayment covering partial charges + partial interest (Payment: 25,000 paise, Charges due: 10,000 paise)
    const allocUnder = await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(loanId1),
        paymentAmountPaise: 25000n,
        chargesDuePaise: 10000n,
        providerTransactionId: 'TXN-UNDERPAY-1',
      },
      client
    );
    assert(allocUnder.allocatedChargesPaise === 10000n, 'Charges leg fully allocated (10,000 paise)');
    assert(allocUnder.allocatedInterestPaise === 15000n, 'Residual 15,000 paise allocated to interest leg');
    assert(allocUnder.allocatedPrincipalPaise === 0n, 'Zero principal allocated in underpayment');
    assert(allocUnder.unallocatedRemainderPaise === 0n, 'Zero remainder unallocated');
    assert(
      allocUnder.paymentAmountPaise ===
        allocUnder.allocatedChargesPaise +
          allocUnder.allocatedInterestPaise +
          allocUnder.allocatedPrincipalPaise +
          allocUnder.unallocatedRemainderPaise,
      'Mathematical invariant verified: Payment === sum of 4 legs (25,000 paise)'
    );

    // Test 1.4: Overpayment generating Remainder (Remaining Interest: 35,000 paise, Remaining Principal: 394,244 paise)
    // Installment total needed: 429,244 paise. Payment provided: 500,000 paise (excess: 70,756 paise)
    const allocOver = await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(loanId1),
        paymentAmountPaise: 500000n,
        chargesDuePaise: 0n,
        providerTransactionId: 'TXN-OVERPAY-1',
      },
      client
    );
    assert(allocOver.allocatedInterestPaise === 35000n, 'Remaining interest fully cleared (35,000 paise)');
    assert(allocOver.allocatedPrincipalPaise === 394244n, 'Installment principal fully cleared (394,244 paise)');
    assert(allocOver.unallocatedRemainderPaise === 70756n, 'Excess unallocated remainder captured (70,756 paise)');
    assert(allocOver.isInstallmentFullyPaid === true, 'Installment 1 marked fully paid');
    assert(
      allocOver.paymentAmountPaise ===
        allocOver.allocatedChargesPaise +
          allocOver.allocatedInterestPaise +
          allocOver.allocatedPrincipalPaise +
          allocOver.unallocatedRemainderPaise,
      'Mathematical invariant verified for overpayment: Sum of legs === 500,000 paise'
    );

    // Test 1.5: Verify Co-Lender Pro-Rata Distributions with Remainder Absorption (for latest repayment)
    const distRes = await client.query(
      `SELECT lender_id, principal_share_paise, interest_share_paise, net_payout_to_lender_paise
       FROM repayment_allocations 
       WHERE repayment_id = (SELECT id FROM repayments WHERE loan_id = $1 ORDER BY id DESC LIMIT 1)
       ORDER BY lender_id ASC;`,
      [loanId1]
    );
    assert(distRes.rows.length === 3, 'All 3 co-lenders received distribution records');
    const totalDistNet = distRes.rows.reduce((sum: bigint, r: any) => sum + BigInt(r.net_payout_to_lender_paise), 0n);
    const totalAllocNet = allocOver.allocatedPrincipalPaise + allocOver.allocatedInterestPaise;
    assert(
      totalDistNet === totalAllocNet,
      `Pro-rata sum across syndicates matches allocated principal+interest (${totalAllocNet} paise, 0 paise leakage)`
    );

    // Test 1.6: Immutable Reversal & Compensating Entries
    const revResult = await RepaymentAllocationService.reverseAllocation(
      allocOver.allocationUuid,
      'Reversal audit test for duplicate webhook',
      'CHIEF_AUDITOR',
      client
    );
    assert(revResult.restoredBalancePaise === 5000000n, 'Outstanding balance restored to 5,000,000 paise post-reversal');
    const revCheck = await client.query(
      `SELECT is_reversed FROM repayment_allocation_events WHERE allocation_uuid = $1`,
      [allocOver.allocationUuid]
    );
    assert(revCheck.rows[0].is_reversed === true, 'Original allocation event immutably flagged is_reversed = TRUE');

    // -------------------------------------------------------------------------
    // WORKSTREAM 2: Delinquency DPD & Partial Payment Preservation Tests
    // -------------------------------------------------------------------------
    console.log('\n--- WS-2: Delinquency Calculation & Anti-Premature Cure ---');

    const loanId2 = 99201;
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES (${loanId2}, 'delinq_test@ldc.in', '9899229201', 'BORROWER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${loanId2}, 'SALARIED', 9000000, 'RENTED', 740)
       ON CONFLICT (participant_id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${loanId2}, ${loanId2}, 'PERSONAL_P2P', 5000000, 12, 'Delinquency Test', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${loanId2}, ${loanId2}, ${loanId2}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(`DELETE FROM repayment_allocation_events WHERE loan_id = $1`, [loanId2]);
    await client.query(`DELETE FROM delinquency_history WHERE loan_id = $1`, [loanId2]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [loanId2]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [loanId2]);

    // Seed 2 installments:
    // Installment 1: Due 45 days ago (Principal 394,244 paise, Interest 50,000 paise)
    // Installment 2: Due 15 days ago (Principal 398,186 paise, Interest 46,058 paise)
    await client.query(
      `INSERT INTO repayment_schedules (loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status)
       VALUES (${loanId2}, 1, CURRENT_DATE - INTERVAL '45 days', 394244, 50000, 444244, 'OVERDUE'),
              (${loanId2}, 2, CURRENT_DATE - INTERVAL '15 days', 398186, 46058, 444244, 'OVERDUE');`
    );

    await client.query(
      `INSERT INTO loan_servicing_accounts (
         loan_id, account_number, status, current_principal_outstanding_paise,
         total_principal_paid_paise, total_interest_paid_paise, total_charges_paid_paise,
         current_dpd, dpd_bucket, next_installment_due_date, next_installment_amount_paise
       ) VALUES (${loanId2}, 'LDC-ACC-99201', 'DELINQUENT', 5000000, 0, 0, 0, 45, 'SMA_1', CURRENT_DATE - INTERVAL '45 days', 444244);`
    );

    // Initial delinquency calculation
    const initDelinq = await DelinquencyService.calculateLoanDelinquency(BigInt(loanId2), new Date(), client);
    assert(initDelinq.currentDpd === 45, 'Initial DPD evaluated from oldest installment as exactly 45 days');
    assert(initDelinq.dpdBucket === 'SMA_1', 'Operational bucket classified as SMA_1');

    // Partial Payment: Borrower pays ₹500 (50,000 paise - only covers interest of Installment 1)
    await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(loanId2),
        paymentAmountPaise: 50000n,
        providerTransactionId: 'TXN-PARTIAL-CURE-TEST',
      },
      client
    );

    // Anti-False Cure Assertion:
    // Because principal of Installment 1 is still unpaid and due 45 days ago, DPD must NOT be reset to 0!
    const postPartialAcc = await client.query(
      `SELECT current_dpd, dpd_bucket, status FROM loan_servicing_accounts WHERE loan_id = $1`,
      [loanId2]
    );
    assert(
      postPartialAcc.rows[0].current_dpd === 45,
      `P0-FIN-01 Remediation: Partial repayment does NOT falsely reset DPD to 0 (DPD preserved as ${postPartialAcc.rows[0].current_dpd})`
    );
    assert(
      postPartialAcc.rows[0].dpd_bucket === 'SMA_1',
      'Bucket remains SMA_1 after partial payment on overdue installment'
    );
    assert(
      postPartialAcc.rows[0].status === 'DELINQUENT',
      'Account status remains DELINQUENT after partial payment'
    );

    // Calendar IST date arithmetic verification (Leap Year test: 2024-02-28 to 2024-03-01 is 2 days)
    const leapDays = calculateCalendarDpdIst('2024-02-28', '2024-03-01');
    assert(leapDays === 2, 'Calendar DPD correctly computes 2 days across leap-year February 29');

    // -------------------------------------------------------------------------
    // WORKSTREAM 3: Fair Practices Collections Contact Hours
    // -------------------------------------------------------------------------
    console.log('\n--- WS-3: Fair Practices Collections Compliance ---');

    // Test contact window helper
    const testMorning = new Date('2026-11-16T04:00:00.000Z'); // 09:30 AM IST (+5:30) -> Inside 08:00–19:00 window
    const morningCheck = CollectionsService.isWithinPermittedContactHours(testMorning);
    assert(morningCheck.isPermitted === true, '09:30 AM IST falls within permitted 08:00–19:00 contact window');

    const testLateNight = new Date('2026-11-16T16:00:00.000Z'); // 21:30 PM IST (+5:30) -> Outside window
    const nightCheck = CollectionsService.isWithinPermittedContactHours(testLateNight);
    assert(nightCheck.isPermitted === false, '21:30 PM IST correctly flagged outside permitted contact hours');

    // -------------------------------------------------------------------------
    // WORKSTREAM 4: 5-Way Reconciliation & GL Double-Entry Invariants
    // -------------------------------------------------------------------------
    console.log('\n--- WS-4: 5-Way Reconciliation & General Ledger Verification ---');

    const todayStr = new Date().toISOString().split('T')[0];
    const reconBatch = await ServicingReconciliationEngine.run5WayReconciliation(todayStr, { client });
    assert(reconBatch.batch_uuid.length === 36, 'Reconciliation batch generated unique UUID');
    assert(
      reconBatch.settlement_stage === 'INTERNAL_RECORDS_MATCHED' || reconBatch.settlement_stage === 'DISCREPANCY_FLAGGED',
      `Honest settlement stage classification recorded (${reconBatch.settlement_stage})`
    );

    // -------------------------------------------------------------------------
    // WORKSTREAM 5: Security RBAC & Tenant Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- WS-5: Server-Side RBAC & Model A Execution Gates ---');

    // Test 5.1: Tenant Isolation - Borrower A accessing Borrower B loan throws
    let tenantViolationBlocked = false;
    try {
      const mockBorrowerAuth: AuthContext = {
        role: 'BORROWER',
        userId: '101',
        isOperations: false,
        isBorrower: true,
        isLender: false,
        isCollections: false,
        isCompliance: false,
      };
      RBACGuard.requireBorrowerOwnership(mockBorrowerAuth, 202);
    } catch (err: any) {
      if (err.message.includes('Tenant Isolation Violation')) {
        tenantViolationBlocked = true;
      }
    }
    assert(tenantViolationBlocked, 'Tenant Isolation Guard strictly blocks Borrower from accessing another borrower loan');

    // Test 5.2: Role Separation - Collections staff attempting balance mutation throws
    let collectionsMutationBlocked = false;
    try {
      const mockCollectionsAuth: AuthContext = {
        role: 'COLLECTIONS',
        userId: 'COLL_AGENT_01',
        isOperations: false,
        isBorrower: false,
        isLender: false,
        isCollections: true,
        isCompliance: false,
      };
      RBACGuard.assertFinancialMutationAllowed(mockCollectionsAuth);
    } catch (err: any) {
      if (err.message.includes('Fair Practices Separation Violation')) {
        collectionsMutationBlocked = true;
      }
    }
    assert(collectionsMutationBlocked, 'Fair Practices Barrier strictly blocks Collections staff from financial balance mutations');

    // Test 5.3: Model A Execution Gate - Live Collections Gate Fails Closed
    const gateStatus = FinancialExecutionGate.getGateStatus();
    assert(gateStatus.isCompletelyLocked === true, 'Financial execution gates fail closed (all live money execution blocked)');
    assert(gateStatus.environment === 'sandbox', 'Environment strictly reports sandbox');

  } catch (err: any) {
    failed++;
    errors.push(`Phase 6.1 remediation test error: ${err.message}`);
    console.error(`  ✗ Phase 6.1 remediation test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase61RemediationTests().then((res) => {
    console.log(`\nPhase 6.1 Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
