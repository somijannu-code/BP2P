// =============================================================================
// Automated Delinquency Engine & DPD Tracking Test Suite
// Conforms to: Days Past Due (DPD) Tracking, SMA-0/1/2/NPA Proxy Bucketing, Idempotency & Curing
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanServicingService } from '../../src/lib/servicing/service';
import { DelinquencyService } from '../../src/lib/servicing/delinquency';

export async function runServicingDelinquencyTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Delinquency Engine & DPD Tests ---');

  const client = await PostgresConnectionManager.getClient();

  try {
    const testLoanId = 88003;

    // Test 1: Unit Classification Logic
    assert(DelinquencyService.classifyDpdBucket(0) === 'CURRENT', '0 DPD classifies as CURRENT');
    assert(DelinquencyService.classifyDpdBucket(15) === 'SMA_0', '15 DPD classifies as SMA_0 (1-30 days)');
    assert(DelinquencyService.classifyDpdBucket(45) === 'SMA_1', '45 DPD classifies as SMA_1 (31-60 days)');
    assert(DelinquencyService.classifyDpdBucket(75) === 'SMA_2', '75 DPD classifies as SMA_2 (61-90 days)');
    assert(DelinquencyService.classifyDpdBucket(105) === 'NPA_PROXY', '105 DPD classifies as NPA_PROXY (>90 days)');

    // 2. Seed borrower, loan and schedule
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES (${testLoanId}, 'borrower_delinq@test.in', '9899008803', 'BORROWER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${testLoanId}, 'SALARIED', 7500000, 'OWNED', 750)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
       VALUES ('PERSONAL_P2P', 'Personal P2P Loan', 500000, 100000000, 3, 36, 1200, 2400, 200)
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${testLoanId}, ${testLoanId}, 'PERSONAL_P2P', 5000000, 12, 'Medical', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${testLoanId}, ${testLoanId}, ${testLoanId}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    // Clean up artifacts
    await client.query(`DELETE FROM delinquency_history WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_events WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_agreements WHERE loan_id = $1`, [testLoanId]);

    // Seed agreement
    await client.query(
      `INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
       VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loan_agreements (
         agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
       ) VALUES ($1, $2, $3, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_88003', '{}')`,
      ['AGR-TEST-88003', testLoanId, testLoanId]
    );

    // Seed repayment schedule with fixed due date: 2026-01-01
    await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES ($1, 1, '2026-01-01', 394244, 50000, 444244, 'PENDING');`,
      [testLoanId]
    );

    // Activate loan servicing
    await LoanServicingService.activateLoanServicing(BigInt(testLoanId), 'SYSTEM_TEST', client);

    // Test 2: Recalculate as of 2026-01-01 (Due Date -> 0 DPD -> CURRENT)
    const resOnDueDate = await DelinquencyService.calculateLoanDelinquency(
      BigInt(testLoanId),
      new Date('2026-01-01T12:00:00Z'),
      client
    );
    assert(resOnDueDate.currentDpd === 0, 'DPD is 0 on due date');
    assert(resOnDueDate.dpdBucket === 'CURRENT', 'Bucket is CURRENT on due date');

    // Test 3: Fast-forward 15 days past due (2026-01-16 -> 15 DPD -> SMA_0)
    const res15Dpd = await DelinquencyService.calculateLoanDelinquency(
      BigInt(testLoanId),
      new Date('2026-01-16T12:00:00Z'),
      client
    );
    assert(res15Dpd.currentDpd === 15, 'DPD is exactly 15 days past due');
    assert(res15Dpd.dpdBucket === 'SMA_0', 'Bucket is SMA_0 at 15 DPD');
    assert(res15Dpd.totalOverduePaise === 444244n, 'Overdue amount is 444,244 paise');

    // Test 4: Fast-forward 45 days past due (2026-02-15 -> 45 DPD -> SMA_1)
    const res45Dpd = await DelinquencyService.calculateLoanDelinquency(
      BigInt(testLoanId),
      new Date('2026-02-15T12:00:00Z'),
      client
    );
    assert(res45Dpd.currentDpd === 45, 'DPD is exactly 45 days past due');
    assert(res45Dpd.dpdBucket === 'SMA_1', 'Bucket transitioned to SMA_1 at 45 DPD');

    // Check that servicing account status updated to DELINQUENT
    const srvCheck = await LoanServicingService.getServicingAccount(BigInt(testLoanId), client);
    assert(srvCheck?.status === 'DELINQUENT', 'Servicing account transitioned to DELINQUENT status');

    // Test 5: Verify Idempotent Daily History Logging
    const histRes = await client.query(
      `SELECT * FROM delinquency_history WHERE loan_id = $1 ORDER BY recalculated_date ASC`,
      [testLoanId]
    );
    assert(histRes.rows.length >= 2, `Delinquency history logged ${histRes.rows.length} snapshots`);

    // Test 6: Run Daily Batch across all loans
    const batchSummary = await DelinquencyService.runDailyDelinquencyBatch(
      new Date('2026-02-15T12:00:00Z'),
      client
    );
    assert(batchSummary.evaluatedLoansCount >= 1, 'Daily delinquency batch evaluated active servicing loans');

    // Test 7: Curing Delinquency (Mark installment PAID and recalculate)
    await client.query(
      `UPDATE repayment_schedules
       SET status = 'PAID', principal_paid_paise = 394244, interest_paid_paise = 50000, paid_date = '2026-02-16'
       WHERE loan_id = $1`,
      [testLoanId]
    );

    const curedRes = await DelinquencyService.calculateLoanDelinquency(
      BigInt(testLoanId),
      new Date('2026-02-16T12:00:00Z'),
      client
    );
    assert(curedRes.currentDpd === 0, 'Cured loan DPD resets to 0');
    assert(curedRes.dpdBucket === 'CURRENT', 'Cured loan bucket returns to CURRENT');

    const srvCured = await LoanServicingService.getServicingAccount(BigInt(testLoanId), client);
    assert(srvCured?.dpdBucket === 'CURRENT', 'Servicing account updated to CURRENT upon curing');

  } catch (err: any) {
    failed++;
    errors.push(`Delinquency test error: ${err.message}`);
    console.error(`  ✗ Delinquency test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runServicingDelinquencyTests().then((res) => {
    console.log(`\nDelinquency Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
