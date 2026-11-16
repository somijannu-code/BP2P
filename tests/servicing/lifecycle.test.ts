// =============================================================================
// Automated Loan Servicing Lifecycle & State Machine Test Suite
// Conforms to: RBI NBFC-P2P Directions, Model A State Invariants
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanServicingService, ServicingStatus } from '../../src/lib/servicing/service';

export async function runServicingLifecycleTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Loan Servicing Lifecycle Tests ---');

  const client = await PostgresConnectionManager.getClient();

  try {
    // 1. Seed participant, loan application, and loan
    const testLoanId = 88001;
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES (${testLoanId}, 'servicing_borrower@test.in', '9899008801', 'BORROWER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${testLoanId}, 'SALARIED', 8000000, 'OWNED', 760)
       ON CONFLICT (participant_id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
       VALUES ('PERSONAL_P2P', 'Personal P2P Loan', 500000, 100000000, 3, 36, 1200, 2400, 200)
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${testLoanId}, ${testLoanId}, 'PERSONAL_P2P', 5000000, 12, 'Education', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${testLoanId}, ${testLoanId}, ${testLoanId}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    // Clean up any prior servicing record for test loan
    await client.query(`DELETE FROM loan_servicing_events WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_agreements WHERE loan_id = $1`, [testLoanId]);

    // Test 1: Activation fails without signed loan agreement
    let activationBlocked = false;
    try {
      await LoanServicingService.activateLoanServicing(BigInt(testLoanId), 'SYSTEM_TEST', client);
    } catch (err: any) {
      if (err.message.includes('agreement') || err.message.includes('signed')) {
        activationBlocked = true;
      }
    }
    assert(activationBlocked, 'Activation blocked when loan agreement is missing or not FULLY_SIGNED');

    // Test 2: Seed agreement template, FULLY_SIGNED agreement, and repayment schedule
    await client.query(
      `INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
       VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_agreements (
         agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
       ) VALUES ($1, $2, $3, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_88001', '{}')`,
      ['AGR-TEST-88001', testLoanId, testLoanId]
    );

    await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES ($1, 1, CURRENT_DATE + INTERVAL '30 days', 400000, 50000, 450000, 'PENDING')`,
      [testLoanId]
    );

    const servicingAcc = await LoanServicingService.activateLoanServicing(BigInt(testLoanId), 'SYSTEM_TEST', client);
    assert(servicingAcc.status === 'ACTIVE', 'Servicing account successfully activated with status ACTIVE');
    assert(servicingAcc.accountNumber.startsWith('LDC-SRV-'), 'Servicing account number generated with LDC-SRV- prefix');
    assert(servicingAcc.currentPrincipalOutstandingPaise === 5000000n, 'Outstanding principal initialized to loan principal (5,000,000 paise)');
    assert(servicingAcc.currentDpd === 0, 'Current DPD initialized to 0');
    assert(servicingAcc.dpdBucket === 'CURRENT', 'DPD bucket initialized to CURRENT');

    // Test 3: Legal State Transitions: ACTIVE -> REPAYMENT_IN_PROGRESS -> OVERDUE -> DELINQUENT
    const t1 = await LoanServicingService.transitionStatus(
      BigInt(testLoanId),
      'REPAYMENT_IN_PROGRESS',
      'First installment initiated',
      'SERVICING_WORKER',
      'REPAYMENT_CYCLE',
      client
    );
    assert(t1.status === 'REPAYMENT_IN_PROGRESS', 'Transitioned ACTIVE -> REPAYMENT_IN_PROGRESS');

    const t2 = await LoanServicingService.transitionStatus(
      BigInt(testLoanId),
      'OVERDUE',
      'Installment passed due date without payment',
      'DELINQUENCY_ENGINE',
      'DPD_INCREMENT',
      client
    );
    assert(t2.status === 'OVERDUE', 'Transitioned REPAYMENT_IN_PROGRESS -> OVERDUE');

    const t3 = await LoanServicingService.transitionStatus(
      BigInt(testLoanId),
      'DELINQUENT',
      'DPD exceeded 30 days (SMA-1)',
      'DELINQUENCY_ENGINE',
      'DPD_BUCKET_UPDATE',
      client
    );
    assert(t3.status === 'DELINQUENT', 'Transitioned OVERDUE -> DELINQUENT');

    // Test 4: Illegal State Transition Rejection (e.g. DELINQUENT directly to PENDING_ACTIVATION)
    let illegalBlocked = false;
    try {
      await LoanServicingService.transitionStatus(
        BigInt(testLoanId),
        'PENDING_ACTIVATION',
        'Illegal rollback attempt',
        'ATTACKER',
        'MALICIOUS',
        client
      );
    } catch (err: any) {
      if (err.message.includes('Invalid servicing transition')) {
        illegalBlocked = true;
      }
    }
    assert(illegalBlocked, 'Illegal state transition (DELINQUENT -> PENDING_ACTIVATION) rejected with error');

    // Test 5: Verify Immutable Audit Trail in loan_servicing_events
    const eventsRes = await client.query(
      `SELECT * FROM loan_servicing_events WHERE loan_id = $1 ORDER BY created_at ASC`,
      [testLoanId]
    );
    assert(eventsRes.rows.length >= 4, `Audit trail recorded ${eventsRes.rows.length} immutable servicing events`);
    const initialEvent = eventsRes.rows[0];
    assert(initialEvent.previous_status === 'PENDING_ACTIVATION' && initialEvent.new_status === 'ACTIVE', 'Initial activation event correctly logged');

  } catch (err: any) {
    failed++;
    errors.push(`Lifecycle test error: ${err.message}`);
    console.error(`  ✗ Lifecycle test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runServicingLifecycleTests().then((res) => {
    console.log(`\nLifecycle Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
