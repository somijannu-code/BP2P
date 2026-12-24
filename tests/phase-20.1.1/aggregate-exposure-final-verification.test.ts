// =============================================================================
// Bankscart P2P Lending Platform — Phase 20.1.1 Test Suite
// Final Aggregate Exposure Concurrency & Double-Counting Verification
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: Cross-Platform Aggregate Borrower Limit (₹10,00,000)
//                      Paragraph 29: Maximum Permissible Loan Tenure (36 Months)
//                      Paragraph 30: Borrower Self-Certification
// Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import assert from 'node:assert';
import path from 'node:path';
import { getDb, DatabaseClient } from '../../src/db/client';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { MigrationRunner } from '../../src/db/migrate';
import { Money } from '../../src/lib/financial/money';
import { acceptedDeclarations } from '../helpers/borrower-declarations';

export async function runPhase2011AggregateExposureFinalVerificationTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 20.1.1: Final Aggregate Exposure Concurrency & Double-Counting Tests');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}`);
      console.error(err);
      errors.push(`${name}: ${err.message}`);
      failed++;
    }
  }

  const db: DatabaseClient = await getDb();

  // Run migrations to ensure up-to-date schema
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Snapshot financial ledger state for financial isolation invariants
  const initJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);
  const initMarketplaceRes = await db.query<any>('SELECT COUNT(*) as cnt FROM marketplace_listings;');
  const initMarketplace = Number(initMarketplaceRes.rows[0].cnt);

  // Seed dedicated test users for Phase 20.1.1
  const testUsers = [9601, 9602, 9603, 9604, 9605, 9606, 9607, 9608];
  for (const uid of testUsers) {
    await db.query(`
      INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
      VALUES (${uid}, 'borrower_${uid}@bankscart.test', 'hash', 'salt', 'BORROWER', true)
      ON CONFLICT (id) DO NOTHING;
    `);

    // Participant record
    await db.query(`
      INSERT INTO participants (id, participant_type, mobile_number, email, status)
      VALUES (${uid}, 'BORROWER', '981100${uid}', 'borrower_${uid}@bankscart.test', 'ACTIVE')
      ON CONFLICT (id) DO NOTHING;
    `);

    // Verification cases
    await db.query(`
      INSERT INTO verification_cases (
        id, auth_user_id, verification_type, status, input_identifier_masked, provider_name
      ) VALUES 
        (gen_random_uuid(), ${uid}, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
        (gen_random_uuid(), ${uid}, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';
    `);

    // Financial profiles base
    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), ${uid}, 'SALARIED', 'Infosys Ltd', 48,
        'IT_SOFTWARE', 15000000, 12000000, 3000000, 0,
        'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
      ) ON CONFLICT (auth_user_id) DO UPDATE
      SET p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER',
          net_monthly_income_paise = 12000000;
    `);

    // Underwriting assessment base
    const appId = `66666666-6666-6666-6666-${uid.toString().padStart(12, '0')}`;
    await db.query(`
      INSERT INTO underwriting_applications (id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome)
      VALUES ('${appId}', ${uid}, 50000000, 24, 'PERSONAL_USE', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION')
      ON CONFLICT (id) DO NOTHING;
    `);
    await db.query(`
      INSERT INTO underwriting_assessments (
        id, application_id, auth_user_id, policy_version_id, assessment_version,
        total_verified_monthly_income_paise, total_other_income_paise,
        total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
        indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
        current_disposable_income_paise, post_loan_disposable_income_paise,
        risk_classification, internal_score, score_label,
        rule_results, positive_factors, negative_factors, missing_information,
        recommendation, is_latest
      ) VALUES (
        gen_random_uuid(), '${appId}', ${uid}, 'UW_POL_2025_V1', 1,
        12000000, 0, 3000000, 0, 4500000, 2500, 6250, 9000000, 4500000,
        'LOW_RISK', 780, 'BANKSCART INTERNAL SANDBOX ASSESSMENT',
        '[]'::jsonb, '["Stable employment", "Strong disposable income"]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        'APPROVE_RECOMMENDATION', true
      );
    `);
  }

  // Seed Operations Maker and Checker
  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
    VALUES
      (9610, 'maker_2011@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9611, 'checker_2011@bankscart.test', 'hash', 'salt', 'ADMIN', true)
    ON CONFLICT (id) DO NOTHING;
  `);

  // ===========================================================================
  // 1. CONCURRENT REQUESTS WITHIN STATUTORY CAP
  // ===========================================================================
  console.log('--- 1. Concurrent Requests Within Statutory Cap Tests ---');

  await test('1.1 Concurrent requests within the cap: Request A (₹1L) and Request B (₹1L) both succeed', async () => {
    // User 9601 has declared external exposure ₹8,00,000 (headroom = ₹2,00,000)
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 80000000
      WHERE auth_user_id = 9601;
    `);

    // Initiate two concurrent draft creations of ₹1,00,000 each (Total ₹2,00,000, Combined = ₹10,00,000)
    const [draftA, draftB] = await Promise.all([
      BorrowerLoanRequestService.createDraft({
        authUserId: 9601,
        requestedAmountPaise: 10000000n, // ₹1,00,000
        requestedTenureMonths: 12,
        loanPurpose: 'HOME_IMPROVEMENT',
      }, db),
      BorrowerLoanRequestService.createDraft({
        authUserId: 9601,
        requestedAmountPaise: 10000000n, // ₹1,00,000
        requestedTenureMonths: 12,
        loanPurpose: 'EDUCATION',
      }, db),
    ]);

    assert(draftA.id, 'Draft A must be created');
    assert(draftB.id, 'Draft B must be created');
    assert.notStrictEqual(draftA.id, draftB.id, 'Drafts must have distinct IDs');

    // Verify aggregate exposure in database
    const exp = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(9601, undefined, 0n, db);
    assert.strictEqual(exp.declaredOtherP2pExposurePaise, 80000000n, 'External exposure is ₹8L');
    assert.strictEqual(exp.onPlatformActiveRequestsPaise, 20000000n, 'Active on-platform requests sum to ₹2L');
    assert.strictEqual(exp.totalProjectedP2pExposurePaise, 100000000n, 'Total projected aggregate exposure is exactly ₹10L');
    assert.strictEqual(exp.isStatutoryLimitExceeded, false, 'Statutory cap is not exceeded');
    assert.strictEqual(exp.remainingExposureHeadroomPaise, 0n, 'Remaining headroom is ₹0');
  });

  // ===========================================================================
  // 2. CONCURRENT REQUESTS EXCEEDING STATUTORY CAP (RACE PREVENTION)
  // ===========================================================================
  console.log('\n--- 2. Concurrent Requests Exceeding Statutory Cap (Race Condition Audit) ---');

  await test('2.1 Concurrent requests exceeding cap: Request A (₹1.5L) and Request B (₹1.5L) cannot both succeed', async () => {
    // User 9602 has declared external exposure ₹8,00,000 (headroom = ₹2,00,000)
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 80000000
      WHERE auth_user_id = 9602;
    `);

    // Two concurrent requests of ₹1,50,000 each:
    // If both succeeded, combined exposure would be ₹11,00,000 (> ₹10,00,000 cap)!
    const results = await Promise.allSettled([
      BorrowerLoanRequestService.createDraft({
        authUserId: 9602,
        requestedAmountPaise: 15000000n, // ₹1.5 Lakhs
        requestedTenureMonths: 12,
        loanPurpose: 'DEBT_CONSOLIDATION',
      }, db),
      BorrowerLoanRequestService.createDraft({
        authUserId: 9602,
        requestedAmountPaise: 15000000n, // ₹1.5 Lakhs
        requestedTenureMonths: 12,
        loanPurpose: 'BUSINESS_EXPANSION',
      }, db),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Invariant: Exactly one must succeed, and exactly one must fail with Statutory Limit Breach
    assert.strictEqual(fulfilled.length, 1, 'Exactly one concurrent draft creation must succeed');
    assert.strictEqual(rejected.length, 1, 'Exactly one concurrent draft creation must fail');

    const rejectionReason = (rejected[0] as PromiseRejectedResult).reason.message;
    assert(
      rejectionReason.includes('Statutory Limit Breach'),
      `Rejection must cite Statutory Limit Breach, got: ${rejectionReason}`
    );
    assert(
      rejectionReason.includes('Paragraph 27'),
      `Rejection must cite Paragraph 27, got: ${rejectionReason}`
    );

    // Verify database aggregate state
    const exp = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(9602, undefined, 0n, db);
    assert.strictEqual(exp.onPlatformActiveRequestsPaise, 15000000n, 'Only ₹1.5L on-platform request was committed');
    assert.strictEqual(exp.totalProjectedP2pExposurePaise, 95000000n, 'Total exposure is ₹9.5L (<= ₹10L)');
    assert.strictEqual(exp.isStatutoryLimitExceeded, false, 'Statutory cap was never breached');
  });

  // ===========================================================================
  // 3. SIMULTANEOUS SUBMISSIONS BYPASS PREVENTION
  // ===========================================================================
  console.log('\n--- 3. Simultaneous Submissions Race Prevention ---');

  await test('3.1 Borrower cannot bypass cap by simultaneous submissions exceeding limit', async () => {
    // User 9603 initially has external exposure ₹0
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 0
      WHERE auth_user_id = 9603;
    `);

    // Create Draft 1 for ₹6,00,000
    const draft1 = await BorrowerLoanRequestService.createDraft({
      authUserId: 9603,
      requestedAmountPaise: 60000000n, // ₹6L
      requestedTenureMonths: 12,
      loanPurpose: 'HOME_IMPROVEMENT',
    }, db);

    // Create Draft 2 for ₹3,00,000 (Total = ₹9L <= ₹10L)
    const draft2 = await BorrowerLoanRequestService.createDraft({
      authUserId: 9603,
      requestedAmountPaise: 30000000n, // ₹3L
      requestedTenureMonths: 12,
      loanPurpose: 'EDUCATION',
    }, db);

    // Now, external profile is updated to ₹4,00,000:
    // With external ₹4L:
    // Draft 1 (₹6L) + external (₹4L) = ₹10L (fits)
    // Draft 2 (₹3L) + external (₹4L) = ₹7L (fits)
    // BUT Draft 1 + Draft 2 + external = ₹13L (> ₹10L)!
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 40000000
      WHERE auth_user_id = 9603;
    `);

    // Attempt simultaneous submissions
    const submitResults = await Promise.allSettled([
      BorrowerLoanRequestService.submitRequest({
        loanRequestId: draft1.id,
        authUserId: 9603,
        consentAccepted: true,
        ...acceptedDeclarations(),
      }, db),
      BorrowerLoanRequestService.submitRequest({
        loanRequestId: draft2.id,
        authUserId: 9603,
        consentAccepted: true,
        ...acceptedDeclarations(),
      }, db),
    ]);

    const submitFulfilled = submitResults.filter((r) => r.status === 'fulfilled');
    const submitRejected = submitResults.filter((r) => r.status === 'rejected');

    // At least one submission must fail because combined active exposure would exceed ₹10L
    assert(submitRejected.length >= 1, 'At least one submission must fail due to statutory cap');

    // Verify that database active requests do not exceed remaining headroom
    const activeReqs = await db.query(
      `SELECT status, requested_amount_paise FROM borrower_loan_requests WHERE auth_user_id = 9603 AND status = 'SUBMITTED';`
    );
    const submittedTotal = activeReqs.rows.reduce((sum, r) => sum + BigInt(r.requested_amount_paise), 0n);
    assert(
      submittedTotal + 40000000n <= 100000000n,
      `Submitted total (${Money.toRupeesString(submittedTotal)}) + external (₹4L) must not exceed ₹10L cap`
    );
  });

  // ===========================================================================
  // 4. DOUBLE-COUNTING AUDIT: DRAFT UPDATES
  // ===========================================================================
  console.log('\n--- 4. Double-Counting Audit: Draft Updates ---');

  await test('4.1 Updating draft does not double-count its own request (Audit 2 Example)', async () => {
    // User 9604: Declared external: ₹5,00,000
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 50000000
      WHERE auth_user_id = 9604;
    `);

    // Create participant and existing on-platform active loan of ₹1,00,000
    await db.query(`
      INSERT INTO borrower_profiles (participant_id, employment_type, residential_status, verified_monthly_income_paise, bureau_score, calculated_foir_bps)
      VALUES (9604, 'SALARIED', 'OWNED', 12000000, 780, 2500)
      ON CONFLICT (participant_id) DO NOTHING;
    `);
    await db.query(`
      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
      VALUES (960401, 9604, 'PERSONAL_P2P', 10000000, 12, 'PERSONAL_USE', 'APPROVED')
      ON CONFLICT (id) DO NOTHING;
    `);
    const existingLoan = await db.query(`
      INSERT INTO loans (
        id, application_id, borrower_id, principal_amount_paise, funded_amount_paise,
        tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
      ) VALUES (
        960401, 960401, 9604, 10000000, 10000000,
        12, 1200, 1200, 888488, 'ACTIVE'
      ) ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE'
      RETURNING *;
    `);

    // Current loan request draft: ₹2,00,000
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9604,
      requestedAmountPaise: 20000000n, // ₹2,00,000
      requestedTenureMonths: 12,
      loanPurpose: 'PERSONAL_USE',
    }, db);

    // Initial projected: External (₹5L) + Active Loan (₹1L) + Draft (₹2L) = ₹8,00,000
    assert.strictEqual(draft.totalProjectedP2pExposurePaise, 80000000n, 'Initial projected aggregate must be ₹8,00,000');

    // Update draft amount from ₹2,00,000 to ₹3,00,000:
    // If double-counted: ₹5L + ₹1L + ₹2L + ₹3L = ₹11,00,000 (INCORRECT!)
    // Correct calculation: ₹5L + ₹1L + ₹3L = ₹9,00,000 (CORRECT!)
    const updated = await BorrowerLoanRequestService.updateDraft({
      loanRequestId: draft.id,
      authUserId: 9604,
      requestedAmountPaise: 30000000n, // ₹3,00,000
    }, db);

    assert.strictEqual(
      updated.totalProjectedP2pExposurePaise,
      90000000n,
      `Projected aggregate must be exactly ₹9,00,000, got: ${Money.toRupeesString(updated.totalProjectedP2pExposurePaise)}`
    );
    assert.strictEqual(updated.requestedAmountPaise, 30000000n);
  });

  // ===========================================================================
  // 5. REPEATED DRAFT UPDATES (INCREASE & DECREASE)
  // ===========================================================================
  console.log('\n--- 5. Repeated Draft Updates (Increase & Decrease) ---');

  await test('5.1 Repeated draft updates correctly track exposure without drift', async () => {
    // Using user 9604: External (₹5L) + Active Loan (₹1L) = ₹6L baseline
    const reqs = await BorrowerLoanRequestService.listLoanRequests({ authUserId: 9604, status: 'DRAFT' }, 9604, true, db);
    const draft = reqs[0];
    assert(draft, 'Draft must exist');

    // 1. Increase to ₹4,00,000 (₹6L + ₹4L = ₹10,00,000 -> AT CAP)
    const up1 = await BorrowerLoanRequestService.updateDraft({
      loanRequestId: draft.id,
      authUserId: 9604,
      requestedAmountPaise: 40000000n, // ₹4L
    }, db);
    assert.strictEqual(up1.totalProjectedP2pExposurePaise, 100000000n, 'Projected exposure is ₹10L (at cap)');

    // 2. Decrease to ₹1,50,000 (₹6L + ₹1.5L = ₹7,50,000)
    const up2 = await BorrowerLoanRequestService.updateDraft({
      loanRequestId: draft.id,
      authUserId: 9604,
      requestedAmountPaise: 15000000n, // ₹1.5L
    }, db);
    assert.strictEqual(up2.totalProjectedP2pExposurePaise, 75000000n, 'Projected exposure is ₹7.5L');

    // 3. Attempt increase to ₹4,50,000 (₹6L + ₹4.5L = ₹10.5L > ₹10L -> REJECTED)
    let rejected = false;
    try {
      await BorrowerLoanRequestService.updateDraft({
        loanRequestId: draft.id,
        authUserId: 9604,
        requestedAmountPaise: 45000000n, // ₹4.5L
      }, db);
    } catch (err: any) {
      rejected = true;
      assert(err.message.includes('Statutory Limit Breach'), 'Must reject update exceeding statutory cap');
    }
    assert(rejected, 'Over-cap draft update must fail closed');

    // Clean up active loan fixture for user 9604
    await db.query(`DELETE FROM loans WHERE id = 960401;`);
    await db.query(`DELETE FROM loan_applications WHERE id = 960401;`);
    // Clean up draft
    await BorrowerLoanRequestService.withdrawRequest(draft.id, 9604, 'Test cleanup', db);
  });

  // ===========================================================================
  // 6. RESUBMISSION RECALCULATION & NO DOUBLE-COUNTING
  // ===========================================================================
  console.log('\n--- 6. Resubmission Recalculation & No Double-Counting ---');

  await test('6.1 Resubmitting a returned request does not double-count its prior terms', async () => {
    // User 9605: External exposure ₹4,00,000
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 40000000
      WHERE auth_user_id = 9605;
    `);

    // Create draft of ₹3,00,000
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9605,
      requestedAmountPaise: 30000000n, // ₹3L
      requestedTenureMonths: 12,
      loanPurpose: 'PERSONAL_USE',
    }, db);

    // Submit request
    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: draft.id,
      authUserId: 9605,
      consentAccepted: true,
      ...acceptedDeclarations(),
    }, db);

    // Operations reviewer returns request for corrections
    await BorrowerLoanRequestService.startOperationsReview(submitted.id, 9610, 'MAKER', db);
    const returned = await BorrowerLoanRequestService.submitMakerRecommendation(
      {
        loanRequestId: submitted.id,
        makerUserId: 9610,
        makerRole: 'MAKER',
        recommendation: 'RETURN_TO_BORROWER',
        notes: 'Please adjust requested amount or tenure.',
        returnReason: 'Adjust terms',
      },
      db
    );
    assert.strictEqual(returned.status, 'RETURNED_TO_BORROWER');

    // Resubmit with new amount ₹5,00,000 (Total should be ₹4L external + ₹5L new = ₹9L, NOT ₹4L + ₹3L + ₹5L = ₹12L)
    const resubmitted = await BorrowerLoanRequestService.resubmitReturnedRequest({
      loanRequestId: returned.id,
      authUserId: 9605,
      requestedAmountPaise: 50000000n, // ₹5L
      correctionExplanation: 'Adjusted requested amount as requested.',
    }, db);

    assert.strictEqual(resubmitted.status, 'RESUBMITTED');
    assert.strictEqual(resubmitted.requestedAmountPaise, 50000000n);
    assert.strictEqual(
      resubmitted.totalProjectedP2pExposurePaise,
      90000000n,
      `Projected exposure must be exactly ₹9L, got: ${Money.toRupeesString(resubmitted.totalProjectedP2pExposurePaise)}`
    );
  });

  // ===========================================================================
  // 7. WITHDRAWN REQUESTS HEADROOM RESTORATION
  // ===========================================================================
  console.log('\n--- 7. Withdrawn Requests Headroom Restoration ---');

  await test('7.1 Withdrawn requests immediately restore borrowing headroom', async () => {
    // User 9606: External exposure ₹8,00,000
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 80000000
      WHERE auth_user_id = 9606;
    `);

    // Create draft of ₹1,50,000 (Headroom becomes ₹50,000)
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9606,
      requestedAmountPaise: 15000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'DEBT_CONSOLIDATION',
    }, db);

    let expBefore = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(9606, undefined, 0n, db);
    assert.strictEqual(expBefore.remainingExposureHeadroomPaise, 5000000n, 'Headroom before withdrawal is ₹50,000');

    // Withdraw the draft
    const withdrawn = await BorrowerLoanRequestService.withdrawRequest(draft.id, 9606, 'Changed mind', db);
    assert.strictEqual(withdrawn.status, 'WITHDRAWN');

    // Headroom must immediately restore to full ₹2,00,000
    let expAfter = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(9606, undefined, 0n, db);
    assert.strictEqual(expAfter.onPlatformActiveRequestsPaise, 0n, 'Withdrawn request does not count');
    assert.strictEqual(expAfter.remainingExposureHeadroomPaise, 20000000n, 'Headroom restored to ₹2,00,000');
  });

  // ===========================================================================
  // 8. REJECTED REQUESTS HEADROOM RESTORATION
  // ===========================================================================
  console.log('\n--- 8. Rejected Requests Headroom Restoration ---');

  await test('8.1 Rejected requests are terminal and immediately restore borrowing headroom', async () => {
    // User 9607: External exposure ₹8,00,000
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 80000000
      WHERE auth_user_id = 9607;
    `);

    // Create and submit request of ₹1,80,000
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9607,
      requestedAmountPaise: 18000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'EDUCATION',
    }, db);

    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: draft.id,
      authUserId: 9607,
      consentAccepted: true,
      ...acceptedDeclarations(),
    }, db);

    // Operations reviews and rejects
    await BorrowerLoanRequestService.startOperationsReview(submitted.id, 9610, 'MAKER', db);
    await BorrowerLoanRequestService.submitMakerRecommendation({
      loanRequestId: submitted.id,
      makerUserId: 9610,
      makerRole: 'MAKER',
      recommendation: 'DECLINE_RECOMMENDATION',
      notes: 'High risk profile.',
    }, db);

    const rejected = await BorrowerLoanRequestService.submitCheckerDecision({
      loanRequestId: submitted.id,
      checkerUserId: 9611,
      checkerRole: 'CHECKER',
      decision: 'REJECT',
      notes: 'Concur with maker decline.',
      decisionReason: 'Risk threshold breach.',
    }, db);
    assert.strictEqual(rejected.status, 'REJECTED');

    // Headroom must be restored
    const exp = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(9607, undefined, 0n, db);
    assert.strictEqual(exp.onPlatformActiveRequestsPaise, 0n, 'Rejected request does not count in exposure');
    assert.strictEqual(exp.remainingExposureHeadroomPaise, 20000000n, 'Headroom restored to ₹2,00,000');
  });

  // ===========================================================================
  // 9. APPROVED REQUESTS & ACTIVE LOANS NON-DOUBLE-COUNTING
  // ===========================================================================
  console.log('\n--- 9. Approved Requests & Active Loans Non-Double-Counting ---');

  await test('9.1 Approved requests and active loans represent distinct facilities without double-counting', async () => {
    // User 9608: External exposure ₹3,00,000
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 30000000
      WHERE auth_user_id = 9608;
    `);

    // Create participant and existing loan in loans of ₹2,00,000
    await db.query(`
      INSERT INTO borrower_profiles (participant_id, employment_type, residential_status, verified_monthly_income_paise, bureau_score, calculated_foir_bps)
      VALUES (9608, 'SALARIED', 'OWNED', 12000000, 780, 2500)
      ON CONFLICT (participant_id) DO NOTHING;
    `);
    await db.query(`
      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
      VALUES (960801, 9608, 'PERSONAL_P2P', 20000000, 12, 'PERSONAL_USE', 'APPROVED')
      ON CONFLICT (id) DO NOTHING;
    `);
    await db.query(`
      INSERT INTO loans (
        id, application_id, borrower_id, principal_amount_paise, funded_amount_paise,
        tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
      ) VALUES (
        960801, 960801, 9608, 20000000, 20000000,
        12, 1200, 1200, 1776976, 'ACTIVE'
      ) ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';
    `);

    // Create and approve a new loan request of ₹3,00,000
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9608,
      requestedAmountPaise: 30000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'PERSONAL_USE',
    }, db);

    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: draft.id,
      authUserId: 9608,
      consentAccepted: true,
      ...acceptedDeclarations(),
    }, db);

    await BorrowerLoanRequestService.startOperationsReview(submitted.id, 9610, 'MAKER', db);
    await BorrowerLoanRequestService.submitMakerRecommendation({
      loanRequestId: submitted.id,
      makerUserId: 9610,
      makerRole: 'MAKER',
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Recommend approval.',
    }, db);

    const approved = await BorrowerLoanRequestService.submitCheckerDecision({
      loanRequestId: submitted.id,
      checkerUserId: 9611,
      checkerRole: 'CHECKER',
      decision: 'APPROVE_FOR_NEXT_STAGE',
      notes: 'Approved for next stage.',
      decisionReason: 'Risk parameters verified.',
      incomeExceptionReason: 'Test: income not checked by staff; approved as a recorded exception.',
    }, db);
    assert.strictEqual(approved.status, 'APPROVED_FOR_NEXT_STAGE');

    // Total exposure: External (₹3L) + Active Loan (₹2L) + Approved Request (₹3L) = ₹8,00,000
    const exp = await BorrowerLoanRequestService.getBorrowerAggregateP2pExposure(9608, undefined, 0n, db);
    assert.strictEqual(exp.declaredOtherP2pExposurePaise, 30000000n, 'External is ₹3L');
    assert.strictEqual(exp.onPlatformActiveLoansPaise, 20000000n, 'Active loans is ₹2L');
    assert.strictEqual(exp.onPlatformActiveRequestsPaise, 30000000n, 'Approved request is ₹3L');
    assert.strictEqual(exp.totalProjectedP2pExposurePaise, 80000000n, 'Total exposure is ₹8L');
    assert.strictEqual(exp.remainingExposureHeadroomPaise, 20000000n, 'Headroom is ₹2L');

    // Clean up active loan fixture
    await db.query(`DELETE FROM loans WHERE id = 960801;`);
    await db.query(`DELETE FROM loan_applications WHERE id = 960801;`);
  });

  // ===========================================================================
  // 10. PAYLOAD TAMPER-RESISTANCE AUDIT
  // ===========================================================================
  console.log('\n--- 10. Payload Tamper-Resistance Audit ---');

  await test('10.1 Borrower cannot tamper with exposure values via client payload parameters', async () => {
    // User 9601 has external exposure ₹8L
    // Attempt to pass spoofed values in createDraft or updateDraft
    const fakeParams: any = {
      authUserId: 9601,
      requestedAmountPaise: 30000000n, // ₹3L (8L + 3L = 11L > 10L)
      requestedTenureMonths: 12,
      loanPurpose: 'HOME_IMPROVEMENT',
      declaredOtherP2pExposurePaise: 0n, // Client attempts to spoof 0 external debt
      totalProjectedP2pExposurePaise: 30000000n, // Client attempts to spoof 3L projected
    };

    let rejected = false;
    try {
      await BorrowerLoanRequestService.createDraft(fakeParams, db);
    } catch (err: any) {
      rejected = true;
      assert(err.message.includes('Statutory Limit Breach'), 'Server must compute authoritatively from DB');
    }
    assert(rejected, 'Server must reject client payload attempting to bypass aggregate exposure');
  });

  // ===========================================================================
  // 11. FINANCIAL ISOLATION INVARIANTS
  // ===========================================================================
  console.log('\n--- 11. Financial Isolation Invariants Audit ---');

  await test('11.1 Invariant: Entire test suite produced ZERO financial loans', async () => {
    const res = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const currentLoans = Number(res.rows[0].cnt);
    assert.strictEqual(
      currentLoans,
      initLoans,
      `Loans table count must remain strictly invariant (${initLoans} === ${currentLoans})`
    );
  });

  await test('11.2 Invariant: Zero escrow balance movements or account allocations', async () => {
    const res = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    assert.strictEqual(Number(res.rows[0].cnt), initEscrow, 'Escrow accounts remain strictly invariant');
  });

  await test('11.3 Invariant: Zero double-entry journal entries posted', async () => {
    const res = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    assert.strictEqual(Number(res.rows[0].cnt), initJournals, 'Journal entries count remains strictly invariant');
  });

  await test('11.4 Invariant: Zero marketplace listings created', async () => {
    const res = await db.query<any>('SELECT COUNT(*) as cnt FROM marketplace_listings;');
    assert.strictEqual(Number(res.rows[0].cnt), initMarketplace, 'Marketplace listings remain strictly invariant');
  });

  console.log('\n=============================================================================');
  console.log(`Phase 20.1.1 Concurrency & Double-Counting Tests Complete: ${passed} passed, ${failed} failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (process.argv[1]?.includes('aggregate-exposure-final-verification')) {
  runPhase2011AggregateExposureFinalVerificationTests().then((res) => {
    if (res.failed > 0) process.exit(1);
  });
}
