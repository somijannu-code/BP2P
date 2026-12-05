// =============================================================================
// Phase 15.2: Settlement Financial Integrity Verification Test Suite
// Verifies:
// 1. DEF-15.2-01: Maker-Checker Settlement Waiver Dual Control & Cryptographic Terms Binding
// 2. DEF-15.2-02: Atomic Settlement Execution, Row-Level Locking & Replay Protection
// 3. DEF-15.2-03: Pro-Rata Lender Distribution (Zero Residual Drift) & Balanced Double-Entry GL
// =============================================================================

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { LoanSettlementService } from '../../src/lib/servicing/settlement';
import { LoanServicingService } from '../../src/lib/servicing/service';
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

export async function runPhase15_2SettlementTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 15.2 SETTLEMENT FINANCIAL INTEGRITY REMEDIATION TESTS');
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
  const borrower102Token = await trackedTestToken('102', 'BORROWER');
  const lender201Token = await trackedTestToken('201', 'LENDER');
  const opsMaker501Token = await trackedTestToken('501', 'OPERATIONS');
  const opsChecker502Token = await trackedTestToken('502', 'OPERATIONS');

  // Baseline database setup for Phase 15.2 tests
  await db.query(`
    INSERT INTO participants (id, participant_type, status, email, mobile_number)
    VALUES
      (101, 'BORROWER', 'ACTIVE', 'borrower101@bankscart.test', '+919876543101'),
      (102, 'BORROWER', 'ACTIVE', 'borrower102@bankscart.test', '+919876543102'),
      (201, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender201@bankscart.test', '+919876543201'),
      (202, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender202@bankscart.test', '+919876543202'),
      (203, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender203@bankscart.test', '+919876543203')
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';
  `);

  await db.query(`
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
    VALUES
      (101, 'SALARIED', 6000000, 'RENTED', 750),
      (102, 'SALARIED', 6000000, 'RENTED', 750)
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

  // Ensure test loan products and agreements exist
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
  async function seedTestLoan(loanId: number, borrowerId: number, principalPaise: bigint = 10000000n) {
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

    // Ensure clean state for settlement quotes, proposals, allocations, and repayments
    await db.query(`DELETE FROM loan_settlement_waiver_proposals WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM loan_settlement_quotes WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM repayment_allocations WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM repayments WHERE loan_id = ${loanId};`);
    await db.query(`DELETE FROM loan_allocations WHERE loan_id = ${loanId};`);
  }

  // ===========================================================================
  // SECTION 1: DEF-15.2-01 — Maker-Checker Waiver Dual Control & Cryptographic Terms Binding
  // ===========================================================================
  console.log('\n--- Section 1: DEF-15.2-01 Maker-Checker Waiver Approval Tests ---');

  await test('DEF-15.2-01.1: Maker proposing a settlement waiver creates proposal in PENDING_CHECKER_APPROVAL with terms_hash', async () => {
    await seedTestLoan(9101, 101);

    const req = createMockRequest('/api/v1/servicing/loans/9101/settlement', 'POST', {
      token: opsMaker501Token,
      body: {
        action: 'PROPOSE_WAIVER',
        waiverPaise: 50000, // ₹500 concession
        waiverReason: 'Financial distress settlement under Fair Practices Code',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9101' }) });
    assert.strictEqual(res.status, 200, 'Maker proposing waiver must return 200');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert(json.data.quote, 'Quote must be returned');
    assert(json.data.proposal, 'Proposal must be returned');

    const proposal = json.data.proposal;
    assert.strictEqual(proposal.status, 'PENDING_CHECKER_APPROVAL', 'Initial status must be PENDING_CHECKER_APPROVAL');
    assert.strictEqual(proposal.maker_user_id, '501', 'Maker user ID must match session user ID');
    assert.strictEqual(proposal.checker_user_id, null, 'Checker user ID must initially be null');
    assert.strictEqual(proposal.terms_hash.length, 64, 'terms_hash must be a valid 64-char SHA-256 hash');
    assert.strictEqual(BigInt(proposal.proposed_waiver_paise), 50000n);
  });

  await test('DEF-15.2-01.2: Maker attempting self-approval is rejected (403 MAKER_CHECKER_SELF_APPROVAL_PROHIBITED)', async () => {
    // Look up the pending proposal for 9101
    const propRes = await db.query(
      `SELECT proposal_uuid FROM loan_settlement_waiver_proposals WHERE loan_id = 9101 AND status = 'PENDING_CHECKER_APPROVAL' LIMIT 1`
    );
    assert(propRes.rows.length > 0, 'Pending proposal must exist');
    const proposalUuid = propRes.rows[0].proposal_uuid;

    // Maker '501' attempts to approve their own proposal
    const req = createMockRequest('/api/v1/servicing/loans/9101/settlement', 'POST', {
      token: opsMaker501Token, // Same user (501)
      body: {
        action: 'DECIDE_WAIVER',
        proposalUuid,
        decision: 'APPROVE',
        decisionNotes: 'Self-approval attempt',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9101' }) });
    assert.strictEqual(res.status, 403, 'Self-approval must return 403');
    const json = await res.json();
    assert.strictEqual(json.code, 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED');
  });

  await test('DEF-15.2-01.3: Settlement execution blocked while waiver is PENDING_CHECKER_APPROVAL (403 UNAUTHORIZED_WAIVER_EXECUTION)', async () => {
    const quoteRes = await db.query(
      `SELECT quote_uuid, total_settlement_paise FROM loan_settlement_quotes WHERE loan_id = 9101 LIMIT 1`
    );
    const { quote_uuid, total_settlement_paise } = quoteRes.rows[0];

    // Borrower attempts to execute unapproved waiver settlement
    const req = createMockRequest('/api/v1/servicing/loans/9101/settlement', 'POST', {
      token: borrower101Token,
      body: {
        action: 'EXECUTE_SETTLEMENT',
        quoteUuid: quote_uuid,
        paymentAmountPaise: total_settlement_paise,
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9101' }) });
    assert.strictEqual(res.status, 403, 'Execution without Checker approval must return 403');
    const json = await res.json();
    assert.strictEqual(json.code, 'UNAUTHORIZED_WAIVER_EXECUTION');
  });

  await test('DEF-15.2-01.4: Independent Checker approves waiver proposal (200 CHECKER_APPROVED)', async () => {
    const propRes = await db.query(
      `SELECT proposal_uuid FROM loan_settlement_waiver_proposals WHERE loan_id = 9101 AND status = 'PENDING_CHECKER_APPROVAL' LIMIT 1`
    );
    const proposalUuid = propRes.rows[0].proposal_uuid;

    // Independent Checker '502' reviews and approves
    const req = createMockRequest('/api/v1/servicing/loans/9101/settlement', 'POST', {
      token: opsChecker502Token, // Distinct user (502 !== 501)
      body: {
        action: 'DECIDE_WAIVER',
        proposalUuid,
        decision: 'APPROVE',
        decisionNotes: 'Concession approved per credit committee delegation guidelines',
      },
    });

    const res = await postSettlement(req, { params: Promise.resolve({ id: '9101' }) });
    assert.strictEqual(res.status, 200, 'Independent Checker approval must return 200');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.status, 'CHECKER_APPROVED');
    assert.strictEqual(json.data.checker_user_id, '502');
    assert(json.data.decided_at, 'decided_at timestamp must be recorded');
  });

  await test('DEF-15.2-01.5: Checker rejection sets status to CHECKER_REJECTED and prevents execution', async () => {
    await seedTestLoan(9102, 102);

    // 1. Maker proposes waiver
    const prop = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9102,
      waiverPaise: 40000n,
      waiverReason: 'Requesting concession',
      makerUserId: '501',
    });

    // 2. Checker rejects
    const decided = await LoanSettlementService.decideSettlementWaiver({
      proposalUuid: prop.proposal.proposal_uuid,
      decision: 'REJECT',
      checkerUserId: '502',
      decisionNotes: 'Concession denied: borrower cashflow adequate',
    });
    assert.strictEqual(decided.status, 'CHECKER_REJECTED');

    // 3. Attempt execution against rejected quote
    let executionBlocked = false;
    try {
      await LoanSettlementService.executeFinalSettlement(
        9102,
        prop.quote.quote_uuid,
        prop.quote.total_settlement_paise,
        'TXN-REJECT-TEST'
      );
    } catch (err: any) {
      if (err.message.includes('UNAUTHORIZED_WAIVER_EXECUTION') || err.message.includes('CHECKER_REJECTED')) {
        executionBlocked = true;
      }
    }
    assert(executionBlocked, 'Settlement execution must fail closed when waiver proposal is rejected');
  });

  await test('DEF-15.2-01.6: Cryptographic terms binding detects terms tampering (403 terms hash mismatch)', async () => {
    await seedTestLoan(9103, 101);

    // 1. Maker proposes waiver of ₹200 (20,000 paise)
    const { quote, proposal } = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9103,
      waiverPaise: 20000n,
      waiverReason: '₹200 concession',
      makerUserId: '501',
    });

    // 2. Checker approves ₹200
    await LoanSettlementService.decideSettlementWaiver({
      proposalUuid: proposal.proposal_uuid,
      decision: 'APPROVE',
      checkerUserId: '502',
    });

    // 3. Attacker modifies quote in database to grant ₹500 waiver instead of approved ₹200
    await db.query(
      `UPDATE loan_settlement_quotes
       SET prepayment_waiver_paise = 50000,
           total_settlement_paise = total_settlement_paise - 30000
       WHERE quote_uuid = $1`,
      [quote.quote_uuid]
    );

    // 4. Execution attempt must be rejected due to cryptographic terms hash mismatch
    let tamperingDetected = false;
    try {
      await LoanSettlementService.executeFinalSettlement(
        9103,
        quote.quote_uuid,
        quote.total_settlement_paise - 30000n,
        'TXN-TAMPER-TEST'
      );
    } catch (err: any) {
      if (err.message.includes('Cryptographic terms binding mismatch') || err.message.includes('UNAUTHORIZED_WAIVER_EXECUTION')) {
        tamperingDetected = true;
      }
    }
    assert(tamperingDetected, 'Settlement execution must detect altered terms and fail closed');
  });

  await test('DEF-15.2-01.7: Proposing new waiver supersedes prior pending proposals for that loan', async () => {
    await seedTestLoan(9104, 101);

    // Proposal 1
    const p1 = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9104,
      waiverPaise: 10000n,
      waiverReason: 'Offer 1',
      makerUserId: '501',
    });
    assert.strictEqual(p1.proposal.status, 'PENDING_CHECKER_APPROVAL');

    // Proposal 2
    const p2 = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9104,
      waiverPaise: 20000n,
      waiverReason: 'Offer 2',
      makerUserId: '501',
    });
    assert.strictEqual(p2.proposal.status, 'PENDING_CHECKER_APPROVAL');

    // Verify Proposal 1 is now SUPERSEDED
    const checkP1 = await db.query(
      'SELECT status FROM loan_settlement_waiver_proposals WHERE proposal_uuid = $1',
      [p1.proposal.proposal_uuid]
    );
    assert.strictEqual(checkP1.rows[0].status, 'SUPERSEDED', 'Prior pending proposal must be SUPERSEDED');
  });

  // ===========================================================================
  // SECTION 2: DEF-15.2-02 — Atomic Execution, Row-Level Locking & Concurrency Protection
  // ===========================================================================
  console.log('\n--- Section 2: DEF-15.2-02 Atomic Settlement Execution & Concurrency Tests ---');

  await test('DEF-15.2-02.1: Atomicity & Rollback: Failure during execution leaves zero partial mutations', async () => {
    await seedTestLoan(9201, 101);

    // Standard payoff quote with 0 waiver
    const quote = await LoanSettlementService.generateSettlementQuote(9201, 0n, 7);

    // Intentionally pass an invalid payment amount to trigger error inside executeFinalSettlement
    let rollbackVerified = false;
    try {
      await LoanSettlementService.executeFinalSettlement(
        9201,
        quote.quote_uuid,
        quote.total_settlement_paise - 50000n, // Insufficient payment
        'TXN-FAIL-01'
      );
    } catch (err: any) {
      if (err.message.includes('insufficient')) {
        rollbackVerified = true;
      }
    }
    assert(rollbackVerified, 'Underpayment must be rejected');

    // Verify DB state remains completely unmutated:
    const qCheck = await db.query('SELECT is_accepted FROM loan_settlement_quotes WHERE quote_uuid = $1', [quote.quote_uuid]);
    assert.strictEqual(qCheck.rows[0].is_accepted, false, 'Quote must remain unaccepted');

    const srvCheck = await db.query('SELECT status, current_principal_outstanding_paise FROM loan_servicing_accounts WHERE loan_id = 9201');
    assert.strictEqual(srvCheck.rows[0].status, 'ACTIVE', 'Servicing status must remain ACTIVE');
    assert.strictEqual(BigInt(srvCheck.rows[0].current_principal_outstanding_paise), 10000000n, 'Principal balance must not be zeroed');

    const repCheck = await db.query('SELECT COUNT(*) as cnt FROM repayments WHERE loan_id = 9201');
    assert.strictEqual(Number(repCheck.rows[0].cnt), 0, 'No repayment record must be created');
  });

  await test('DEF-15.2-02.2: Row-level locking & Replay Protection: Second execution attempt fails replay check', async () => {
    await seedTestLoan(9202, 101);

    const quote = await LoanSettlementService.generateSettlementQuote(9202, 0n, 7);

    // First execution succeeds
    const res1 = await LoanSettlementService.executeFinalSettlement(
      9202,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-REPLAY-FIRST'
    );
    assert.strictEqual(res1.status, 'SETTLED');

    // Second execution with different transaction ID against the same already-accepted quote must fail
    let replayBreachDetected = false;
    try {
      await LoanSettlementService.executeFinalSettlement(
        9202,
        quote.quote_uuid,
        quote.total_settlement_paise,
        'TXN-REPLAY-SECOND'
      );
    } catch (err: any) {
      if (err.message.includes('Replay Protection Breach')) {
        replayBreachDetected = true;
      }
    }
    assert(replayBreachDetected, 'Second settlement on accepted quote must trigger Replay Protection Breach');
  });

  await test('DEF-15.2-02.3: Idempotent replay with same transactionId returns cached settlement without duplicate writes', async () => {
    await seedTestLoan(9203, 101);

    const quote = await LoanSettlementService.generateSettlementQuote(9203, 0n, 7);

    // Initial execution
    const res1 = await LoanSettlementService.executeFinalSettlement(
      9203,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-IDEMP-SAME'
    );
    assert.strictEqual(res1.status, 'SETTLED');

    // Duplicate call with exact same transactionId
    const res2 = await LoanSettlementService.executeFinalSettlement(
      9203,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-IDEMP-SAME'
    );
    assert.strictEqual(res2.isReplay, true, 'Duplicate call must be identified as replay');
    assert.strictEqual(res2.status, 'SETTLED');
    assert.strictEqual(res2.repaymentId, res1.repaymentId, 'Repayment ID must match original');

    // Verify exactly 1 repayment row exists
    const countRes = await db.query('SELECT COUNT(*) as cnt FROM repayments WHERE bank_utr = $1', ['TXN-IDEMP-SAME']);
    assert.strictEqual(Number(countRes.rows[0].cnt), 1, 'Exactly 1 repayment row must exist');
  });

  // ===========================================================================
  // SECTION 3: DEF-15.2-03 — Pro-Rata Lender Distribution & Balanced Double-Entry GL
  // ===========================================================================
  console.log('\n--- Section 3: DEF-15.2-03 Lender Settlement Distribution & Double-Entry Tests ---');

  await test('DEF-15.2-03.1: Co-funding lenders receive exact pro-rata settlement shares in repayment_allocations', async () => {
    await seedTestLoan(9301, 101, 5000000n); // ₹50,000 principal (within statutory single-lender ₹50,000 cap)

    // Seed 2 co-funding lenders:
    // Lender 201: ₹30,000 slice (60%)
    // Lender 202: ₹20,000 slice (40%)
    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES
        (9301, 201, 3000000, 'DISBURSED'),
        (9301, 202, 2000000, 'DISBURSED');
    `);

    // Standard quote: Principal = 5,000,000 paise, Interest = 192,115 paise, Waiver = 0
    const quote = await LoanSettlementService.generateSettlementQuote(9301, 0n, 7);

    const settleRes = await LoanSettlementService.executeFinalSettlement(
      9301,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-DIST-PRO-RATA'
    );

    assert.strictEqual(settleRes.status, 'SETTLED');
    assert(settleRes.allocations && settleRes.allocations.length === 2, 'Must distribute to both lenders');

    // Query repayment_allocations directly from database
    const allocRows = await db.query(
      `SELECT * FROM repayment_allocations WHERE loan_id = 9301 ORDER BY lender_id ASC`
    );
    assert.strictEqual(allocRows.rows.length, 2, 'Must create 2 repayment_allocations records');

    const l1 = allocRows.rows.find((r: any) => Number(r.lender_id) === 201);
    const l2 = allocRows.rows.find((r: any) => Number(r.lender_id) === 202);

    assert(l1 && l2, 'Both lenders must have allocations');
    assert.strictEqual(l1.payout_status, 'PENDING', 'Lender allocation must initially be PENDING payout from Escrow 2');
    assert.strictEqual(l2.payout_status, 'PENDING', 'Lender allocation must initially be PENDING payout from Escrow 2');
    assert.strictEqual(l1.paid_at, null, 'paid_at must be null prior to actual payout');
    assert.strictEqual(l2.paid_at, null, 'paid_at must be null prior to actual payout');

    // Lender 201: 60% of principal = 3,000,000 paise
    assert.strictEqual(BigInt(l1.principal_share_paise), 3000000n);
    // Lender 202: 40% of principal = 2,000,000 paise
    assert.strictEqual(BigInt(l2.principal_share_paise), 2000000n);
  });

  await test('DEF-15.2-03.2: Multi-lender odd split absorbs residual with zero drift (pShare + iShare invariant)', async () => {
    await seedTestLoan(9302, 101, 10000000n);

    // 3 co-funding lenders with odd split:
    // Lender 201: ₹33,333.33 (3333333 paise)
    // Lender 202: ₹33,333.33 (3333333 paise)
    // Lender 203: ₹33,333.34 (3333334 paise)
    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES
        (9302, 201, 3333333, 'DISBURSED'),
        (9302, 202, 3333333, 'DISBURSED'),
        (9302, 203, 3333334, 'DISBURSED');
    `);

    // Propose and approve a waiver of ₹12,345 paise
    const { quote, proposal } = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9302,
      waiverPaise: 12345n,
      waiverReason: 'Odd split test waiver',
      makerUserId: '501',
    });

    await LoanSettlementService.decideSettlementWaiver({
      proposalUuid: proposal.proposal_uuid,
      decision: 'APPROVE',
      checkerUserId: '502',
    });

    await LoanSettlementService.executeFinalSettlement(
      9302,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-ODD-SPLIT-ZERO-DRIFT'
    );

    const allocRows = await db.query(
      `SELECT * FROM repayment_allocations WHERE loan_id = 9302 ORDER BY id ASC`
    );
    assert.strictEqual(allocRows.rows.length, 3, 'All 3 lenders must have allocations');

    let sumPrincipal = 0n;
    let sumInterest = 0n;
    let sumNetPayout = 0n;

    for (const r of allocRows.rows) {
      sumPrincipal += BigInt(r.principal_share_paise);
      sumInterest += BigInt(r.interest_share_paise);
      sumNetPayout += BigInt(r.net_payout_to_lender_paise);
      assert.strictEqual(
        BigInt(r.principal_share_paise) + BigInt(r.interest_share_paise),
        BigInt(r.net_payout_to_lender_paise),
        'net_payout must exactly equal principal_share + interest_share'
      );
    }

    // Invariant 1: Sum of principal shares must exactly equal principal balance
    assert.strictEqual(sumPrincipal, quote.principal_balance_paise, 'Zero drift: sum(principal) === principal_balance_paise');

    // Invariant 2: Sum of interest shares must exactly equal interest_accrued - prepayment_waiver
    const expectedInterest = quote.interest_accrued_paise - quote.prepayment_waiver_paise;
    assert.strictEqual(sumInterest, expectedInterest, 'Zero drift: sum(interest) === net interest after waiver');

    // Invariant 3: Sum of net payouts must exactly equal total settlement paid
    assert.strictEqual(sumNetPayout, quote.total_settlement_paise, 'Zero drift: sum(net_payout) === total_settlement_paise');
  });

  await test('DEF-15.2-03.3: Settlement posts balanced double-entry GL journal entry (DEBIT 1002, CREDIT 1010, CREDIT 2010)', async () => {
    await seedTestLoan(9303, 101, 5000000n);

    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES (9303, 201, 5000000, 'DISBURSED');
    `);

    // Standard quote: Principal = 5,000,000 paise, Interest = 192,115 paise
    const quote = await LoanSettlementService.generateSettlementQuote(9303, 0n, 7);

    const settleRes = await LoanSettlementService.executeFinalSettlement(
      9303,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-GL-DOUBLE-ENTRY'
    );

    assert(settleRes.journalEntryId, 'Journal entry ID must be returned');

    // Query journal lines for this entry
    const linesRes = await db.query(
      `SELECT jl.*, je.source_event_type, je.total_amount_paise
       FROM journal_lines jl
       JOIN journal_entries je ON jl.entry_id = je.id
       WHERE je.id = $1`,
      [settleRes.journalEntryId]
    );

    assert(linesRes.rows.length >= 2, 'Journal entry must have at least 2 legs');

    let totalDebits = 0n;
    let totalCredits = 0n;
    let debit1002 = 0n;
    let credit1010 = 0n;
    let credit2010 = 0n;

    for (const line of linesRes.rows) {
      const amt = BigInt(line.amount_paise);
      if (line.direction === 'DEBIT') {
        totalDebits += amt;
        if (line.account_code === '1002') debit1002 += amt;
      } else if (line.direction === 'CREDIT') {
        totalCredits += amt;
        if (line.account_code === '1010') credit1010 += amt;
        if (line.account_code === '2010') credit2010 += amt;
      }
    }

    // Double-Entry Balance Invariant: Total Debits === Total Credits
    assert.strictEqual(totalDebits, totalCredits, 'Critical Invariant: Total Debits must equal Total Credits');
    assert.strictEqual(debit1002, quote.total_settlement_paise, 'Debit 1002 (Escrow 2) must equal total settlement paid');
    assert.strictEqual(credit1010, quote.principal_balance_paise, 'Credit 1010 (Principal) must equal remaining principal');
    assert.strictEqual(credit2010, quote.interest_accrued_paise, 'Credit 2010 (Lender Payable) must equal realized interest');
  });

  await test('DEF-15.2-03.4: Complete End-to-End Lifecycle: Proposal -> Approval -> Settlement -> Zero-Balance NOC Issue', async () => {
    await seedTestLoan(9304, 101, 5000000n); // ₹50,000 loan

    await db.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES
        (9304, 201, 3000000, 'DISBURSED'),
        (9304, 202, 2000000, 'DISBURSED');
    `);

    // 1. Propose concession of ₹100 (10,000 paise)
    const { quote, proposal } = await LoanSettlementService.proposeSettlementWaiver({
      loanId: 9304,
      waiverPaise: 10000n,
      waiverReason: 'End-to-end lifecycle concession test',
      makerUserId: '501',
    });

    // 2. Checker approves
    await LoanSettlementService.decideSettlementWaiver({
      proposalUuid: proposal.proposal_uuid,
      decision: 'APPROVE',
      checkerUserId: '502',
      decisionNotes: 'Approved for final lifecycle payoff',
    });

    // 3. Execute settlement
    const settle = await LoanSettlementService.executeFinalSettlement(
      9304,
      quote.quote_uuid,
      quote.total_settlement_paise,
      'TXN-LIFECYCLE-E2E'
    );
    assert.strictEqual(settle.status, 'SETTLED');

    // 4. Issue formal closure certificate
    const closure = await LoanSettlementService.closeLoan(9304, 'EARLY_SETTLEMENT', 'CHIEF_OPS_ADMIN');
    assert.strictEqual(closure.closure_type, 'EARLY_SETTLEMENT');
    assert.strictEqual(closure.final_ledger_reconciled, true);
    assert.strictEqual(closure.certificate_hash.length, 64);
    assert(closure.noc_document_json.certificate_id.startsWith('NOC-'));

    // 5. Verify loan status is terminal CLOSED
    const srvCheck = await LoanServicingService.getServicingAccount(9304n, { client: db });
    assert.strictEqual(srvCheck?.status, 'CLOSED');
    assert.strictEqual(srvCheck?.currentPrincipalOutstandingPaise, 0n);
  });

  console.log('\n=============================================================================');
  console.log(`PHASE 15.2 SETTLEMENT INTEGRITY RESULTS: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase15_2SettlementTests()
    .then(({ failed }) => {
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch(err => {
      console.error('Fatal test runner error:', err);
      process.exit(1);
    });
}
