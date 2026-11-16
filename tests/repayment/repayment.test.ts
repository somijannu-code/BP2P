// =============================================================================
// Automated Repayment Collections, Mandates & Amortization Test Suite
// Verifies: Exact integer paise schedules, mandate lifecycle, collection execution,
//           bounced EMI handling, webhook HMAC verification, and replay protection.
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { RepaymentScheduleService } from '../../src/lib/repayment/schedule';
import { MandateService } from '../../src/lib/repayment/mandate';
import { SandboxCollectionProvider } from '../../src/lib/repayment/sandbox-provider';
import { PaymentWebhookHandler } from '../../src/lib/repayment/webhook';
import { FinancialExecutionGate, FinancialSecurityException } from '../../src/lib/safety/execution-gate';
import crypto from 'crypto';

export async function runRepaymentTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Repayment Collections & Mandate Tests ---');

  const client = await PostgresConnectionManager.getClient();
  const provider = new SandboxCollectionProvider();
  const webhookHandler = new PaymentWebhookHandler(provider);

  try {
    // 1. Math Verification: Exact Integer Paise Amortization Schedule
    const principalPaise = 5000000n; // ₹50,000.00
    const annualRateBps = 1400; // 14.00% p.a.
    const tenureMonths = 12;
    const monthlyEmiPaise = 449000n; // ₹4,490.00

    const scheduleRows = RepaymentScheduleService.generateScheduleRows(
      principalPaise,
      annualRateBps,
      tenureMonths,
      monthlyEmiPaise
    );

    assert(scheduleRows.length === 12, 'Schedule contains exactly 12 monthly installments');

    let totalPrincipalPaid = 0n;
    let totalInterestPaid = 0n;
    for (const row of scheduleRows) {
      totalPrincipalPaid += row.principalDuePaise;
      totalInterestPaid += row.interestDuePaise;
    }

    assert(
      totalPrincipalPaid === principalPaise,
      `Sum of principal installments (${totalPrincipalPaid}) equals exactly sanctioned principal (${principalPaise}) with zero paise variance`
    );
    assert(scheduleRows[11].outstandingPrincipalPaise === 0n, 'Outstanding balance at final installment is 0 paise');

    // 2. Database Persistence of Schedule
    // Ensure test loan exists
    let loanRes = await client.query(`SELECT id, borrower_id FROM loans LIMIT 1;`);
    let testLoanId: bigint;
    let borrowerId: bigint;

    if (loanRes.rows.length === 0) {
      // Seed participant & loan
      await client.query(
        `INSERT INTO participants (id, email, mobile_number, participant_type, status)
         VALUES (99902, 'borrower_repay@test.in', '9811009902', 'BORROWER', 'ACTIVE')
         ON CONFLICT (id) DO NOTHING;`
      );
      await client.query(
        `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, credit_score, risk_tier)
         VALUES (99902, 'SALARIED', 8000000, 760, 'A')
         ON CONFLICT (participant_id) DO NOTHING;`
      );
      await client.query(
        `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, application_status)
         VALUES (99902, 99902, 'PERSONAL_LOAN', 5000000, 12, 'Debt Consolidation', 'APPROVED')
         ON CONFLICT (id) DO NOTHING;`
      );
      const lRes = await client.query(
        `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
         VALUES (99902, 99902, 99902, 5000000, 1400, 1650, 12, 449000, 'DISBURSED')
         ON CONFLICT (id) DO UPDATE SET status = 'DISBURSED' RETURNING id, borrower_id;`
      );
      testLoanId = BigInt(lRes.rows[0].id);
      borrowerId = BigInt(lRes.rows[0].borrower_id);
    } else {
      testLoanId = BigInt(loanRes.rows[0].id);
      borrowerId = BigInt(loanRes.rows[0].borrower_id);
    }

    const savedRows = await RepaymentScheduleService.createAndSaveSchedule(testLoanId, undefined, client);
    assert(savedRows.length === 12, 'Repayment schedule created and saved to database (12 installments)');

    // Verify database rows
    const dbSchedules = await client.query(
      `SELECT * FROM repayment_schedules WHERE loan_id = $1 ORDER BY installment_number ASC;`,
      [testLoanId.toString()]
    );
    assert(dbSchedules.rows.length === 12, 'Database returned 12 persisted schedule rows');
    assert(dbSchedules.rows[0].status === 'PENDING', 'Initial schedule item status is PENDING');

    // 3. Mandate Registration & Activation
    const mandateDraft = await MandateService.registerMandate(
      {
        borrowerId,
        loanId: testLoanId,
        mandateType: 'ENACH',
        bankAccountNumber: '50100999888111',
        bankIfsc: 'HDFC0000060',
        maxAmountPaise: 1000000n, // ₹10,000 cap (>= 2x EMI)
      },
      client
    );
    assert(mandateDraft.status === 'PENDING_VERIFICATION', 'Mandate registered in PENDING_VERIFICATION status');

    const activatedMandate = await MandateService.activateMandate(mandateDraft.mandate_uuid, undefined, undefined, client);
    assert(activatedMandate.status === 'ACTIVE', 'Mandate activated with status ACTIVE');
    assert(!!activatedMandate.umrn && activatedMandate.umrn.startsWith('UMRN'), 'NPCI UMRN assigned to active mandate');

    // 4. Sandbox Collection Presentation (Successful EMI collection)
    const schedule1 = dbSchedules.rows[0];
    const collectionRes = await provider.presentCollection(
      {
        mandateId: BigInt(activatedMandate.id),
        loanId: testLoanId,
        scheduleId: BigInt(schedule1.id),
        amountPaise: BigInt(schedule1.total_installment_paise),
      },
      client
    );
    assert(collectionRes.status === 'SUCCESS', 'Sandbox collection presented with status SUCCESS');
    assert(!!collectionRes.providerTransactionId, 'Provider transaction ID generated for collection');

    // Verify schedule status updated to PAID
    const paidScheduleRes = await client.query(
      `SELECT status, principal_paid_paise, interest_paid_paise FROM repayment_schedules WHERE id = $1;`,
      [schedule1.id]
    );
    assert(paidScheduleRes.rows[0].status === 'PAID', 'Repayment schedule row status updated to PAID');
    assert(
      BigInt(paidScheduleRes.rows[0].principal_paid_paise) === BigInt(schedule1.principal_due_paise),
      'Paid principal matches installment principal due'
    );

    // 5. Bounced EMI / Collection Failure Simulation
    const schedule2 = dbSchedules.rows[1];
    const failureRes = await provider.simulateDebitFailure(
      {
        mandateId: BigInt(activatedMandate.id),
        loanId: testLoanId,
        scheduleId: BigInt(schedule2.id),
        amountPaise: BigInt(schedule2.total_installment_paise),
      },
      'R01_INSUFFICIENT_FUNDS',
      'Account balance insufficient',
      client
    );
    assert(failureRes.status === 'FAILED', 'Debit failure simulated with status FAILED');
    assert(failureRes.errorCode === 'R01_INSUFFICIENT_FUNDS', 'Error code R01_INSUFFICIENT_FUNDS recorded');

    // Verify schedule 2 marked OVERDUE
    const overdueSchedule = await client.query(
      `SELECT status FROM repayment_schedules WHERE id = $1;`,
      [schedule2.id]
    );
    assert(overdueSchedule.rows[0].status === 'OVERDUE', 'Repayment schedule row marked OVERDUE on debit failure');

    // 6. Fail-Closed Safety Gate Check
    const origEnv = process.env.FINANCIAL_ENVIRONMENT;
    const origGate = process.env.LIVE_COLLECTIONS_ENABLED;
    try {
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      process.env.LIVE_COLLECTIONS_ENABLED = 'false';

      let blocked = false;
      try {
        FinancialExecutionGate.assertOperationAllowed('COLLECTION');
      } catch (err: any) {
        if (err instanceof FinancialSecurityException) {
          blocked = true;
        }
      }
      assert(blocked, 'Execution gate blocks COLLECTION when LIVE_COLLECTIONS_ENABLED=false in production');
    } finally {
      process.env.FINANCIAL_ENVIRONMENT = origEnv;
      process.env.LIVE_COLLECTIONS_ENABLED = origGate;
    }

    // 7. Payment Webhook HMAC Verification & Outbox Queuing
    const schedule3 = dbSchedules.rows[2];
    const webhookReqUuid = crypto.randomUUID();

    // Create an initial request to settle via webhook
    await client.query(
      `INSERT INTO collection_requests (
        request_uuid, mandate_id, loan_id, schedule_id, amount_paise, status, gateway_name
      ) VALUES ($1, $2, $3, $4, $5, 'PROCESSING', 'SANDBOX_NPCI_ENACH');`,
      [
        webhookReqUuid,
        activatedMandate.id,
        testLoanId.toString(),
        schedule3.id,
        schedule3.total_installment_paise,
      ]
    );

    const signedWebhook = provider.generateSignedWebhook({
      gatewayName: 'SANDBOX_NPCI_ENACH',
      eventType: 'PAYMENT_SETTLED',
      requestUuid: webhookReqUuid,
      loanId: testLoanId.toString(),
      scheduleId: schedule3.id.toString(),
      amountPaise: schedule3.total_installment_paise.toString(),
      status: 'SUCCESS',
      providerTransactionId: `WH_TXN_${Date.now()}`,
      timestamp: Date.now().toString(),
    });

    // 7a. Valid webhook processing
    const webhookResult = await webhookHandler.handleWebhook(
      signedWebhook.payload,
      signedWebhook.signature,
      signedWebhook.timestamp,
      client
    );
    assert(webhookResult.status === 'VERIFIED', 'Payment webhook verified and processed successfully');

    // Check that schedule 3 is updated to PAID
    const whSchedule = await client.query(
      `SELECT status FROM repayment_schedules WHERE id = $1;`,
      [schedule3.id]
    );
    assert(whSchedule.rows[0].status === 'PAID', 'Schedule 3 updated to PAID upon webhook receipt');

    // Check that outbox event was queued
    const outboxRes = await client.query(
      `SELECT * FROM transactional_outbox WHERE event_type = 'REPAYMENT_COLLECTED' AND aggregate_id = $1;`,
      [testLoanId.toString()]
    );
    assert(outboxRes.rows.length >= 1, 'Transactional outbox queued REPAYMENT_COLLECTED event');

    // 7b. Replay attack prevention
    const duplicateWebhookResult = await webhookHandler.handleWebhook(
      signedWebhook.payload,
      signedWebhook.signature,
      signedWebhook.timestamp,
      client
    );
    assert(duplicateWebhookResult.status === 'DUPLICATE', 'Replay webhook safely identified as DUPLICATE');

    // 7c. Tampered webhook rejected
    const tamperedWebhookResult = await webhookHandler.handleWebhook(
      signedWebhook.payload + 'tamper',
      signedWebhook.signature,
      signedWebhook.timestamp,
      client
    );
    assert(tamperedWebhookResult.status === 'REJECTED', 'Tampered webhook rejected');

  } catch (err: any) {
    failed++;
    errors.push(`Repayment test failed: ${err.message}`);
    console.error('Repayment test suite error:', err);
  }

  return { passed, failed, errors };
}
