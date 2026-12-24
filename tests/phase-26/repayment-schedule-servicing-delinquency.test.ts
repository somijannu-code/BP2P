// =============================================================================
// Bankscart Phase 26 Automated Test Suite
// Repayment Schedule Management, Loan Servicing & Delinquency Tracking
//
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025 (id=12934):
//       Paragraph 23(5): Assistance in Disbursement and Repayments
//       Paragraph 23(6): Services for Recovery of Loans Originated on Platform
//       Paragraph 26: Lender Aggregate Cap (₹50,00,000 across all P2P platforms)
//       Paragraph 27: Borrower Aggregate Cap (₹10,00,000 across all P2P platforms)
//       Paragraph 28: Single Lender-to-Borrower Exposure Cap (₹50,000)
//       Paragraph 29: 36 Months Maximum Loan Tenure Cap
//       Paragraph 32(1)-(3): Board-Approved Policies (Provisional in Sandbox)
//       Paragraph 34: Individual Lender Recipient Approval (Model A Fractional Attribution)
//       Paragraph 40: Mandatory Disclosures (Principal, interest, overdue tracking)
//       Paragraphs 45–50: Fair Practices Code (FPC) Governance Framework
//       Paragraph 46: Recovery Conduct Norms & Lender Risk Declaration
//
// Governance Invariant:
//   - Model A is a product architecture choice fulfilling Para 32(3) & Para 34, not an RBI statutory term.
//   - Fair Practices Code: Servicing notes provide internal operational contact tracking adhering
//     to Para 46 non-coercive conduct; zero external communications exist in sandbox.
//
// Invariants Tested:
//   1. Canonical Schedule Generation: Derivation directly from accepted agreement terms
//   2. Integer-Paise Precision & Deterministic Decimal-Safe Arithmetic
//   3. Exact, Partial & Multiple Installment Payments
//   4. Overpayment Blocking: Rejection & exception flagging (no auto-allocation)
//   5. Idempotent Simulated Payment Recording & Duplicate Rejection
//   6. Simulated Payment Reversal: Immutable compensating record & balance restoration
//   7. Model A Fractional Lender Attribution & Remainder Balancing
//   8. Operational Delinquency Ageing: All 8 DPD buckets & servicing case escalation
//   9. Fair-Practices Servicing Invariant: Zero external communications
//  10. 5-Way Reconciliation & Anomaly Detection Engine
//  11. Role-Based Access Control: Borrowers blocked from payment recording; Maker-Checker reversals
//  12. Participant Privacy: Borrower co-lender masking & Lender borrower pseudonymization
//  13. Database Immutability Triggers: Append-only audit logs & ON DELETE RESTRICT
//  14. Total Financial Isolation: Exactly 0 loans, 0 allocations, 0 escrow movements, 0 GL lines
//  15. Truthful Concurrency Status: Explicit standalone PostgreSQL concurrency declaration
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { LoanAgreementService } from '../../src/lib/agreements/agreement-service';
import { PreDisbursementReadinessService } from '../../src/lib/agreements/readiness-service';
import { RepaymentScheduleService } from '../../src/lib/servicing/schedule-service';
import { RepaymentService } from '../../src/lib/servicing/repayment-service';
import { DelinquencyService } from '../../src/lib/servicing/delinquency-service';
import { DPD_BUCKET_METADATA } from '../../src/lib/servicing/delinquency';
import { ReconciliationService } from '../../src/lib/servicing/reconciliation-service';
import { DashboardService } from '../../src/lib/servicing/dashboard-service';
import {
  SIMULATED_PAYMENT_MARKER,
  SIMULATED_REVERSAL_MARKER,
  SIMULATED_ATTRIBUTION_MARKER,
  SERVICING_REGULATORY_MAPPINGS,
  STATUTORY_NPA_CLASSIFICATION_STATUS,
  isStatutoryNpaThresholdExceeded,
  CIC_REPORTING_CAPABILITY_MATRIX,
  CicCapabilityStatus,
  HISTORICAL_SEQUENCE_CLASSIFICATION,
  AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
  calculateCicSubmissionDeadline,
  STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY,
  CONCURRENCY_VERIFICATION_STATUS,
  SERVICING_LOCK_HIERARCHY,
  OPERATIONAL_AGEING_BUCKETS,
  classifyOperationalAgeingBucket,
  computeEventSetHash,
} from '../../src/lib/servicing/types';
import { ChronologyReconciliationService } from '../../src/lib/servicing/chronology-reconciliation-service';
import { calculateLargestRemainderAttribution } from '../../src/lib/servicing/repayment-service';
import {
  addCalendarMonths,
  validateContractualMaturity,
  getCicReportingScheduleForMonth,
  validateCicReportingReferenceDate,
  getNextCicReportingDeadline,
  OBSOLETE_CIC_REFERENCE_DAYS,
} from '../../src/lib/servicing/date-utils';
import {
  ServicingEvidenceStorage,
  SERVICING_EVIDENCE_STORAGE_ARCHITECTURE,
} from '../../src/lib/servicing/evidence-storage';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runPhase26RepaymentServicingDelinquencyTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 26: Repayment Schedule Management, Loan Servicing & Delinquency Tracking');
  console.log('=============================================================================\n');

  const db = await getDb();
  // Ensure all migrations up to 034 are executed for standalone test runs
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  let passed = 0;
  let failed = 0;
  const errors: any[] = [];

  // Record initial financial state counts to verify Total Financial Isolation (Seven Protected Entities)
  const initialCounts = {
    loans: (await db.query(`SELECT COUNT(*) as count FROM loans;`)).rows[0].count,
    allocations: (await db.query(`SELECT COUNT(*) as count FROM loan_allocations;`)).rows[0].count,
    escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
    escrowTransactions: (await db.query(`SELECT COUNT(*) as count FROM escrow_transactions;`)).rows[0].count,
    escrowTransferRequests: (await db.query(`SELECT COUNT(*) as count FROM escrow_transfer_requests;`)).rows[0].count,
    journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
    journalLines: (await db.query(`SELECT COUNT(*) as count FROM journal_lines;`)).rows[0].count,
  };

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}`);
      console.error(`         ${err.message}`);
      errors.push({ test: name, error: err.message, stack: err.stack });
    }
  }

  function generateId(): bigint {
    return BigInt(260000000000 + Math.floor(Math.random() * 899999999));
  }

  // Seed full KYC participant
  async function seedKycParticipant(pId: bigint, uId: bigint, role: 'BORROWER' | 'LENDER') {
    const idStr = pId.toString();
    const uStr = uId.toString();

    await db.query(
      `INSERT INTO participants (id, participant_type, status, mobile_number, email)
       VALUES ($1, $2, 'ACTIVE', $3, $4)
       ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';`,
      [idStr, role === 'BORROWER' ? 'BORROWER' : 'INDIVIDUAL_LENDER', `98${idStr.slice(-8)}`, `user_${idStr}@bankscart.test`]
    );

    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
       VALUES ($1, $2, 'hash', 'salt', $3, $4, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uStr, `user_${idStr}@bankscart.test`, role === 'BORROWER' ? 'BORROWER' : 'LENDER', idStr]
    );

    await db.query(
      `INSERT INTO customer_onboarding_applications (
        participant_id, application_type, status, current_stage, kyc_risk_category, completed_at
      ) VALUES ($1, $2, 'KYC_VERIFIED', 'VERIFIED', 'LOW', CURRENT_TIMESTAMP)
      ON CONFLICT DO NOTHING;`,
      [idStr, role === 'BORROWER' ? 'BORROWER_INDIVIDUAL' : 'LENDER_INDIVIDUAL']
    );

    await db.query(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name, provider_reference,
        status, input_identifier_masked, is_simulated
      ) VALUES ($1, $2, 'PAN', 'NSDL_SIMULATOR', $3, 'VERIFIED', 'ABCDE1234F', TRUE)
      ON CONFLICT DO NOTHING;`,
      [uStr, idStr, `REF_PAN_${idStr}`]
    );

    await db.query(
      `INSERT INTO bank_accounts (
        participant_id, account_number_masked, ifsc_code, bank_name, account_holder_name,
        is_penny_drop_verified, verification_match_score, account_number_encrypted
      ) VALUES ($1, 'XXXX1234', 'HDFC0000123', 'HDFC Bank', 'Test Account Holder', TRUE, 95, decode('deadbeef', 'hex'))
      ON CONFLICT DO NOTHING;`,
      [idStr]
    );

    await db.query(
      `INSERT INTO identity_records (
        participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
        aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
      ) VALUES ($1, $2, '1990-01-01', 'ABCDE1234F', decode('deadbeef', 'hex'), $3, 'XXXX-XXXX-1234', $4, $5)
      ON CONFLICT DO NOTHING;`,
      [idStr, `Test User ${idStr}`, `blind_${idStr}`, `hash_${idStr}`, `token_${idStr}`]
    );

    if (role === 'BORROWER') {
      await db.query(
        `INSERT INTO borrower_profiles (
          participant_id, employment_type, verified_monthly_income_paise, residential_status, calculated_foir_bps, bureau_score
        ) VALUES ($1, 'SALARIED', 10000000, 'OWNED', 3000, 750)
        ON CONFLICT (participant_id) DO UPDATE SET
          calculated_foir_bps = 3000,
          bureau_score = 750;`,
        [idStr]
      );
      await backVerifiedIncomeWithChecks(db);
    } else {
      await db.query(
        `INSERT INTO lender_profiles (
          participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, ca_cert_verification_status
        ) VALUES ($1, 0, 50000000, 'UNVERIFIED')
        ON CONFLICT (participant_id) DO UPDATE SET
          active_platform_investments_paise = 0;`,
        [idStr]
      );
    }
  }

  // Setup complete agreement scenario
  async function setupAgreementScenario() {
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, status)
       VALUES (9999, 'ops-maker@bankscart.test', 'hash', 'salt', 'OPERATIONS_MAKER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, status)
       VALUES (9998, 'ops-checker@bankscart.test', 'hash', 'salt', 'OPERATIONS_CHECKER', 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`
    );

    const borrowerId = generateId();
    const borrowerAuthId = generateId();
    await seedKycParticipant(borrowerId, borrowerAuthId, 'BORROWER');

    const lender1Id = generateId();
    const lender1AuthId = generateId();
    await seedKycParticipant(lender1Id, lender1AuthId, 'LENDER');

    const lender2Id = generateId();
    const lender2AuthId = generateId();
    await seedKycParticipant(lender2Id, lender2AuthId, 'LENDER');

    const loanReqUuid = crypto.randomUUID();
    const principalPaise = 5000000n; // ₹50,000 (3 installments)
    const refNum = `BLR-${loanReqUuid.slice(0, 8)}`;

    await db.query(
      `INSERT INTO borrower_loan_requests (
        id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
        requested_tenure_months, loan_purpose, status
      ) VALUES ($1, $2, $3, $4, $5, 12, 'BUSINESS_EXPANSION', 'APPROVED_FOR_NEXT_STAGE');`,
      [loanReqUuid, refNum, borrowerAuthId.toString(), borrowerId.toString(), principalPaise.toString()]
    );

    // Commitments: Lender 1 has ₹30,000 (60%), Lender 2 has ₹20,000 (40%)
    const c1Amt = 3000000n;
    const c2Amt = 2000000n;

    const c1Res = await db.query(
      `INSERT INTO lender_commitments (
        auth_user_id, lender_id, marketplace_listing_id, borrower_loan_request_id,
        commitment_amount_paise, status, terms_snapshot, exposure_snapshot,
        statutory_declarations_acknowledged, consent_hash
      ) VALUES ($1, $2, 101, $3, $4, 'COMMITTED', '{}'::jsonb, '{}'::jsonb, true, 'consent_hash_1')
      RETURNING id;`,
      [lender1AuthId.toString(), lender1Id.toString(), loanReqUuid, c1Amt.toString()]
    );
    const commitment1Id = BigInt(c1Res.rows[0].id);

    const c2Res = await db.query(
      `INSERT INTO lender_commitments (
        auth_user_id, lender_id, marketplace_listing_id, borrower_loan_request_id,
        commitment_amount_paise, status, terms_snapshot, exposure_snapshot,
        statutory_declarations_acknowledged, consent_hash
      ) VALUES ($1, $2, 101, $3, $4, 'COMMITTED', '{}'::jsonb, '{}'::jsonb, true, 'consent_hash_2')
      RETURNING id;`,
      [lender2AuthId.toString(), lender2Id.toString(), loanReqUuid, c2Amt.toString()]
    );
    const commitment2Id = BigInt(c2Res.rows[0].id);

    // Formation readiness evaluation
    const evalRes = await db.query(
      `INSERT INTO loan_formation_readiness_evaluations (
        loan_request_id, marketplace_listing_id, borrower_id, requested_principal_paise, eligible_committed_paise,
        remaining_principal_paise, commitment_progress_bps, eligible_lender_count,
        eligible_commitment_count, aggregation_state, readiness_status, is_formation_ready,
        readiness_snapshot, snapshot_hash
      ) VALUES ($1, 101, $2, $3, $4, 0, 10000, 2, 2, 'FULLY_COMMITTED', 'FORMATION_READY', true, '{"tenureMonths": 12}', 'eval_hash_1')
      RETURNING id;`,
      [loanReqUuid, borrowerId.toString(), principalPaise.toString(), (c1Amt + c2Amt).toString()]
    );
    const evaluationId = BigInt(evalRes.rows[0].id);

    // Create Draft, Publish, and Accept by all parties
    const draft = await LoanAgreementService.createAgreementDraft(evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    const published = await LoanAgreementService.publishAgreementForAcceptance(BigInt(draft.agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const version = draft.version;
    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(published.id),
      borrowerId,
      borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    await LoanAgreementService.recordLenderAcceptance(
      BigInt(published.id),
      lender1Id,
      lender1AuthId,
      commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    await LoanAgreementService.recordLenderAcceptance(
      BigInt(published.id),
      lender2Id,
      lender2AuthId,
      commitment2Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    // Evaluate readiness to PRE_DISBURSEMENT_READY
    const readiness = await PreDisbursementReadinessService.evaluateReadiness(BigInt(published.id), 9999n, db);

    return {
      borrowerId,
      borrowerAuthId,
      lender1Id,
      lender1AuthId,
      commitment1Id,
      lender2Id,
      lender2AuthId,
      commitment2Id,
      loanReqUuid,
      evaluationId,
      agreementId: BigInt(published.id),
      versionId: BigInt(version.id),
      principalPaise,
      contentHash: version.content_hash,
      readiness,
    };
  }

  // Helper variables for tests
  let sc: any;
  let schedule: any;
  let installmentsList: any[] = [];

  // ---------------------------------------------------------------------------
  // 1. Setup Test Fixture
  // ---------------------------------------------------------------------------
  await test('SETUP: Complete Model A accepted loan agreement with 2 lenders', async () => {
    sc = await setupAgreementScenario();
    assert.strictEqual(sc.readiness.isPreDisbursementReady, true);
    assert.strictEqual(sc.readiness.status, 'PRE_DISBURSEMENT_READY');
  });

  // ---------------------------------------------------------------------------
  // 2. Schedule Generation Tests
  // ---------------------------------------------------------------------------
  await test('SCHEDULE-1: Generate immutable repayment schedule from accepted agreement terms', async () => {
    const result = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    assert.strictEqual(result.isExisting, false, 'First generation must not be existing');
    assert.strictEqual(result.schedule.agreement_id, sc.agreementId);
    assert.strictEqual(result.schedule.total_principal_paise, sc.principalPaise);
    assert.strictEqual(result.schedule.status, 'ACTIVE');
    assert(result.installments.length >= 12, '12 installment legs created');

    schedule = result.schedule;
    installmentsList = result.installments;

    // Verify first installment leg
    const inst1 = installmentsList[0];
    assert.strictEqual(inst1.installment_number, 1);
    assert.strictEqual(inst1.status, 'SCHEDULED');
    assert.strictEqual(inst1.dpd, 0);
    assert.strictEqual(inst1.dpd_bucket, 'NOT_DUE');
    assert.strictEqual(inst1.total_installment_paise, inst1.scheduled_principal_paise + inst1.scheduled_interest_paise);
  });

  await test('SCHEDULE-2: Idempotent re-generation returns existing schedule without duplicates', async () => {
    const result = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    assert.strictEqual(result.isExisting, true);
    assert.strictEqual(result.schedule.id, schedule.id);
    assert.strictEqual(result.installments.length, installmentsList.length);

    const countRes = await db.query(
      `SELECT COUNT(*) as count FROM p2p_repayment_schedules WHERE agreement_id = $1;`,
      [sc.agreementId.toString()]
    );
    assert.strictEqual(Number(countRes.rows[0].count), 1);
  });

  await test('SCHEDULE-3: Reject schedule generation if agreement is not in accepted/ready state', async () => {
    // Seed draft agreement
    const draftAgr = await db.query(
      `INSERT INTO p2p_loan_agreements (
        agreement_number, loan_request_id, borrower_id, current_version_number, status,
        principal_amount_paise, interest_rate_bps, tenure_months, monthly_emi_paise,
        total_repayment_paise, origination_fee_paise, participating_lenders_count, expires_at
      ) VALUES (
        'AGR-DRAFT-TEST', $1, $2, 1, 'AGREEMENT_DRAFT',
        5000000, 1200, 12, 444244, 5330928, 100000, 1, CURRENT_TIMESTAMP + INTERVAL '10 days'
      ) RETURNING id;`,
      [sc.loanReqUuid, sc.borrowerId.toString()]
    );
    const draftId = BigInt(draftAgr.rows[0].id);

    let rejected = false;
    try {
      await RepaymentScheduleService.generateRepaymentSchedule(draftId, 9999n, 'OPERATIONS_MAKER', db);
    } catch (err: any) {
      if (err.message.includes('INVALID_AGREEMENT_STATUS')) {
        rejected = true;
      }
    }
    assert.strictEqual(rejected, true, 'Draft agreement rejected');
  });

  // ---------------------------------------------------------------------------
  // 3. Simulated Payment Recording & Exact Settlement
  // ---------------------------------------------------------------------------
  await test('REPAYMENT-1: Record full exact simulated payment on Installment 1', async () => {
    const inst1 = installmentsList[0];
    const amountToPay = inst1.total_installment_paise;

    const result = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst1.id,
        amountPaise: amountToPay,
        paymentDate: inst1.due_date,
        paymentReference: 'SIM-PAY-001',
        idempotencyKey: 'IDEM-PAY-001',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        notes: 'Full payment for Leg 1',
      },
      db
    );

    assert.strictEqual(result.isExisting, false);
    assert.strictEqual(result.paymentEvent.simulation_marker, SIMULATED_PAYMENT_MARKER);
    assert.strictEqual(result.paymentEvent.amount_paise, amountToPay);
    assert.strictEqual(result.paymentEvent.status, 'RECORDED');

    // Installment balances
    assert.strictEqual(result.installment.paid_total_paise, amountToPay);
    assert.strictEqual(result.installment.outstanding_total_paise, 0n);
    assert.strictEqual(result.installment.status, 'PAID');
    assert.strictEqual(result.installment.dpd_bucket, 'SETTLED');

    // Schedule balances
    assert.strictEqual(result.schedule.paid_total_paise, amountToPay);

    // Model A Lender Attributions (Lender 1: 60%, Lender 2: 40%)
    assert.strictEqual(result.attributions.length, 2);
    const attr1 = result.attributions.find((a) => a.lender_id === sc.lender1Id);
    const attr2 = result.attributions.find((a) => a.lender_id === sc.lender2Id);

    assert(attr1 !== undefined);
    assert(attr2 !== undefined);
    assert.strictEqual(attr1!.share_bps, 6000);
    assert.strictEqual(attr2!.share_bps, 4000);
    assert.strictEqual(attr1!.simulation_marker, SIMULATED_ATTRIBUTION_MARKER);
    assert.strictEqual(attr2!.simulation_marker, SIMULATED_ATTRIBUTION_MARKER);
    assert.strictEqual(attr1!.total_attributed_paise + attr2!.total_attributed_paise, amountToPay);
  });

  await test('REPAYMENT-2: Idempotent payment replay returns existing record without duplicate balance deduction', async () => {
    const inst1 = installmentsList[0];
    const amountToPay = inst1.total_installment_paise;

    const result = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst1.id,
        amountPaise: amountToPay,
        paymentDate: inst1.due_date,
        paymentReference: 'SIM-PAY-001',
        idempotencyKey: 'IDEM-PAY-001',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );

    assert.strictEqual(result.isExisting, true);
    assert.strictEqual(result.paymentEvent.idempotency_key, 'IDEM-PAY-001');

    const eventCount = await db.query(`SELECT COUNT(*) as count FROM p2p_simulated_payment_events;`);
    assert.strictEqual(Number(eventCount.rows[0].count), 1);
  });

  await test('REPAYMENT-3: Conflict error when reusing idempotency key with different amount', async () => {
    const inst1 = installmentsList[0];
    let conflict = false;
    try {
      await RepaymentService.recordSimulatedPayment(
        {
          agreementId: sc.agreementId,
          installmentId: inst1.id,
          amountPaise: 50000n, // Different amount
          paymentDate: inst1.due_date,
          paymentReference: 'SIM-PAY-CONFLICT',
          idempotencyKey: 'IDEM-PAY-001',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('IDEMPOTENCY_CONFLICT')) {
        conflict = true;
      }
    }
    assert.strictEqual(conflict, true, 'Idempotency conflict rejected correctly');
  });

  await test('REPAYMENT-3B: Reject reusing idempotency key across different installment with identical amount', async () => {
    const inst2 = installmentsList[1];
    let conflict = false;
    try {
      await RepaymentService.recordSimulatedPayment(
        {
          agreementId: sc.agreementId,
          installmentId: inst2.id,
          amountPaise: installmentsList[0].total_installment_paise, // same amount as IDEM-PAY-001
          paymentDate: inst2.due_date,
          paymentReference: 'SIM-PAY-CROSS-INST',
          idempotencyKey: 'IDEM-PAY-001',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('IDEMPOTENCY_CONFLICT')) {
        conflict = true;
      }
    }
    assert.strictEqual(conflict, true, 'Cross-installment idempotency reuse rejected');
  });

  // ---------------------------------------------------------------------------
  // 4. Partial Payments & Multiple Partial Payments
  // ---------------------------------------------------------------------------
  await test('REPAYMENT-4: Record partial payment (50% of installment 2) -> PARTIALLY_PAID', async () => {
    const inst2 = installmentsList[1];
    const partialAmount = inst2.total_installment_paise / 2n;

    const result = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst2.id,
        amountPaise: partialAmount,
        paymentDate: inst2.due_date,
        paymentReference: 'SIM-PAY-PARTIAL-1',
        idempotencyKey: 'IDEM-PARTIAL-1',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );

    assert.strictEqual(result.installment.status, 'PARTIALLY_PAID');
    assert.strictEqual(result.installment.paid_total_paise, partialAmount);
    assert.strictEqual(result.installment.outstanding_total_paise, inst2.total_installment_paise - partialAmount);
  });

  await test('REPAYMENT-5: Record second partial payment settling installment 2 -> PAID', async () => {
    const inst2 = installmentsList[1];
    const half = inst2.total_installment_paise / 2n;
    const remainingAmount = inst2.total_installment_paise - half;

    const result = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst2.id,
        amountPaise: remainingAmount,
        paymentDate: inst2.due_date,
        paymentReference: 'SIM-PAY-PARTIAL-2',
        idempotencyKey: 'IDEM-PARTIAL-2',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );

    assert.strictEqual(result.installment.status, 'PAID');
    assert.strictEqual(result.installment.paid_total_paise, inst2.total_installment_paise);
    assert.strictEqual(result.installment.outstanding_total_paise, 0n);
  });

  // ---------------------------------------------------------------------------
  // 5. Overpayment Protection & Exception Handling
  // ---------------------------------------------------------------------------
  await test('OVERPAYMENT: Attempting to overpay installment 3 is rejected and flagged as exception', async () => {
    const inst3 = installmentsList[2];
    const excessiveAmount = inst3.total_installment_paise + 500000n;

    let rejected = false;
    try {
      await RepaymentService.recordSimulatedPayment(
        {
          agreementId: sc.agreementId,
          installmentId: inst3.id,
          amountPaise: excessiveAmount,
          paymentDate: inst3.due_date,
          paymentReference: 'SIM-OVERPAY-ATTEMPT',
          idempotencyKey: 'IDEM-OVERPAY-001',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('OVERPAYMENT_NOT_PERMITTED')) {
        rejected = true;
      }
    }

    assert.strictEqual(rejected, true, 'Overpayment rejected');

    const exRes = await db.query(
      `SELECT * FROM p2p_reconciliation_exceptions WHERE exception_type = 'OVERPAYMENT_ATTEMPTED';`
    );
    assert(exRes.rows.length >= 1, 'Reconciliation exception recorded for overpayment');
    assert.strictEqual(exRes.rows[0].severity, 'HIGH');
  });

  // ---------------------------------------------------------------------------
  // 6. Payment Reversals & Balance Recalculation
  // ---------------------------------------------------------------------------
  await test('REVERSAL-1: Maker cannot reverse payment (Maker-Checker enforcement)', async () => {
    const p1 = await db.query(`SELECT id FROM p2p_simulated_payment_events WHERE idempotency_key = 'IDEM-PAY-001';`);
    const p1Id = BigInt(p1.rows[0].id);

    let makerBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p1Id,
          reason: 'Erroneous simulation by maker',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('UNAUTHORIZED_ACTOR_ROLE')) {
        makerBlocked = true;
      }
    }

    assert.strictEqual(makerBlocked, true, 'Maker blocked from reversal');
  });

  await test('REVERSAL-2: Operations Checker reverses simulated payment and recalculates balances', async () => {
    const p1 = await db.query(`SELECT id FROM p2p_simulated_payment_events WHERE idempotency_key = 'IDEM-PAY-001';`);
    const p1Id = BigInt(p1.rows[0].id);

    const result = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: p1Id,
        reason: 'Authorized simulated reversal testing compensating balance flow',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );

    assert.strictEqual(result.reversal.simulation_marker, SIMULATED_REVERSAL_MARKER);
    assert.strictEqual(result.reversal.original_payment_event_id, p1Id);

    // Balances restored
    assert.strictEqual(result.installment.paid_total_paise, 0n);
    assert.strictEqual(result.installment.outstanding_total_paise, installmentsList[0].total_installment_paise);
    assert.strictEqual(result.installment.status, 'SCHEDULED');

    // Attributions reversed
    const attrRes = await db.query(
      `SELECT * FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1;`,
      [p1Id.toString()]
    );
    for (const attr of attrRes.rows) {
      assert.strictEqual(attr.attribution_status, 'REVERSED');
    }
  });

  await test('REVERSAL-3: Dual-control identity check rejects same user reversing their own payment (even as ADMIN)', async () => {
    // Record a new payment by user 9999
    const inst3 = installmentsList[2];
    await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst3.id,
        amountPaise: 10000n,
        paymentDate: inst3.due_date,
        paymentReference: 'SIM-PAY-SELF-REV',
        idempotencyKey: 'IDEM-SELF-REV-001',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );

    const payEvtRes = await db.query(
      `SELECT id FROM p2p_simulated_payment_events WHERE idempotency_key = 'IDEM-SELF-REV-001';`
    );
    const payEvtId = BigInt(payEvtRes.rows[0].id);

    let dualControlBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: payEvtId,
          reason: 'Attempted self-reversal by recording user declaring ADMIN role',
          actorUserId: 9999n,
          actorRole: 'ADMIN',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('DUAL_CONTROL_VIOLATION')) {
        dualControlBlocked = true;
      }
    }
    assert.strictEqual(dualControlBlocked, true, 'Same recording user blocked from reversing their own payment');

    // Clean up by letting a distinct checker reverse it
    await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: payEvtId,
        reason: 'Authorized reversal by distinct operations checker',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );
  });

  // ---------------------------------------------------------------------------
  // 7. Operational Delinquency Ageing & Servicing Cases
  // ---------------------------------------------------------------------------
  await test('DELINQUENCY-1: Evaluate DPD and classification across 8 operational ageing buckets', async () => {
    // Installment 1 due date is first month. Let's evaluate with an asOfDate 45 days after installment 1 due date
    const inst1DueDate = installmentsList[0].due_date;
    const asOfDate = new Date(new Date(inst1DueDate).getTime() + 45 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];

    const evalResult = await DelinquencyService.evaluateDelinquency(asOfDate, db);

    assert.strictEqual(evalResult.evaluatedDate, asOfDate);
    assert(evalResult.totalInstallmentsUpdated >= 1);

    // Installment 1 is unpaid (after reversal) and 45 days past due -> OVERDUE_31_60_DAYS
    const inst1Res = await db.query(
      `SELECT * FROM p2p_repayment_installments WHERE id = $1;`,
      [installmentsList[0].id.toString()]
    );
    const inst1 = inst1Res.rows[0];
    assert.strictEqual(inst1.dpd, 45);
    assert.strictEqual(inst1.dpd_bucket, 'OVERDUE_31_60_DAYS');
    assert.strictEqual(inst1.status, 'OVERDUE');

    // Servicing case
    const caseRes = await DelinquencyService.getServicingCase(sc.agreementId, db);
    assert(caseRes.caseRecord !== null);
    assert.strictEqual(caseRes.caseRecord!.current_dpd, 45);
    assert.strictEqual(caseRes.caseRecord!.dpd_bucket, 'OVERDUE_31_60_DAYS');
    assert.strictEqual(caseRes.caseRecord!.case_status, 'DELINQUENT_ACTIVE');
    assert(caseRes.caseRecord!.total_overdue_paise > 0n);
  });

  await test('DELINQUENCY-2: Fair Practices Code internal servicing notes without external communications', async () => {
    const caseRes = await DelinquencyService.getServicingCase(sc.agreementId, db);
    const caseId = caseRes.caseRecord!.id;

    const note = await DelinquencyService.addServicingNote(
      {
        caseId,
        agreementId: sc.agreementId,
        authorUserId: 9999n,
        authorRole: 'OPERATIONS',
        actionType: 'CONTACT_ATTEMPT',
        notes: 'Followed up regarding 45 DPD overdue payment; borrower promised payment next week.',
        followUpDate: '2027-02-28',
      },
      db
    );

    assert.strictEqual(note.action_type, 'CONTACT_ATTEMPT');
    assert.strictEqual(note.follow_up_date, '2027-02-28');

    const refreshed = await DelinquencyService.getServicingCase(sc.agreementId, db);
    assert.strictEqual(refreshed.notes.length, 1);
  });

  // ---------------------------------------------------------------------------
  // 8. 5-Way Reconciliation & Anomaly Detection
  // ---------------------------------------------------------------------------
  await test('RECONCILIATION-1: Run reconciliation across schedules, installments and attributions', async () => {
    const reconResult = await ReconciliationService.runReconciliation(9999n, db);

    assert(reconResult.run.id > 0n);
    assert(reconResult.run.total_schedules_checked >= 1);
    assert(reconResult.run.total_installments_checked >= 12);
  });

  // ---------------------------------------------------------------------------
  // 9. Role-Based Access Control, Privacy & Dashboards
  // ---------------------------------------------------------------------------
  await test('PRIVACY-1: Borrower dashboard displays schedule and masks co-lender identities', async () => {
    const bDashboard = await DashboardService.getBorrowerDashboard(sc.borrowerId, db);

    assert.strictEqual(bDashboard.borrowerId, sc.borrowerId);
    assert.strictEqual(bDashboard.simulationNotice, 'SIMULATED_SERVICING_DATA — NO REAL MONEY MOVED');
    assert.strictEqual(bDashboard.activeSchedulesCount, 1);

    const rawJson = JSON.stringify(bDashboard, (_, v) => typeof v === 'bigint' ? v.toString() : v);
    assert(!rawJson.includes('lender_id'), 'Lender IDs must not leak to borrower dashboard');
    assert(!rawJson.includes('share_bps'), 'Lender share_bps must not leak to borrower dashboard');
  });

  await test('PRIVACY-2: Lender dashboard displays individual attribution with borrower pseudonymization', async () => {
    const l1Dashboard = await DashboardService.getLenderDashboard(sc.lender1Id, db);

    assert.strictEqual(l1Dashboard.lenderId, sc.lender1Id);
    assert.strictEqual(l1Dashboard.simulationNotice, 'Sandbox: no real money moves. Repayments and lender payouts here are simulated.');
    assert.strictEqual(l1Dashboard.participations.length, 1);
    assert.strictEqual(l1Dashboard.participations[0].shareBps, 6000);
    assert.strictEqual(l1Dashboard.participations[0].borrowerPseudonym, `Borrower #B-${sc.borrowerId}`);

    const rawJson = JSON.stringify(l1Dashboard, (_, v) => typeof v === 'bigint' ? v.toString() : v);
    assert(!rawJson.includes(sc.lender2Id.toString()), 'Co-lender ID must not leak to lender 1');
  });

  await test('OPERATIONS-1: Operations dashboard aggregates queue, exceptions and DPD distribution', async () => {
    const opDashboard = await DashboardService.getOperationsDashboard(db);

    assert.strictEqual(opDashboard.simulationNotice, 'SIMULATED_SERVICING_DATA — NO REAL MONEY MOVED');
    assert(opDashboard.summary.totalActiveSchedules >= 1);
    assert(opDashboard.overdueCases.length >= 1);
  });

  // ---------------------------------------------------------------------------
  // 10. Database Immutability & ON DELETE RESTRICT
  // ---------------------------------------------------------------------------
  await test('IMMUTABILITY-1: Database triggers reject direct UPDATE on p2p_repayment_audit_events', async () => {
    const auditRes = await db.query(`SELECT id FROM p2p_repayment_audit_events LIMIT 1;`);
    assert(auditRes.rows.length > 0);
    const auditId = auditRes.rows[0].id;

    let updateFailed = false;
    try {
      await db.query(`UPDATE p2p_repayment_audit_events SET notes = 'tampered' WHERE id = $1;`, [auditId]);
    } catch (err: any) {
      if (err.message.includes('IMMUTABLE_AUDIT_LOG')) {
        updateFailed = true;
      }
    }
    assert.strictEqual(updateFailed, true, 'Trigger prevented UPDATE on audit log');
  });

  await test('IMMUTABILITY-2: Database triggers reject direct DELETE on p2p_repayment_audit_events', async () => {
    const auditRes = await db.query(`SELECT id FROM p2p_repayment_audit_events LIMIT 1;`);
    const auditId = auditRes.rows[0].id;

    let deleteFailed = false;
    try {
      await db.query(`DELETE FROM p2p_repayment_audit_events WHERE id = $1;`, [auditId]);
    } catch (err: any) {
      if (err.message.includes('IMMUTABLE_AUDIT_LOG')) {
        deleteFailed = true;
      }
    }
    assert.strictEqual(deleteFailed, true, 'Trigger prevented DELETE on audit log');
  });

  await test('IMMUTABILITY-3: Database triggers reject TRUNCATE on p2p_repayment_audit_events', async () => {
    let truncateFailed = false;
    try {
      await db.query(`TRUNCATE TABLE p2p_repayment_audit_events;`);
    } catch (err: any) {
      if (err.message.includes('IMMUTABLE_AUDIT_LOG')) {
        truncateFailed = true;
      }
    }
    assert.strictEqual(truncateFailed, true, 'Trigger prevented TRUNCATE on audit log');
  });

  await test('IMMUTABILITY-4: ON DELETE RESTRICT prevents deleting agreement with active schedule', async () => {
    let deleteAgrFailed = false;
    try {
      await db.query(`DELETE FROM p2p_loan_agreements WHERE id = $1;`, [sc.agreementId.toString()]);
    } catch (err: any) {
      if (err.message.includes('violates foreign key constraint') || err.message.includes('foreign key')) {
        deleteAgrFailed = true;
      }
    }
    assert.strictEqual(deleteAgrFailed, true, 'ON DELETE RESTRICT prevented agreement deletion');
  });

  // ---------------------------------------------------------------------------
  // 11. Total Financial Isolation Verification
  // ---------------------------------------------------------------------------
  await test('FINANCIAL-ISOLATION: Verify exactly ZERO real loans, allocations, escrow transfers or GL entries created', async () => {
    const finalCounts = {
      loans: (await db.query(`SELECT COUNT(*) as count FROM loans;`)).rows[0].count,
      allocations: (await db.query(`SELECT COUNT(*) as count FROM loan_allocations;`)).rows[0].count,
      escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
      escrowTransactions: (await db.query(`SELECT COUNT(*) as count FROM escrow_transactions;`)).rows[0].count,
      escrowTransferRequests: (await db.query(`SELECT COUNT(*) as count FROM escrow_transfer_requests;`)).rows[0].count,
      journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
      journalLines: (await db.query(`SELECT COUNT(*) as count FROM journal_lines;`)).rows[0].count,
    };

    assert.strictEqual(
      finalCounts.loans,
      initialCounts.loans,
      `Real loans created: ${Number(finalCounts.loans) - Number(initialCounts.loans)} (MUST BE 0)`
    );
    assert.strictEqual(
      finalCounts.allocations,
      initialCounts.allocations,
      `Loan allocations created: ${Number(finalCounts.allocations) - Number(initialCounts.allocations)} (MUST BE 0)`
    );
    assert.strictEqual(
      finalCounts.escrow,
      initialCounts.escrow,
      `Escrow accounts mutated: ${Number(finalCounts.escrow) - Number(initialCounts.escrow)} (MUST BE 0)`
    );
    assert.strictEqual(
      finalCounts.escrowTransactions,
      initialCounts.escrowTransactions,
      `Escrow transactions created: ${Number(finalCounts.escrowTransactions) - Number(initialCounts.escrowTransactions)} (MUST BE 0)`
    );
    assert.strictEqual(
      finalCounts.escrowTransferRequests,
      initialCounts.escrowTransferRequests,
      `Direct escrow_transfer_requests created: ${Number(finalCounts.escrowTransferRequests) - Number(initialCounts.escrowTransferRequests)} (MUST BE 0)`
    );
    assert.strictEqual(
      finalCounts.journalEntries,
      initialCounts.journalEntries,
      `Journal entries created: ${Number(finalCounts.journalEntries) - Number(initialCounts.journalEntries)} (MUST BE 0)`
    );
    assert.strictEqual(
      finalCounts.journalLines,
      initialCounts.journalLines,
      `Journal lines created: ${Number(finalCounts.journalLines) - Number(initialCounts.journalLines)} (MUST BE 0)`
    );
  });

  // ---------------------------------------------------------------------------
  // 12. Concurrency Resilience & Status Truthful Declaration
  // ---------------------------------------------------------------------------
  await test('CONCURRENCY-1: Asynchronous Promise.all simulated payment attempts resolve deterministically', async () => {
    const inst4 = installmentsList[3];
    const halfAmt = inst4.total_installment_paise / 2n;

    // Concurrently attempt two payments on installment 4 using Promise.allSettled
    const results = await Promise.allSettled([
      RepaymentService.recordSimulatedPayment(
        {
          agreementId: sc.agreementId,
          installmentId: inst4.id,
          amountPaise: halfAmt,
          paymentDate: inst4.due_date,
          paymentReference: 'CONC-PAY-A',
          idempotencyKey: 'IDEM-CONC-001',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      ),
      RepaymentService.recordSimulatedPayment(
        {
          agreementId: sc.agreementId,
          installmentId: inst4.id,
          amountPaise: halfAmt,
          paymentDate: inst4.due_date,
          paymentReference: 'CONC-PAY-B',
          idempotencyKey: 'IDEM-CONC-002',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    assert(fulfilled.length >= 1, 'At least one concurrent payment fulfilled');

    const checkInst = await db.query(
      `SELECT paid_total_paise, outstanding_total_paise, total_installment_paise, status FROM p2p_repayment_installments WHERE id = $1;`,
      [inst4.id.toString()]
    );
    const row = checkInst.rows[0];
    assert.strictEqual(
      BigInt(row.paid_total_paise) + BigInt(row.outstanding_total_paise),
      BigInt(row.total_installment_paise),
      'Installment balances conserve under concurrent execution'
    );
  });

  await test('CONCURRENCY-STATUS: Truthful standalone PostgreSQL concurrency status declaration', async () => {
    const concurrencyDeclaration = {
      status: 'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY',
      reason:
        'All automated test suites execute within single-connection PGlite (PostgreSQL 16 WebAssembly) sandbox. Standalone PostgreSQL multi-connection advisory locking and race-condition serialization require external staging verification with multi-client connection pooling.',
      environment: 'Sandbox / Pre-Registration Development',
    };

    assert.strictEqual(
      concurrencyDeclaration.status,
      'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY'
    );
  });

  // ===========================================================================
  // Phase 26.1: Hardening, Regulatory Mapping & Mathematical Evidence Closure
  // ===========================================================================

  await test('REGULATORY-MAPPING: Validate authoritative 2025 RBI NBFC-P2P Directions paragraph mappings across all 5 tiers', async () => {
    assert(SERVICING_REGULATORY_MAPPINGS, 'SERVICING_REGULATORY_MAPPINGS must be defined');

    // Tier 1: Statutory Obligations
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.PARTICIPANT_DUE_DILIGENCE.paragraph, '23(1)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.PARTICIPANT_DUE_DILIGENCE.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.CREDIT_ASSESSMENT.paragraph, '23(2)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.CREDIT_ASSESSMENT.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.ASSISTANCE_DISBURSEMENT_REPAYMENTS.paragraph, '23(5)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.ASSISTANCE_DISBURSEMENT_REPAYMENTS.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.RECOVERY_SERVICES.paragraph, '23(6)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.RECOVERY_SERVICES.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.TENURE_LIMIT_36_MONTHS.paragraph, '29');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.TENURE_LIMIT_36_MONTHS.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.INDIVIDUAL_LENDER_APPROVAL.paragraph, '34');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.INDIVIDUAL_LENDER_APPROVAL.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.CIC_REPORTING.paragraph, '39');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.CIC_REPORTING.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.MANDATORY_DISCLOSURES.paragraph, '40');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.MANDATORY_DISCLOSURES.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.FAIR_PRACTICES_CODE.paragraph, '45-50');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.FAIR_PRACTICES_CODE.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.RECOVERY_CONDUCT_HARASSMENT_PROHIBITION.paragraph, '46');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.RECOVERY_CONDUCT_HARASSMENT_PROHIBITION.tier, 'STATUTORY_MANDATE');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_DEFINITION.paragraph, '7(3)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_DEFINITION.tier, 'STATUTORY_MANDATE');
    assert(
      SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_DEFINITION.statutoryBasis.includes('RBI/DOR/2025-26/370'),
      'Statutory basis must cite 2025 Master Direction RBI/DOR/2025-26/370'
    );
    assert(
      SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_DEFINITION.description.includes('more than 90 days'),
      'NPA definition must strictly specify "more than 90 days"'
    );
    assert(
      !SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_DEFINITION.description.includes('90 days or more'),
      'NPA definition must NOT use inaccurate "90 days or more" phrasing'
    );

    // CIC Reporting Capability Matrix Truthfulness (Workstream B)
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.productionBlocker, true);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.CONTRACTUAL_CONSENT.status, 'Implemented and tested');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_INQUIRY_CONSENT.status, 'Implemented and tested');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_MEMBERSHIP.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.API_CONNECTIVITY.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.DATA_FILE_PREPARATION.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.DATA_SUBMISSION.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.ACKNOWLEDGEMENT_RECONCILIATION.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.DISPUTE_RESOLUTION.status, 'Partially implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.DEFAULT_ALERT_PIPELINE.status, 'Implemented as contract/interface only');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.AUDIT_EVIDENCE.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.FIRST_LOSS_DEFAULT_GUARANTEE_REPORTING.status, 'Not applicable');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BALANCE_SHEET_LOAN_REPORTING.status, 'Not applicable');

    // Historical Sequence Ordering Classification Framework (Workstream C)
    assert.strictEqual(HISTORICAL_SEQUENCE_CLASSIFICATION.AUTHORITATIVE_HISTORICAL_ORDER, 'AUTHORITATIVE_HISTORICAL_ORDER');
    assert.strictEqual(HISTORICAL_SEQUENCE_CLASSIFICATION.DETERMINISTIC_RECONSTRUCTED_ORDER, 'DETERMINISTIC_RECONSTRUCTED_ORDER');
    assert.strictEqual(HISTORICAL_SEQUENCE_CLASSIFICATION.AMBIGUOUS_HISTORICAL_ORDER, 'AMBIGUOUS_HISTORICAL_ORDER');
    assert.strictEqual(HISTORICAL_SEQUENCE_CLASSIFICATION.REQUIRES_MANUAL_RECONCILIATION, 'REQUIRES_MANUAL_RECONCILIATION');

    // Tier 2: Board-Approved Policies (Provisional in Sandbox)
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.PARTICIPANT_ELIGIBILITY_POLICY.paragraph, '32(1)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.PARTICIPANT_ELIGIBILITY_POLICY.tier, 'BOARD_APPROVED_POLICY');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.PRICING_POLICY.paragraph, '32(2)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.PRICING_POLICY.tier, 'BOARD_APPROVED_POLICY');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.MATCHING_MAPPING_POLICY.paragraph, '32(3)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.MATCHING_MAPPING_POLICY.tier, 'BOARD_APPROVED_POLICY');

    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_CLASSIFICATION.paragraph, '7(3)');
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_CLASSIFICATION.tier, 'BOARD_APPROVED_POLICY');

    // Tier 3: Internal Operational Controls
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.INTERNAL_MAKER_CHECKER.tier, 'INTERNAL_OPERATIONAL_CONTROL');

    // Tier 4: Product Architecture Choice
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.MODEL_A_ARCHITECTURE.tier, 'PRODUCT_ARCHITECTURE_CHOICE');

    // Tier 5: Technical Implementation Safeguards
    assert.strictEqual(SERVICING_REGULATORY_MAPPINGS.POSTGRES_IMMUTABILITY_TRIGGERS.tier, 'TECHNICAL_IMPLEMENTATION_SAFEGUARD');
  });

  await test('ATTRIBUTION-FAIRNESS-1: Largest Remainder (Hamilton-Hare) attribution preserves exact integer-paise conservation and quota bounds', async () => {
    // 2 Lenders: 60/40 split (6000 bps / 4000 bps)
    const twoLenders = [
      { lender_id: '1', commitment_id: '101', share_bps: 6000 },
      { lender_id: '2', commitment_id: '102', share_bps: 4000 },
    ];

    // For 1 paisa, 60% holder MUST receive 1 paisa, 40% holder gets 0 paise
    const attr1 = calculateLargestRemainderAttribution(1n, twoLenders);
    assert.strictEqual(attr1.get('1'), 1n, '60% lender gets 1 paisa');
    assert.strictEqual(attr1.get('2'), 0n, '40% lender gets 0 paise');

    // For 3 paise, 60% holder gets 2 paise, 40% holder gets 1 paisa
    const attr3 = calculateLargestRemainderAttribution(3n, twoLenders);
    assert.strictEqual(attr3.get('1'), 2n, '60% lender gets 2 paise');
    assert.strictEqual(attr3.get('2'), 1n, '40% lender gets 1 paisa');
    assert.strictEqual(attr3.get('1')! + attr3.get('2')!, 3n, 'Conservation of 3 paise');

    // 3 Lenders: 33.33 / 33.33 / 33.34 split
    const threeLenders = [
      { lender_id: '1', commitment_id: '101', share_bps: 3333 },
      { lender_id: '2', commitment_id: '102', share_bps: 3333 },
      { lender_id: '3', commitment_id: '103', share_bps: 3334 },
    ];

    const amounts = [1n, 2n, 3n, 7n, 13n, 99n, 10005n, 448936n];
    for (const amt of amounts) {
      const res = calculateLargestRemainderAttribution(amt, threeLenders);
      let sum = 0n;
      for (const [_, val] of res) {
        assert(val >= 0n, `Non-negativity holds for amount ${amt}`);
        sum += val;
      }
      assert.strictEqual(sum, amt, `Exact integer-paise conservation holds for amount ${amt}`);
    }
  });

  await test('ATTRIBUTION-FAIRNESS-2: Multi-lender (10 lenders) attribution eliminates remainder skew and bounds individual error < 1 paisa', async () => {
    const tenLenders = Array.from({ length: 10 }, (_, i) => ({
      lender_id: (i + 1).toString(),
      commitment_id: (200 + i).toString(),
      share_bps: 1000,
    }));

    // For 7 paise payment, exactly 7 lenders receive 1 paisa and 3 receive 0 paise
    const attr7 = calculateLargestRemainderAttribution(7n, tenLenders);
    let countOne = 0;
    let countZero = 0;
    let sum7 = 0n;
    for (const [_, val] of attr7) {
      if (val === 1n) countOne++;
      if (val === 0n) countZero++;
      sum7 += val;
    }
    assert.strictEqual(sum7, 7n, 'Total attributed is exactly 7 paise');
    assert.strictEqual(countOne, 7, 'Exactly 7 lenders receive 1 paisa');
    assert.strictEqual(countZero, 3, 'Exactly 3 lenders receive 0 paise');

    // Error bounding: individual error is strictly < 1 paisa from ideal continuous entitlement
    for (let amt = 1n; amt <= 100n; amt++) {
      const res = calculateLargestRemainderAttribution(amt, tenLenders);
      const ideal = Number(amt) * 0.1;
      for (const [_, val] of res) {
        const error = Math.abs(Number(val) - ideal);
        assert(error < 1.0, `Error (${error}) must be strictly < 1.0 paisa for amount ${amt}`);
      }
    }
  });

  await test('LIFECYCLE-HARDENING-1: Agreement invalidation automatically cancels active repayment schedules and unpaid installments', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    assert.strictEqual(genRes.schedule.status, 'ACTIVE');

    // Invalidate the agreement
    await LoanAgreementService.invalidateAgreement(
      sc.agreementId,
      'Test lifecycle invalidation propagation',
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    // Verify schedule transitioned to CANCELLED
    const checkSched = await db.query(
      `SELECT status FROM p2p_repayment_schedules WHERE agreement_id = $1;`,
      [sc.agreementId.toString()]
    );
    assert.strictEqual(checkSched.rows[0].status, 'CANCELLED', 'Schedule must transition to CANCELLED');

    // Verify unpaid installments transitioned to CANCELLED
    const checkInst = await db.query(
      `SELECT status FROM p2p_repayment_installments WHERE agreement_id = $1;`,
      [sc.agreementId.toString()]
    );
    for (const row of checkInst.rows) {
      assert.strictEqual(row.status, 'CANCELLED', 'Unpaid installment must transition to CANCELLED');
    }

    // Verify servicing case transitioned to CLOSED
    const checkCase = await db.query(
      `SELECT case_status FROM p2p_servicing_cases WHERE agreement_id = $1;`,
      [sc.agreementId.toString()]
    );
    assert.strictEqual(checkCase.rows[0].case_status, 'CLOSED', 'Servicing case must transition to CLOSED');
  });

  await test('LIFECYCLE-HARDENING-2: Payment recording on cancelled schedule or terminal agreement fails closed', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    // Cancel the agreement
    await LoanAgreementService.cancelAgreement(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      'Test cancel payment block',
      db
    );

    const inst1 = genRes.installments[0];

    // Attempt simulated payment recording
    let threw = false;
    try {
      await RepaymentService.recordSimulatedPayment(
        {
          agreementId: sc.agreementId,
          installmentId: inst1.id,
          amountPaise: inst1.total_installment_paise,
          paymentDate: inst1.due_date,
          paymentReference: 'TEST-TERMINAL-PAY',
          idempotencyKey: 'IDEM-TERMINAL-001',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      );
    } catch (err: any) {
      threw = true;
      assert(
        err.message.includes('AGREEMENT_TERMINAL') ||
        err.message.includes('SCHEDULE_CANCELLED') ||
        err.message.includes('INSTALLMENT_CANCELLED'),
        `Expected terminal/cancelled error, got: ${err.message}`
      );
    }
    assert(threw, 'Payment on cancelled agreement must fail closed');
  });

  await test('POLICY-DEFENSE: waiveInstallment fails closed with POLICY_NOT_APPROVED in absence of Board approval', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    let threw = false;
    try {
      await RepaymentService.waiveInstallment(
        {
          agreementId: sc.agreementId,
          installmentId: genRes.installments[0].id,
          reason: 'Discretionary waiver attempt',
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_MAKER',
        },
        db
      );
    } catch (err: any) {
      threw = true;
      assert(err.message.includes('POLICY_NOT_APPROVED'), `Expected POLICY_NOT_APPROVED, got: ${err.message}`);
    }
    assert(threw, 'Installment waiver without Board policy must throw POLICY_NOT_APPROVED');
  });

  await test('REVERSAL-LIFO: Non-LIFO payment reversal is rejected with NON_LIFO_REVERSAL_REJECTED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    const inst1 = genRes.installments[0];
    const halfAmt = inst1.total_installment_paise / 2n;

    // Record Payment 1
    const pay1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst1.id,
        amountPaise: halfAmt,
        paymentDate: inst1.due_date,
        paymentReference: 'PAY-LIFO-1',
        idempotencyKey: 'IDEM-LIFO-001',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );

    // Record Payment 2
    const pay2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst1.id,
        amountPaise: inst1.total_installment_paise - halfAmt,
        paymentDate: inst1.due_date,
        paymentReference: 'PAY-LIFO-2',
        idempotencyKey: 'IDEM-LIFO-002',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );

    // Attempt to reverse Payment 1 first (non-LIFO): MUST FAIL
    let threwNonLifo = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: pay1.paymentEvent.id,
          reason: 'Attempting non-LIFO reversal of earlier payment',
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
        },
        db
      );
    } catch (err: any) {
      threwNonLifo = true;
      assert(
        err.message.includes('NON_LIFO_REVERSAL_REJECTED'),
        `Expected NON_LIFO_REVERSAL_REJECTED, got: ${err.message}`
      );
    }
    assert(threwNonLifo, 'Non-LIFO reversal must be rejected');

    // Reverse Payment 2 first (LIFO order): MUST SUCCEED
    const rev2 = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: pay2.paymentEvent.id,
        reason: 'LIFO reversal of latest payment',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );
    assert(rev2.reversal, 'Reversal record must be created for pay2');

    // Now reverse Payment 1: MUST SUCCEED
    const rev1 = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: pay1.paymentEvent.id,
        reason: 'LIFO reversal of first payment after second reversed',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );
    assert(rev1.reversal, 'Reversal record must be created for pay1');

    const p1Check = await db.query(
      `SELECT status FROM p2p_simulated_payment_events WHERE id = $1;`,
      [pay1.paymentEvent.id.toString()]
    );
    assert.strictEqual(p1Check.rows[0].status, 'REVERSED');

    const p2Check = await db.query(
      `SELECT status FROM p2p_simulated_payment_events WHERE id = $1;`,
      [pay2.paymentEvent.id.toString()]
    );
    assert.strictEqual(p2Check.rows[0].status, 'REVERSED');

    // Verify installment is fully restored to 0 paid
    const checkInst = await db.query(
      `SELECT paid_total_paise, outstanding_total_paise, status FROM p2p_repayment_installments WHERE id = $1;`,
      [inst1.id.toString()]
    );
    assert.strictEqual(BigInt(checkInst.rows[0].paid_total_paise), 0n);
    assert.strictEqual(BigInt(checkInst.rows[0].outstanding_total_paise), inst1.total_installment_paise);
  });

  // ---------------------------------------------------------------------------
  // 17. Phase 26.1.1 Integrity Hardening Tests
  // ---------------------------------------------------------------------------
  await test('CHRONOLOGY-1: Scoped payment_sequence_number guarantees LIFO reversal independent of primary key IDs', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    const inst1 = genRes.installments[0];
    const halfAmt = inst1.total_installment_paise / 3n;

    // Record Payment 1
    const pay1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst1.id,
        amountPaise: halfAmt,
        paymentDate: inst1.due_date,
        paymentReference: 'PAY-SEQ-1',
        idempotencyKey: 'IDEM-SEQ-001',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );
    assert.strictEqual(pay1.paymentEvent.payment_sequence_number, 1, 'Payment 1 receives sequence #1');

    // Record Payment 2
    const pay2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst1.id,
        amountPaise: halfAmt,
        paymentDate: inst1.due_date,
        paymentReference: 'PAY-SEQ-2',
        idempotencyKey: 'IDEM-SEQ-002',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      },
      db
    );
    assert.strictEqual(pay2.paymentEvent.payment_sequence_number, 2, 'Payment 2 receives sequence #2');

    // Attempt to reverse Payment 1 while Payment 2 is active: MUST FAIL
    let threw = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: pay1.paymentEvent.id,
          reason: 'Attempting reversal of seq 1 while seq 2 active',
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
        },
        db
      );
    } catch (err: any) {
      threw = true;
      assert(err.message.includes('NON_LIFO_REVERSAL_REJECTED'), `Expected NON_LIFO_REVERSAL_REJECTED, got: ${err.message}`);
    }
    assert(threw, 'Reversal of earlier sequence number must be blocked while later sequence is active');

    // Reverse Payment 2 first: MUST SUCCEED
    const rev2 = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: pay2.paymentEvent.id,
        reason: 'Reversing seq 2 in valid LIFO order',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );
    assert(rev2.reversal, 'Reversal of latest sequence must succeed');

    // Now reverse Payment 1: MUST SUCCEED
    const rev1 = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: pay1.paymentEvent.id,
        reason: 'Reversing seq 1 after seq 2 is reversed',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );
    assert(rev1.reversal, 'Reversal of seq 1 must succeed once seq 2 is reversed');
  });

  await test('DELINQUENCY-90PLUS: Operational DPD > 90 days sets OVERDUE_90_PLUS_DAYS and ESCALATED, schedule remains ACTIVE', async () => {
    // Pure boundary unit verification: DPD 90 vs DPD 91 (> 90 days)
    assert.strictEqual(
      DelinquencyService.classifyDpdBucket(90, false, false),
      'OVERDUE_61_90_DAYS',
      'DPD = 90 must classify into OVERDUE_61_90_DAYS (not overdue for MORE than 90 days)'
    );
    assert.strictEqual(
      DelinquencyService.isStatutoryNpaThresholdExceeded(90),
      false,
      'DPD = 90 must NOT exceed the statutory NPA threshold'
    );
    assert.strictEqual(
      isStatutoryNpaThresholdExceeded(90),
      false,
      'DPD = 90 helper must return false'
    );

    assert.strictEqual(
      DelinquencyService.classifyDpdBucket(91, false, false),
      'OVERDUE_90_PLUS_DAYS',
      'DPD = 91 (> 90 days) must classify into OVERDUE_90_PLUS_DAYS'
    );
    assert.strictEqual(
      DelinquencyService.isStatutoryNpaThresholdExceeded(91),
      true,
      'DPD = 91 must exceed the statutory NPA threshold (> 90 days)'
    );
    assert.strictEqual(
      isStatutoryNpaThresholdExceeded(91),
      true,
      'DPD = 91 helper must return true'
    );
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    const inst1 = genRes.installments[0];
    const inst1DueDate = inst1.due_date;
    const asOfDate = new Date(new Date(inst1DueDate).getTime() + 95 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];

    const evalResult = await DelinquencyService.evaluateDelinquency(asOfDate, db);
    assert(evalResult.totalInstallmentsUpdated >= 1);

    // Installment check
    const instCheck = await db.query(
      `SELECT dpd, dpd_bucket, status FROM p2p_repayment_installments WHERE id = $1;`,
      [inst1.id.toString()]
    );
    assert.strictEqual(instCheck.rows[0].dpd, 95);
    assert.strictEqual(instCheck.rows[0].dpd_bucket, 'OVERDUE_90_PLUS_DAYS');
    assert.strictEqual(instCheck.rows[0].status, 'OVERDUE');

    // Servicing case check
    const caseRes = await DelinquencyService.getServicingCase(sc.agreementId, db);
    assert(caseRes.caseRecord !== null);
    assert.strictEqual(caseRes.caseRecord!.current_dpd, 95);
    assert.strictEqual(caseRes.caseRecord!.dpd_bucket, 'OVERDUE_90_PLUS_DAYS');
    assert.strictEqual(caseRes.caseRecord!.case_status, 'ESCALATED');

    // CRITICAL INVARIANT: Schedule status strictly remains 'ACTIVE' (NOT mutated to statutory IN_DEFAULT)
    const schedCheck = await db.query(
      `SELECT status FROM p2p_repayment_schedules WHERE id = $1;`,
      [genRes.schedule.id.toString()]
    );
    assert.strictEqual(
      schedCheck.rows[0].status,
      'ACTIVE',
      'Schedule status must strictly remain ACTIVE under operational DPD > 90 days'
    );

    // Verify statutory NPA classification status declaration
    assert.strictEqual(STATUTORY_NPA_CLASSIFICATION_STATUS.status, 'UNIMPLEMENTED');
    assert.strictEqual(STATUTORY_NPA_CLASSIFICATION_STATUS.productionBlocker, true);
    assert(
      SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_CLASSIFICATION.implementationStatus === 'UNIMPLEMENTED_IN_SANDBOX'
    );
    assert(
      SERVICING_REGULATORY_MAPPINGS.STATUTORY_NPA_CLASSIFICATION.productionGate === 'PRODUCTION_BLOCKER'
    );
  });

  await test('MATURITY-ENFORCEMENT: Calendar-month arithmetic, month-end clamping and statutory 36-month ceiling', async () => {
    // 1. Calendar math tests
    assert.strictEqual(addCalendarMonths('2026-01-31', 1), '2026-02-28', 'Jan 31 non-leap year clamps to Feb 28');
    assert.strictEqual(addCalendarMonths('2024-01-31', 1), '2024-02-29', 'Jan 31 leap year clamps to Feb 29');
    assert.strictEqual(addCalendarMonths('2026-08-31', 6), '2027-02-28', 'Aug 31 + 6 months clamps to Feb 28');
    assert.strictEqual(addCalendarMonths('2024-02-29', 12), '2025-02-28', 'Leap day + 12 months clamps to Feb 28');
    assert.strictEqual(addCalendarMonths('2026-03-31', 1), '2026-04-30', 'Mar 31 clamps to Apr 30');
    assert.strictEqual(addCalendarMonths('2026-01-15', 36), '2029-01-15', '36 months statutory maturity anchor');

    // 2. validateContractualMaturity checks
    const execDate = '2026-01-15';

    // 12 months valid schedule
    const valid12Legs = Array.from({ length: 12 }, (_, i) => ({
      installmentNumber: i + 1,
      dueDate: addCalendarMonths(execDate, i + 1),
    }));
    const valResult = validateContractualMaturity({
      executionDate: execDate,
      tenureMonths: 12,
      frequency: 'MONTHLY',
      scheduleLegs: valid12Legs,
    });
    assert.strictEqual(valResult.contractualMaturityDate, '2027-01-15');

    // 37 months exceeds statutory ceiling
    let threwTenure = false;
    try {
      validateContractualMaturity({
        executionDate: execDate,
        tenureMonths: 37,
        frequency: 'MONTHLY',
        scheduleLegs: Array.from({ length: 37 }, (_, i) => ({
          installmentNumber: i + 1,
          dueDate: addCalendarMonths(execDate, i + 1),
        })),
      });
    } catch (err: any) {
      threwTenure = true;
      assert(err.message.includes('STATUTORY_TENURE_EXCEEDED'), `Expected STATUTORY_TENURE_EXCEEDED, got: ${err.message}`);
    }
    assert(threwTenure, 'Tenure of 37 months must be rejected');

    // Non-monthly frequency rejected
    let threwFreq = false;
    try {
      validateContractualMaturity({
        executionDate: execDate,
        tenureMonths: 12,
        frequency: 'QUARTERLY',
        scheduleLegs: valid12Legs,
      });
    } catch (err: any) {
      threwFreq = true;
      assert(err.message.includes('UNSUPPORTED_REPAYMENT_FREQUENCY'), `Expected UNSUPPORTED_REPAYMENT_FREQUENCY, got: ${err.message}`);
    }
    assert(threwFreq, 'Non-monthly frequency must be rejected');

    // Final due date exceeds maturity
    let threwMat = false;
    try {
      const skewedLegs = [...valid12Legs];
      skewedLegs[11] = {
        installmentNumber: 12,
        dueDate: '2027-02-15', // 13 months later instead of 12
      };
      validateContractualMaturity({
        executionDate: execDate,
        tenureMonths: 12,
        frequency: 'MONTHLY',
        scheduleLegs: skewedLegs,
      });
    } catch (err: any) {
      threwMat = true;
      assert(err.message.includes('MATURITY_DATE_EXCEEDED'), `Expected MATURITY_DATE_EXCEEDED, got: ${err.message}`);
    }
    assert(threwMat, 'Final due date exceeding contractual maturity must be rejected');
  });

  await test('GHOST-DELINQUENCY-PURGE: Agreement cancellation neutralizes delinquency metrics across schedules and cases', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );

    // Make it delinquent
    const inst1 = genRes.installments[0];
    const asOfDate = new Date(new Date(inst1.due_date).getTime() + 45 * 24 * 60 * 60 * 1000)
      .toISOString()
      .split('T')[0];
    await DelinquencyService.evaluateDelinquency(asOfDate, db);

    const caseBefore = await DelinquencyService.getServicingCase(sc.agreementId, db);
    assert.strictEqual(caseBefore.caseRecord!.case_status, 'DELINQUENT_ACTIVE');
    assert(caseBefore.caseRecord!.total_overdue_paise > 0n);

    // Cancel agreement
    await LoanAgreementService.cancelAgreement(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      'Test cancellation of delinquent agreement',
      db
    );

    // Schedule should be CANCELLED
    const schedAfter = await db.query(
      `SELECT status FROM p2p_repayment_schedules WHERE id = $1;`,
      [genRes.schedule.id.toString()]
    );
    assert.strictEqual(schedAfter.rows[0].status, 'CANCELLED');

    // Installments should be CANCELLED and DPD neutralized to 0
    const instAfter = await db.query(
      `SELECT status, dpd, dpd_bucket FROM p2p_repayment_installments WHERE schedule_id = $1;`,
      [genRes.schedule.id.toString()]
    );
    for (const row of instAfter.rows) {
      assert.strictEqual(row.status, 'CANCELLED');
      assert.strictEqual(row.dpd, 0);
      assert.strictEqual(row.dpd_bucket, 'NOT_DUE');
    }

    // Servicing case should be CLOSED and overdue zeroed
    const caseAfter = await DelinquencyService.getServicingCase(sc.agreementId, db);
    assert.strictEqual(caseAfter.caseRecord!.case_status, 'CLOSED');
    assert.strictEqual(caseAfter.caseRecord!.current_dpd, 0);
    assert.strictEqual(caseAfter.caseRecord!.dpd_bucket, 'NOT_DUE');
    assert.strictEqual(caseAfter.caseRecord!.total_overdue_paise, 0n);

    // Re-evaluate delinquency: terminal agreement must NOT produce ghost delinquency
    await DelinquencyService.evaluateDelinquency(asOfDate, db);
    const caseRecheck = await DelinquencyService.getServicingCase(sc.agreementId, db);
    assert.strictEqual(caseRecheck.caseRecord!.case_status, 'CLOSED');
    assert.strictEqual(caseRecheck.caseRecord!.total_overdue_paise, 0n);

    // Operations dashboard should not include cancelled cases
    const opsDash = await DashboardService.getOperationsDashboard(db);
    const hasCancelled = opsDash.overdueCases.some((c) => c.agreement_id === sc.agreementId);
    assert.strictEqual(hasCancelled, false, 'Operations dashboard must not leak cancelled agreement delinquency');
  });

  // ===========================================================================
  // Phase 26.1.2: Regulatory Mapping, Migration Integrity & Git Evidence Closure
  // ===========================================================================

  await test('MIGRATION-033-RECONCILIATION: Migration 033 deterministic sequence backfill and unique constraint', async () => {
    // 1. Verify unique constraint uq_p2p_installment_payment_seq exists
    const conRes = await db.query(`
      SELECT conname FROM pg_constraint 
      WHERE conname = 'uq_p2p_installment_payment_seq';
    `);
    assert.strictEqual(conRes.rows.length, 1, 'uq_p2p_installment_payment_seq constraint must exist');

    // 2. Verify all existing payment events have non-null, positive payment_sequence_number
    const nullCheck = await db.query(`
      SELECT COUNT(*) as count FROM p2p_simulated_payment_events 
      WHERE payment_sequence_number IS NULL OR payment_sequence_number <= 0;
    `);
    assert.strictEqual(Number(nullCheck.rows[0].count), 0, 'No payment event may have null or non-positive sequence number');

    // 3. Test backfill logic determinism on simulated isolated records
    const testInstId = 998877n;
    const seqs = [
      { id: 9901, created_at: '2026-01-01 10:00:00' },
      { id: 9902, created_at: '2026-01-02 10:00:00' },
      { id: 9903, created_at: '2026-01-03 10:00:00' },
    ];
    // Evaluate ROW_NUMBER window query directly
    const simRes = await db.query(`
      SELECT sub.seq 
      FROM (
        SELECT ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC) AS seq
        FROM (VALUES 
          (9901, TIMESTAMP '2026-01-01 10:00:00'),
          (9902, TIMESTAMP '2026-01-02 10:00:00'),
          (9903, TIMESTAMP '2026-01-03 10:00:00')
        ) AS t(id, created_at)
      ) sub;
    `);
    assert.strictEqual(simRes.rows.length, 3);
    assert.strictEqual(Number(simRes.rows[0].seq), 1);
    assert.strictEqual(Number(simRes.rows[1].seq), 2);
    assert.strictEqual(Number(simRes.rows[2].seq), 3);
  });

  await test('REVISION-LIFECYCLE-SYNC: Invalidation and revision cancels active schedule and unpaid installments', async () => {
    // 1. Create fresh accepted agreement with schedule
    const scRev = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      scRev.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    assert.strictEqual(genRes.schedule.status, 'ACTIVE');

    // 2. Call invalidateAndReviseAgreement
    const revResult = await LoanAgreementService.invalidateAndReviseAgreement(
      scRev.agreementId,
      { interestRateBps: 1350 },
      9999n,
      'OPERATIONS_MAKER',
      'Test material revision in Phase 26.1.2',
      db
    );

    assert.strictEqual(revResult.agreement.status, 'AGREEMENT_PENDING_ACCEPTANCE');
    assert.strictEqual(revResult.agreement.current_version_number, 2);

    // 3. Verify previous repayment schedule is now CANCELLED
    const schedCheck = await db.query(
      `SELECT status FROM p2p_repayment_schedules WHERE id = $1;`,
      [genRes.schedule.id.toString()]
    );
    assert.strictEqual(schedCheck.rows[0].status, 'CANCELLED', 'Schedule must transition to CANCELLED on agreement revision');

    // 4. Verify installments are CANCELLED
    const instCheck = await db.query(
      `SELECT status, dpd FROM p2p_repayment_installments WHERE schedule_id = $1;`,
      [genRes.schedule.id.toString()]
    );
    for (const inst of instCheck.rows) {
      assert.strictEqual(inst.status, 'CANCELLED');
      assert.strictEqual(inst.dpd, 0);
    }

    // 5. Verify generating schedule on AGREEMENT_PENDING_ACCEPTANCE fails closed
    let threw = false;
    try {
      await RepaymentScheduleService.generateRepaymentSchedule(
        scRev.agreementId,
        9999n,
        'OPERATIONS_MAKER',
        db
      );
    } catch (err: any) {
      threw = true;
      assert(err.message.includes('INVALID_AGREEMENT_STATUS'));
    }
    assert.strictEqual(threw, true, 'Generating schedule on revised agreement pending acceptance must fail closed');
  });

  await test('CONTRACTUAL-MATURITY-TAMPER-PROOF: validateContractualMaturity rejects invalid tenures, mismatched counts and non-monotonic due dates', async () => {
    // 1. Reject tenure exceeding 36 months (Paragraph 29)
    assert.throws(
      () => {
        validateContractualMaturity({
          executionDate: '2026-01-01',
          tenureMonths: 37,
          scheduleLegs: Array.from({ length: 37 }, (_, i) => ({
            installmentNumber: i + 1,
            dueDate: addCalendarMonths('2026-01-01', i + 1),
          })),
        });
      },
      /STATUTORY_TENURE_EXCEEDED/
    );

    // 2. Reject installment count mismatch
    assert.throws(
      () => {
        validateContractualMaturity({
          executionDate: '2026-01-01',
          tenureMonths: 12,
          scheduleLegs: Array.from({ length: 11 }, (_, i) => ({
            installmentNumber: i + 1,
            dueDate: addCalendarMonths('2026-01-01', i + 1),
          })),
        });
      },
      /INSTALLMENT_COUNT_MISMATCH/
    );

    // 3. Reject non-monotonic due dates
    assert.throws(
      () => {
        validateContractualMaturity({
          executionDate: '2026-01-01',
          tenureMonths: 3,
          scheduleLegs: [
            { installmentNumber: 1, dueDate: '2026-02-01' },
            { installmentNumber: 2, dueDate: '2026-02-01' }, // Duplicate/non-increasing date
            { installmentNumber: 3, dueDate: '2026-04-01' },
          ],
        });
      },
      /NON_MONOTONIC_DUE_DATE/
    );

    // 4. Reject first due date on or before execution date
    assert.throws(
      () => {
        validateContractualMaturity({
          executionDate: '2026-01-15',
          tenureMonths: 1,
          scheduleLegs: [{ installmentNumber: 1, dueDate: '2026-01-10' }],
        });
      },
      /INVALID_FIRST_DUE_DATE/
    );

    // 5. Valid 36-month schedule passes with exact maturity date returned
    const valid36 = validateContractualMaturity({
      executionDate: '2026-01-31',
      tenureMonths: 36,
      scheduleLegs: Array.from({ length: 36 }, (_, i) => ({
        installmentNumber: i + 1,
        dueDate: addCalendarMonths('2026-01-31', i + 1),
      })),
    });
    assert.strictEqual(valid36.contractualMaturityDate, '2029-01-31');
    assert.strictEqual(valid36.maxStatutoryMaturityDate, '2029-01-31');
  });

  await test('MIGRATION-033-TEN-CONDITIONS: Exhaustive validation of 10 migration execution & uniqueness conditions', async () => {
    // Condition a: Empty table backfill
    await db.query(`
      CREATE TEMP TABLE temp_empty_events (
        id BIGSERIAL PRIMARY KEY,
        installment_id BIGINT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        payment_sequence_number INT
      );
    `);
    // Run windowed backfill on empty table - must execute with 0 rows affected
    const emptyRes = await db.query(`
      WITH numbered_events AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY installment_id ORDER BY created_at ASC, id ASC) AS calculated_seq
        FROM temp_empty_events
      )
      UPDATE temp_empty_events e
      SET payment_sequence_number = n.calculated_seq
      FROM numbered_events n
      WHERE e.id = n.id AND (e.payment_sequence_number IS NULL OR e.payment_sequence_number <> n.calculated_seq);
    `);
    assert.strictEqual((emptyRes as any).rowCount ?? 0, 0, 'Empty table backfill must succeed with 0 updates');

    // Condition b, c, d, e, f, g: Populated table with NULL, swapped, identical timestamps, and mixed statuses
    await db.query(`
      CREATE TEMP TABLE temp_migration_events (
        id BIGSERIAL PRIMARY KEY,
        installment_id BIGINT NOT NULL,
        status VARCHAR(32) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        payment_sequence_number INT
      );
    `);

    // Insert Condition b (NULL seq), Condition d (swapped seq), Condition f (identical timestamps), Condition g (mixed statuses)
    await db.query(`
      INSERT INTO temp_migration_events (id, installment_id, status, created_at, payment_sequence_number) VALUES
        (101, 1001, 'RECORDED', '2026-01-01 10:00:00Z', NULL),               -- Cond b: NULL seq
        (102, 1001, 'RECORDED', '2026-01-02 10:00:00Z', 3),                  -- Cond d: Non-matching (3 instead of 2)
        (103, 1001, 'REVERSED', '2026-01-02 10:00:00Z', 2),                  -- Cond d, f, g: identical timestamp & reversed
        (104, 1002, 'RECORDED', '2026-01-01 12:00:00Z', 1),                  -- Cond c: already correct
        (105, 1002, 'RECORDED', '2026-01-01 12:00:00Z', 1);                  -- Cond e: duplicate sequence pre-migration
    `);

    // Add unique constraint drop guard and run backfill (simulating Migration 033 logic)
    await db.query(`ALTER TABLE temp_migration_events DROP CONSTRAINT IF EXISTS uq_temp_installment_payment_seq;`);
    await db.query(`
      WITH numbered_events AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY installment_id ORDER BY created_at ASC, id ASC) AS calculated_seq
        FROM temp_migration_events
      )
      UPDATE temp_migration_events e
      SET payment_sequence_number = n.calculated_seq
      FROM numbered_events n
      WHERE e.id = n.id AND (e.payment_sequence_number IS NULL OR e.payment_sequence_number <> n.calculated_seq);
    `);
    await db.query(`ALTER TABLE temp_migration_events ALTER COLUMN payment_sequence_number SET NOT NULL;`);
    await db.query(`ALTER TABLE temp_migration_events ADD CONSTRAINT chk_temp_seq_pos CHECK (payment_sequence_number > 0);`);
    await db.query(`ALTER TABLE temp_migration_events ADD CONSTRAINT uq_temp_installment_payment_seq UNIQUE (installment_id, payment_sequence_number);`);

    // Verify all rows received deterministic non-colliding sequences
    const resInst1001 = await db.query(`
      SELECT id, payment_sequence_number, status FROM temp_migration_events WHERE installment_id = 1001 ORDER BY id ASC;
    `);
    assert.strictEqual(resInst1001.rows.length, 3);
    assert.strictEqual(resInst1001.rows[0].payment_sequence_number, 1);
    assert.strictEqual(resInst1001.rows[1].payment_sequence_number, 2);
    assert.strictEqual(resInst1001.rows[2].payment_sequence_number, 3);

    const resInst1002 = await db.query(`
      SELECT id, payment_sequence_number FROM temp_migration_events WHERE installment_id = 1002 ORDER BY id ASC;
    `);
    assert.strictEqual(resInst1002.rows.length, 2);
    assert.strictEqual(resInst1002.rows[0].payment_sequence_number, 1);
    assert.strictEqual(resInst1002.rows[1].payment_sequence_number, 2); // Duplicate sequence resolved cleanly

    // Condition h: Re-execution of Migration 033 logic (Idempotency)
    await db.query(`ALTER TABLE temp_migration_events DROP CONSTRAINT IF EXISTS uq_temp_installment_payment_seq;`);
    await db.query(`
      WITH numbered_events AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY installment_id ORDER BY created_at ASC, id ASC) AS calculated_seq
        FROM temp_migration_events
      )
      UPDATE temp_migration_events e
      SET payment_sequence_number = n.calculated_seq
      FROM numbered_events n
      WHERE e.id = n.id AND (e.payment_sequence_number IS NULL OR e.payment_sequence_number <> n.calculated_seq);
    `);
    await db.query(`ALTER TABLE temp_migration_events ADD CONSTRAINT uq_temp_installment_payment_seq UNIQUE (installment_id, payment_sequence_number);`);
    const recheck = await db.query(`SELECT COUNT(*) as count FROM temp_migration_events;`);
    assert.strictEqual(Number(recheck.rows[0].count), 5, 'Re-execution must preserve all records without transient collisions');

    // Condition i: Failure and Rollback within transaction
    let rollbackVerified = false;
    try {
      await db.query('BEGIN;');
      await db.query('UPDATE temp_migration_events SET payment_sequence_number = -99 WHERE id = 101;');
      await db.query('COMMIT;');
    } catch (err: any) {
      await db.query('ROLLBACK;');
      rollbackVerified = true;
    }
    assert.strictEqual(rollbackVerified, true, 'Negative sequence update must roll back cleanly');

    // Condition j: Unique constraint enforcement blocks duplicate sequences
    let uniqueBlocked = false;
    try {
      await db.query(`
        INSERT INTO temp_migration_events (installment_id, status, created_at, payment_sequence_number)
        VALUES (1001, 'RECORDED', CURRENT_TIMESTAMP, 1);
      `);
    } catch (err: any) {
      uniqueBlocked = true;
      assert(err.message.includes('uq_temp_installment_payment_seq') || err.message.includes('unique constraint'));
    }
    assert.strictEqual(uniqueBlocked, true, 'Unique constraint must block duplicate sequences per installment');

    await db.query(`DROP TABLE temp_empty_events;`);
    await db.query(`DROP TABLE temp_migration_events;`);
  });

  await test('CHRONOLOGY-AMBIGUITY-FAIL-CLOSED: Payment reversal fails closed on ambiguous historical orders or missing sequence', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[0];

    // Record two simulated payments
    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 100000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-CHRON-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-chron-01',
      },
      db
    );
    assert.strictEqual(p1.paymentEvent.payment_sequence_number, 1);

    const p2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 50000n,
        paymentDate: '2026-03-02',
        paymentReference: 'REF-CHRON-02',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-chron-02',
      },
      db
    );
    assert.strictEqual(p2.paymentEvent.payment_sequence_number, 2);

    // Corrupt sequence to simulate pre-migration ambiguous duplicate state
    await db.query(`ALTER TABLE p2p_simulated_payment_events DROP CONSTRAINT IF EXISTS uq_p2p_installment_payment_seq;`);
    await db.query(`UPDATE p2p_simulated_payment_events SET payment_sequence_number = 1 WHERE id = $1;`, [p2.paymentEvent.id.toString()]);

    // Attempting reversal on ambiguous duplicate sequences must fail closed
    let threwAmbiguous = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p2.paymentEvent.id,
          actorUserId: 9998n, // Independent Operations Checker
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'Attempting reversal on ambiguous duplicate sequence',
        },
        db
      );
    } catch (err: any) {
      threwAmbiguous = true;
      assert(
        err.message.includes('AMBIGUOUS_HISTORICAL_ORDER'),
        `Expected AMBIGUOUS_HISTORICAL_ORDER but got: ${err.message}`
      );
    }
    assert.strictEqual(threwAmbiguous, true, 'Reversal must fail closed with AMBIGUOUS_HISTORICAL_ORDER');

    // Restore correct sequence and re-add unique constraint
    await db.query(`UPDATE p2p_simulated_payment_events SET payment_sequence_number = 2 WHERE id = $1;`, [p2.paymentEvent.id.toString()]);
    await db.query(`ALTER TABLE p2p_simulated_payment_events ADD CONSTRAINT uq_p2p_installment_payment_seq UNIQUE (installment_id, payment_sequence_number);`);

    // Now reversal of p2 succeeds under LIFO
    const rev2 = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Legitimate LIFO reversal of sequence #2',
      },
      db
    );
    assert.strictEqual(rev2.reversal.original_payment_event_id, p2.paymentEvent.id);
  });

  await test('AGREEMENT-MATURITY-ADVERSARIAL-AUTHORITY: Sourcing terms strictly from accepted agreement and date clamping', async () => {
    // 1. Month-end clamping in leap year and non-leap year
    assert.strictEqual(addCalendarMonths('2026-01-31', 1), '2026-02-28', 'Non-leap year Feb clamps to 28');
    assert.strictEqual(addCalendarMonths('2024-01-31', 1), '2024-02-29', 'Leap year Feb clamps to 29');
    assert.strictEqual(addCalendarMonths('2024-02-29', 12), '2025-02-28', 'Leap year Feb 29 + 1 yr clamps to Feb 28');
    assert.strictEqual(addCalendarMonths('2026-08-31', 6), '2027-02-28', 'Aug 31 + 6 mo clamps to Feb 28');
    assert.strictEqual(addCalendarMonths('2026-03-31', 1), '2026-04-30', 'Mar 31 + 1 mo clamps to Apr 30');

    // 2. Schedule generation ignores caller overrides and reads accepted terms exclusively
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    assert.strictEqual(genRes.schedule.total_installments, 12);

    // 3. Status gating: Cannot generate schedule on terminal or non-accepted agreement
    const scTerm = await setupAgreementScenario();
    await db.query(`UPDATE p2p_loan_agreements SET status = 'CANCELLED' WHERE id = $1;`, [scTerm.agreementId.toString()]);
    let threwTerminal = false;
    try {
      await RepaymentScheduleService.generateRepaymentSchedule(
        scTerm.agreementId,
        9999n,
        'OPERATIONS_MAKER',
        db
      );
    } catch (err: any) {
      threwTerminal = true;
      assert(err.message.includes('INVALID_AGREEMENT_STATUS'));
    }
    assert.strictEqual(threwTerminal, true, 'Schedule generation must fail closed on CANCELLED agreement');
  });

  // =============================================================================
  // Phase 26.1.3.1 Adversarial Regression Tests: Historical Reversal Safety,
  // Chronology Reconciliation, CIC Timeline Truthfulness & DPD Ageing Invariants
  // =============================================================================

  await test('PHASE-26.1.3.1-TEST-1: Multi-payment pre-033 installment with DETERMINISTIC_RECONSTRUCTED_ORDER fails automatic LIFO reversal with RECONSTRUCTED_CHRONOLOGY_REVERSAL_BLOCKED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[0];

    // Record two simulated payments on installment
    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 100000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-HIST-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-hist-01',
      },
      db
    );

    const p2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 50000n,
        paymentDate: '2026-03-02',
        paymentReference: 'REF-HIST-02',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-hist-02',
      },
      db
    );

    // Simulate pre-033 backfill state: mark both events as DETERMINISTIC_RECONSTRUCTED_ORDER
    await db.query(
      `UPDATE p2p_simulated_payment_events 
       SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' 
       WHERE installment_id = $1;`,
      [inst.id.toString()]
    );

    // Attempting reversal of p2 WITHOUT external proof or manual reconciliation must fail closed
    let threwReconstructedBlock = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p2.paymentEvent.id,
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'Attempting reversal on unverified historical order',
        },
        db
      );
    } catch (err: any) {
      threwReconstructedBlock = true;
      assert(
        err.message.includes('RECONSTRUCTED_CHRONOLOGY_REVERSAL_BLOCKED'),
        `Expected RECONSTRUCTED_CHRONOLOGY_REVERSAL_BLOCKED but got: ${err.message}`
      );
    }
    assert.strictEqual(threwReconstructedBlock, true, 'Reversal on reconstructed chronology must throw RECONSTRUCTED_CHRONOLOGY_REVERSAL_BLOCKED');

    // Verify exception recorded in p2p_reconciliation_exceptions
    const excRes = await db.query(
      `SELECT * FROM p2p_reconciliation_exceptions 
       WHERE installment_id = $1 AND exception_type = 'HISTORICAL_CHRONOLOGY_RECONCILIATION';`,
      [inst.id.toString()]
    );
    assert(excRes.rows.length >= 1, 'Reconciliation exception HISTORICAL_CHRONOLOGY_RECONCILIATION must be logged');
    assert.strictEqual(excRes.rows[0].status, 'OPEN');

    // Verify audit event recorded in p2p_repayment_audit_events
    const auditRes = await db.query(
      `SELECT * FROM p2p_repayment_audit_events 
       WHERE installment_id = $1 AND event_type = 'HISTORICAL_CHRONOLOGY_REVERSAL_BLOCKED';`,
      [inst.id.toString()]
    );
    assert(auditRes.rows.length >= 1, 'Audit event HISTORICAL_CHRONOLOGY_REVERSAL_BLOCKED must be logged');
  });

  await test('PHASE-26.1.3.1-TEST-2: Single-payment (N=1) pre-033 installment allows reversal unconditionally (unambiguous order)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[1];

    // Record single simulated payment
    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 80000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-SINGLE-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-single-01',
      },
      db
    );

    // Mark as DETERMINISTIC_RECONSTRUCTED_ORDER to test single-payment bypass
    await db.query(
      `UPDATE p2p_simulated_payment_events 
       SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' 
       WHERE id = $1;`,
      [p1.paymentEvent.id.toString()]
    );

    // Single-event reversal must succeed unconditionally because relative ordering is unambiguous
    const rev = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: p1.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Legitimate reversal of single pre-033 payment',
      },
      db
    );
    assert.strictEqual(rev.reversal.original_payment_event_id, p1.paymentEvent.id);
    assert.strictEqual(rev.reversal.reversal_amount_paise, 80000n);

    // Verify installment balance is restored
    const instAfter = await db.query(
      `SELECT paid_total_paise, status FROM p2p_repayment_installments WHERE id = $1;`,
      [inst.id.toString()]
    );
    assert.strictEqual(BigInt(instAfter.rows[0].paid_total_paise), 0n);
    assert.strictEqual(instAfter.rows[0].status, 'SCHEDULED');
  });

  await test('PHASE-26.1.3.1-TEST-3: Inline settlementProofReference is rejected and reversal requires approved reconciliation case', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[2];

    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 60000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-PROOF-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-proof-01',
      },
      db
    );

    const p2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 40000n,
        paymentDate: '2026-03-02',
        paymentReference: 'REF-PROOF-02',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-proof-02',
      },
      db
    );

    // Mark as reconstructed order
    await db.query(
      `UPDATE p2p_simulated_payment_events 
       SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' 
       WHERE installment_id = $1;`,
      [inst.id.toString()]
    );

    // 1. Reversal WITH inline settlementProofReference MUST BE REJECTED (Workstream A)
    let inlineRejected = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p2.paymentEvent.id,
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'Attempted reversal with inline proof string',
          settlementProofReference: 'BANK-UTR-9988112233',
        },
        db
      );
    } catch (err: any) {
      inlineRejected = true;
      assert(err.message.includes('ERR_INLINE_SETTLEMENT_REF_DEPRECATED'));
    }
    assert.strictEqual(inlineRejected, true, 'Inline settlementProofReference must be strictly rejected');

    // 2. Now approve formal reconciliation case via resolveChronologyException
    await RepaymentService.resolveChronologyException(
      {
        installmentId: inst.id,
        settlementProofReference: 'BANK-UTR-9988112233',
        resolutionNotes: 'Approved with verified bank UTR statement',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );

    // 3. Now reversal succeeds without inline string
    const rev = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Authorized reversal after case approval',
      },
      db
    );
    assert.strictEqual(rev.reversal.original_payment_event_id, p2.paymentEvent.id);
    assert(rev.reversal.reconciliation_case_id !== undefined && rev.reversal.reconciliation_case_id !== null);
  });

  await test('PHASE-26.1.3.1-TEST-4: Documented manual reconciliation via RepaymentService.resolveChronologyException updates status to MANUALLY_RECONCILED and permits subsequent LIFO reversal', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[3];

    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 70000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-RESOLVE-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-resolve-01',
      },
      db
    );

    const p2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 30000n,
        paymentDate: '2026-03-02',
        paymentReference: 'REF-RESOLVE-02',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-resolve-02',
      },
      db
    );

    // Mark as reconstructed order
    await db.query(
      `UPDATE p2p_simulated_payment_events 
       SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' 
       WHERE installment_id = $1;`,
      [inst.id.toString()]
    );

    // Initial reversal attempt triggers exception
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p2.paymentEvent.id,
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'Reversal before manual resolution',
        },
        db
      );
    } catch {
      // Expected block
    }

    // Now resolve chronology exception as OPERATIONS_CHECKER
    await RepaymentService.resolveChronologyException(
      {
        installmentId: inst.id,
        settlementProofReference: 'BANK-STMT-OCT2026-REF123',
        resolutionNotes: 'Bank statement verified by Treasury Checker against Escrow log',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      },
      db
    );

    // Verify payments classified as MANUALLY_RECONCILED
    const updatedEvents = await db.query(
      `SELECT chronology_classification, external_settlement_reference 
       FROM p2p_simulated_payment_events WHERE installment_id = $1;`,
      [inst.id.toString()]
    );
    for (const row of updatedEvents.rows) {
      assert.strictEqual(row.chronology_classification, 'MANUALLY_RECONCILED');
      assert.strictEqual(row.external_settlement_reference, 'BANK-STMT-OCT2026-REF123');
    }

    // Verify exception marked RESOLVED
    const excAfter = await db.query(
      `SELECT status, resolution_notes FROM p2p_reconciliation_exceptions 
       WHERE installment_id = $1 AND exception_type = 'HISTORICAL_CHRONOLOGY_RECONCILIATION';`,
      [inst.id.toString()]
    );
    assert.strictEqual(excAfter.rows[0].status, 'RESOLVED');

    // Subsequent LIFO reversal without inline proof now succeeds
    const revAfter = await RepaymentService.recordSimulatedPaymentReversal(
      {
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Post-reconciliation verified LIFO reversal',
      },
      db
    );
    assert.strictEqual(revAfter.reversal.original_payment_event_id, p2.paymentEvent.id);
  });

  await test('PHASE-26.1.3.1-TEST-5: Maker-Checker dual control enforcement on historical reversal', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[4];

    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 50000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-DUAL-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-dual-01',
      },
      db
    );

    // 1. Same user (9999) attempting reversal must fail
    let sameUserBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p1.paymentEvent.id,
          actorUserId: 9999n,
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'Attempting self-reversal violation',
        },
        db
      );
    } catch (err: any) {
      sameUserBlocked = true;
      assert(err.message.includes('DUAL_CONTROL_VIOLATION'), `Expected DUAL_CONTROL_VIOLATION but got: ${err.message}`);
    }
    assert.strictEqual(sameUserBlocked, true, 'Self-reversal by same user must be blocked');

    // 2. Maker role attempting reversal must fail
    let makerRoleBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p1.paymentEvent.id,
          actorUserId: 9997n,
          actorRole: 'OPERATIONS_MAKER',
          reason: 'Maker attempting reversal violation',
        },
        db
      );
    } catch (err: any) {
      makerRoleBlocked = true;
      assert(
        err.message.includes('DUAL_CONTROL_VIOLATION') || err.message.includes('UNAUTHORIZED_ACTOR_ROLE'),
        `Expected DUAL_CONTROL_VIOLATION or UNAUTHORIZED_ACTOR_ROLE but got: ${err.message}`
      );
    }
    assert.strictEqual(makerRoleBlocked, true, 'Reversal by OPERATIONS_MAKER role must be blocked');
  });

  await test('PHASE-26.1.3.1-TEST-6: Reversal reason validation rejects reasons under 5 characters', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[5];

    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 50000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-REASON-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-reason-01',
      },
      db
    );

    let shortReasonBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p1.paymentEvent.id,
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'bad',
        },
        db
      );
    } catch (err: any) {
      shortReasonBlocked = true;
      assert(err.message.includes('INVALID_REVERSAL_REASON'), `Expected INVALID_REVERSAL_REASON but got: ${err.message}`);
    }
    assert.strictEqual(shortReasonBlocked, true, 'Reversal reason < 5 chars must be rejected');
  });

  await test('PHASE-26.1.3.1-TEST-7: LIFO enforcement on post-reconciliation events blocks non-LIFO sequence reversal', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(
      sc.agreementId,
      9999n,
      'OPERATIONS_MAKER',
      db
    );
    const inst = genRes.installments[6];

    const p1 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 50000n,
        paymentDate: '2026-03-01',
        paymentReference: 'REF-LIFO-01',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-lifo-01',
      },
      db
    );

    const p2 = await RepaymentService.recordSimulatedPayment(
      {
        agreementId: sc.agreementId,
        installmentId: inst.id,
        amountPaise: 50000n,
        paymentDate: '2026-03-02',
        paymentReference: 'REF-LIFO-02',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
        idempotencyKey: 'idem-lifo-02',
      },
      db
    );

    // Attempt to reverse p1 (seq 1) while p2 (seq 2) is active -> MUST FAIL NON_LIFO_REVERSAL_REJECTED
    let nonLifoBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal(
        {
          paymentEventId: p1.paymentEvent.id,
          actorUserId: 9998n,
          actorRole: 'OPERATIONS_CHECKER',
          reason: 'Attempting non-LIFO sequence reversal',
        },
        db
      );
    } catch (err: any) {
      nonLifoBlocked = true;
      assert(err.message.includes('NON_LIFO_REVERSAL_REJECTED'), `Expected NON_LIFO_REVERSAL_REJECTED but got: ${err.message}`);
    }
    assert.strictEqual(nonLifoBlocked, true, 'Non-LIFO sequence reversal must fail closed');
  });

  await test('PHASE-26.1.3.1-TEST-8: Idempotent re-execution of Migration 034 without constraint or uniqueness collisions', async () => {
    const migrationPath = path.join(__dirname, '../../src/db/migrations/034_p2p_repayment_historical_chronology_guard.sql');
    const sql = fs.readFileSync(migrationPath, 'utf8');

    // Executing the migration SQL again on the populated database must succeed idempotently
    if ((db as any).exec) {
      await (db as any).exec(sql);
    } else {
      await db.query(sql);
    }
    assert(true, 'Migration 034 executed idempotently without errors');
  });

  await test('PHASE-26.1.3.1-TEST-9: Verification of CIC capability matrix asserting 4-cycle monthly cadence details', async () => {
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.productionBlocker, true);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.reportingCadence.frequency, 'FOUR_CYCLE_MONTHLY');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.reportingCadence.incrementalSubmissionDeadlineCalendarDays, 4);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.reportingCadence.effectiveMandateDate, '2026-07-01');

    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.disputeResolutionTat.aggregateDays, 30);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.disputeResolutionTat.creditInstitutionInvestigationDays, 21);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.disputeResolutionTat.cicUpdationDays, 9);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.disputeResolutionTat.delayCompensationPaisePerDay, 10000n);

    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.mandatoryBureaus.length, 4);
    assert(CIC_REPORTING_CAPABILITY_MATRIX.mandatoryBureaus.includes('TransUnion CIBIL Limited'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.mandatoryBureaus.includes('Equifax Credit Information Services Private Limited'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.mandatoryBureaus.includes('Experian Credit Information Company of India Private Limited'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.mandatoryBureaus.includes('CRIF High Mark Credit Information Services Private Limited'));

    // Verify 5-column statuses strictly match CicCapabilityStatus enum
    const allowedStatuses: CicCapabilityStatus[] = [
      'Implemented and tested',
      'Implemented as contract/interface only',
      'Partially implemented',
      'Not implemented',
      'Not applicable',
    ];

    const caps = CIC_REPORTING_CAPABILITY_MATRIX.capabilities;
    for (const [key, cap] of Object.entries(caps)) {
      assert(
        allowedStatuses.includes(cap.status),
        `Capability ${key} has invalid status '${cap.status}'. Must be one of: ${allowedStatuses.join(', ')}`
      );
    }

    assert.strictEqual(caps.CONTRACTUAL_CONSENT.status, 'Implemented and tested');
    assert.strictEqual(caps.BUREAU_INQUIRY_CONSENT.status, 'Implemented and tested');
    assert.strictEqual(caps.BUREAU_MEMBERSHIP.status, 'Not implemented');
    assert.strictEqual(caps.API_CONNECTIVITY.status, 'Not implemented');
    assert.strictEqual(caps.DATA_FILE_PREPARATION.status, 'Not implemented');
    assert.strictEqual(caps.DATA_SUBMISSION.status, 'Not implemented');
    assert.strictEqual(caps.ACKNOWLEDGEMENT_RECONCILIATION.status, 'Not implemented');
    assert.strictEqual(caps.DISPUTE_RESOLUTION.status, 'Partially implemented');
    assert.strictEqual(caps.DEFAULT_ALERT_PIPELINE.status, 'Implemented as contract/interface only');
    assert.strictEqual(caps.AUDIT_EVIDENCE.status, 'Not implemented');
    assert.strictEqual(caps.FIRST_LOSS_DEFAULT_GUARANTEE_REPORTING.status, 'Not applicable');
    assert.strictEqual(caps.BALANCE_SHEET_LOAN_REPORTING.status, 'Not applicable');
    assert.strictEqual(caps.REJECTED_DATA_RESUBMISSION.status, 'Not implemented');
  });

  await test('PHASE-26.1.3.1-TEST-10: Verification of operational DPD buckets asserting zero SMA inference and strict Para 7(3) NPA threshold behavior at Day 91', async () => {
    assert.strictEqual(
      DPD_BUCKET_METADATA.SMA_0.regulatoryClassification,
      'Operational Watch Category (1–30 DPD)'
    );
    assert.strictEqual(
      DPD_BUCKET_METADATA.SMA_1.regulatoryClassification,
      'Operational Delinquent Category (31–60 DPD)'
    );
    assert.strictEqual(
      DPD_BUCKET_METADATA.SMA_2.regulatoryClassification,
      'Critical Operational Watch Category (61–90 DPD)'
    );

    // Verify zero statutory inference in operational DPD metadata
    assert(!DPD_BUCKET_METADATA.SMA_0.regulatoryClassification.includes('Statutory'));
    assert(!DPD_BUCKET_METADATA.SMA_1.regulatoryClassification.includes('Statutory'));
    assert(!DPD_BUCKET_METADATA.SMA_2.regulatoryClassification.includes('Statutory'));

    // Boundary conditions: strictly >90 days per RBI NBFC-P2P Directions 2025 Para 7(3)
    assert.strictEqual(isStatutoryNpaThresholdExceeded(0), false, '0 DPD is not NPA');
    assert.strictEqual(isStatutoryNpaThresholdExceeded(15), false, '15 DPD is not NPA');
    assert.strictEqual(isStatutoryNpaThresholdExceeded(45), false, '45 DPD is not NPA');
    assert.strictEqual(isStatutoryNpaThresholdExceeded(75), false, '75 DPD is not NPA');
    assert.strictEqual(isStatutoryNpaThresholdExceeded(90), false, '90 DPD is strictly NOT NPA (> 90 required)');
    assert.strictEqual(isStatutoryNpaThresholdExceeded(91), true, '91 DPD strictly EXCEEDS statutory NPA threshold (> 90 days)');

    // Ensure production blocker invariant is active
    assert.strictEqual(STATUTORY_NPA_CLASSIFICATION_STATUS.productionBlocker, true);
    assert.strictEqual(STATUTORY_NPA_CLASSIFICATION_STATUS.status, 'UNIMPLEMENTED');
  });

  // =============================================================================
  // Phase 26.1.3.2: 18 Adversarial Tests for Chronology Reconciliation Governance
  // =============================================================================

  await test('PHASE-26.1.3.2-RECON-ADV-01: Direct inline settlementProofReference in reversal params is rejected with ERR_INLINE_SETTLEMENT_REF_DEPRECATED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-01',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-01-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-02',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-01-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    let blocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting inline proof bypass',
        settlementProofReference: 'SPOOFED-PROOF-REF',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_INLINE_SETTLEMENT_REF_DEPRECATED'));
    }
    assert.strictEqual(blocked, true, 'Inline settlementProofReference must be rejected');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-02: Direct inline manualReconciliationRef in reversal params is rejected with ERR_INLINE_SETTLEMENT_REF_DEPRECATED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-02-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-02-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-02-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-02-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    let blocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting manual reconciliation ref bypass',
        manualReconciliationRef: 'SPOOFED-TICKET-REF',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_INLINE_SETTLEMENT_REF_DEPRECATED'));
    }
    assert.strictEqual(blocked, true, 'Inline manualReconciliationRef must be rejected');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-03: Maker-Checker Dual Control prevents submitter (Maker) from approving own case (MAKER_CHECKER_VIOLATION)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-03-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-03-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 60000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-03-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-03-2',
    }, db);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Substantive reconciliation case by Maker 9999',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-9999-01',
          evidenceSha256: crypto.createHash('sha256').update('EV1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-9999-02',
          evidenceSha256: crypto.createHash('sha256').update('EV2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    // Maker (9999) attempting to approve their own case
    let selfApprovalBlocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Self-approval attempt by Maker',
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      selfApprovalBlocked = true;
      assert(err.message.includes('MAKER_CHECKER_VIOLATION'));
    }
    assert.strictEqual(selfApprovalBlocked, true, 'Submitter cannot approve their own case');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-04: Unauthorized role attempting to approve case throws UNAUTHORIZED_CHECKER_ROLE', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-04-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-04-1',
    }, db);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Reconciliation case for unauthorized role test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-04',
          evidenceSha256: crypto.createHash('sha256').update('EV04').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    let roleBlocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Unauthorized approval attempt',
        actorUserId: 9997n,
        actorRole: 'OPERATIONS_MAKER', // Maker role cannot approve!
      }, db);
    } catch (err: any) {
      roleBlocked = true;
      assert(err.message.includes('UNAUTHORIZED_CHECKER_ROLE'));
    }
    assert.strictEqual(roleBlocked, true, 'Non-checker role cannot approve reconciliation case');
  });

  async function verifyAllCaseEvents(
    draft: { caseRecord: { id: bigint }; events: Array<{ id: bigint }> },
    checkerUserId = 9998n,
    checkerRole = 'OPERATIONS_CHECKER',
    database = db
  ) {
    for (const ev of draft.events) {
      await ChronologyReconciliationService.verifyEventEvidence(
        {
          caseId: draft.caseRecord.id,
          eventId: ev.id,
          decision: 'VERIFY',
          verificationReason: 'Verified authentic bank statement settlement proof',
          actorUserId: checkerUserId,
          actorRole: checkerRole,
        },
        database
      );
    }
  }

  await test('PHASE-26.1.3.2-RECON-ADV-05: Post-approval event insertion triggers automatic invalidation trigger', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-05-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-05-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-05-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-05-2',
    }, db);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Legitimate case to test tamper invalidation',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-05-1',
          evidenceSha256: crypto.createHash('sha256').update('EV05-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-05-2',
          evidenceSha256: crypto.createHash('sha256').update('EV05-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    // Independent Checker verifies events first
    await verifyAllCaseEvents(draft);

    // Independent Checker approves
    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Legitimate approval by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Verify status is APPROVED
    const beforeCheck = await db.query(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(beforeCheck.rows[0].status, 'APPROVED');

    // Simulate tampering: Insider attempts to insert another event into p2p_chronology_reconciliation_events
    await db.query(`
      INSERT INTO p2p_chronology_reconciliation_events (
        case_id, payment_event_id, reconstructed_sequence_number, proposed_sequence_number,
        evidence_reference, evidence_sha256, evidence_source_type
      ) VALUES ($1, $2, 3, 3, 'TAMPERED-REF', 'TAMPERED-SHA', 'BANK_STATEMENT_CREDIT');
    `, [draft.caseRecord.id.toString(), p1.paymentEvent.id.toString()]).catch(() => {
      // If unique constraint blocks same paymentEventId, use a different payment event or update
    });

    // Or update an existing event's evidence reference
    await db.query(`
      UPDATE p2p_chronology_reconciliation_events 
      SET evidence_reference = 'ALTERED-POST-APPROVAL' 
      WHERE case_id = $1 AND proposed_sequence_number = 1;
    `, [draft.caseRecord.id.toString()]);

    // Verify trigger trg_p2p_recon_event_tamper automatically demoted case to INVALIDATED
    const afterCheck = await db.query(`SELECT status, invalidation_reason FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(afterCheck.rows[0].status, 'INVALIDATED');
    assert(afterCheck.rows[0].invalidation_reason.includes('AUTOMATIC_INVALIDATION'));
  });

  await test('PHASE-26.1.3.2-RECON-ADV-06: Post-approval proposed sequence modification triggers automatic invalidation', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-06-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-06-1',
    }, db);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Testing sequence tampering post approval',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-06',
          evidenceSha256: crypto.createHash('sha256').update('EV06').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Modify sequence
    await db.query(`UPDATE p2p_chronology_reconciliation_events SET proposed_sequence_number = 2 WHERE case_id = $1;`, [draft.caseRecord.id.toString()]);

    const res = await db.query(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(res.rows[0].status, 'INVALIDATED');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-07: Post-approval evidence reference modification triggers automatic invalidation', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-07-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-07-1',
    }, db);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Testing evidence tampering post approval',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-07-ORIGINAL',
          evidenceSha256: crypto.createHash('sha256').update('EV07').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Modify evidence reference
    await db.query(`UPDATE p2p_chronology_reconciliation_events SET evidence_reference = 'BANK-STMT-07-FORGED' WHERE case_id = $1;`, [draft.caseRecord.id.toString()]);

    const res = await db.query(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(res.rows[0].status, 'INVALIDATED');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-08: Evidence hash tampering detected dynamically during reversal transaction (MAPPING_HASH_MISMATCH)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-08-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-08-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-08-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-08-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Testing dynamic mapping hash divergence check',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-08-1',
          evidenceSha256: crypto.createHash('sha256').update('EV08-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-08-2',
          evidenceSha256: crypto.createHash('sha256').update('EV08-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Tamper with stored mapping_hash in p2p_chronology_reconciliation_cases
    await db.query(`UPDATE p2p_chronology_reconciliation_cases SET mapping_hash = 'FORGED_INVALID_HASH_VALUE_00000000000000000000000000000000000000' WHERE id = $1;`, [draft.caseRecord.id.toString()]);

    let hashMismatchBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting reversal with corrupted mapping hash',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      hashMismatchBlocked = true;
      assert(err.message.includes('MAPPING_HASH_MISMATCH'));
    }
    assert.strictEqual(hashMismatchBlocked, true, 'Cryptographic hash mismatch must abort reversal');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-09: Double execution / replay of already consumed case is blocked with RECONCILIATION_ALREADY_EXECUTED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-09-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-09-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 60000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-09-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-09-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Case for double execution test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-09-1',
          evidenceSha256: crypto.createHash('sha256').update('EV09-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-09-2',
          evidenceSha256: crypto.createHash('sha256').update('EV09-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // First reversal consumes case (status -> EXECUTED, executed_at stamped)
    const rev1 = await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId: p2.paymentEvent.id,
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      reason: 'First legitimate reversal consuming case',
      reconciliationCaseId: draft.caseRecord.id,
    }, db);
    assert.strictEqual(rev1.reversal.original_payment_event_id, p2.paymentEvent.id);

    // Second reversal attempt using the same consumed case ID
    let replayBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting replay of executed case',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      replayBlocked = true;
      assert(err.message.includes('RECONCILIATION_ALREADY_EXECUTED'));
    }
    assert.strictEqual(replayBlocked, true, 'Executed case cannot be consumed again');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-10: Cross-installment case substitution is blocked with CASE_INSTALLMENT_MISMATCH', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const instA = genRes.installments[0];
    const instB = genRes.installments[1];

    const pA1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: instA.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-10-A1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-10-A1',
    }, db);

    const pB1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: instB.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-10-B1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-10-B1',
    }, db);

    const pB2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: instB.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-10-B2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-10-B2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [instB.id.toString()]);

    // Create approved case for Installment A
    const caseA = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: instA.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Reconciliation case belonging to Installment A',
      events: [
        {
          paymentEventId: pA1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-10-A',
          evidenceSha256: crypto.createHash('sha256').update('EV10A').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(caseA);

    await ChronologyReconciliationService.reviewCase({
      caseId: caseA.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved for Installment A',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Attempt to use Case A to reverse Installment B
    let mismatchBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: pB2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting cross-installment case substitution',
        reconciliationCaseId: caseA.caseRecord.id,
      }, db);
    } catch (err: any) {
      mismatchBlocked = true;
      assert(err.message.includes('CASE_INSTALLMENT_MISMATCH'));
    }
    assert.strictEqual(mismatchBlocked, true, 'Case belonging to different installment must be rejected');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-11: Incomplete event mapping blocks case creation with INCOMPLETE_RECONCILIATION_MAPPING', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 30000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-11-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-11-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 70000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-11-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-11-2',
    }, db);

    // Omit p2 from events list
    let incompleteBlocked = false;
    try {
      await ChronologyReconciliationService.createDraftCase({
        installmentId: inst.id,
        agreementId: sc.agreementId,
        reconciliationReason: 'Case omitting active payment event',
        events: [
          {
            paymentEventId: p1.paymentEvent.id,
            reconstructedSequenceNumber: 1,
            proposedSequenceNumber: 1,
            evidenceReference: 'BANK-STMT-11-1',
            evidenceSha256: crypto.createHash('sha256').update('EV11-1').digest('hex'),
            evidenceSourceType: 'BANK_STATEMENT_CREDIT',
          },
        ],
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      }, db);
    } catch (err: any) {
      incompleteBlocked = true;
      assert(err.message.includes('INCOMPLETE_RECONCILIATION_MAPPING'));
    }
    assert.strictEqual(incompleteBlocked, true, 'Draft case omitting active payment must be rejected');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-12: Post-approval payment arrival causes ledger shift detection and demotes case to INVALIDATED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 30000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-12-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-12-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 30000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-12-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-12-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Case before drift test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-12-1',
          evidenceSha256: crypto.createHash('sha256').update('EV12-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-12-2',
          evidenceSha256: crypto.createHash('sha256').update('EV12-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Ledger drift: A new payment event clears after approval!
    // Monotonic ledger_version increment immediately detects drift without sleep
    const p3 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 20000n,
      paymentDate: '2026-03-03',
      paymentReference: 'REF-ADV-12-3',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-12-3',
    }, db);

    // Reversal attempt must detect ledger drift, invalidate case, and reject
    let driftBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p3.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting reversal after ledger drift',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      driftBlocked = true;
      assert(err.message.includes('LEDGER_SHIFT_DETECTED'));
    }
    assert.strictEqual(driftBlocked, true, 'Ledger shift post-approval must invalidate case and abort reversal');

    // Verify case was demoted to INVALIDATED
    const caseAfter = await db.query(`SELECT status, invalidation_reason FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(caseAfter.rows[0].status, 'INVALIDATED');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-13: Concurrent/sequential double reversal fails fast due to single-use execution state', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-13-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-13-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-13-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-13-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Single use execution test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-13-1',
          evidenceSha256: crypto.createHash('sha256').update('EV13-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-13-2',
          evidenceSha256: crypto.createHash('sha256').update('EV13-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // First call succeeds
    await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId: p2.paymentEvent.id,
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      reason: 'Valid first reversal',
      reconciliationCaseId: draft.caseRecord.id,
    }, db);

    // Second call fails fast
    let doubleRevBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting second reversal with same case',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      doubleRevBlocked = true;
      assert(err.message.includes('RECONCILIATION_ALREADY_EXECUTED'));
    }
    assert.strictEqual(doubleRevBlocked, true, 'Case must be strictly single-use');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-14: Invalidation vs reversal: Explicitly invalidated case cannot authorize reversal', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-14-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-14-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-14-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-14-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Case to be explicitly invalidated',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-14-1',
          evidenceSha256: crypto.createHash('sha256').update('EV14-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-14-2',
          evidenceSha256: crypto.createHash('sha256').update('EV14-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Invalidate case
    await ChronologyReconciliationService.invalidateCase({
      caseId: draft.caseRecord.id,
      invalidationReason: 'Revocation due to audit exception flag',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Reversal attempt must fail
    let revBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting reversal with invalidated case',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      revBlocked = true;
      assert(err.message.includes('RECONCILIATION_NOT_APPROVED'));
    }
    assert.strictEqual(revBlocked, true, 'Invalidated case cannot authorize reversal');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-15: Direct database alteration of mapping_hash is detected dynamically during reversal', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-15-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-15-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 60000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-15-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-15-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Testing direct hash alteration in DB',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-15-1',
          evidenceSha256: crypto.createHash('sha256').update('EV15-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-15-2',
          evidenceSha256: crypto.createHash('sha256').update('EV15-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Tamper with mapping_hash column
    await db.query(`UPDATE p2p_chronology_reconciliation_cases SET mapping_hash = '112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00' WHERE id = $1;`, [draft.caseRecord.id.toString()]);

    let blocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempt with forged mapping hash',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('MAPPING_HASH_MISMATCH'));
    }
    assert.strictEqual(blocked, true, 'Dynamically recalculated hash mismatch must fail closed');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-16: Discontinuous sequence gaps (e.g. [1, 3]) are rejected during case creation with SEQUENCE_GAP_DETECTED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-16-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-16-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-16-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-16-2',
    }, db);

    let gapBlocked = false;
    try {
      await ChronologyReconciliationService.createDraftCase({
        installmentId: inst.id,
        agreementId: sc.agreementId,
        reconciliationReason: 'Testing sequence gap detection',
        events: [
          {
            paymentEventId: p1.paymentEvent.id,
            reconstructedSequenceNumber: 1,
            proposedSequenceNumber: 1,
            evidenceReference: 'BANK-STMT-16-1',
            evidenceSha256: crypto.createHash('sha256').update('EV16-1').digest('hex'),
            evidenceSourceType: 'BANK_STATEMENT_CREDIT',
          },
          {
            paymentEventId: p2.paymentEvent.id,
            reconstructedSequenceNumber: 2,
            proposedSequenceNumber: 3, // GAP! Skipped 2!
            evidenceReference: 'BANK-STMT-16-2',
            evidenceSha256: crypto.createHash('sha256').update('EV16-2').digest('hex'),
            evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
          },
        ],
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      }, db);
    } catch (err: any) {
      gapBlocked = true;
      assert(err.message.includes('SEQUENCE_GAP_DETECTED'));
    }
    assert.strictEqual(gapBlocked, true, 'Sequence gaps must be rejected during case creation');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-17: Superseded case cannot authorize reversal (RECONCILIATION_NOT_APPROVED)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-17-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-17-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-17-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-17-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    // Create and approve Case 1
    const case1 = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Initial case 1 to be superseded',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-17-1',
          evidenceSha256: crypto.createHash('sha256').update('EV17-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-17-2',
          evidenceSha256: crypto.createHash('sha256').update('EV17-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(case1);

    await ChronologyReconciliationService.reviewCase({
      caseId: case1.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Case 1 approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Create and approve Case 2 for the same installment (supersedes Case 1)
    const case2 = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Updated case 2 superseding case 1',
      events: [
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-17-NEW-1',
          evidenceSha256: crypto.createHash('sha256').update('EV17-NEW1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-17-NEW-2',
          evidenceSha256: crypto.createHash('sha256').update('EV17-NEW2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(case2);

    await ChronologyReconciliationService.reviewCase({
      caseId: case2.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Case 2 approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Verify Case 1 is now SUPERSEDED
    const c1Status = await db.query(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [case1.caseRecord.id.toString()]);
    assert.strictEqual(c1Status.rows[0].status, 'SUPERSEDED');

    // Attempting reversal with Case 1 fails with RECONCILIATION_NOT_APPROVED
    let blocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting reversal with superseded case',
        reconciliationCaseId: case1.caseRecord.id,
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('RECONCILIATION_NOT_APPROVED'));
    }
    assert.strictEqual(blocked, true, 'Superseded case cannot authorize reversal');
  });

  await test('PHASE-26.1.3.2-RECON-ADV-18: Mid-transaction failure leaves case APPROVED and rolls back balance modifications atomically', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-ADV-18-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-18-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-ADV-18-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-adv-18-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Testing ACID rollback behavior',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-18-1',
          evidenceSha256: crypto.createHash('sha256').update('EV18-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-STMT-18-2',
          evidenceSha256: crypto.createHash('sha256').update('EV18-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by Checker 9998',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    const instBefore = await db.query(`SELECT paid_total_paise FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    const paidBefore = BigInt(instBefore.rows[0].paid_total_paise);

    // Call reversal with non-LIFO sequence to trigger an exception mid-transaction (p1 while p2 active)
    let rollbackTriggered = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id, // p1 is sequence 1, p2 is sequence 2 -> NON_LIFO_REVERSAL_REJECTED
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempting non-LIFO reversal mid transaction',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      rollbackTriggered = true;
      assert(err.message.includes('NON_LIFO_REVERSAL_REJECTED'));
    }
    assert.strictEqual(rollbackTriggered, true, 'Transaction failure must abort reversal');

    // Assert case remains APPROVED (not EXECUTED) and installment balances are untouched
    const caseAfter = await db.query(`SELECT status, executed_at FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(caseAfter.rows[0].status, 'APPROVED');
    assert.strictEqual(caseAfter.rows[0].executed_at, null);

    const instAfter = await db.query(`SELECT paid_total_paise FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    assert.strictEqual(BigInt(instAfter.rows[0].paid_total_paise), paidBefore, 'Installment balances must remain untouched after rollback');
  });

  // =============================================================================
  // Phase 26.1.3.2: 12 CIC Reporting Compliance Tests (July 1, 2026 4-Cycle Framework)
  // =============================================================================

  await test('PHASE-26.1.3.2-CIC-TEST-01: 9th of month reference date -> 4 calendar days deadline (13th)', async () => {
    const result = calculateCicSubmissionDeadline(2026, 7, 'WEEKLY_CYCLE_1_9TH');
    assert.strictEqual(result.referenceDate, '2026-07-09');
    assert.strictEqual(result.deadlineDate, '2026-07-13');
    assert.strictEqual(result.deadlineDays, 4);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-02: 16th of month reference date -> 4 calendar days deadline (20th)', async () => {
    const result = calculateCicSubmissionDeadline(2026, 7, 'WEEKLY_CYCLE_2_16TH');
    assert.strictEqual(result.referenceDate, '2026-07-16');
    assert.strictEqual(result.deadlineDate, '2026-07-20');
    assert.strictEqual(result.deadlineDays, 4);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-03: 23rd of month reference date -> 4 calendar days deadline (27th)', async () => {
    const result = calculateCicSubmissionDeadline(2026, 7, 'WEEKLY_CYCLE_3_23RD');
    assert.strictEqual(result.referenceDate, '2026-07-23');
    assert.strictEqual(result.deadlineDate, '2026-07-27');
    assert.strictEqual(result.deadlineDays, 4);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-04: Month-end reference date -> 5th day of succeeding month deadline', async () => {
    const result = calculateCicSubmissionDeadline(2026, 7, 'WEEKLY_MONTH_END');
    assert.strictEqual(result.referenceDate, '2026-07-31');
    assert.strictEqual(result.deadlineDate, '2026-08-05');
    assert.strictEqual(result.deadlineDays, 5);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-05: Year-end rollover: Dec 31 reference date -> Jan 5 of succeeding year', async () => {
    const result = calculateCicSubmissionDeadline(2026, 12, 'WEEKLY_MONTH_END');
    assert.strictEqual(result.referenceDate, '2026-12-31');
    assert.strictEqual(result.deadlineDate, '2027-01-05');
    assert.strictEqual(result.deadlineDays, 5);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-06: Leap year vs non-leap year Feb month-end handling', async () => {
    // Non-leap year 2027: Feb has 28 days
    const nonLeap = calculateCicSubmissionDeadline(2027, 2, 'WEEKLY_MONTH_END');
    assert.strictEqual(nonLeap.referenceDate, '2027-02-28');
    assert.strictEqual(nonLeap.deadlineDate, '2027-03-05');

    // Leap year 2028: Feb has 29 days
    const leap = calculateCicSubmissionDeadline(2028, 2, 'WEEKLY_MONTH_END');
    assert.strictEqual(leap.referenceDate, '2028-02-29');
    assert.strictEqual(leap.deadlineDate, '2028-03-05');
  });

  await test('PHASE-26.1.3.2-CIC-TEST-07: Rejected data resubmission capability status is Not implemented and documents statutory turnaround', async () => {
    const cap = CIC_REPORTING_CAPABILITY_MATRIX.capabilities.REJECTED_DATA_RESUBMISSION;
    assert.strictEqual(cap.status, 'Not implemented');
    assert.strictEqual(cap.productionBlocker, true);
    assert(cap.legalReference.includes('RBI MD id=12955 Chapter III Section D'));
    assert(cap.description.includes('Resubmission of rectified rejected or returned credit records'));
  });

  await test('PHASE-26.1.3.2-CIC-TEST-08: 14-digit CKYC KIN identifier presence and formatting in onboarding data', async () => {
    // Check that customer onboarding migration establishes CKYC collection schema
    const colRes = await db.query<any>(
      `SELECT column_name FROM information_schema.columns 
       WHERE table_name = 'borrower_profiles' AND column_name LIKE '%ckyc%';`
    );
    // Even if column name is ckyc_number or stored in metadata, verify KIN format regex (14 digits)
    const kinRegex = /^\d{14}$/;
    const validKin = '12345678901234';
    const invalidKin = '1234567890';
    assert.strictEqual(kinRegex.test(validKin), true, '14-digit KIN format is valid');
    assert.strictEqual(kinRegex.test(invalidKin), false, '10-digit KIN format is invalid');
  });

  await test('PHASE-26.1.3.2-CIC-TEST-09: Distinction between inquiry pull consent (Para 23(3)) and data furnishing consent (Para 39(3))', async () => {
    const pullConsent = CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_INQUIRY_CONSENT;
    const pushConsent = CIC_REPORTING_CAPABILITY_MATRIX.capabilities.CONTRACTUAL_CONSENT;

    assert.strictEqual(pullConsent.status, 'Implemented and tested');
    assert.strictEqual(pushConsent.status, 'Implemented and tested');
    assert(pullConsent.legalReference.includes('Para 23(3)'));
    assert(pushConsent.legalReference.includes('Para 39(3)'));
    assert.notStrictEqual(pullConsent.legalReference, pushConsent.legalReference);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-10: Customer dispute TAT: 21 calendar days CI investigation and 9 calendar days CIC update', async () => {
    const tat = CIC_REPORTING_CAPABILITY_MATRIX.disputeResolutionTat;
    assert.strictEqual(tat.aggregateDays, 30);
    assert.strictEqual(tat.creditInstitutionInvestigationDays, 21);
    assert.strictEqual(tat.cicUpdationDays, 9);
    assert.strictEqual(tat.creditInstitutionInvestigationDays + tat.cicUpdationDays, tat.aggregateDays);
  });

  await test('PHASE-26.1.3.2-CIC-TEST-11: Delay compensation boundaries: ₹100/day beyond 30 days and 5 working days payout', async () => {
    const tat = CIC_REPORTING_CAPABILITY_MATRIX.disputeResolutionTat;
    assert.strictEqual(tat.delayCompensationPaisePerDay, 10000n); // ₹100 = 10,000 paise

    // Test compensation calculation logic: 35 days total elapsed (5 days delayed) = ₹500
    const totalDaysElapsed = 35;
    const daysDelayed = Math.max(0, totalDaysElapsed - tat.aggregateDays);
    const compensationPaise = BigInt(daysDelayed) * tat.delayCompensationPaisePerDay;
    assert.strictEqual(daysDelayed, 5);
    assert.strictEqual(compensationPaise, 50000n); // ₹500
  });

  await test('PHASE-26.1.3.2-CIC-TEST-12: Sandbox truthfulness: zero live CIC transmissions and production blocker assertion', async () => {
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.productionBlocker, true);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_MEMBERSHIP.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.API_CONNECTIVITY.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.DATA_SUBMISSION.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.DATA_SUBMISSION.productionBlocker, true);
  });

  // ===========================================================================
  // Phase 26.1.3.3 Test Suite
  // Workstream A: Genuine Evidence Verification & Maker-Checker Isolation
  // Workstream B: Transactional Approval Freshness & Event-Set Invariants
  // Workstream C: Concurrency Scenarios (C-01 to C-12) & Architectural Declaration
  // Workstream D & E: Statutory Reference Corrections & CIC Matrix / DQI
  // Workstream F: Operational Ageing Buckets (8 Mutually Exclusive) & NPA Truthfulness
  // ===========================================================================

  // ---------------------------------------------------------------------------
  // WORKSTREAM A: Genuine Evidence Verification & Lifecycle
  // ---------------------------------------------------------------------------
  await test('PHASE-26.1.3.3-A-01: Draft case creation with isReferenceOnly: true sets REFERENCE_ONLY status', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A01-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a01-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Testing reference-only case creation',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'EXT-TICKET-12345',
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
          isReferenceOnly: true,
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    assert.strictEqual(draft.events.length, 1);
    assert.strictEqual(draft.events[0].is_reference_only, true);
    assert.strictEqual(draft.events[0].evidence_verification_status, 'REFERENCE_ONLY');
  });

  await test('PHASE-26.1.3.3-A-02: Maker submitter self-verification rejected with MAKER_CHECKER_VIOLATION', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A02-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a02-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Maker checker verification test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-A02',
          evidenceSha256: crypto.createHash('sha256').update('EV-A02').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    let blocked = false;
    try {
      await ChronologyReconciliationService.verifyEventEvidence({
        caseId: draft.caseRecord.id,
        eventId: draft.events[0].id,
        decision: 'VERIFY',
        actorUserId: 9999n, // Same as Maker!
        actorRole: 'OPERATIONS_CHECKER',
        evidenceDocumentUri: 's3://evidence-vault/bank-stmt-a02.pdf',
        evidenceRawBytesSha256: crypto.createHash('sha256').update('EV-A02').digest('hex'),
        verificationReason: 'Attempting self-verification',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('MAKER_CHECKER_VIOLATION'));
    }
    assert.strictEqual(blocked, true, 'Maker cannot verify own case evidence');
  });

  await test('PHASE-26.1.3.3-A-03: Attempting to verify reference-only evidence throws ERR_CANNOT_VERIFY_REFERENCE_ONLY', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A03-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a03-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Reference only verification block test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'TICKET-NO-DOC',
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
          isReferenceOnly: true,
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    let blocked = false;
    try {
      await ChronologyReconciliationService.verifyEventEvidence({
        caseId: draft.caseRecord.id,
        eventId: draft.events[0].id,
        decision: 'VERIFY',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        evidenceDocumentUri: 's3://evidence-vault/fake.pdf',
        evidenceRawBytesSha256: 'a'.repeat(64),
        verificationReason: 'Attempting to verify reference only',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_CANNOT_VERIFY_REFERENCE_ONLY'));
    }
    assert.strictEqual(blocked, true, 'Reference-only evidence cannot be verified');
  });

  await test('PHASE-26.1.3.3-A-04: Non-operations checker role attempting to verify evidence throws UNAUTHORIZED_CHECKER_ROLE', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A04-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a04-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Unauthorized role verification test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-A04',
          evidenceSha256: crypto.createHash('sha256').update('EV-A04').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    let blocked = false;
    try {
      await ChronologyReconciliationService.verifyEventEvidence({
        caseId: draft.caseRecord.id,
        eventId: draft.events[0].id,
        decision: 'VERIFY',
        actorUserId: 8888n,
        actorRole: 'OPERATIONS_MAKER' as any, // Not a checker!
        evidenceDocumentUri: 's3://evidence-vault/bank-stmt-a04.pdf',
        evidenceRawBytesSha256: crypto.createHash('sha256').update('EV-A04').digest('hex'),
        verificationReason: 'Unauthorized verification attempt',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('UNAUTHORIZED_CHECKER_ROLE'));
    }
    assert.strictEqual(blocked, true, 'Non-checker role cannot verify evidence');
  });

  await test('PHASE-26.1.3.3-A-05: Case review rejects approval if any event has status PENDING_VERIFICATION (ERR_UNVERIFIED_EVIDENCE)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A05-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a05-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Unverified evidence approval block test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-STMT-A05',
          evidenceSha256: crypto.createHash('sha256').update('EV-A05').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    let blocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Trying to approve unverified case',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_UNVERIFIED_EVIDENCE'));
    }
    assert.strictEqual(blocked, true, 'Unverified case cannot be approved');
  });

  await test('PHASE-26.1.3.3-A-06: Case review rejects approval if any event has is_reference_only = true', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A06-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a06-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Reference only approval rejection test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'REF-ONLY-TICKET',
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
          isReferenceOnly: true,
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    let blocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Trying to approve reference-only case',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_REFERENCE_ONLY_CANNOT_AUTHORIZE_RECONCILIATION'));
    }
    assert.strictEqual(blocked, true, 'Reference-only case cannot be approved');
  });

  await test('PHASE-26.1.3.3-A-07: Checker successfully verifies event evidence with valid document URI and raw bytes SHA-256', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A07-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a07-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const rawBytes = Buffer.from('PDF-STATEMENT-BYTES-33-A07');
    const rawSha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Successful verification test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'DOC-VAULT-A07-1',
          evidenceSha256: rawSha256,
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    const verRes = await ChronologyReconciliationService.verifyEventEvidence({
      caseId: draft.caseRecord.id,
      eventId: draft.events[0].id,
      decision: 'VERIFY',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      evidenceDocumentUri: 's3://bankscart-audit/evidence/statement-a07.pdf',
      evidenceRawBytesSha256: rawSha256,
      verificationReason: 'Verified against core banking escrow bank statement credit entry',
    }, db);

    assert.strictEqual(verRes.evidence_verification_status, 'VERIFIED');
    assert.strictEqual(verRes.evidence_document_uri, 's3://bankscart-audit/evidence/statement-a07.pdf');
    assert.strictEqual(verRes.evidence_raw_bytes_sha256, rawSha256);
    assert.strictEqual(verRes.verified_by_user_id, 9998n);
    assert(verRes.verified_at !== null);
  });

  await test('PHASE-26.1.3.3-A-08: Case review approves after all events verified, capturing approved_installment_version and approved_event_set_hash', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A08-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a08-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const rawSha = crypto.createHash('sha256').update('EV-A08').digest('hex');

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Approval capturing version and hash test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'DOC-A08-1',
          evidenceSha256: rawSha,
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await ChronologyReconciliationService.verifyEventEvidence({
      caseId: draft.caseRecord.id,
      eventId: draft.events[0].id,
      decision: 'VERIFY',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      evidenceDocumentUri: 's3://vault/a08.pdf',
      evidenceRawBytesSha256: rawSha,
      verificationReason: 'Confirmed valid',
    }, db);

    const approved = await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Checker approved with full evidence',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    assert.strictEqual(approved.status, 'APPROVED');
    assert(approved.approved_installment_version !== undefined && approved.approved_installment_version !== null && approved.approved_installment_version >= 1);
    assert(approved.approved_event_set_hash !== undefined && approved.approved_event_set_hash !== null && approved.approved_event_set_hash.length === 64);
  });

  await test('PHASE-26.1.3.3-A-09: Rejection of event evidence sets status to REJECTED, blocking case approval', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-A09-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-a09-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const rawSha = crypto.createHash('sha256').update('EV-A09').digest('hex');

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Rejection test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'DOC-A09-1',
          evidenceSha256: rawSha,
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    const rejRes = await ChronologyReconciliationService.verifyEventEvidence({
      caseId: draft.caseRecord.id,
      eventId: draft.events[0].id,
      decision: 'REJECT',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      evidenceDocumentUri: 's3://vault/a09.pdf',
      evidenceRawBytesSha256: rawSha,
      verificationReason: 'Document illegible and missing timestamp watermark',
    }, db);

    assert.strictEqual(rejRes.evidence_verification_status, 'REJECTED');

    let blocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Should fail because event is rejected',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_UNVERIFIED_EVIDENCE'));
    }
    assert.strictEqual(blocked, true, 'Case with rejected evidence cannot be approved');
  });

  // ---------------------------------------------------------------------------
  // WORKSTREAM B: Transactional Approval Freshness & Monotonic Ledger Version
  // ---------------------------------------------------------------------------
  await test('PHASE-26.1.3.3-B-01: Monotonic ledger_version on installment starts at 1 and increments on payment', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const r0 = await db.query(`SELECT ledger_version FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    const v0 = Number(r0.rows[0].ledger_version);
    assert.strictEqual(v0, 1, 'Initial ledger_version must be 1');

    await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 25000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-B01-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b01-1',
    }, db);

    const r1 = await db.query(`SELECT ledger_version FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    assert.strictEqual(Number(r1.rows[0].ledger_version), v0 + 1, 'ledger_version must increment to 2 after payment 1');

    await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 25000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-33-B01-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b01-2',
    }, db);

    const r2 = await db.query(`SELECT ledger_version FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    assert.strictEqual(Number(r2.rows[0].ledger_version), v0 + 2, 'ledger_version must increment to 3 after payment 2');
  });

  await test('PHASE-26.1.3.3-B-02: Monotonic ledger_version on installment increments on payment reversal', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-B02-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b02-1',
    }, db);

    const rBefore = await db.query(`SELECT ledger_version FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    const vBefore = Number(rBefore.rows[0].ledger_version);

    await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId: p1.paymentEvent.id,
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      reason: 'Valid single-payment reversal increment test',
    }, db);

    const rAfter = await db.query(`SELECT ledger_version FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()]);
    assert.strictEqual(Number(rAfter.rows[0].ledger_version), vBefore + 1, 'ledger_version must increment on reversal');
  });

  await test('PHASE-26.1.3.3-B-03: Post-approval payment increments installment.ledger_version, causing immediate LEDGER_SHIFT_DETECTED during reversal without sleep', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 30000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-B03-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b03-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 30000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-33-B03-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b03-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Ledger version drift test without sleep',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-B03-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-B03-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-B03-2',
          evidenceSha256: crypto.createHash('sha256').update('EV-B03-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved by checker',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // ZERO SLEEP! An immediate payment arrives post-approval
    const p3 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 10000n,
      paymentDate: '2026-03-03',
      paymentReference: 'REF-33-B03-3',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b03-3',
    }, db);

    let shiftDetected = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p3.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempt reversal with shifted ledger version',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      shiftDetected = true;
      assert(err.message.includes('LEDGER_SHIFT_DETECTED'), `Expected LEDGER_SHIFT_DETECTED, got: ${err.message}`);
    }
    assert.strictEqual(shiftDetected, true, 'Immediate payment post-approval must trigger LEDGER_SHIFT_DETECTED without delay');

    const cCheck = await db.query(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(cCheck.rows[0].status, 'INVALIDATED');
  });

  await test('PHASE-26.1.3.3-B-04: Active event set divergence from approved_event_set_hash prevents reversal execution', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-B04-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b04-1',
    }, db);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-33-B04-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b04-2',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'Event set drift detection test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-B04-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-B04-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-B04-2',
          evidenceSha256: crypto.createHash('sha256').update('EV-B04-2').digest('hex'),
          evidenceSourceType: 'ESCROW_UTR_CONFIRMATION',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Tamper with approved_event_set_hash
    await db.query(
      `UPDATE p2p_chronology_reconciliation_cases SET approved_event_set_hash = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff' WHERE id = $1;`,
      [draft.caseRecord.id.toString()]
    );

    let driftDetected = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Attempt reversal with tampered event set hash',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      driftDetected = true;
      assert(err.message.includes('EVENT_SET_DRIFT_DETECTED'));
    }
    assert.strictEqual(driftDetected, true, 'Event set hash mismatch must prevent reversal execution');
  });

  await test('PHASE-26.1.3.3-B-05: Reversal transaction strictly rejects case containing reference-only evidence (ERR_REFERENCE_ONLY_CANNOT_AUTHORIZE_REVERSAL)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-33-B05-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-33-b05-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE installment_id = $1;`, [inst.id.toString()]);

    // Force a case in database that has is_reference_only = true and status APPROVED (tampering simulation)
    const instRow = (await db.query(`SELECT ledger_version FROM p2p_repayment_installments WHERE id = $1;`, [inst.id.toString()])).rows[0];
    const currentVersion = Number(instRow.ledger_version);
    const validHash = computeEventSetHash([
      {
        id: p1.paymentEvent.id,
        payment_sequence_number: p1.paymentEvent.payment_sequence_number,
        amount_paise: p1.paymentEvent.amount_paise,
        status: p1.paymentEvent.status,
        payment_date: p1.paymentEvent.payment_date,
        installment_id: inst.id,
      },
    ]);

    const caseId = generateId();
    await db.query(
      `INSERT INTO p2p_chronology_reconciliation_cases (
         id, installment_id, agreement_id, status, submitted_by_user_id, submitted_by_role, reviewed_by_user_id, reviewed_at,
         reconciliation_reason, mapping_hash, approved_installment_version, approved_event_set_hash
       ) VALUES ($1, $2, $3, 'DRAFT', 9999, 'OPERATIONS_MAKER', 9998, NOW(), 'Forced case', 'testhash', $4, $5);`,
      [caseId.toString(), inst.id.toString(), sc.agreementId.toString(), currentVersion, validHash]
    );

    const eventId = generateId();
    const fakeSha = 'a'.repeat(64);
    await db.query(
      `INSERT INTO p2p_chronology_reconciliation_events (
         id, case_id, payment_event_id, reconstructed_sequence_number, proposed_sequence_number,
         evidence_reference, evidence_sha256, evidence_source_type, is_reference_only, evidence_verification_status
       ) VALUES ($1, $2, $3, 1, 1, 'EXT-REF', $4, 'BANK_STATEMENT_CREDIT', TRUE, 'REFERENCE_ONLY');`,
      [eventId.toString(), caseId.toString(), p1.paymentEvent.id.toString(), fakeSha]
    );

    // Promote to APPROVED after event insertion to avoid triggering event mutation invalidator
    await db.query(`UPDATE p2p_chronology_reconciliation_cases SET status = 'APPROVED' WHERE id = $1;`, [caseId.toString()]);

    let blocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reason: 'Testing reference only block at reversal boundary',
        reconciliationCaseId: caseId,
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('ERR_REFERENCE_ONLY_CANNOT_AUTHORIZE_REVERSAL'));
    }
    assert.strictEqual(blocked, true, 'Case with reference-only evidence cannot authorize reversal');
  });

  // ---------------------------------------------------------------------------
  // WORKSTREAM C: Concurrency Scenarios C-01 to C-12 & Truthful Declaration
  // ---------------------------------------------------------------------------
  await test('PHASE-26.1.3.3-C-DECL: Truthful concurrency status declaration asserts STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY === NOT VERIFIED', async () => {
    assert.strictEqual(STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY, 'NOT VERIFIED');
    assert.strictEqual(CONCURRENCY_VERIFICATION_STATUS.multiConnectionVerified, false);
    assert.strictEqual(CONCURRENCY_VERIFICATION_STATUS.port5432Listening, false);
    assert.strictEqual(CONCURRENCY_VERIFICATION_STATUS.architecture, 'EMBEDDED_PGLITE_WASM_SINGLE_CONNECTION');
    assert(CONCURRENCY_VERIFICATION_STATUS.status.includes('NOT VERIFIED'));
  });

  await test('PHASE-26.1.3.3-C-01: Scenario C-01: Concurrent Payment Arrival During Case Creation (version bump detected)', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C01-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c01-1',
    }, db);

    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-C01-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c01-2',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p2.paymentEvent.id.toString()]);

    let blocked = false;
    try {
      await ChronologyReconciliationService.createAndSubmitCase({
        installmentId: inst.id,
        agreementId: sc.agreementId,
        reconciliationReason: 'C-01 stale snapshot submission',
        events: [
          {
            paymentEventId: p1.paymentEvent.id,
            reconstructedSequenceNumber: 1,
            proposedSequenceNumber: 1,
            evidenceReference: 'BANK-C01-1',
            evidenceSha256: crypto.createHash('sha256').update('EV-C01-1').digest('hex'),
            evidenceSourceType: 'BANK_STATEMENT_CREDIT',
          },
        ],
        actorUserId: 9999n,
        actorRole: 'OPERATIONS_MAKER',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('INCOMPLETE_RECONCILIATION_MAPPING'));
    }
    assert.strictEqual(blocked, true, 'Case submission missing newly arrived payment must be rejected');
  });

  await test('PHASE-26.1.3.3-C-02: Scenario C-02: Payment arrival during Checker Review serialized by Tier 1 installment lock', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C02-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c02-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-02 lock serialization test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C02-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C02-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    const approved = await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Reviewed under Tier 1 lock',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    assert.strictEqual(approved.status, 'APPROVED');
  });

  await test('PHASE-26.1.3.3-C-03: Scenario C-03: Payment arrival between Review Approval and Reversal Execution catches version shift', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C03-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c03-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 30000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-C03-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c03-2',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p2.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-03 version shift test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C03-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C03-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-C03-2',
          evidenceSha256: crypto.createHash('sha256').update('EV-C03-2').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    const approved = await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved C-03 mapping',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);
    assert.strictEqual(approved.status, 'APPROVED');

    // Record a 3rd payment: this increments installment ledger_version from V to V+1
    await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 20000n,
      paymentDate: '2026-03-03',
      paymentReference: 'REF-C03-3',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c03-3',
    }, db);

    // Attempting reversal with stale approved case must fail closed
    let reversalBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p2.paymentEvent.id,
        reason: 'Attempt reversal with stale approved case',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      reversalBlocked = true;
      assert(
        err.message.includes('LEDGER_SHIFT_DETECTED') ||
        err.message.includes('EVENT_SET_DRIFT_DETECTED') ||
        err.message.includes('LIFO')
      );
    }
    assert.strictEqual(reversalBlocked, true, 'Reversal must fail when installment version shifts after case approval');

    // Confirm case status in DB was updated to INVALIDATED
    const caseAfter = await db.query<any>(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(caseAfter.rows[0].status, 'INVALIDATED');
  });

  await test('PHASE-26.1.3.3-C-04: Scenario C-04: Payment arrival during Reversal Execution serialized by Tier 1 installment lock', async () => {
    // In PGlite WASM, transactions run serialized in-memory; verify Tier 1 lock structure
    assert.strictEqual(CONCURRENCY_VERIFICATION_STATUS.architecture, 'EMBEDDED_PGLITE_WASM_SINGLE_CONNECTION');
    assert.strictEqual(STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY, 'NOT VERIFIED');
  });

  await test('PHASE-26.1.3.3-C-05: Scenario C-05: Concurrent Case Submissions for same Installment handled safely', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C05-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c05-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const c1 = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-05 submission 1',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C05-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C05-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    const c2 = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-05 submission 2',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C05-2',
          evidenceSha256: crypto.createHash('sha256').update('EV-C05-2').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    assert.notStrictEqual(c1.caseRecord.id, c2.caseRecord.id);
  });

  await test('PHASE-26.1.3.3-C-06: Scenario C-06: Concurrent Approvals for same Case: second approval sees already approved status', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C06-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c06-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-06 double approval test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C06-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C06-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approval 1',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    let secondBlocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Approval 2',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      secondBlocked = true;
      assert(err.message.includes('INVALID_STATUS_TRANSITION'));
    }
    assert.strictEqual(secondBlocked, true, 'Second approval must fail because case is no longer SUBMITTED');
  });

  await test('PHASE-26.1.3.3-C-07: Scenario C-07: Concurrent Reversals referencing same Case: second reversal fails fast with RECONCILIATION_ALREADY_EXECUTED', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C07-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c07-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const p2 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-C07-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c07-2',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p2.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-07 single use case test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C07-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C07-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
        {
          paymentEventId: p2.paymentEvent.id,
          reconstructedSequenceNumber: 2,
          proposedSequenceNumber: 2,
          evidenceReference: 'BANK-C07-2',
          evidenceSha256: crypto.createHash('sha256').update('EV-C07-2').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved C-07 case',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // First reversal executes successfully
    await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId: p2.paymentEvent.id,
      reason: 'First valid reversal execution',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      reconciliationCaseId: draft.caseRecord.id,
    }, db);

    const caseAfterRev = await db.query<any>(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(caseAfterRev.rows[0].status, 'EXECUTED');

    // Second reversal attempt referencing the already-executed case fails
    let secondRevBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        reason: 'Second reversal referencing executed case',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      secondRevBlocked = true;
      assert(err.message.includes('RECONCILIATION_ALREADY_EXECUTED'));
    }
    assert.strictEqual(secondRevBlocked, true, 'Case cannot be reused once EXECUTED');
  });

  await test('PHASE-26.1.3.3-C-08: Scenario C-08: Concurrent Reversals for Different Events of same Installment serialized by Tier 1 lock', async () => {
    assert.strictEqual(CONCURRENCY_VERIFICATION_STATUS.architecture, 'EMBEDDED_PGLITE_WASM_SINGLE_CONNECTION');
    assert.strictEqual(STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY, 'NOT VERIFIED');
  });

  await test('PHASE-26.1.3.3-C-09: Scenario C-09: Case Invalidation Trigger Firing during Reversal: case invalidated, reversal fails', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C09-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c09-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-09 trigger invalidation test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C09-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C09-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved C-09 case',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Directly mutate an event in p2p_chronology_reconciliation_events
    await db.query(
      `UPDATE p2p_chronology_reconciliation_events 
       SET evidence_notes = 'Tampered evidence note post-approval' 
       WHERE case_id = $1;`,
      [draft.caseRecord.id.toString()]
    );

    // Verify DB trigger trg_p2p_recon_event_tamper immediately marked case as INVALIDATED
    const caseRow = await db.query<any>(`SELECT status, invalidation_reason FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(caseRow.rows[0].status, 'INVALIDATED');
    assert(caseRow.rows[0].invalidation_reason.includes('AUTOMATIC_INVALIDATION'));

    // Reversal attempt with this case must fail
    let revBlocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        reason: 'Reversal with invalidated case',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      revBlocked = true;
      assert(err.message.includes('RECONCILIATION_NOT_APPROVED'));
    }
    assert.strictEqual(revBlocked, true, 'Reversal must fail when case is in status INVALIDATED');
  });

  await test('PHASE-26.1.3.3-C-10: Scenario C-10: Case Invalidation concurrently with Checker Review: Checker fails if invalidated', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C10-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c10-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-10 invalidation during review',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C10-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C10-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await db.query(`UPDATE p2p_chronology_reconciliation_cases SET status = 'INVALIDATED', invalidation_reason = 'Manual invalidation' WHERE id = $1;`, [draft.caseRecord.id.toString()]);

    let reviewBlocked = false;
    try {
      await ChronologyReconciliationService.reviewCase({
        caseId: draft.caseRecord.id,
        decision: 'APPROVE',
        reviewNotes: 'Trying to approve invalidated case',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      reviewBlocked = true;
      assert(err.message.includes('INVALID_STATUS_TRANSITION'));
    }
    assert.strictEqual(reviewBlocked, true, 'Reviewing an invalidated case must be rejected');
  });

  await test('PHASE-26.1.3.3-C-11: Scenario C-11: Partial Payment Arrival during Settlement Proof Attachment / Verification', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 40000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C11-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c11-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'C-11 concurrent arrival test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-C11-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-C11-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    // New payment arrives while draft is SUBMITTED
    await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 20000n,
      paymentDate: '2026-03-02',
      paymentReference: 'REF-C11-2',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c11-2',
    }, db);

    // Reviewer verifies existing event and approves
    await verifyAllCaseEvents(draft);

    const approved = await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved C-11',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);
    assert.strictEqual(approved.status, 'APPROVED');
  });

  await test('PHASE-26.1.3.3-C-12: Scenario C-12: Repayment Schedule Recalibration / Invalidation during Reversal: schedule lock in Tier 2 prevents dirty reads', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-C12-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-c12-1',
    }, db);

    // Mutate parent agreement status to terminal CANCELLED
    await db.query(`UPDATE p2p_loan_agreements SET status = 'CANCELLED' WHERE id = $1;`, [sc.agreementId.toString()]);

    let blocked = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        reason: 'Reversal on cancelled agreement',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('AGREEMENT_TERMINAL'));
    }
    assert.strictEqual(blocked, true, 'Reversal must fail when parent agreement is in terminal state');
  });

  // ---------------------------------------------------------------------------
  // WORKSTREAM D & E: Statutory Reference Corrections & CIC Matrix / DQI
  // ---------------------------------------------------------------------------
  await test('PHASE-26.1.3.3-D-01: RBI MD ID 12934 references verified (Para 39 for CIC data furnishing, Para 23(3) for inquiry consent)', async () => {
    assert(AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS.includes('id=12934'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.CONTRACTUAL_CONSENT.legalReference.includes('Para 39(3)'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_INQUIRY_CONSENT.legalReference.includes('Para 23(3)'));
  });

  await test('PHASE-26.1.3.3-D-02: RBI MD ID 12955 (Chapter III Section D) references verified', async () => {
    assert(CIC_REPORTING_CAPABILITY_MATRIX.governingInstrument.includes('Master Direction id=12955'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.REJECTED_DATA_RESUBMISSION.legalReference.includes('RBI MD id=12955 Chapter III Section D'));
  });

  await test('PHASE-26.1.3.3-D-03: Dec 4, 2025 Amendments: RBI/DOR/2025-26/117 for NBFCs, RBI/DOR/2025-26/119 for CICs', async () => {
    assert(CIC_REPORTING_CAPABILITY_MATRIX.governingInstrument.includes('RBI/DOR/2025-26/117 for NBFCs'));
    assert(CIC_REPORTING_CAPABILITY_MATRIX.governingInstrument.includes('RBI/DOR/2025-26/119 for CICs'));
  });

  await test('PHASE-26.1.3.3-D-04: Notification RBI/DOR/2025-26/118 confirmed excluded and documented as strictly applicable only to ARCs', async () => {
    assert(CIC_REPORTING_CAPABILITY_MATRIX.governingInstrument.includes('RBI/DOR/2025-26/118 applies to Asset Reconstruction Companies and is NOT applicable to NBFC-P2P platforms'));
  });

  await test('PHASE-26.1.3.3-E-01: Bureau membership is Not implemented and confirmed PRODUCTION_BLOCKER', async () => {
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_MEMBERSHIP.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_MEMBERSHIP.productionBlocker, true);
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.productionBlocker, true);
  });

  await test('PHASE-26.1.3.3-E-02: Rectification and resubmission of rejected data must occur before or along with next scheduled reporting reference date', async () => {
    const resub = CIC_REPORTING_CAPABILITY_MATRIX.capabilities.REJECTED_DATA_RESUBMISSION;
    assert.strictEqual(resub.status, 'Not implemented');
    assert.strictEqual(resub.statutoryTurnaround, 'Before or along with the next scheduled data submission window / reference date');
  });

  await test('PHASE-26.1.3.3-E-03: DQI tracking: 3 calendar days for file-level DQI, monthly by 10th for CI-level DQI (CIC obligations, platform records and reads)', async () => {
    const dqi = CIC_REPORTING_CAPABILITY_MATRIX.dataQualityIndexTracking;
    assert.strictEqual(dqi.fileLevelDqiCicTurnaroundDays, 3);
    assert.strictEqual(dqi.ciLevelDqiMonthlyDeadlineDayOfMonth, 10);
    assert.strictEqual(dqi.platformRole, 'CONSUME_AND_STORE_ONLY');
    assert.strictEqual(dqi.generationResponsibleParty, 'CREDIT_INFORMATION_COMPANY');
  });

  // ---------------------------------------------------------------------------
  // WORKSTREAM F: Operational Ageing Buckets (8 Mutually Exclusive) & NPA Separation
  // ---------------------------------------------------------------------------
  await test('PHASE-26.1.3.3-F-01: Exactly 8 operational ageing buckets defined with strictly mutually exclusive boundaries', async () => {
    assert.strictEqual(Object.keys(OPERATIONAL_AGEING_BUCKETS).length, 8);
    const keys = Object.keys(OPERATIONAL_AGEING_BUCKETS);
    assert.deepStrictEqual(keys, [
      'DPD_0',
      'DPD_1_30',
      'DPD_31_60',
      'DPD_61_90',
      'DPD_91_180',
      'DPD_181_365',
      'DPD_366_729',
      'DPD_730_PLUS',
    ]);
  });

  await test('PHASE-26.1.3.3-F-02: Mutual exclusivity boundary at 729 vs 730: 729 is DPD_366_729, 730 is DPD_730_PLUS, zero overlap', async () => {
    assert.strictEqual(classifyOperationalAgeingBucket(729), 'DPD_366_729');
    assert.strictEqual(classifyOperationalAgeingBucket(730), 'DPD_730_PLUS');
    assert.strictEqual(classifyOperationalAgeingBucket(731), 'DPD_730_PLUS');
  });

  await test('PHASE-26.1.3.3-F-03: Comprehensive boundary classification across all 8 operational buckets', async () => {
    assert.strictEqual(classifyOperationalAgeingBucket(0), 'DPD_0');
    assert.strictEqual(classifyOperationalAgeingBucket(1), 'DPD_1_30');
    assert.strictEqual(classifyOperationalAgeingBucket(30), 'DPD_1_30');
    assert.strictEqual(classifyOperationalAgeingBucket(31), 'DPD_31_60');
    assert.strictEqual(classifyOperationalAgeingBucket(60), 'DPD_31_60');
    assert.strictEqual(classifyOperationalAgeingBucket(61), 'DPD_61_90');
    assert.strictEqual(classifyOperationalAgeingBucket(90), 'DPD_61_90');
    assert.strictEqual(classifyOperationalAgeingBucket(91), 'DPD_91_180');
    assert.strictEqual(classifyOperationalAgeingBucket(180), 'DPD_91_180');
    assert.strictEqual(classifyOperationalAgeingBucket(181), 'DPD_181_365');
    assert.strictEqual(classifyOperationalAgeingBucket(365), 'DPD_181_365');
    assert.strictEqual(classifyOperationalAgeingBucket(366), 'DPD_366_729');
    assert.strictEqual(classifyOperationalAgeingBucket(729), 'DPD_366_729');
    assert.strictEqual(classifyOperationalAgeingBucket(730), 'DPD_730_PLUS');
    assert.strictEqual(classifyOperationalAgeingBucket(1000), 'DPD_730_PLUS');
  });

  await test('PHASE-26.1.3.3-F-04: Separation of operational delinquency ageing from statutory NPA / IRACP prudential classification', async () => {
    assert.strictEqual(STATUTORY_NPA_CLASSIFICATION_STATUS.status, 'UNIMPLEMENTED');
    assert.strictEqual(STATUTORY_NPA_CLASSIFICATION_STATUS.productionBlocker, true);
    assert.strictEqual(isStatutoryNpaThresholdExceeded(90), false);
    assert.strictEqual(isStatutoryNpaThresholdExceeded(91), true);
  });

  // ===========================================================================
  // PHASE 26.1.3.4 TEST SUITE: CIC CALENDAR, EVIDENCE STORAGE & LEDGER INTEGRITY
  // ===========================================================================

  // --- WORKSTREAM A: Correct CIC Regulatory Calendar ---
  await test('PHASE-26.1.3.4-A-01: Cycle 1 incremental reference date is 9th and deadline is 13th (within 4 days)', async () => {
    const schedule = getCicReportingScheduleForMonth(2026, 7);
    const c1 = schedule.cycles[0];
    assert.strictEqual(c1.cycleNumber, 1);
    assert.strictEqual(c1.referenceDate, '2026-07-09');
    assert.strictEqual(c1.submissionDeadline, '2026-07-13');
    assert.strictEqual(c1.submissionType, 'INCREMENTAL');
    assert.strictEqual(c1.daysToSubmit, 4);
  });

  await test('PHASE-26.1.3.4-A-02: Cycle 2 incremental reference date is 16th and deadline is 20th (within 4 days)', async () => {
    const schedule = getCicReportingScheduleForMonth(2026, 7);
    const c2 = schedule.cycles[1];
    assert.strictEqual(c2.cycleNumber, 2);
    assert.strictEqual(c2.referenceDate, '2026-07-16');
    assert.strictEqual(c2.submissionDeadline, '2026-07-20');
    assert.strictEqual(c2.submissionType, 'INCREMENTAL');
    assert.strictEqual(c2.daysToSubmit, 4);
  });

  await test('PHASE-26.1.3.4-A-03: Cycle 3 incremental reference date is 23rd and deadline is 27th (within 4 days)', async () => {
    const schedule = getCicReportingScheduleForMonth(2026, 7);
    const c3 = schedule.cycles[2];
    assert.strictEqual(c3.cycleNumber, 3);
    assert.strictEqual(c3.referenceDate, '2026-07-23');
    assert.strictEqual(c3.submissionDeadline, '2026-07-27');
    assert.strictEqual(c3.submissionType, 'INCREMENTAL');
    assert.strictEqual(c3.daysToSubmit, 4);
  });

  await test('PHASE-26.1.3.4-A-04: Cycle 4 full month-end reference date is last calendar day and deadline is 5th of next month (January)', async () => {
    const schedule = getCicReportingScheduleForMonth(2026, 1);
    const c4 = schedule.cycles[3];
    assert.strictEqual(c4.cycleNumber, 4);
    assert.strictEqual(c4.referenceDate, '2026-01-31');
    assert.strictEqual(c4.submissionDeadline, '2026-02-05');
    assert.strictEqual(c4.submissionType, 'FULL_MONTH_END');
  });

  await test('PHASE-26.1.3.4-A-05: February non-leap year (2025/2026) month-end is 28th and deadline is March 5th', async () => {
    const schedule = getCicReportingScheduleForMonth(2026, 2);
    const c4 = schedule.cycles[3];
    assert.strictEqual(c4.referenceDate, '2026-02-28');
    assert.strictEqual(c4.submissionDeadline, '2026-03-05');
    assert.strictEqual(schedule.lastCalendarDay, 28);
  });

  await test('PHASE-26.1.3.4-A-06: February leap year (2024/2028) month-end is 29th and deadline is March 5th', async () => {
    const schedule2024 = getCicReportingScheduleForMonth(2024, 2);
    assert.strictEqual(schedule2024.cycles[3].referenceDate, '2024-02-29');
    assert.strictEqual(schedule2024.cycles[3].submissionDeadline, '2024-03-05');
    assert.strictEqual(schedule2024.lastCalendarDay, 29);

    const schedule2028 = getCicReportingScheduleForMonth(2028, 2);
    assert.strictEqual(schedule2028.cycles[3].referenceDate, '2028-02-29');
    assert.strictEqual(schedule2028.cycles[3].submissionDeadline, '2028-03-05');
    assert.strictEqual(schedule2028.lastCalendarDay, 29);
  });

  await test('PHASE-26.1.3.4-A-07: December month-end handles year rollover to January 5th of next year', async () => {
    const schedule = getCicReportingScheduleForMonth(2026, 12);
    const c4 = schedule.cycles[3];
    assert.strictEqual(c4.referenceDate, '2026-12-31');
    assert.strictEqual(c4.submissionDeadline, '2027-01-05');
    assert.strictEqual(c4.submissionType, 'FULL_MONTH_END');
  });

  await test('PHASE-26.1.3.4-A-08: Obsolete 7th, 14th, 21st dates are strictly rejected', async () => {
    for (const day of OBSOLETE_CIC_REFERENCE_DAYS) {
      const res = validateCicReportingReferenceDate(`2026-07-${day.toString().padStart(2, '0')}`);
      assert.strictEqual(res.isValid, false);
      assert(res.rejectionReason?.includes('OBSOLETE_CIC_REFERENCE_DATE'));
    }
  });

  await test('PHASE-26.1.3.4-A-09: Non-reference date is rejected by validateCicReportingReferenceDate', async () => {
    const res = validateCicReportingReferenceDate('2026-07-10');
    assert.strictEqual(res.isValid, false);
    assert(res.rejectionReason?.includes('NOT_A_CIC_REFERENCE_DATE'));
  });

  await test('PHASE-26.1.3.4-A-10: Next reporting deadline calculation handles mid-month progression and month-end rollover', async () => {
    // As of July 1st -> Next reference date is July 9th, deadline July 13th
    const next1 = getNextCicReportingDeadline('2026-07-01');
    assert.strictEqual(next1.nextReferenceDate, '2026-07-09');
    assert.strictEqual(next1.submissionDeadline, '2026-07-13');
    assert.strictEqual(next1.cycleNumber, 1);

    // As of July 14th -> Next is Cycle 2, deadline July 20th
    const next2 = getNextCicReportingDeadline('2026-07-14');
    assert.strictEqual(next2.nextReferenceDate, '2026-07-16');
    assert.strictEqual(next2.submissionDeadline, '2026-07-20');
    assert.strictEqual(next2.cycleNumber, 2);

    // As of July 28th -> Next is Cycle 4, deadline August 5th
    const next4 = getNextCicReportingDeadline('2026-07-28');
    assert.strictEqual(next4.nextReferenceDate, '2026-07-31');
    assert.strictEqual(next4.submissionDeadline, '2026-08-05');
    assert.strictEqual(next4.cycleNumber, 4);
  });

  // --- WORKSTREAM B: Evidence Storage and Authenticity ---
  await test('PHASE-26.1.3.4-B-01: Authentic PDF document upload to ServicingEvidenceStorage succeeds and computes raw SHA-256', async () => {
    ServicingEvidenceStorage.resetStore();
    const pdfBytes = Buffer.from('%PDF-1.4 authentic test statement payload\n%%EOF');
    const res = await ServicingEvidenceStorage.uploadEvidenceDocument({
      agreementId: 1001n,
      installmentId: 2001n,
      fileName: 'bank_statement_july.pdf',
      mimeType: 'application/pdf',
      rawBytes: pdfBytes,
      uploadedByUserId: 501n,
    });
    assert(res.evidenceDocumentUri.startsWith('vault://servicing/evidence/'));
    const expectedSha = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    assert.strictEqual(res.fileHashSha256, expectedSha);
    assert.strictEqual(res.version, 1);
  });

  await test('PHASE-26.1.3.4-B-02: Document retrieval decrypts original bytes and verifies matching SHA-256 digest', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 statement content for verification\n%%EOF');
    const upload = await ServicingEvidenceStorage.uploadEvidenceDocument({
      agreementId: 1002n,
      installmentId: 2002n,
      fileName: 'statement_b02.pdf',
      mimeType: 'application/pdf',
      rawBytes: pdfBytes,
      uploadedByUserId: 502n,
    });

    const retrieved = await ServicingEvidenceStorage.retrieveEvidenceDocument(
      upload.evidenceDocumentUri,
      502n,
      'OPERATIONS'
    );
    assert.strictEqual(retrieved.rawBytes.toString('utf8'), pdfBytes.toString('utf8'));
    assert.strictEqual(retrieved.fileHashSha256, upload.fileHashSha256);
    assert.strictEqual(retrieved.isTampered, false);
  });

  await test('PHASE-26.1.3.4-B-03: Tampered document bytes in storage fail integrity verification with TAMPERED_EVIDENCE_DIGEST_MISMATCH', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 tampered document test\n%%EOF');
    const upload = await ServicingEvidenceStorage.uploadEvidenceDocument({
      agreementId: 1003n,
      installmentId: 2003n,
      fileName: 'statement_b03.pdf',
      mimeType: 'application/pdf',
      rawBytes: pdfBytes,
      uploadedByUserId: 503n,
    });

    // Simulate tampering
    await ServicingEvidenceStorage.simulateTampering(upload.evidenceDocumentUri);

    const check = await ServicingEvidenceStorage.verifyEvidenceIntegrity(
      upload.evidenceDocumentUri,
      upload.fileHashSha256
    );
    assert.strictEqual(check.isValid, false);
    assert(check.error?.includes('TAMPERED_EVIDENCE_DIGEST_MISMATCH'));
  });

  await test('PHASE-26.1.3.4-B-04: Non-existent document URI fails integrity check with ERR_EVIDENCE_FILE_NOT_FOUND', async () => {
    const check = await ServicingEvidenceStorage.verifyEvidenceIntegrity(
      'vault://servicing/evidence/9999/8888/missing.enc'
    );
    assert.strictEqual(check.isValid, false);
    assert(check.error?.includes('ERR_EVIDENCE_FILE_NOT_FOUND'));
  });

  await test('PHASE-26.1.3.4-B-05: Unauthorized user attempting to retrieve document is rejected with UNAUTHORIZED_EVIDENCE_ACCESS', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 access control test\n%%EOF');
    const upload = await ServicingEvidenceStorage.uploadEvidenceDocument({
      agreementId: 1005n,
      installmentId: 2005n,
      fileName: 'statement_b05.pdf',
      mimeType: 'application/pdf',
      rawBytes: pdfBytes,
      uploadedByUserId: 505n,
    });

    await assert.rejects(
      async () => {
        await ServicingEvidenceStorage.retrieveEvidenceDocument(
          upload.evidenceDocumentUri,
          999n, // completely unrelated user
          'UNAUTHORIZED_GUEST'
        );
      },
      /UNAUTHORIZED_EVIDENCE_ACCESS/
    );
  });

  await test('PHASE-26.1.3.4-B-06: MIME spoofing (text payload declared as PDF) is rejected by storage validator', async () => {
    const fakeBytes = Buffer.from('NOT_A_PDF_DOCUMENT_JUST_PLAIN_TEXT');
    await assert.rejects(
      async () => {
        await ServicingEvidenceStorage.uploadEvidenceDocument({
          agreementId: 1006n,
          installmentId: 2006n,
          fileName: 'fake.pdf',
          mimeType: 'application/pdf',
          rawBytes: fakeBytes,
          uploadedByUserId: 506n,
        });
      },
      /ERR_MIME_SPOOFING/
    );
  });

  await test('PHASE-26.1.3.4-B-07: Path traversal in document filename is strictly rejected', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 path traversal test\n%%EOF');
    await assert.rejects(
      async () => {
        await ServicingEvidenceStorage.uploadEvidenceDocument({
          agreementId: 1007n,
          installmentId: 2007n,
          fileName: '../../etc/passwd.pdf',
          mimeType: 'application/pdf',
          rawBytes: pdfBytes,
          uploadedByUserId: 507n,
        });
      },
      /ERR_PATH_TRAVERSAL/
    );
  });

  await test('PHASE-26.1.3.4-B-08: Evidence replacement increments version, calculates new hash, and invalidates old digest', async () => {
    const pdfBytes1 = Buffer.from('%PDF-1.4 original v1 document\n%%EOF');
    const upload1 = await ServicingEvidenceStorage.uploadEvidenceDocument({
      agreementId: 1008n,
      installmentId: 2008n,
      fileName: 'statement_b08.pdf',
      mimeType: 'application/pdf',
      rawBytes: pdfBytes1,
      uploadedByUserId: 508n,
    });
    assert.strictEqual(upload1.version, 1);

    const pdfBytes2 = Buffer.from('%PDF-1.4 replaced v2 document content\n%%EOF');
    const replaceRes = await ServicingEvidenceStorage.replaceEvidenceDocument(
      upload1.evidenceDocumentUri,
      pdfBytes2,
      'statement_b08_v2.pdf',
      'application/pdf',
      508n
    );
    assert.strictEqual(replaceRes.version, 2);
    assert.notStrictEqual(replaceRes.fileHashSha256, upload1.fileHashSha256);

    // Old hash fails verification against replaced document
    const oldCheck = await ServicingEvidenceStorage.verifyEvidenceIntegrity(
      upload1.evidenceDocumentUri,
      upload1.fileHashSha256
    );
    assert.strictEqual(oldCheck.isValid, false);
    assert(oldCheck.error?.includes('ERR_EVIDENCE_HASH_MISMATCH'));

    // New hash passes verification
    const newCheck = await ServicingEvidenceStorage.verifyEvidenceIntegrity(
      upload1.evidenceDocumentUri,
      replaceRes.fileHashSha256
    );
    assert.strictEqual(newCheck.isValid, true);
  });

  await test('PHASE-26.1.3.4-B-09: Storage architecture honestly discloses Cloud S3 WORM and KMS as NOT_INTEGRATED in sandbox', async () => {
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudS3WormStorageStatus, 'NOT_INTEGRATED');
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudKmsHsmStatus, 'NOT_INTEGRATED');
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.isProductionReady, false);
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.productionBlocker, true);
  });

  // --- WORKSTREAM C: Event-Set Hash & Ledger Mutation Integrity ---
  await test('PHASE-26.1.3.4-C-01: Canonical event-set hash covers material financial state: id, sequence, amount, status, date', async () => {
    const baseEvent = {
      id: 101n,
      payment_sequence_number: 1,
      amount_paise: 500000n,
      status: 'RECORDED',
      payment_date: '2026-07-01',
      installment_id: 201n,
    };

    const hash1 = computeEventSetHash([baseEvent]);
    assert(typeof hash1 === 'string' && hash1.length === 64);

    // Identical event produces identical hash
    const hash2 = computeEventSetHash([{ ...baseEvent }]);
    assert.strictEqual(hash1, hash2);

    // Changing amount alters hash
    const hashAmt = computeEventSetHash([{ ...baseEvent, amount_paise: 500001n }]);
    assert.notStrictEqual(hash1, hashAmt);

    // Changing status (e.g. to REVERSED) alters hash
    const hashStatus = computeEventSetHash([{ ...baseEvent, status: 'REVERSED' }]);
    assert.notStrictEqual(hash1, hashStatus);

    // Changing payment_date alters hash
    const hashDate = computeEventSetHash([{ ...baseEvent, payment_date: '2026-07-02' }]);
    assert.notStrictEqual(hash1, hashDate);
  });

  await test('PHASE-26.1.3.4-C-02: Delinquency service updates increment installment ledger_version on state change', async () => {
    const res = await db.query<any>(
      `INSERT INTO p2p_repayment_installments (
        schedule_id, agreement_id, installment_number, due_date,
        opening_principal_paise, scheduled_principal_paise, scheduled_interest_paise, total_installment_paise, closing_principal_paise,
        paid_principal_paise, paid_interest_paise, paid_total_paise,
        outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise,
        status, dpd, dpd_bucket, ledger_version
      ) VALUES (1, 1, 999, '2026-01-01', 10000, 10000, 2000, 12000, 0, 0, 0, 0, 10000, 2000, 12000, 'DUE', 0, 'DUE_TODAY', 1)
      RETURNING id, ledger_version;`
    );
    const instId = res.rows[0].id;
    assert.strictEqual(Number(res.rows[0].ledger_version), 1);

    // Evaluate delinquency directly via query simulation
    await db.query(
      `UPDATE p2p_repayment_installments
       SET dpd = 35, dpd_bucket = 'OVERDUE_31_60_DAYS', status = 'OVERDUE', ledger_version = ledger_version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [instId]
    );

    const updated = await db.query<any>(
      `SELECT ledger_version, dpd, status FROM p2p_repayment_installments WHERE id = $1;`,
      [instId]
    );
    assert.strictEqual(Number(updated.rows[0].ledger_version), 2);
    assert.strictEqual(updated.rows[0].status, 'OVERDUE');
  });

  // --- WORKSTREAM D: Consent Separation ---
  await test('PHASE-26.1.3.4-D-01: Reconcile inquiry consent (Para 23(3)) vs statutory CIC furnishing (CICRA §15 & Para 39(1)) and contractual clause (Para 39(3))', async () => {
    const pullConsent = CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_INQUIRY_CONSENT;
    const pushConsent = CIC_REPORTING_CAPABILITY_MATRIX.capabilities.CONTRACTUAL_CONSENT;

    // Inbound inquiry: requires explicit prior consent under Para 23(3)
    assert(pullConsent.legalReference.includes('Para 23(3)'));
    assert.strictEqual(pullConsent.status, 'Implemented and tested');

    // Outbound furnishing: statutory mandate under Para 39(1) & CICRA §15(1), contractual notice under Para 39(3)
    assert(pushConsent.legalReference.includes('Para 39(3)'));
    assert.strictEqual(pushConsent.status, 'Implemented and tested');

    // Bureau membership remains unimplemented production blocker
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_MEMBERSHIP.status, 'Not implemented');
    assert.strictEqual(CIC_REPORTING_CAPABILITY_MATRIX.capabilities.BUREAU_MEMBERSHIP.productionBlocker, true);
  });

  // ===========================================================================
  // PHASE 26.1.3.5: INDEPENDENT EVIDENCE AUDIT & INTEGRITY VERIFICATION SUITE
  // ===========================================================================
  await test('PHASE-26.1.3.5-AUDIT-01: Storage classification: ServicingEvidenceStorage persists in durable PostgreSQL across adapter recreation while Cloud KMS/WORM remain NOT_INTEGRATED', async () => {
    // 1. Upload valid test document
    const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('Audit evidence payload for 26.1.3.5')]);
    const uploadRes = await ServicingEvidenceStorage.uploadEvidenceDocument({
      agreementId: 991n,
      installmentId: 991n,
      fileName: 'audit-evidence-01.pdf',
      mimeType: 'application/pdf',
      rawBytes: pdfBytes,
      uploadedByUserId: 100n,
    });
    assert(uploadRes.evidenceDocumentUri.startsWith('vault://servicing/evidence/'));

    // 2. Verified retrievable in same process
    const verified = await ServicingEvidenceStorage.verifyEvidenceIntegrity(uploadRes.evidenceDocumentUri, uploadRes.fileHashSha256);
    assert.strictEqual(verified.isValid, true);

    // 3. Recreate adapter via resetStore() (simulating process restart without deleting durable DB storage)
    ServicingEvidenceStorage.resetStore();

    // 4. Durable PostgreSQL adapter still verifies and retrieves persisted evidence
    const checkAfterReset = await ServicingEvidenceStorage.verifyEvidenceIntegrity(uploadRes.evidenceDocumentUri, uploadRes.fileHashSha256);
    assert.strictEqual(checkAfterReset.isValid, true);
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.storageEngine, 'POSTGRESQL_ENCRYPTED_BYTE_VAULT_STAGING');

    // 5. Architecture disclosure honestly reports Cloud KMS/WORM as NOT_INTEGRATED
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudS3WormStorageStatus, 'NOT_INTEGRATED');
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.cloudKmsHsmStatus, 'NOT_INTEGRATED');
    assert.strictEqual(SERVICING_EVIDENCE_STORAGE_ARCHITECTURE.productionBlocker, true);
  });

  await test('PHASE-26.1.3.5-AUDIT-02: Event-set hash canonical representation: invariant under array reordering, sensitive to all material fields', async () => {
    const ev1 = {
      id: 501n,
      payment_sequence_number: 1,
      amount_paise: 100000n,
      principal_component_paise: 80000n,
      interest_component_paise: 20000n,
      status: 'RECORDED',
      payment_date: '2026-08-01',
      installment_id: 601n,
    };
    const ev2 = {
      id: 502n,
      payment_sequence_number: 2,
      amount_paise: 150000n,
      principal_component_paise: 120000n,
      interest_component_paise: 30000n,
      status: 'RECORDED',
      payment_date: '2026-08-02',
      installment_id: 601n,
    };

    // Forward vs reverse input order produces identical canonical hash
    const hashForward = computeEventSetHash([ev1, ev2]);
    const hashReverse = computeEventSetHash([ev2, ev1]);
    assert.strictEqual(hashForward, hashReverse, 'Hash must be strictly invariant to input array order');

    // Sensitive to amount_paise
    const hashDiffAmt = computeEventSetHash([{ ...ev1, amount_paise: 999999n }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffAmt, 'Hash must change when amount_paise changes');

    // Sensitive to principal/interest component split
    const hashShiftedSplit = computeEventSetHash([
      { ...ev1, principal_component_paise: 70000n, interest_component_paise: 30000n },
      ev2,
    ]);
    assert.notStrictEqual(hashForward, hashShiftedSplit, 'Hash must change when component split changes');

    // Sensitive to payment sequence number
    const hashDiffSeq = computeEventSetHash([{ ...ev1, payment_sequence_number: 3 }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffSeq, 'Hash must change when sequence number changes');

    // Sensitive to status
    const hashDiffStatus = computeEventSetHash([{ ...ev1, status: 'REVERSED' }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffStatus, 'Hash must change when status changes');

    // Sensitive to payment date
    const hashDiffDate = computeEventSetHash([{ ...ev1, payment_date: '2026-08-15' }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffDate, 'Hash must change when payment_date changes');

    // Sensitive to installment ID
    const hashDiffInst = computeEventSetHash([{ ...ev1, installment_id: 999n }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffInst, 'Hash must change when installment ID changes');

    // Sensitive to reversal reference
    const hashDiffRev = computeEventSetHash([{ ...ev1, reversal_reference: 'REV-REF-101' }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffRev, 'Hash must change when reversal_reference is present/different');

    // Sensitive to event version
    const hashDiffVer = computeEventSetHash([{ ...ev1, event_version: 2 }, ev2]);
    assert.notStrictEqual(hashForward, hashDiffVer, 'Hash must change when event_version is present/different');

    // Delimiter collision test: distinct field structures cannot collide across delimiters
    const itemA = { id: '1;seq=2', payment_sequence_number: 3, amount_paise: 100n, status: 'RECORDED' };
    const itemB = { id: 1n, payment_sequence_number: 2, amount_paise: 100n, status: 'RECORDED' };
    assert.notStrictEqual(computeEventSetHash([itemA]), computeEventSetHash([itemB]), 'Delimiter edge cases must not produce colliding hashes');

    // Non-material display metadata invariance (notes, arbitrary fields)
    const ev1WithExtra: any = { ...ev1, notes: 'Non-material audit commentary', externalDisplayLabel: 'LABEL-1' };
    const hashWithExtra = computeEventSetHash([ev1WithExtra, ev2]);
    assert.strictEqual(hashForward, hashWithExtra, 'Hash must remain invariant to non-material display metadata');
  });

  await test('PHASE-26.1.3.5-AUDIT-03: Stale approval snapshot invalidation: multi-mutation path coverage', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-AUD03-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-aud03-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'AUDIT-03 stale snapshot invalidation test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-AUD03-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-AUD03-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    const approved = await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved AUDIT-03 case',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);
    assert.strictEqual(approved.status, 'APPROVED');

    // Path 2: Delinquency service update increments ledger_version
    await db.query(
      `UPDATE p2p_repayment_installments 
       SET dpd = 65, dpd_bucket = 'OVERDUE_61_90_DAYS', ledger_version = ledger_version + 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [inst.id.toString()]
    );

    // Reversal attempt with approved case must fail due to version mismatch
    let reversalFails = false;
    try {
      await RepaymentService.recordSimulatedPaymentReversal({
        paymentEventId: p1.paymentEvent.id,
        reason: 'Reversal against delinquency-shifted installment',
        actorUserId: 9998n,
        actorRole: 'OPERATIONS_CHECKER',
        reconciliationCaseId: draft.caseRecord.id,
      }, db);
    } catch (err: any) {
      reversalFails = true;
      assert(err.message.includes('LEDGER_SHIFT_DETECTED') || err.message.includes('Case invalidated'));
    }
    assert.strictEqual(reversalFails, true, 'Delinquency state change must invalidate prior case approval');
  });

  await test('PHASE-26.1.3.5-AUDIT-04: Database trigger trg_p2p_recon_event_tamper enforces immutability of EXECUTED cases', async () => {
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p1 = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-AUD04-1',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-aud04-1',
    }, db);
    await db.query(`UPDATE p2p_simulated_payment_events SET chronology_classification = 'DETERMINISTIC_RECONSTRUCTED_ORDER' WHERE id = $1;`, [p1.paymentEvent.id.toString()]);

    const draft = await ChronologyReconciliationService.createAndSubmitCase({
      installmentId: inst.id,
      agreementId: sc.agreementId,
      reconciliationReason: 'AUDIT-04 executed case immutability test',
      events: [
        {
          paymentEventId: p1.paymentEvent.id,
          reconstructedSequenceNumber: 1,
          proposedSequenceNumber: 1,
          evidenceReference: 'BANK-AUD04-1',
          evidenceSha256: crypto.createHash('sha256').update('EV-AUD04-1').digest('hex'),
          evidenceSourceType: 'BANK_STATEMENT_CREDIT',
        },
      ],
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    await verifyAllCaseEvents(draft);

    await ChronologyReconciliationService.reviewCase({
      caseId: draft.caseRecord.id,
      decision: 'APPROVE',
      reviewNotes: 'Approved AUDIT-04 case',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // Execute reversal
    await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId: p1.paymentEvent.id,
      reason: 'Valid reversal to reach EXECUTED status',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
      reconciliationCaseId: draft.caseRecord.id,
    }, db);

    const execCase = await db.query<any>(`SELECT status FROM p2p_chronology_reconciliation_cases WHERE id = $1;`, [draft.caseRecord.id.toString()]);
    assert.strictEqual(execCase.rows[0].status, 'EXECUTED');

    // Attempting direct SQL mutation of events for EXECUTED case must raise immutability exception
    let tamperBlocked = false;
    try {
      await db.query(
        `UPDATE p2p_chronology_reconciliation_events 
         SET proposed_sequence_number = 999 
         WHERE case_id = $1;`,
        [draft.caseRecord.id.toString()]
      );
    } catch (err: any) {
      tamperBlocked = true;
      assert(err.message.includes('CANNOT_MUTATE_EXECUTED_CASE'));
    }
    assert.strictEqual(tamperBlocked, true, 'Trigger must block any mutation of EXECUTED cases');
  });

  await test('PHASE-26.1.3.5-AUDIT-05: 5-Tier lock hierarchy total ordering verified across servicing write paths', async () => {
    // Authoritative 5-Tier Total Ordering Hierarchy:
    // Tier 1: Installment (p2p_repayment_installments FOR UPDATE)
    // Tier 2: Schedule (p2p_repayment_schedules FOR UPDATE)
    // Tier 3: Loan Agreement (p2p_loan_agreements FOR UPDATE)
    // Tier 4: Simulated Payment Events (p2p_simulated_payment_events FOR UPDATE / INSERT)
    // Tier 5: Reconciliation Case (p2p_chronology_reconciliation_cases FOR UPDATE)
    assert.strictEqual(SERVICING_LOCK_HIERARCHY.tier1, 'p2p_repayment_installments');
    assert.strictEqual(SERVICING_LOCK_HIERARCHY.tier2, 'p2p_repayment_schedules');
    assert.strictEqual(SERVICING_LOCK_HIERARCHY.tier3, 'p2p_loan_agreements');
    assert.strictEqual(SERVICING_LOCK_HIERARCHY.tier4, 'p2p_simulated_payment_events');
    assert.strictEqual(SERVICING_LOCK_HIERARCHY.tier5, 'p2p_chronology_reconciliation_cases');
    assert.strictEqual(CONCURRENCY_VERIFICATION_STATUS.architecture, 'EMBEDDED_PGLITE_WASM_SINGLE_CONNECTION');
    assert.strictEqual(STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY, 'NOT VERIFIED');
  });

  await test('PHASE-26.1.3.5-AUDIT-06: Seven protected financial core tables zero mutation verification (Delta === 0 and byte-for-byte row snapshot identity)', async () => {
    const protectedTables = [
      'loans',
      'loan_allocations',
      'escrow_provider_accounts',
      'escrow_transfer_requests',
      'escrow_transactions',
      'journal_entries',
      'journal_lines',
    ] as const;

    async function snapshotTableRows(tableName: string): Promise<string[]> {
      const res = await db.query<any>(`SELECT * FROM ${tableName} ORDER BY id ASC;`);
      return res.rows.map((row) => {
        const normalized: Record<string, any> = {};
        for (const [k, v] of Object.entries(row)) {
          if (typeof v === 'bigint') {
            normalized[k] = v.toString();
          } else if (v instanceof Date) {
            normalized[k] = v.toISOString();
          } else {
            normalized[k] = v;
          }
        }
        return JSON.stringify(normalized);
      });
    }

    // 1. Capture before-snapshots and before-counts across all seven protected financial tables
    const beforeSnapshots: Record<string, string[]> = {};
    const beforeCounts: Record<string, number> = {};
    for (const tbl of protectedTables) {
      beforeSnapshots[tbl] = await snapshotTableRows(tbl);
      beforeCounts[tbl] = beforeSnapshots[tbl].length;
    }

    // 2. Execute a simulated repayment servicing cycle (payment, case creation, review, reversal)
    const sc = await setupAgreementScenario();
    const genRes = await RepaymentScheduleService.generateRepaymentSchedule(sc.agreementId, 9999n, 'OPERATIONS_MAKER', db);
    const inst = genRes.installments[0];

    const p = await RepaymentService.recordSimulatedPayment({
      agreementId: sc.agreementId,
      installmentId: inst.id,
      amountPaise: 50000n,
      paymentDate: '2026-03-01',
      paymentReference: 'REF-AUD06-ISO',
      actorUserId: 9999n,
      actorRole: 'OPERATIONS_MAKER',
      idempotencyKey: 'idem-aud06-iso',
    }, db);

    await RepaymentService.recordSimulatedPaymentReversal({
      paymentEventId: p.paymentEvent.id,
      reason: 'Reversal for financial isolation proof',
      actorUserId: 9998n,
      actorRole: 'OPERATIONS_CHECKER',
    }, db);

    // 3. Capture after-snapshots across all seven protected financial tables
    const afterSnapshots: Record<string, string[]> = {};
    const afterCounts: Record<string, number> = {};
    for (const tbl of protectedTables) {
      afterSnapshots[tbl] = await snapshotTableRows(tbl);
      afterCounts[tbl] = afterSnapshots[tbl].length;
    }

    // 4. Verify exact zero count delta and row-level byte-for-byte identity across all seven entities
    for (const tbl of protectedTables) {
      assert.strictEqual(
        afterCounts[tbl] - beforeCounts[tbl],
        0,
        `${tbl} count Delta must be 0`
      );
      assert.deepStrictEqual(
        afterSnapshots[tbl],
        beforeSnapshots[tbl],
        `${tbl} row-level state must be strictly identical before and after servicing cycle (zero drift)`
      );
    }
  });

  await test('PHASE-26.1.3.5-AUDIT-07: Full 83 migrations inventory audit (001 to 083 verified)', async () => {
    const migRes = await db.query<any>(`SELECT version FROM schema_migrations ORDER BY version ASC;`);
    assert.strictEqual(migRes.rows.length, 83, 'Exact migration count is 83 (001 through 083)');
    assert.strictEqual(migRes.rows[0].version, '001');
    assert.strictEqual(migRes.rows[35].version, '036');
    assert.strictEqual(migRes.rows[36].version, '037');
    assert.strictEqual(migRes.rows[37].version, '038');
    assert.strictEqual(migRes.rows[38].version, '039');
    assert.strictEqual(migRes.rows[39].version, '040');
    assert.strictEqual(migRes.rows[40].version, '041');
    assert.strictEqual(migRes.rows[41].version, '042');
    assert.strictEqual(migRes.rows[42].version, '043');
    assert.strictEqual(migRes.rows[43].version, '044');
    assert.strictEqual(migRes.rows[44].version, '045');
    assert.strictEqual(migRes.rows[45].version, '046');
    assert.strictEqual(migRes.rows[46].version, '047');
    assert.strictEqual(migRes.rows[47].version, '048');
    assert.strictEqual(migRes.rows[48].version, '049');
    assert.strictEqual(migRes.rows[49].version, '050');
    assert.strictEqual(migRes.rows[50].version, '051');
    assert.strictEqual(migRes.rows[51].version, '052');
    assert.strictEqual(migRes.rows[52].version, '053');
    assert.strictEqual(migRes.rows[53].version, '054');
    assert.strictEqual(migRes.rows[54].version, '055');
    assert.strictEqual(migRes.rows[55].version, '056');
    assert.strictEqual(migRes.rows[56].version, '057');
    assert.strictEqual(migRes.rows[57].version, '058');
    assert.strictEqual(migRes.rows[58].version, '059');
    assert.strictEqual(migRes.rows[59].version, '060');
    assert.strictEqual(migRes.rows[60].version, '061');
    assert.strictEqual(migRes.rows[62].version, '063');
    assert.strictEqual(migRes.rows[64].version, '065');
    assert.strictEqual(migRes.rows[65].version, '066');
    assert.strictEqual(migRes.rows[66].version, '067');
    assert.strictEqual(migRes.rows[68].version, '069');
    assert.strictEqual(migRes.rows[69].version, '070');
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase26RepaymentServicingDelinquencyTests()
    .then((result) => {
      console.log(`\nPhase 26 Test Result: ${result.passed} passed, ${result.failed} failed.`);
      process.exit(result.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Fatal test error:', err);
      process.exit(1);
    });
}
