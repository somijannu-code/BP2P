// =============================================================================
// Automated Loan Settlement, Prepayment Payoff & Closure Certification Test Suite
// Conforms to: Deterministic Settlement Quotes, Zero Balance Invariant, Cryptographic SHA-256 NOC
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanServicingService } from '../../src/lib/servicing/service';
import { LoanSettlementService } from '../../src/lib/servicing/settlement';

export async function runServicingSettlementTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Loan Settlement & Closure Tests ---');

  const client = await PostgresConnectionManager.getClient();

  try {
    const testLoanId = 88005;

    // 1. Seed participant, loan and schedule
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES (${testLoanId}, 'borrower_settle@test.in', '9899008805', 'BORROWER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${testLoanId}, 'SALARIED', 9500000, 'OWNED', 780)
       ON CONFLICT (participant_id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps)
       VALUES ('PERSONAL_P2P', 'Personal P2P Loan', 500000, 100000000, 3, 36, 1200, 2400, 200)
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
       VALUES (${testLoanId}, ${testLoanId}, 'PERSONAL_P2P', 5000000, 12, 'Settlement Test', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${testLoanId}, ${testLoanId}, ${testLoanId}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    // Clean up previous test artifacts
    await client.query(`DELETE FROM loan_closure_records WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM loan_settlement_quotes WHERE loan_id = $1`, [testLoanId]);
    await client.query(`DELETE FROM repayment_allocation_events WHERE loan_id = $1`, [testLoanId]);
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
       ) VALUES ($1, $2, $3, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_88005', '{}')`,
      ['AGR-TEST-88005', testLoanId, testLoanId]
    );

    // Seed 2 installments: total principal = 5,000,000, total interest = 330,928
    await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES 
         (${testLoanId}, 1, CURRENT_DATE + INTERVAL '30 days', 2450000, 200000, 2650000, 'PENDING'),
         (${testLoanId}, 2, CURRENT_DATE + INTERVAL '60 days', 2550000, 130928, 2680928, 'PENDING');`
    );

    // Activate servicing account
    await LoanServicingService.activateLoanServicing(BigInt(testLoanId), 'SYSTEM_TEST', client);

    // Test 1: Invariant: Attempting to close loan with non-zero principal balance fails closed
    let prematureCloseBlocked = false;
    try {
      await LoanSettlementService.closeLoan(testLoanId, 'NORMAL_MATURITY', 'TEST_ADMIN', { client });
    } catch (err: any) {
      if (err.message.includes('outstanding principal')) {
        prematureCloseBlocked = true;
      }
    }
    assert(prematureCloseBlocked, 'Zero Balance Invariant: Loan closure blocked when principal balance > 0');

    // Test 2: Generate Settlement Payoff Quote with waiver
    // Principal: 5,000,000, Interest: 330,928, Waiver requested: 50,000 paise
    const quote = await LoanSettlementService.generateSettlementQuote(
      testLoanId,
      50000n, // ₹500 waiver
      7,      // 7 days validity
      { client }
    );
    assert(quote.principal_balance_paise === 5000000n, 'Quote principal balance is 5,000,000 paise');
    assert(quote.interest_accrued_paise === 330928n, 'Quote accrued interest is 330,928 paise');
    assert(quote.prepayment_waiver_paise === 50000n, 'Prepayment waiver applied as 50,000 paise');
    assert(
      quote.total_settlement_paise === 5000000n + 330928n - 50000n,
      'Settlement total invariant: principal + interest - waiver (5,280,928 paise)'
    );

    // Test 3: Dual-Control Maker-Checker Approval for Waiver
    const prop = await LoanSettlementService.getWaiverProposalByQuote(quote.quote_uuid, { client });
    assert(prop !== null, 'Settlement waiver proposal automatically created for waiver');
    assert(prop!.status === 'PENDING_CHECKER_APPROVAL', 'Proposal initially in PENDING_CHECKER_APPROVAL');

    // Independent Checker approves
    await LoanSettlementService.decideSettlementWaiver(
      {
        proposalUuid: prop!.proposal_uuid,
        decision: 'APPROVE',
        checkerUserId: 'CHECKER_OFFICER_99',
        decisionNotes: 'Approved discretionary ₹500 concession',
      },
      { client }
    );

    // Test 4: Execute Settlement Payoff against Quote
    const settleResult = await LoanSettlementService.executeFinalSettlement(
      testLoanId,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-SETTLE-88005',
      { client }
    );
    assert(settleResult.status === 'SETTLED', 'Loan transitioned to SETTLED status');

    // Verify all repayment schedules marked PAID
    const unpaidSchedRes = await client.query(
      `SELECT COUNT(*) as unpaid FROM repayment_schedules WHERE loan_id = $1 AND status != 'PAID'`,
      [testLoanId]
    );
    assert(Number(unpaidSchedRes.rows[0].unpaid) === 0, 'All repayment schedule installments marked PAID');

    // Verify servicing account balances zeroed out
    const srvCheck = await LoanServicingService.getServicingAccount(BigInt(testLoanId), client);
    assert(srvCheck?.currentPrincipalOutstandingPaise === 0n, 'Outstanding principal zeroed out');
    assert(srvCheck?.status === 'SETTLED', 'Servicing account status is SETTLED');

    // Test 4: Issue Formal Loan Closure Certification & NOC Document
    const closureRecord = await LoanSettlementService.closeLoan(
      testLoanId,
      'EARLY_SETTLEMENT',
      'CHIEF_OPS_OFFICER',
      { client }
    );
    assert(closureRecord.closure_type === 'EARLY_SETTLEMENT', 'Closure record issued under EARLY_SETTLEMENT');
    assert(closureRecord.certificate_hash.length === 64, 'Generated 64-character SHA-256 cryptographic certificate hash');
    assert(closureRecord.noc_document_json?.loan_id === testLoanId, 'NOC document metadata linked to loan ID');
    assert(closureRecord.noc_document_json?.issuer.includes('Bankscart'), 'NOC issued under the Bankscart platform name');

    // Verify servicing account and loans status are CLOSED
    const srvClosed = await LoanServicingService.getServicingAccount(BigInt(testLoanId), client);
    assert(srvClosed?.status === 'CLOSED', 'Servicing account terminal state is CLOSED');

    const loanClosed = await client.query(`SELECT status FROM loans WHERE id = $1`, [testLoanId]);
    assert(loanClosed.rows[0].status === 'CLOSED', 'Core loans table status updated to CLOSED');

  } catch (err: any) {
    failed++;
    errors.push(`Settlement test error: ${err.message}`);
    console.error(`  ✗ Settlement test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runServicingSettlementTests().then((res) => {
    console.log(`\nSettlement Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
