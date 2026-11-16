// =============================================================================
// Automated Fair Practices Collections & PTP Management Test Suite
// Conforms to: RBI Fair Practices Code, Zero Harassment, Non-Financial Mutability Invariant
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanServicingService } from '../../src/lib/servicing/service';
import { CollectionsService } from '../../src/lib/servicing/collections';

export async function runServicingCollectionsTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Fair Practices Collections Tests ---');

  const client = await PostgresConnectionManager.getClient();

  try {
    const testLoanId = 88004;

    // 1. Seed borrower, loan and servicing account
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES (${testLoanId}, 'borrower_coll@test.in', '9899008804', 'BORROWER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${testLoanId}, 'SALARIED', 8500000, 'OWNED', 740)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
       VALUES ('PERSONAL_P2P', 'Personal P2P Loan', 500000, 100000000, 3, 36, 1200, 2400, 200)
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${testLoanId}, ${testLoanId}, 'PERSONAL_P2P', 5000000, 12, 'Travel', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${testLoanId}, ${testLoanId}, ${testLoanId}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    // Clean up
    await client.query(`DELETE FROM promise_to_pay_records WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM collection_case_actions WHERE case_id IN (SELECT id FROM collection_cases WHERE loan_id = $1)`, [testLoanId]);
    await client.query(`DELETE FROM collection_cases WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_events WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_agreements WHERE loan_id = $1`, [testLoanId]);

    // Seed agreement & schedule
    await client.query(
      `INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
       VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loan_agreements (
         agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
       ) VALUES ($1, $2, $3, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_88004', '{}')`,
      ['AGR-TEST-88004', testLoanId, testLoanId]
    );
    await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES ($1, 1, CURRENT_DATE - INTERVAL '40 days', 394244, 50000, 444244, 'OVERDUE');`,
      [testLoanId]
    );

    await LoanServicingService.activateLoanServicing(BigInt(testLoanId), 'SYSTEM_TEST', client);

    // Test 1: Automatic Case Creation upon delinquency (DPD = 40 days -> priority = MEDIUM)
    const newCase = await CollectionsService.createOrUpdateCase(
      testLoanId,
      40,
      444244n,
      { client }
    );
    assert(newCase.status === 'OPEN', 'Case opened with initial status OPEN');
    assert(newCase.priority === 'MEDIUM', '40 DPD sets case priority to MEDIUM');
    assert(newCase.current_dpd === 40, 'Current DPD recorded as 40');
    assert(newCase.total_overdue_paise === 444244n, 'Total overdue is 444,244 paise');

    // Test 2: Officer Assignment
    const assignedCase = await CollectionsService.assignOfficer(newCase.id, 'OFFICER_VERMA', { client });
    assert(assignedCase.assigned_officer_id === 'OFFICER_VERMA', 'Officer successfully assigned');
    assert(assignedCase.status === 'ASSIGNED', 'Case status moved to ASSIGNED');

    // Test 3: Fair Practices Contact Attempt (Between 08:00 and 19:00 IST)
    const action1 = await CollectionsService.recordAction(
      newCase.id,
      {
        actionType: 'PHONE_CALL',
        contactChannel: 'SANDBOX_PHONE',
        borrowerResponse: 'Borrower requested callback in evening',
        notes: 'Respectful reminder under Fair Practices Code',
        officerId: 'OFFICER_VERMA'
      },
      { client }
    );
    assert(action1.action_type === 'PHONE_CALL', 'Contact action PHONE_CALL recorded');
    assert(action1.officer_id === 'OFFICER_VERMA', 'Action attributed to assigned officer');

    // Test 4: Promise to Pay (PTP) Registration
    const tomorrowStr = new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const ptp = await CollectionsService.recordPromiseToPay(
      newCase.id,
      {
        promisedAmountPaise: 444244n,
        promisedDate: tomorrowStr,
        notes: 'Borrower promised to pay full overdue by tomorrow evening',
        officerId: 'OFFICER_VERMA'
      },
      { client }
    );
    assert(ptp.status === 'PENDING', 'PTP status recorded as PENDING');
    assert(ptp.promised_amount_paise === 444244n, 'Promised amount is 444,244 paise');
    assert(ptp.promised_date === tomorrowStr, 'Promised date matches specified date');

    // Check case status updated to PROMISE_TO_PAY
    const caseDetails = await CollectionsService.getCaseDetails(newCase.id, { client });
    assert(caseDetails?.case.status === 'PROMISE_TO_PAY', 'Case status moved to PROMISE_TO_PAY');
    assert(caseDetails?.case.next_followup_date === tomorrowStr, 'Next followup date updated to promised date');
    assert(caseDetails?.promisesToPay.length === 1, 'PTP record linked in case details');

    // Test 5: Invariant Verification: Staff cannot alter financial balances via collections cases
    const srvCheck = await LoanServicingService.getServicingAccount(BigInt(testLoanId), client);
    assert(
      srvCheck?.currentPrincipalOutstandingPaise === 5000000n,
      'Financial Invariant: Outstanding principal remained exactly 5,000,000 paise (Collections actions cannot alter financial balances)'
    );

    // Test 6: PTP Update & Case Resolution
    await CollectionsService.updatePtpStatus(ptp.id, 'HONORED', { client });
    const resolvedCase = await CollectionsService.resolveCase(
      newCase.id,
      'Borrower fulfilled PTP and cured overdue installment',
      'OFFICER_VERMA',
      { client }
    );
    assert(resolvedCase.status === 'RESOLVED', 'Case status successfully resolved');
    assert(Boolean(resolvedCase.resolution_notes?.includes('cured')), 'Resolution notes recorded in case');

  } catch (err: any) {
    failed++;
    errors.push(`Collections test error: ${err.message}`);
    console.error(`  ✗ Collections test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runServicingCollectionsTests().then((res) => {
    console.log(`\nCollections Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
