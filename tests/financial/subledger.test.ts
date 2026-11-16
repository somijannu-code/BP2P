// =============================================================================
// Dedicated P2P Participant Subledger Automated Test Suite
// Verifies: 1-to-N fractional allocation, statutory exposure checks, and pro-rata EMI realization
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { P2PSubledgerService } from '../../src/lib/financial/subledger';
import path from 'path';

export async function runSubledgerTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running P2P Participant Subledger Tests ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Setup Test Fixtures: Borrower, 3 Lenders, Loan Product, Application, and Loan
  await db.exec(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (10, 'BORROWER', '9811000001', 'borrower10@test.com', 'ACTIVE'),
    (21, 'INDIVIDUAL_LENDER', '9811000021', 'lender21@test.com', 'ACTIVE'),
    (22, 'INDIVIDUAL_LENDER', '9811000022', 'lender22@test.com', 'ACTIVE'),
    (23, 'INDIVIDUAL_LENDER', '9811000023', 'lender23@test.com', 'ACTIVE');

    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status) VALUES
    (10, 'SALARIED', 6500000, 'RENTED');

    -- Lender 21: ₹50,000 float, no CA cert
    -- Lender 22: ₹50,000 float, no CA cert
    -- Lender 23: ₹50,000 float, no CA cert
    INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert) VALUES
    (21, 0, 5000000, false),
    (22, 0, 5000000, false),
    (23, 0, 5000000, false);

    INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps) VALUES
    ('P2P_PROD_1', 'Standard P2P Personal Loan', 1000000, 10000000, 1, 36, 1200, 2400, 200);

    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
    (101, 10, 'P2P_PROD_1', 5000000, 24, 'Medical Expense', 'APPROVED');

    -- Loan of ₹50,000 (5,000,000 paise)
    INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status) VALUES
    (101, 101, 10, 5000000, 0, 24, 1800, 2050, 250000, 'LISTED');

    -- Repayment Schedule Installment 1
    INSERT INTO repayment_schedules (id, loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status) VALUES
    (1, 101, 1, CURRENT_DATE + INTERVAL '30 days', 212500, 37500, 250000, 'PENDING');
  `);

  // Test 1: Statutory Single-Borrower Cap Enforcement (> ₹50,000 rejected)
  try {
    let singleCapRejected = false;
    try {
      await P2PSubledgerService.allocateLenderSlice(101n, 21n, 5000001n, '127.0.0.1', db);
    } catch (err: any) {
      if (err.message.includes('Statutory Cap Breach') && err.message.includes('50,000')) {
        singleCapRejected = true;
      }
    }
    assert(singleCapRejected, 'P2PSubledgerService rejects slice > ₹50,000 (5,000,000 paise)');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Multi-Lender 1-to-N Fractional Allocation (₹50k Loan funded as ₹20k + ₹15k + ₹15k)
  try {
    // Lender 21 commits ₹20,000 (2,000,000 paise)
    const alloc1 = await P2PSubledgerService.allocateLenderSlice(101n, 21n, 2000000n, '192.168.1.21', db);
    assert(alloc1.sliceAmountPaise === 2000000n, 'Lender 21 allocated ₹20,000');
    assert(alloc1.remainingLoanHeadroomPaise === 3000000n, 'Loan headroom is ₹30,000');
    assert(!alloc1.isLoanFullyFunded, 'Loan not yet fully funded');

    // Lender 22 commits ₹15,000 (1,500,000 paise)
    const alloc2 = await P2PSubledgerService.allocateLenderSlice(101n, 22n, 1500000n, '192.168.1.22', db);
    assert(alloc2.sliceAmountPaise === 1500000n, 'Lender 22 allocated ₹15,000');
    assert(alloc2.remainingLoanHeadroomPaise === 1500000n, 'Loan headroom is ₹15,000');

    // Lender 23 commits ₹15,000 (1,500,000 paise)
    const alloc3 = await P2PSubledgerService.allocateLenderSlice(101n, 23n, 1500000n, '192.168.1.23', db);
    assert(alloc3.sliceAmountPaise === 1500000n, 'Lender 23 allocated ₹15,000');
    assert(alloc3.remainingLoanHeadroomPaise === 0n, 'Loan headroom is 0 paise');
    assert(alloc3.isLoanFullyFunded, 'Loan is now FULLY_FUNDED (100% committed)');

    // Verify Lender Approvals table recorded all 3 individual affirmative approvals
    const approvals = await db.query<any>('SELECT * FROM lender_approvals WHERE loan_id = 101 ORDER BY lender_id ASC;');
    assert(approvals.rows.length === 3, 'Exactly 3 individual lender affirmative approvals logged');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Over-allocation rejection (Attempting to allocate to already 100% funded loan)
  try {
    let overAllocRejected = false;
    try {
      await P2PSubledgerService.allocateLenderSlice(101n, 21n, 100000n, '127.0.0.1', db);
    } catch (err: any) {
      if (err.message.includes('cannot accept new allocations') || err.message.includes('headroom')) {
        overAllocRejected = true;
      }
    }
    assert(overAllocRejected, 'Rejects allocation to already fully funded loan');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Pro-Rata EMI Realization Distribution
  try {
    // Borrower makes monthly EMI payment of ₹2,500 (250,000 paise)
    const dist = await P2PSubledgerService.distributeRepayment(
      101n,
      1n,
      250000n,
      'ENACH_AUTOPAY',
      'UTR_REPAY_991823',
      db
    );

    assert(dist.allocations.length === 3, 'EMI realized in Escrow 2 distributed to all 3 lenders');

    // Lender 21 (40% weight): 40% of 250,000 = 100,000 paise
    const l21 = dist.allocations.find(a => a.lenderId === 21n);
    assert(l21 !== undefined, 'Lender 21 allocation found');
    const l21Gross = l21!.allocatedPrincipalPaise + l21!.allocatedInterestPaise;
    assert(l21Gross === 100000n, `Lender 21 receives exactly 40% (100,000 paise): got ${l21Gross}`);

    // Lender 22 (30% weight): 30% of 250,000 = 75,000 paise
    const l22 = dist.allocations.find(a => a.lenderId === 22n);
    const l22Gross = l22!.allocatedPrincipalPaise + l22!.allocatedInterestPaise;
    assert(l22Gross === 75000n, `Lender 22 receives exactly 30% (75,000 paise): got ${l22Gross}`);

    // Lender 23 (30% weight): 30% of 250,000 = 75,000 paise
    const l23 = dist.allocations.find(a => a.lenderId === 23n);
    const l23Gross = l23!.allocatedPrincipalPaise + l23!.allocatedInterestPaise;
    assert(l23Gross === 75000n, `Lender 23 receives exactly 30% (75,000 paise): got ${l23Gross}`);

    // Sum of gross distributions must exactly equal realized amount (250,000 paise)
    const totalAllocated = l21Gross + l22Gross + l23Gross;
    assert(totalAllocated === 250000n, `Total allocated (${totalAllocated} paise) === Realized EMI (250,000 paise) with zero residual loss`);
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}
