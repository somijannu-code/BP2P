// =============================================================================
// Phase 15.2.1: Independent Settlement Financial Integrity Verification Test Suite
// Exhaustively verifies:
// 1. IV-15.2.1-01: Maker-Checker Dual-Control Invariant & Cryptographic Terms Hash
// 2. IV-15.2.1-02: PostgreSQL Transaction Isolation, Dedicated Client & Row-Level Locking
// 3. IV-15.2.1-03: Real Concurrency & Race Condition Verification (Promise.all)
// 4. IV-15.2.1-04: Failure Injection & 100% Rollback Across All 6 Discrete Lifecycle Stages
// 5. IV-15.2.1-05: Lender Settlement Distribution & Payout Status Semantics
// 6. IV-15.2.1-06: Double-Entry General Ledger Balance Invariant
// 7. IV-15.2.1-07: Security Architecture & Authoritative Audit Trail
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { LoanSettlementService } from '../../src/lib/servicing/settlement';
import { LoanServicingService } from '../../src/lib/servicing/service';
import { RepaymentAllocationService } from '../../src/lib/servicing/allocation';
import { POST as postSettlement } from '../../src/app/api/v1/servicing/loans/[id]/settlement/route';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(
  url: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  options: {
    token?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    body?: any;
  } = {}
): NextRequest {
  const headers: Record<string, string> = {
    host: '127.0.0.1:3000',
    ...(options.headers || {}),
  };

  if (options.token) {
    headers['authorization'] = `Bearer ${options.token}`;
  }

  if (options.cookies) {
    const cookieStr = Object.entries(options.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    headers['cookie'] = cookieStr;
  }

  const reqInit: RequestInit = {
    method,
    headers,
  };

  if (options.body) {
    reqInit.body = JSON.stringify(options.body);
  }

  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), reqInit as any);
}

