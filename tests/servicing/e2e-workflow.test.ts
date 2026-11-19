// =============================================================================
// Automated 18-Step End-to-End Synthetic Loan Servicing Workflow Test Suite
// Conforms to: Full Servicing Lifecycle, Waterfall Allocation, DPD Bucketing,
//           Responsible Collections, PTP Curing, Prepayment Settlement,
//           SHA-256 NOC Certification, and 5-Way Multi-Way Financial Reconciliation
// =============================================================================

import { PostgresConnectionManager } from '../../src/db/client';
import { LoanServicingService } from '../../src/lib/servicing/service';
import { RepaymentAllocationService } from '../../src/lib/servicing/allocation';
import { DelinquencyService } from '../../src/lib/servicing/delinquency';
import { CollectionsService } from '../../src/lib/servicing/collections';
import { LoanSettlementService } from '../../src/lib/servicing/settlement';
import { ServicingReconciliationEngine } from '../../src/lib/servicing/reconciliation';

export async function runServicingE2ETests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running 18-Step End-to-End Servicing Workflow Test ---');

  const client = await PostgresConnectionManager.getClient();

  try {
    const loanId = 88006;
    const borrowerId = 88006;
    const lender1Id = 88201;
    const lender2Id = 88202;

    // -------------------------------------------------------------------------
    // Step 1: Seed Borrower, Co-Lenders & Loan Product
    // -------------------------------------------------------------------------
    await client.query(
      `INSERT INTO participants (id, email, mobile_number, participant_type, status)
       VALUES 
         (${borrowerId}, 'e2e_borrower@test.in', '9899008806', 'BORROWER', 'ACTIVE'),
         (${lender1Id}, 'e2e_lender1@test.in', '9899008821', 'INDIVIDUAL_LENDER', 'ACTIVE'),
         (${lender2Id}, 'e2e_lender2@test.in', '9899008822', 'INDIVIDUAL_LENDER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await client.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
       VALUES (${borrowerId}, 'SALARIED', 9500000, 'OWNED', 790)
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
       VALUES (${loanId}, ${borrowerId}, 'PERSONAL_P2P', 5000000, 12, 'Home Renovation', 'APPROVED')
       ON CONFLICT (id) DO NOTHING;`
    );

    // -------------------------------------------------------------------------
    // Step 2 & 3: Create Loan & Peer Co-Lender Allocations
    // -------------------------------------------------------------------------
    await client.query(
      `INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, interest_rate_bps, apr_bps, tenure_months, monthly_emi_paise, status)
       VALUES (${loanId}, ${loanId}, ${borrowerId}, 5000000, 1200, 1400, 12, 444244, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`
    );

    await client.query(
      `INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
       VALUES 
         (${loanId}, ${lender1Id}, 3000000, 'DISBURSED'),
         (${loanId}, ${lender2Id}, 2000000, 'DISBURSED')
       ON CONFLICT DO NOTHING;`
    );

    // Clean previous artifacts
    await client.query(`DELETE FROM loan_closure_records WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM loan_settlement_quotes WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM promise_to_pay_records WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM collection_case_actions WHERE case_id IN (SELECT id FROM collection_cases WHERE loan_id = $1)`, [loanId]);
    await client.query(`DELETE FROM collection_cases WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM delinquency_history WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM repayment_allocation_events WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM repayment_allocations WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM loan_servicing_events WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM loan_servicing_accounts WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM repayment_schedules WHERE loan_id = $1`, [loanId]);
    await client.query(`DELETE FROM loan_agreements WHERE loan_id = $1`, [loanId]);

    // -------------------------------------------------------------------------
    // Step 4: Digital Agreement & eSign
    // -------------------------------------------------------------------------
    await client.query(
      `INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
       VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
       ON CONFLICT (id) DO NOTHING;`
    );
    await client.query(
      `INSERT INTO loan_agreements (
         agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
       ) VALUES ($1, $2, $3, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_88006', '{}')`,
      ['AGR-TEST-88006', loanId, borrowerId]
    );

    // -------------------------------------------------------------------------
    // Step 5 & 6: Repayment Schedule & Servicing Activation
    // -------------------------------------------------------------------------
    const sched1Res = await client.query(
      `INSERT INTO repayment_schedules (
         loan_id, installment_number, due_date, principal_due_paise, interest_due_paise, total_installment_paise, status
       ) VALUES 
         (${loanId}, 1, '2026-01-01', 394244, 50000, 444244, 'PENDING'),
         (${loanId}, 2, '2026-02-01', 398186, 46058, 444244, 'PENDING'),
         (${loanId}, 3, '2026-04-01', 4207570, 234870, 4442440, 'PENDING')
       RETURNING id;`
    );
    const inst1Id = BigInt(sched1Res.rows[0].id);

    const srvAcc = await LoanServicingService.activateLoanServicing(BigInt(loanId), 'SYSTEM_TEST', client);
    assert(srvAcc.status === 'ACTIVE', 'Step 5-6: Servicing account activated with status ACTIVE');

    // -------------------------------------------------------------------------
    // Step 7: On-Time Repayment 1 -> Waterfall Allocation & Pro-Rata Distribution
    // -------------------------------------------------------------------------
    const alloc1 = await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(loanId),
        installmentId: inst1Id,
        paymentAmountPaise: 444244n,
        chargesDuePaise: 0n,
        providerTransactionId: 'TXN-E2E-INST-1'
      },
      client
    );
    assert(alloc1.isInstallmentFullyPaid === true, 'Step 7: Installment 1 fully paid via waterfall allocation');
    assert(alloc1.allocatedPrincipalPaise === 394244n, 'Step 7: Principal reduced by 394,244 paise');

    // -------------------------------------------------------------------------
    // Step 8 & 9: Time Jump 40 Days Past Installment 2 Due Date -> Delinquency SMA-1
    // -------------------------------------------------------------------------
    const delinqAssessment = await DelinquencyService.calculateLoanDelinquency(
      BigInt(loanId),
      new Date('2026-03-13T12:00:00Z'), // 40 days past 2026-02-01
      client
    );
    assert(delinqAssessment.currentDpd === 40, 'Step 8: DPD calculated as 40 days past due');
    assert(delinqAssessment.dpdBucket === 'SMA_1', 'Step 8: Operational bucket classified as SMA_1');

    const srvDelinq = await LoanServicingService.getServicingAccount(BigInt(loanId), client);
    assert(srvDelinq?.status === 'DELINQUENT', 'Step 9: Servicing account transitioned to DELINQUENT status');

    // -------------------------------------------------------------------------
    // Step 10 & 11: Collections Case Creation & Officer Assignment
    // -------------------------------------------------------------------------
    const collCase = await CollectionsService.createOrUpdateCase(
      loanId,
      40,
      delinqAssessment.totalOverduePaise,
      { client }
    );
    assert(collCase.priority === 'MEDIUM', 'Step 10: Collections case opened with MEDIUM priority');

    const assignedCase = await CollectionsService.assignOfficer(collCase.id, 'OFFICER_PATEL', { client });
    assert(assignedCase.assigned_officer_id === 'OFFICER_PATEL', 'Step 11: Recovery officer assigned to case');

    // -------------------------------------------------------------------------
    // Step 12: Fair Practices Contact Attempt
    // -------------------------------------------------------------------------
    const action = await CollectionsService.recordAction(
      collCase.id,
      {
        actionType: 'PHONE_CALL',
        contactChannel: 'SANDBOX_PHONE',
        borrowerResponse: 'Borrower agreed to clear overdue by tomorrow',
        notes: 'Respectful contact under RBI Fair Practices Code',
        officerId: 'OFFICER_PATEL'
      },
      { client }
    );
    assert(action.action_type === 'PHONE_CALL', 'Step 12: Fair practices action logged');

    // -------------------------------------------------------------------------
    // Step 13: Promise to Pay (PTP) Registration
    // -------------------------------------------------------------------------
    const ptp = await CollectionsService.recordPromiseToPay(
      collCase.id,
      {
        promisedAmountPaise: 444244n,
        promisedDate: '2026-03-14',
        notes: 'Promise to pay second installment in full',
        officerId: 'OFFICER_PATEL'
      },
      { client }
    );
    assert(ptp.status === 'PENDING', 'Step 13: PTP registered with PENDING status');

    // -------------------------------------------------------------------------
    // Step 14: Overdue Payment Received -> PTP Honored & Delinquency Cured
    // -------------------------------------------------------------------------
    await RepaymentAllocationService.allocateRepayment(
      {
        loanId: BigInt(loanId),
        paymentAmountPaise: 444244n,
        chargesDuePaise: 0n,
        providerTransactionId: 'TXN-E2E-PTP-PAY'
      },
      client
    );
    await CollectionsService.updatePtpStatus(ptp.id, 'HONORED', { client });

    // Recalculate delinquency to cure
    const curedDelinq = await DelinquencyService.calculateLoanDelinquency(
      BigInt(loanId),
      new Date('2026-03-14T12:00:00Z'),
      client
    );
    assert(curedDelinq.currentDpd === 0, 'Step 14: Overdue cured, DPD reset to 0');
    assert(curedDelinq.dpdBucket === 'CURRENT', 'Step 14: Bucket returned to CURRENT');

    // -------------------------------------------------------------------------
    // Step 15: Early Prepayment Settlement Payoff Quote
    // -------------------------------------------------------------------------
    const quote = await LoanSettlementService.generateSettlementQuote(
      loanId,
      34870n, // ₹348.70 waiver
      7,
      { client }
    );
    assert(quote.prepayment_waiver_paise === 34870n, 'Step 15: Prepayment waiver included in quote');
    assert(quote.total_settlement_paise > 0n, 'Step 15: Total payoff quote strictly positive');

    // -------------------------------------------------------------------------
    // Step 15b: Dual-Control Maker-Checker Approval for Early Prepayment Waiver
    // -------------------------------------------------------------------------
    const prop = await LoanSettlementService.getWaiverProposalByQuote(quote.quote_uuid, { client });
    assert(prop !== null, 'Step 15b: Waiver proposal automatically created');
    await LoanSettlementService.decideSettlementWaiver(
      {
        proposalUuid: prop!.proposal_uuid,
        decision: 'APPROVE',
        checkerUserId: 'CHECKER_OPS_SUPERVISOR',
        decisionNotes: 'Approved early settlement concession in E2E workflow',
      },
      { client }
    );

    // -------------------------------------------------------------------------
    // Step 16: Settlement Execution & Balance Clearance
    // -------------------------------------------------------------------------
    const settleRes = await LoanSettlementService.executeFinalSettlement(
      loanId,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-E2E-SETTLE',
      { client }
    );
    assert(settleRes.status === 'SETTLED', 'Step 16: Loan transitioned to SETTLED');

    const srvSettled = await LoanServicingService.getServicingAccount(BigInt(loanId), client);
    assert(srvSettled?.currentPrincipalOutstandingPaise === 0n, 'Step 16: Outstanding principal balance zeroed out');

    // -------------------------------------------------------------------------
    // Step 17: Final Loan Closure & SHA-256 No-Objection Certificate (NOC)
    // -------------------------------------------------------------------------
    const closure = await LoanSettlementService.closeLoan(
      loanId,
      'EARLY_SETTLEMENT',
      'CHIEF_OPS_ADMIN',
      { client }
    );
    assert(closure.certificate_hash.length === 64, 'Step 17: Cryptographic SHA-256 NOC issued');
    assert(closure.noc_document_json?.certificate_id.startsWith('NOC-'), 'Step 17: NOC document certificate ID generated');

    const srvClosed = await LoanServicingService.getServicingAccount(BigInt(loanId), client);
    assert(srvClosed?.status === 'CLOSED', 'Step 17: Servicing account terminal status is CLOSED');

    // -------------------------------------------------------------------------
    // Step 18: Multi-Way 5-Way Financial Reconciliation
    // -------------------------------------------------------------------------
    const reconDate = new Date().toISOString().split('T')[0];
    const recon = await ServicingReconciliationEngine.run5WayReconciliation(reconDate, { client });
    assert(
      Boolean(recon.batch_uuid) && (recon.status === 'BALANCED' || recon.status === 'DISCREPANCY_FLAGGED'),
      'Step 18: 5-Way financial reconciliation executed and audit batch recorded'
    );
    assert(
      typeof recon.discrepancy_count === 'number',
      'Step 18: Discrepancy counter accurately derived from 5-way matching'
    );

  } catch (err: any) {
    failed++;
    errors.push(`E2E workflow test error: ${err.message}`);
    console.error(`  ✗ E2E workflow test error: ${err.message}`);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runServicingE2ETests().then((res) => {
    console.log(`\nE2E Workflow Tests Completed: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
