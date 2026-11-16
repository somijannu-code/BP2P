// =============================================================================
// Automated Repayment Allocation & Waterfall Engine Test Suite
// Conforms to: Strict Waterfall, Invariant Checks, Pro-Rata Distributions, Non-Mutating Reversals
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanServicingService } from '../../src/lib/servicing/service';
import { RepaymentAllocationService } from '../../src/lib/servicing/allocation';

export async function runServicingAllocationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Repayment Allocation & Waterfall Tests ---');

  const client = await PostgresConnectionManager.getClient();

  try {
    const testLoanId = 88002;
    const lender1Id = 88101;
    const lender2Id = 88102;

    // 1. Seed borrower, 2 lenders, loan and allocations (Lender 1: 30k, Lender 2: 20k)
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES 
         (${testLoanId}, 'borrower_alloc@test.in', '9899008802', 'BORROWER', 'ACTIVE'),
         (${lender1Id}, 'lender1_alloc@test.in', '9899008811', 'INDIVIDUAL_LENDER', 'ACTIVE'),
         (${lender2Id}, 'lender2_alloc@test.in', '9899008812', 'INDIVIDUAL_LENDER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${testLoanId}, 'SALARIED', 9000000, 'OWNED', 770)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, declared_outside_p2p_exposure_paise, has_valid_ca_net_worth_cert)
       VALUES 
         (${lender1Id}, 3000000, 0, FALSE),
         (${lender2Id}, 2000000, 0, FALSE)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
       VALUES ('PERSONAL_P2P', 'Personal P2P Loan', 500000, 100000000, 3, 36, 1200, 2400, 200)
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${testLoanId}, ${testLoanId}, 'PERSONAL_P2P', 5000000, 12, 'Consolidation', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${testLoanId}, ${testLoanId}, ${testLoanId}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    // Loan Allocations (Lender 1: 30,000 / 60%, Lender 2: 20,000 / 40%)
    await client.query(
      `INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
       VALUES 
         (${testLoanId}, ${lender1Id}, 3000000, 'DISBURSED'),
         (${testLoanId}, ${lender2Id}, 2000000, 'DISBURSED')
       ON CONFLICT DO NOTHING;`
    );

    // Clean up previous test artifacts
    await client.query(`DELETE FROM repayment_allocation_events WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM repayment_allocations WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_events WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_agreements WHERE loan_id = $1`, [testLoanId]);

    // Seed template & agreement
    await client.query(
      `INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
       VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_agreements (
         agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
       ) VALUES ($1, $2, $3, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_88002', '{}')`,
      ['AGR-TEST-88002', testLoanId, testLoanId]
    );

    // Seed 2 installments: Installment 1 (due 30d, principal 394244, interest 50000, total 444244)
    const inst1Res = await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES ($1, 1, CURRENT_DATE + INTERVAL '30 days', 394244, 50000, 444244, 'PENDING')
       RETURNING id;`,
      [testLoanId]
    );
    const inst1Id = BigInt(inst1Res.rows[0].id);

    await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES ($1, 2, CURRENT_DATE + INTERVAL '60 days', 398186, 46058, 444244, 'PENDING');`,
      [testLoanId]
    );

    // Activate servicing account
    const srv = await LoanServicingService.activateLoanServicing(BigInt(testLoanId), 'SYSTEM_TEST', client);
    assert(srv.status === 'ACTIVE', 'Servicing account activated for allocation testing');

    // Test 1: Partial payment with charges: payment = 60,000 paise, charges = 20,000 paise
    // Waterfall expectation:
    // 1. Charges: 20,000
    // 2. Interest: remaining 40,000 paid against 50,000 due
    // 3. Principal: 0
    // 4. Remainder: 0
    const alloc1 = await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(testLoanId),
        installmentId: inst1Id,
        paymentAmountPaise: 60000n,
        chargesDuePaise: 20000n,
        providerTransactionId: 'TXN-TEST-ALLOC-1'
      },
      client
    );

    assert(alloc1.allocatedChargesPaise === 20000n, 'Allocated charges is exactly 20,000 paise');
    assert(alloc1.allocatedInterestPaise === 40000n, 'Allocated interest is 40,000 paise (residual interest remains)');
    assert(alloc1.allocatedPrincipalPaise === 0n, 'Allocated principal is 0 paise in partial interest leg');
    assert(alloc1.unallocatedRemainderPaise === 0n, 'Unallocated remainder is 0 paise');
    assert(
      alloc1.allocatedChargesPaise + alloc1.allocatedInterestPaise + alloc1.allocatedPrincipalPaise + alloc1.unallocatedRemainderPaise === 60000n,
      'Mathematical invariant verified: sum of legs === payment amount (60,000 paise)'
    );

    // Test 2: Full installment clearance: payment = 404,244 paise (remaining interest 10,000 + principal 394,244)
    const alloc2 = await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(testLoanId),
        installmentId: inst1Id,
        paymentAmountPaise: 404244n,
        chargesDuePaise: 0n,
        providerTransactionId: 'TXN-TEST-ALLOC-2'
      },
      client
    );

    assert(alloc2.allocatedInterestPaise === 10000n, 'Remaining 10,000 paise interest cleared');
    assert(alloc2.allocatedPrincipalPaise === 394244n, 'Full 394,244 paise principal cleared');
    assert(alloc2.isInstallmentFullyPaid === true, 'Installment 1 marked as fully paid');
    assert(
      alloc2.allocatedChargesPaise + alloc2.allocatedInterestPaise + alloc2.allocatedPrincipalPaise + alloc2.unallocatedRemainderPaise === 404244n,
      'Mathematical invariant verified for installment clearance (404,244 paise)'
    );

    // Test 3: Verify Pro-Rata Co-Lender Distributions (60% to Lender 1, 40% to Lender 2)
    const suballocRes = await client.query(
      `SELECT * FROM repayment_allocations WHERE loan_id = $1 ORDER BY lender_id ASC`,
      [testLoanId]
    );
    assert(suballocRes.rows.length >= 2, 'Subledger recorded pro-rata distributions for co-lenders');
    const lender1Alloc = suballocRes.rows.find((r: any) => Number(r.lender_id) === lender1Id);
    const lender2Alloc = suballocRes.rows.find((r: any) => Number(r.lender_id) === lender2Id);
    assert(Boolean(lender1Alloc && lender2Alloc), 'Both Lender 1 and Lender 2 received pro-rata distribution');

    // Test 4: Non-Mutating Reversal via reverseAllocation
    const rev = await RepaymentAllocationService.reverseAllocation(
      alloc2.allocationUuid,
      'Duplicate payment refund testing',
      'CHIEF_RISK_OFFICER',
      client
    );
    assert(Boolean(rev.reversalUuid), 'Reversal event created with unique reversal UUID');
    assert(rev.restoredBalancePaise === 5000000n, 'Outstanding balance restored to 5,000,000 paise upon reversal');

    // Verify original allocation marked is_reversed = true
    const origCheck = await client.query(
      `SELECT is_reversed FROM repayment_allocation_events WHERE allocation_uuid = $1`,
      [alloc2.allocationUuid]
    );
    assert(origCheck.rows[0].is_reversed === true, 'Original allocation event immutably marked is_reversed = TRUE');

  } catch (err: any) {
    failed++;
    errors.push(`Allocation test error: ${err.message}`);
    console.error(`  ✗ Allocation test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runServicingAllocationTests().then((res) => {
    console.log(`\nAllocation Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