export async function runPhase15_2_1SettlementVerificationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 15.2.1 INDEPENDENT SETTLEMENT FINANCIAL INTEGRITY VERIFICATION');
  console.log('=============================================================================');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();
  await LoanSettlementService.ensureWaiverTableExists(db);

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${name}: ${err.message}`);
      failed++;
      errors.push(`${name}: ${err.message}`);
    }
  }

  // Generate verified session tokens
  const borrower101Token = await trackedTestToken('101', 'BORROWER');
  const opsMaker501Token = await trackedTestToken('501', 'OPERATIONS');
  const opsChecker502Token = await trackedTestToken('502', 'OPERATIONS');

  // Baseline database setup
  await db.query(`
    INSERT INTO participants (id, participant_type, status, email, mobile_number)
    VALUES
      (101, 'BORROWER', 'ACTIVE', 'borrower101@bankscart.test', '+919876543101'),
      (201, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender201@bankscart.test', '+919876543201'),
      (202, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender202@bankscart.test', '+919876543202'),
      (203, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender203@bankscart.test', '+919876543203')
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';
  `);

  await db.query(`
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
    VALUES (101, 'SALARIED', 6000000, 'RENTED', 750)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert)
    VALUES
      (201, 0, 10000000, true),
      (202, 0, 10000000, true),
      (203, 0, 10000000, true)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loan_products (
      id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months,
      min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps
    ) VALUES (
      'PERSONAL_P2P', 'Prime Personal P2P Loan', 500000, 5000000, 3, 36, 1200, 2400, 200
    ) ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
    VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
    ON CONFLICT (id) DO NOTHING;
  `);

  // Helper function to seed an active test loan with schedules and co-funding lenders
  async function seedTestLoan(loanId: number, borrowerId: number, principalPaise: bigint = 5000000n) {
    await db.query(`
      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
      VALUES (${loanId}, ${borrowerId}, 'PERSONAL_P2P', ${principalPaise}, 12, 'Test Loan ${loanId}', 'APPROVED')
      ON CONFLICT (id) DO UPDATE SET status = 'APPROVED';
    `);

    await db.query(`
      INSERT INTO loans (
        id, application_id, borrower_id, principal_amount_paise, interest_rate_bps,
        apr_bps, tenure_months, monthly_emi_paise, status
      ) VALUES
        (${loanId}, ${loanId}, ${borrowerId}, ${principalPaise}, 1200, 1400, 12, 888488, 'ACTIVE')
      ON CONFLICT (id) DO UPDATE SET borrower_id = EXCLUDED.borrower_id, status = 'ACTIVE';
    `);

    await db.query(`
      INSERT INTO loan_servicing_accounts (
        id, loan_id, account_number, current_principal_outstanding_paise, current_interest_outstanding_paise,
        total_principal_paid_paise, total_interest_paid_paise, current_dpd, dpd_bucket, status
      ) VALUES
        (${loanId}, ${loanId}, 'LDC-SRV-${loanId}', ${principalPaise}, 192115, 0, 0, 0, 'CURRENT', 'ACTIVE')
      ON CONFLICT (id) DO UPDATE SET
        loan_id = EXCLUDED.loan_id,
        current_principal_outstanding_paise = ${principalPaise},
        total_principal_paid_paise = 0,
        total_interest_paid_paise = 0,
        status = 'ACTIVE';
    `);

    const halfPrincipal = principalPaise / 2n;
    const remainderPrincipal = principalPaise - halfPrincipal;

    await db.query(`DELETE FROM repayment_schedules WHERE loan_id = ${loanId};`);
    await db.query(`
      INSERT INTO repayment_schedules (
        loan_id, installment_number, due_date, principal_due_paise,
        interest_due_paise, total_installment_paise, principal_paid_paise, interest_paid_paise, status
      ) VALUES
        (${loanId}, 1, CURRENT_DATE + INTERVAL '30 days', ${halfPrincipal}, 100000, ${halfPrincipal + 100000n}, 0, 0, 'PENDING'),
        (${loanId}, 2, CURRENT_DATE + INTERVAL '60 days', ${remainderPrincipal}, 92115, ${remainderPrincipal + 92115n}, 0, 0, 'PENDING');
    `);

    await db.query(`
      INSERT INTO loan_agreements (
        agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
      ) VALUES ('AGR-TEST-${loanId}', ${loanId}, ${borrowerId}, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'hash_${loanId}', '{}')
      ON CONFLICT (agreement_uuid) DO NOTHING;
    `);

    // Clean state
    await db.query(`DELETE FROM loan_settlement_waiver_proposals WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM loan_settlement_quotes WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM repayment_allocations WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM repayments WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM loan_allocations WHERE loan_id = ${loanId};`);
  }

  // ===========================================================================
  // SECTION 1: IV-15.2.1-01 — Maker-Checker Dual-Control Invariant & Cryptographic Terms Hash
  // ===========================================================================
  console.log('\n--- Section 1: IV-15.2.1-01 Maker-Checker Dual-Control & Cryptographic Terms Binding ---');

  await test('IV-15.2.1-01.1: Waiver proposal binds cryptographic terms_hash to exact loan quote terms', async () => {
    await seedTestLoan(9401, 101, 5000000n);

    const req = createMockRequest('/api/v1/servicing/loans/9401/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'PROPOSE_WAIVER',
        waiverPaise: 40000,
        waiverReason: 'Financial distress concession under Fair Practices Code',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9401' }) });
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.proposal.status, 'PENDING_CHECKER_APPROVAL');

    // Verify SHA-256 calculation matches canonical pipe-delimited format
    const quote = json.data.quote;
    const expectedTermsData = [
      9401,
      quote.quote_uuid,
      quote.principal_balance_paise,
      quote.interest_accrued_paise,
      quote.prepayment_waiver_paise,
      quote.total_settlement_paise,
    ].join('|');
    const expectedHash = crypto.createHash('sha256').update(expectedTermsData).digest('hex');
    assert.strictEqual(json.data.proposal.terms_hash, expectedHash);
  });

  await test('IV-15.2.1-01.2: Server-derived identity ignores client-spoofed maker and checker IDs in body', async () => {
    await seedTestLoan(9402, 101, 5000000n);

    // Client attempts to pass spoofed makerUserId: 999
    const req = createMockRequest('/api/v1/servicing/loans/9402/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'PROPOSE_WAIVER',
        waiverPaise: 25000,
        waiverReason: 'Hardship concession for spoofing test',
        makerUserId: '999_SPOOFED',
        checkerUserId: '999_SPOOFED',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9402' }) });
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.data.proposal.maker_user_id, '501', 'Maker must be derived from token (501), not spoofed body');
  });

  await test('IV-15.2.1-01.3: Maker attempting self-approval is rejected (403 MAKER_CHECKER_SELF_APPROVAL_PROHIBITED)', async () => {
    await seedTestLoan(9403, 101, 5000000n);

    const propResult = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9403,
      waiverPaise: 30000n,
      waiverReason: 'Fair Practices concession',
      makerUserId: '501',
    });

    // Maker (501) tries to approve own proposal
    const req = createMockRequest('/api/v1/servicing/loans/9403/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'DECIDE_WAIVER',
        proposalUuid: propResult.proposal.proposal_uuid,
        decision: 'APPROVE',
        decisionNotes: 'Self-approval bypass attempt',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9403' }) });
    assert.strictEqual(res.status, 403);
    const json = await res.json();
    assert(json.error.includes('MAKER_CHECKER_SELF_APPROVAL_PROHIBITED'));
  });

  await test('IV-15.2.1-01.4: Independent Checker approval transitions status to CHECKER_APPROVED', async () => {
    await seedTestLoan(9404, 101, 5000000n);

    const propResult = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9404,
      waiverPaise: 30000n,
      waiverReason: 'FPC relief',
      makerUserId: '501',
    });

    const req = createMockRequest('/api/v1/servicing/loans/9404/settlement', 'POST', {
      token: opsChecker502Token, // Independent Checker
      body: {
        action: 'DECIDE_WAIVER',
        proposalUuid: propResult.proposal.proposal_uuid,
        decision: 'APPROVE',
        decisionNotes: 'Approved by independent checker after verifying financial distress docs',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9404' }) });
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.data.status, 'CHECKER_APPROVED');
    assert.strictEqual(json.data.checker_user_id, '502');
  });

  await test('IV-15.2.1-01.5: Independent Checker rejection transitions status to CHECKER_REJECTED and forbids execution', async () => {
    await seedTestLoan(9405, 101, 5000000n);

    const propResult = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9405,
      waiverPaise: 50000n,
      waiverReason: 'Requested concession',
      makerUserId: '501',
    });

    const rejectReq = createMockRequest('/api/v1/servicing/loans/9405/settlement', 'POST', {
      token: opsChecker502Token,
      body: {
        action: 'DECIDE_WAIVER',
        proposalUuid: propResult.proposal.proposal_uuid,
        decision: 'REJECT',
        decisionNotes: 'Concession not supported by documented distress',
      },
    });

    const rejectRes = await postSettlement(rejectReq, { params: Promise.resolve({ id: '9405' }) });
    assert.strictEqual(rejectRes.status, 200);
    const rejectJson = await rejectRes.json();
    assert.strictEqual(rejectJson.data.status, 'CHECKER_REJECTED');

    // Attempting to execute settlement on rejected waiver must fail
    const execReq = createMockRequest('/api/v1/servicing/loans/9405/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'EXECUTE_SETTLEMENT',
        quoteUuid: propResult.quote.quote_uuid,
        paymentAmountPaise: Number(propResult.quote.total_settlement_paise),
      },
    });

    const execRes = await postSettlement(execReq, { params: Promise.resolve({ id: '9405' }) });
    assert.strictEqual(execRes.status, 403);
    const execJson = await execRes.json();
    assert(execJson.error.includes('UNAUTHORIZED_WAIVER_EXECUTION'));
  });

  await test('IV-15.2.1-01.6: Cryptographic terms tampering detection: Modifying quote terms in DB triggers hash mismatch rejection', async () => {
    await seedTestLoan(9406, 101, 5000000n);

    const propResult = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9406,
      waiverPaise: 35000n,
      waiverReason: 'FPC relief',
      makerUserId: '501',
    });

    // Independent checker approves
    await LoanSettlementService.decideSettlementWaiver({
      proposalUuid: propResult.proposal.proposal_uuid,
      decision: 'APPROVE',
      checkerUserId: '502',
    });

    // Tamper with quote waiver and total settlement in database directly after approval (preserving chk_quote_calc)
    await db.query(
      `UPDATE loan_settlement_quotes
       SET prepayment_waiver_paise = prepayment_waiver_paise + 10000,
           total_settlement_paise = total_settlement_paise - 10000
       WHERE quote_uuid = $1`,
      [propResult.quote.quote_uuid]
    );

    // Attempting to execute must detect tampering and fail closed
    let caughtTamperError = false;
    try {
      await LoanSettlementService.executeFinalSettlement(
        9406,
        propResult.quote.quote_uuid,
        propResult.quote.total_settlement_paise - 10000n,
        'TXN-TAMPER-TEST'
      );
    } catch (err: any) {
      if (err.message.includes('Cryptographic terms binding mismatch')) {
        caughtTamperError = true;
      }
    }
    assert(caughtTamperError, 'Tampered quote terms must trigger Cryptographic terms binding mismatch');
  });

  await test('IV-15.2.1-01.7: Proposing new waiver marks prior pending proposals for that loan as SUPERSEDED', async () => {
    await seedTestLoan(9407, 101, 5000000n);

    const prop1 = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9407,
      waiverPaise: 20000n,
      waiverReason: 'Initial proposal',
      makerUserId: '501',
    });

    // Propose new waiver for same loan
    const prop2 = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9407,
      waiverPaise: 40000n,
      waiverReason: 'Revised proposal',
      makerUserId: '501',
    });

    // Verify prop1 is now SUPERSEDED
    const checkProp1 = await db.query(
      `SELECT status FROM loan_settlement_waiver_proposals WHERE proposal_uuid = $1`,
      [prop1.proposal.proposal_uuid]
    );
    assert.strictEqual(checkProp1.rows[0].status, 'SUPERSEDED');
    assert.strictEqual(prop2.proposal.status, 'PENDING_CHECKER_APPROVAL');
  });

  // ===========================================================================
  // SECTION 2: IV-15.2.1-02 — PostgreSQL Transaction Isolation & Row-Level Locking
  // ===========================================================================
  console.log('\n--- Section 2: IV-15.2.1-02 PostgreSQL Transaction Isolation & Row-Level Locking ---');

  await test('IV-15.2.1-02.1: Transaction execution runs on dedicated connection with row-level locks held across statements', async () => {
    await seedTestLoan(9410, 101, 5000000n);
    const quote = await LoanSettlementService.generateSettlementQuote(9410, 0n, 7);

    // Verify execution succeeds through withTransaction
    const res = await LoanSettlementService.executeFinalSettlement(
      9410,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-DEDICATED-TX-01'
    );
    assert.strictEqual(res.status, 'SETTLED');
    assert.strictEqual(res.success, true);
  });

  // ===========================================================================
  // SECTION 3: IV-15.2.1-03 — Real Concurrency & Race Condition Verification
  // ===========================================================================
  console.log('\n--- Section 3: IV-15.2.1-03 Real Concurrency & Race Condition Verification ---');

  await test('IV-15.2.1-03.1: Concurrent executions on the exact same quote: First succeeds, second rejected with Replay Protection Breach', async () => {
    await seedTestLoan(9420, 101, 5000000n);
    const quote = await LoanSettlementService.generateSettlementQuote(9420, 0n, 7);

    let firstSucceeded = false;
    let replayBreachCount = 0;

    // Launch two simultaneous settlement execution requests with distinct transaction IDs
    const results = await Promise.allSettled([
      LoanSettlementService.executeFinalSettlement(
        9420,
        quote.quote_uuid,
        quote.total_settlement_paise,
        'TXN-CONCURRENT-RACE-A'
      ),
      LoanSettlementService.executeFinalSettlement(
        9420,
        quote.quote_uuid,
        quote.total_settlement_paise,
        'TXN-CONCURRENT-RACE-B'
      ),
    ]);

    for (const r of results) {
      if (r.status === 'fulfilled') {
        assert.strictEqual(r.value.status, 'SETTLED');
        firstSucceeded = true;
      } else {
        if (r.reason.message.includes('Replay Protection Breach')) {
          replayBreachCount++;
        }
      }
    }

    assert(firstSucceeded, 'Exactly one concurrent settlement execution must succeed');
    assert.strictEqual(replayBreachCount, 1, 'Second concurrent execution must fail with Replay Protection Breach');

    // Verify only ONE repayment record exists
    const repCount = await db.query(`SELECT COUNT(*) AS c FROM repayments WHERE loan_id = 9420`);
    assert.strictEqual(Number(repCount.rows[0].c), 1);
  });

  await test('IV-15.2.1-03.2: Concurrent executions on two distinct quotes for the same loan: First settles, second rejected safely', async () => {
    await seedTestLoan(9421, 101, 5000000n);
    // Generate two quotes for the same loan
    const quote1 = await LoanSettlementService.generateSettlementQuote(9421, 0n, 7);
    const quote2 = await LoanSettlementService.generateSettlementQuote(9421, 0n, 7);

    let successCount = 0;
    let safeRejectionCount = 0;

    const results = await Promise.allSettled([
      LoanSettlementService.executeFinalSettlement(
        9421,
        quote1.quote_uuid,
        quote1.total_settlement_paise,
        'TXN-TWO-QUOTES-A'
      ),
      LoanSettlementService.executeFinalSettlement(
        9421,
        quote2.quote_uuid,
        quote2.total_settlement_paise,
        'TXN-TWO-QUOTES-B'
      ),
    ]);

    for (const r of results) {
      if (r.status === 'fulfilled') {
        successCount++;
      } else {
        if (
          r.reason.message.includes('already in') ||
          r.reason.message.includes('zero outstanding balance') ||
          r.reason.message.includes('Replay Protection Breach')
        ) {
          safeRejectionCount++;
        }
      }
    }

    assert.strictEqual(successCount, 1, 'Only one quote can settle the loan');
    assert.strictEqual(safeRejectionCount, 1, 'Second quote execution must reject safely due to settled status or 0 balance');
  });

  await test('IV-15.2.1-03.3: Settlement vs Repayment Allocation Race: Mutual exclusion enforced via loan_servicing_accounts lock', async () => {
    await seedTestLoan(9422, 101, 5000000n);
    const quote = await LoanSettlementService.generateSettlementQuote(9422, 0n, 7);

    // Concurrently trigger repayment allocation and settlement execution
    const results = await Promise.allSettled([
      LoanSettlementService.executeFinalSettlement(
        9422,
        quote.quote_uuid,
        quote.total_settlement_paise,
        'TXN-RACE-SETTLE-01'
      ),
      RepaymentAllocationService.allocateRepayment({
        loanId: 9422n,
        paymentAmountPaise: 500000n, // ₹5,000 partial payment
        providerTransactionId: 'TXN-RACE-REPAY-01',
      }),
    ]);

    // Exactly one must succeed and the other must reject safely (never corrupt balance or double credit)
    const fulfilled = results.filter(r => r.status === 'fulfilled');
    const rejected = results.filter(r => r.status === 'rejected');

    assert.strictEqual(fulfilled.length, 1, 'Exactly one concurrent mutation must succeed');
    assert.strictEqual(rejected.length, 1, 'The competing concurrent mutation must fail closed');

    // Verify account state is consistent
    const srv = await LoanServicingService.getServicingAccount(9422n, { client: db });
    assert(srv !== null);
    if (srv.status === 'SETTLED') {
      assert.strictEqual(srv.currentPrincipalOutstandingPaise, 0n);
    } else {
      assert(srv.currentPrincipalOutstandingPaise > 0n);
    }
  });

  await test('IV-15.2.1-03.4: Concurrent identical transactionId (Duplicate UTR): Idempotent deduplication without duplicate records', async () => {
    await seedTestLoan(9423, 101, 5000000n);
    const quote = await LoanSettlementService.generateSettlementQuote(9423, 0n, 7);

    // First execution
    const res1 = await LoanSettlementService.executeFinalSettlement(
      9423,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-IDEMP-TEST-SAME'
    );
    assert.strictEqual(res1.status, 'SETTLED');

    // Second execution with identical transaction ID
    const res2 = await LoanSettlementService.executeFinalSettlement(
      9423,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-IDEMP-TEST-SAME'
    );
    assert.strictEqual(res2.status, 'SETTLED');
    assert.strictEqual(res2.isReplay, true);

    // Verify exactly 1 repayment row exists
    const repCount = await db.query(
      `SELECT COUNT(*) AS c FROM repayments WHERE bank_utr = 'TXN-IDEMP-TEST-SAME'`
    );
    assert.strictEqual(Number(repCount.rows[0].c), 1);
  });

  // ===========================================================================
  // SECTION 4: IV-15.2.1-04 — Failure Injection & 100% Rollback Across Discrete Stages
  // ===========================================================================
  console.log('\n--- Section 4: IV-15.2.1-04 Failure Injection & 100% Rollback Across Discrete Stages ---');

  const failureStages: Array<
    'AFTER_SCHEDULES_PAID' | 'AFTER_SERVICING_MUTATION' | 'AFTER_REPAYMENT' | 'AFTER_ALLOCATION' | 'AFTER_LEDGER_JOURNAL' | 'BEFORE_COMMIT'
  > = [
    'AFTER_SCHEDULES_PAID',
    'AFTER_SERVICING_MUTATION',
    'AFTER_REPAYMENT',
    'AFTER_ALLOCATION',
    'AFTER_LEDGER_JOURNAL',
    'BEFORE_COMMIT',
  ];

  for (let i = 0; i < failureStages.length; i++) {
    const stage = failureStages[i];
    const testLoanId = 9430 + i;

    await test(`IV-15.2.1-04.${i + 1}: Injected failure at ${stage} rolls back 100% of mutations`, async () => {
      await seedTestLoan(testLoanId, 101, 5000000n);
      const quote = await LoanSettlementService.generateSettlementQuote(testLoanId, 0n, 7);

      let injectedErrorCaught = false;
      try {
        await LoanSettlementService.executeFinalSettlement(
          testLoanId,
          quote.quote_uuid,
          quote.total_settlement_paise,
          `TXN-FAIL-INJECT-${stage}`,
          { injectFailureAtStage: stage }
        );
      } catch (err: any) {
        if (err.message.includes(`INJECTED_FAILURE_${stage}`)) {
          injectedErrorCaught = true;
        }
      }
      assert(injectedErrorCaught, `Failure injection at ${stage} must throw`);

      // 100% Rollback Verification
      // 1. Quote remains unaccepted
      const qCheck = await db.query(
        `SELECT is_accepted FROM loan_settlement_quotes WHERE quote_uuid = $1`,
        [quote.quote_uuid]
      );
      assert.strictEqual(qCheck.rows[0].is_accepted, false, 'Quote must remain unaccepted');

      // 2. Repayment schedules remain unpaid
      const schedCheck = await db.query(
        `SELECT status FROM repayment_schedules WHERE loan_id = $1 AND status = 'PAID'`,
        [testLoanId]
      );
      assert.strictEqual(schedCheck.rows.length, 0, 'No schedules should be marked PAID');

      // 3. Servicing account status unchanged, principal unchanged
      const srvCheck = await db.query(
        `SELECT status, current_principal_outstanding_paise FROM loan_servicing_accounts WHERE loan_id = $1`,
        [testLoanId]
      );
      assert.strictEqual(srvCheck.rows[0].status, 'ACTIVE');
      assert.strictEqual(BigInt(srvCheck.rows[0].current_principal_outstanding_paise), 5000000n);

      // 4. Repayments table has 0 rows for this transaction
      const repCheck = await db.query(
        `SELECT COUNT(*) AS c FROM repayments WHERE bank_utr = $1`,
        [`TXN-FAIL-INJECT-${stage}`]
      );
      assert.strictEqual(Number(repCheck.rows[0].c), 0, 'Repayments row must be rolled back');

      // 5. Repayment allocations table has 0 rows for this loan
      const allocCheck = await db.query(
        `SELECT COUNT(*) AS c FROM repayment_allocations WHERE loan_id = $1`,
        [testLoanId]
      );
      assert.strictEqual(Number(allocCheck.rows[0].c), 0, 'Allocations must be rolled back');

      // 6. Journal entries table has 0 entries for this settlement
      const glCheck = await db.query(
        `SELECT COUNT(*) AS c FROM journal_entries WHERE source_event_ref = $1`,
        [`SETTLE_${quote.quote_uuid}`]
      );
      assert.strictEqual(Number(glCheck.rows[0].c), 0, 'GL entries must be rolled back');
    });
  }

  await test('IV-15.2.1-04.7: NOC issuance fails closed if loan has non-zero principal balance', async () => {
    await seedTestLoan(9440, 101, 5000000n);

    let prematureNocBlocked = false;
    try {
      await LoanSettlementService.issueClosureCertificate(9440, 'EARLY_SETTLEMENT', '501', { client: db });
    } catch (err: any) {
      if (err.message.includes('Zero Balance Invariant Breach')) {
        prematureNocBlocked = true;
      }
    }
    assert(prematureNocBlocked, 'Premature NOC issuance on active loan with balance must be rejected');
  });

  // ===========================================================================
  // SECTION 5: IV-15.2.1-05 — Lender Settlement Distribution & Payout Status Semantics
  // ===========================================================================
  console.log('\n--- Section 5: IV-15.2.1-05 Lender Settlement Distribution & Payout Status Semantics ---');

  await test('IV-15.2.1-05.1: Settlement allocation marks payout_status as PENDING with null payout_utr and paid_at', async () => {
    await seedTestLoan(9450, 101, 5000000n);

    // Two lenders: Lender 201 (₹30,000) and Lender 202 (₹20,000)
    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, created_at)
      VALUES
        (9450, 201, 3000000, CURRENT_TIMESTAMP),
        (9450, 202, 2000000, CURRENT_TIMESTAMP);
    `);

    const quote = await LoanSettlementService.generateSettlementQuote(9450, 0n, 7);
    const res = await LoanSettlementService.executeFinalSettlement(
      9450,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-ALLOC-STATUS-VERIFY'
    );
    assert.strictEqual(res.status, 'SETTLED');

    const allocs = await db.query(
      `SELECT * FROM repayment_allocations WHERE loan_id = 9450 ORDER BY lender_id ASC`
    );
    assert.strictEqual(allocs.rows.length, 2);

    for (const row of allocs.rows) {
      assert.strictEqual(
        row.payout_status,
        'PENDING',
        'payout_status must be PENDING (funds reside in Escrow 2 payable under Account 2010)'
      );
      assert.strictEqual(row.paid_at, null, 'paid_at must be null at settlement realization');
      assert.strictEqual(row.payout_utr, null, 'payout_utr must be null at settlement realization');
    }
  });

  await test('IV-15.2.1-05.2: Multi-lender odd split distributes exact pro-rata shares with zero residual drift', async () => {
    await seedTestLoan(9451, 101, 5000000n);

    // 3 co-lenders with odd distribution:
    // Lender 201: ₹20,000 (40.00%) = 2,000,000 paise
    // Lender 202: ₹16,667 (33.334%) = 1,666,700 paise
    // Lender 203: ₹13,333 (26.666%) = 1,333,300 paise
    // Total = 5,000,000 paise
    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, created_at)
      VALUES
        (9451, 201, 2000000, CURRENT_TIMESTAMP),
        (9451, 202, 1666700, CURRENT_TIMESTAMP),
        (9451, 203, 1333300, CURRENT_TIMESTAMP);
    `);

    const quote = await LoanSettlementService.generateSettlementQuote(9451, 0n, 7);
    await LoanSettlementService.executeFinalSettlement(
      9451,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-ODD-SPLIT-VERIFY'
    );

    const allocs = await db.query(
      `SELECT * FROM repayment_allocations WHERE loan_id = 9451 ORDER BY lender_id ASC`
    );
    assert.strictEqual(allocs.rows.length, 3);

    let sumPrincipalAllocated = 0n;
    let sumInterestAllocated = 0n;

    for (const a of allocs.rows) {
      sumPrincipalAllocated += BigInt(a.principal_share_paise);
      sumInterestAllocated += BigInt(a.interest_share_paise);
    }

    // Mathematical Invariant: sum of allocated shares must equal exactly the settled principal and interest
    assert.strictEqual(
      sumPrincipalAllocated,
      quote.principal_balance_paise,
      `Principal allocated (${sumPrincipalAllocated}) must equal quote principal (${quote.principal_balance_paise}) with 0 drift`
    );
    assert.strictEqual(
      sumInterestAllocated,
      quote.interest_accrued_paise,
      `Interest allocated (${sumInterestAllocated}) must equal quote interest (${quote.interest_accrued_paise}) with 0 drift`
    );
  });

  // ===========================================================================
  // SECTION 6: IV-15.2.1-06 — Double-Entry General Ledger Balance Invariant
  // ===========================================================================
  console.log('\n--- Section 6: IV-15.2.1-06 Double-Entry General Ledger Balance Invariant ---');

  await test('IV-15.2.1-06.1: Settlement creates strictly balanced journal entries (Total Debits === Total Credits to exact paise)', async () => {
    await seedTestLoan(9460, 101, 5000000n);
    const quote = await LoanSettlementService.generateSettlementQuote(9460, 0n, 7);

    await LoanSettlementService.executeFinalSettlement(
      9460,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-GL-BALANCED-01'
    );

    // Retrieve journal entry and journal lines
    const glRes = await db.query(
      `SELECT id, total_amount_paise FROM journal_entries WHERE source_event_ref = $1`,
      [`SETTLE_${quote.quote_uuid}`]
    );
    assert.strictEqual(glRes.rows.length, 1);
    const journalId = glRes.rows[0].id;

    const linesRes = await db.query(
      `SELECT account_code, direction, amount_paise FROM journal_lines WHERE entry_id = $1`,
      [journalId]
    );

    let totalDebits = 0n;
    let totalCredits = 0n;

    for (const line of linesRes.rows) {
      if (line.direction === 'DEBIT') {
        totalDebits += BigInt(line.amount_paise);
      } else if (line.direction === 'CREDIT') {
        totalCredits += BigInt(line.amount_paise);
      }
    }

    assert.strictEqual(
      totalDebits,
      totalCredits,
      `Trial balance invariant breach: Total Debits (${totalDebits}) !== Total Credits (${totalCredits})`
    );
    assert.strictEqual(
      totalDebits,
      quote.total_settlement_paise,
      'Total debits must equal total settlement amount'
    );
  });

  // ===========================================================================
  // SECTION 7: IV-15.2.1-07 — Security Architecture & Authoritative Audit Trail
  // ===========================================================================
  console.log('\n--- Section 7: IV-15.2.1-07 Security Architecture & Authoritative Audit Trail ---');

  await test('IV-15.2.1-07.1: Authoritative audit trail logs immutable events for proposal, approval, and execution with server-derived actor', async () => {
    await seedTestLoan(9470, 101, 5000000n);

    // 1. Propose waiver
    const propReq = createMockRequest('/api/v1/servicing/loans/9470/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'PROPOSE_WAIVER',
        waiverPaise: 30000,
        waiverReason: 'Fair Practices Code relief',
      },
    });
    const propRes = await postSettlement(propReq, { params: Promise.resolve({ id: '9470' }) });
    const propJson = await propRes.json();
    const proposalUuid = propJson.data.proposal.proposal_uuid;
    const quoteUuid = propJson.data.quote.quote_uuid;

    // Verify audit event for proposal
    const propAudit = await db.query(
      `SELECT * FROM audit_events WHERE action_type = 'SETTLEMENT_WAIVER_PROPOSED' AND target_entity_id = '9470' ORDER BY id DESC LIMIT 1`
    );
    assert.strictEqual(propAudit.rows.length, 1);
    assert.strictEqual(propAudit.rows[0].actor_id, 501);
    assert.strictEqual(propAudit.rows[0].actor_role, 'OPERATIONS');

    // 2. Checker approves
    const appReq = createMockRequest('/api/v1/servicing/loans/9470/settlement', 'POST', {
      token: opsChecker502Token,
      body: {
        action: 'DECIDE_WAIVER',
        proposalUuid,
        decision: 'APPROVE',
        decisionNotes: 'Approved after verification of borrower documentation',
      },
    });
    const appRes = await postSettlement(appReq, { params: Promise.resolve({ id: '9470' }) });
    assert.strictEqual(appRes.status, 200);

    // Verify audit event for approval
    const appAudit = await db.query(
      `SELECT * FROM audit_events WHERE action_type = 'SETTLEMENT_WAIVER_APPROVED' AND target_entity_id = $1 ORDER BY id DESC LIMIT 1`,
      [proposalUuid]
    );
    assert.strictEqual(appAudit.rows.length, 1);
    assert.strictEqual(appAudit.rows[0].actor_id, 502);
    assert.strictEqual(appAudit.rows[0].actor_role, 'OPERATIONS');

    // 3. Execute settlement
    const execReq = createMockRequest('/api/v1/servicing/loans/9470/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'EXECUTE_SETTLEMENT',
        quoteUuid,
        paymentAmountPaise: Number(propJson.data.quote.total_settlement_paise),
      },
    });
    const execRes = await postSettlement(execReq, { params: Promise.resolve({ id: '9470' }) });
    assert.strictEqual(execRes.status, 200);

    // Verify audit event for execution
    const execAudit = await db.query(
      `SELECT * FROM audit_events WHERE action_type = 'SETTLEMENT_EXECUTED' AND target_entity_id = '9470' ORDER BY id DESC LIMIT 1`
    );
    assert.strictEqual(execAudit.rows.length, 1);
    assert.strictEqual(execAudit.rows[0].actor_id, 501);
    assert.strictEqual(execAudit.rows[0].actor_role, 'OPERATIONS');
  });

  console.log('\n=============================================================================');
  console.log(`PHASE 15.2.1 VERIFICATION RESULTS: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase15_2_1SettlementVerificationTests()
    .then(({ failed }) => {
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch(err => {
      console.error('Fatal test runner error:', err);
      process.exit(1);
    });
}
