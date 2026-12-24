// =============================================================================
// Bankscart P2P Lending Platform — Phase 20.1 Test Suite
// Independent Loan Request Integrity, Regulatory Boundary & Final Closure Audit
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
import { acceptedDeclarations } from '../helpers/borrower-declarations';

export async function runPhase201LoanRequestIntegrityAuditTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 20.1: Loan Request Integrity, Regulatory Boundary & Closure Audit Tests');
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

  // Run migrations to ensure Migration 024 is applied
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Seed test users in auth_users
  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
    VALUES
      (9501, 'scenario_a@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9502, 'scenario_b@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9503, 'scenario_c@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9504, 'scenario_d@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9505, 'scenario_e@bankscart.test', 'hash', 'salt', 'BORROWER', true),
      (9510, 'maker_auditor@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9511, 'checker_auditor_1@bankscart.test', 'hash', 'salt', 'ADMIN', true),
      (9512, 'checker_auditor_2@bankscart.test', 'hash', 'salt', 'ADMIN', true)
    ON CONFLICT (id) DO NOTHING;
  `);

  // Snapshot financial ledger state for financial isolation invariants
  const initJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);

  // Setup basic verification cases for test borrowers
  for (const uid of [9501, 9502, 9503, 9504, 9505]) {
    await db.query(`
      INSERT INTO verification_cases (
        id, auth_user_id, verification_type, status, input_identifier_masked, provider_name
      ) VALUES 
        (gen_random_uuid(), ${uid}, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
        (gen_random_uuid(), ${uid}, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';
    `);
  }

  // ===========================================================================
  // 1. CRITICAL REGULATORY EXPOSURE AUDIT (RBI PARAGRAPH 27 & 30)
  // ===========================================================================
  console.log('--- 1. Critical Regulatory Exposure Audit (Paragraph 27 & 30) ---');

  // Scenario A: Existing aggregate borrowing ₹8L + New request ₹3L = ₹11L -> REJECTED
  await test('1.1 Scenario A: Existing ₹8L declared + New ₹3L request (Total ₹11L > ₹10L) is strictly REJECTED', async () => {
    // Seed financial profile for user 9501 with ₹8,00,000 declared external P2P outstanding
    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), 9501, 'SALARIED', 'Tech Mahindra Ltd', 36,
        'IT_SOFTWARE', 12000000, 10000000, 2500000, 80000000,
        'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
      ) ON CONFLICT (auth_user_id) DO UPDATE
      SET declared_other_p2p_outstanding_paise = 80000000,
          p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER',
          net_monthly_income_paise = 10000000;
    `);

    // Attempt to create draft for ₹3,00,000 (30,000,000 paise)
    let rejected = false;
    try {
      await BorrowerLoanRequestService.createDraft({
        authUserId: 9501,
        requestedAmountPaise: 30000000n, // ₹3,00,000
        requestedTenureMonths: 12,
        loanPurpose: 'DEBT_CONSOLIDATION',
      }, db);
    } catch (err: any) {
      rejected = true;
      assert(err.message.includes('Statutory Limit Breach'), 'Error message must cite Statutory Limit Breach');
      assert(err.message.includes('Paragraph 27'), 'Error message must cite Paragraph 27');
    }
    assert(rejected, 'createDraft must reject requested ₹3L when external borrowings are ₹8L (Total ₹11L)');
  });

  // Scenario B: Existing aggregate borrowing ₹5L + New request ₹4L = ₹9L -> ALLOWED
  await test('1.2 Scenario B: Existing ₹5L declared + New ₹4L request (Total ₹9L <= ₹10L) is ALLOWED', async () => {
    // Seed financial profile for user 9502 with ₹5,00,000 declared external P2P outstanding
    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), 9502, 'SALARIED', 'Tech Mahindra Ltd', 36,
        'IT_SOFTWARE', 12000000, 10000000, 2500000, 50000000,
        'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
      ) ON CONFLICT (auth_user_id) DO UPDATE
      SET declared_other_p2p_outstanding_paise = 50000000,
          p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER',
          net_monthly_income_paise = 10000000;
    `);

    // Also seed underwriting application & assessment for user 9502
    await db.query(`
      INSERT INTO underwriting_applications (id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome)
      VALUES ('55555555-5555-5555-5555-555555555552', 9502, 40000000, 12, 'HOME_IMPROVEMENT', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION')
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
        gen_random_uuid(), '55555555-5555-5555-5555-555555555552', 9502, 'UW_POL_2025_V1', 1,
        10000000, 0, 2500000, 0, 3600000, 2500, 6100, 7500000, 3900000,
        'LOW_RISK', 760, 'BANKSCART INTERNAL SANDBOX ASSESSMENT',
        '[]'::jsonb, '["Good income"]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        'APPROVE_RECOMMENDATION', true
      );
    `);

    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9502,
      requestedAmountPaise: 40000000n, // ₹4,00,000
      requestedTenureMonths: 12,
      loanPurpose: 'HOME_IMPROVEMENT',
    }, db);

    assert.strictEqual(draft.status, 'DRAFT', 'Draft must be created successfully');
    assert.strictEqual(draft.requestedAmountPaise, 40000000n, 'Requested amount must match ₹4L');
    assert.strictEqual(draft.declaredOtherP2pExposurePaise, 50000000n, 'Persisted declared other P2P must match ₹5L');
    assert.strictEqual(draft.totalProjectedP2pExposurePaise, 90000000n, 'Total projected aggregate exposure must equal ₹9L');

    // Clean up draft after Scenario B so user 9502 headroom is freed for subsequent tests
    await BorrowerLoanRequestService.withdrawRequest(draft.id, 9502, 'Scenario B completed', db);
  });

  // Scenario C: Existing aggregate borrowing ₹10L + New request ₹1 -> REJECTED
  await test('1.3 Scenario C: Existing ₹10L declared + New ₹1 request (Total ₹10,00,001 > ₹10L) is REJECTED', async () => {
    // Seed financial profile for user 9503 with exactly ₹10,00,000 declared external P2P outstanding
    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), 9503, 'SALARIED', 'Tech Mahindra Ltd', 36,
        'IT_SOFTWARE', 12000000, 10000000, 2500000, 100000000,
        'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
      ) ON CONFLICT (auth_user_id) DO UPDATE
      SET declared_other_p2p_outstanding_paise = 100000000,
          p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER',
          net_monthly_income_paise = 10000000;
    `);

    // GATE-REG-001 check: Headroom is 0, so gate must fail closed
    const elig = await BorrowerLoanRequestService.evaluateBorrowerEligibility(9503, db);
    const regGate = elig.gates.find((g) => g.id === 'GATE-REG-001');
    assert(regGate, 'GATE-REG-001 must be evaluated');
    assert.strictEqual(regGate.passed, false, 'GATE-REG-001 must fail when borrower is already at ₹10L cap');
    assert(regGate.message.includes('Statutory aggregate P2P exposure limit of ₹10,00,000 has been reached'));

    // Attempting to create draft for even 100 paise (₹1) must throw
    let rejected = false;
    try {
      await BorrowerLoanRequestService.createDraft({
        authUserId: 9503,
        requestedAmountPaise: 100n, // ₹1
        requestedTenureMonths: 6,
        loanPurpose: 'PERSONAL_USE',
      }, db);
    } catch (err: any) {
      rejected = true;
      assert(err.message.includes('Statutory Limit Breach'), 'Must throw statutory limit breach error');
    }
    assert(rejected, 'Borrower at ₹10L cap cannot create draft for ₹1');
  });

  // Scenario D: Aggregate exposure declaration missing -> FAIL CLOSED
  await test('1.4 Scenario D: Aggregate exposure declaration missing or uncertified FAILS CLOSED', async () => {
    // User 9504 has profile with PENDING_DECLARATION
    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), 9504, 'SALARIED', 'Tech Mahindra Ltd', 36,
        'IT_SOFTWARE', 12000000, 10000000, 2500000, 0,
        'PENDING_DECLARATION', null
      ) ON CONFLICT (auth_user_id) DO UPDATE
      SET p2p_borrowing_declaration_status = 'PENDING_DECLARATION',
          net_monthly_income_paise = 10000000;
    `);

    const elig = await BorrowerLoanRequestService.evaluateBorrowerEligibility(9504, db);
    const regGate = elig.gates.find((g) => g.id === 'GATE-REG-001');
    assert(regGate, 'GATE-REG-001 must exist');
    assert.strictEqual(regGate.passed, false, 'GATE-REG-001 must fail when status is PENDING_DECLARATION');
    assert(regGate.message.includes('Paragraph 30 required in financial profile'));
    assert.strictEqual(elig.canSubmit, false, 'Submission must be blocked fail-closed');
  });

  // Scenario E: Server-side revalidation at submission prevents tampering
  await test('1.5 Scenario E: Server-side revalidation prevents tampering and enforces exposure at submission', async () => {
    // User 9505 initially has ₹2L declared and creates ₹4L draft (Total ₹6L <= ₹10L)
    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), 9505, 'SALARIED', 'Tech Mahindra Ltd', 36,
        'IT_SOFTWARE', 12000000, 10000000, 2500000, 20000000,
        'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
      ) ON CONFLICT (auth_user_id) DO UPDATE
      SET declared_other_p2p_outstanding_paise = 20000000,
          p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER',
          net_monthly_income_paise = 10000000;
    `);

    // Underwriting assessment for 9505
    await db.query(`
      INSERT INTO underwriting_applications (id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome)
      VALUES ('55555555-4444-3333-2222-111111111111', 9505, 40000000, 12, 'BUSINESS_EXPANSION', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION')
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
        gen_random_uuid(), '55555555-4444-3333-2222-111111111111', 9505, 'UW_POL_2025_V1', 1,
        10000000, 0, 2500000, 0, 3600000, 2500, 6100, 7500000, 3900000,
        'LOW_RISK', 750, 'BANKSCART INTERNAL SANDBOX ASSESSMENT',
        '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        'APPROVE_RECOMMENDATION', true
      );
    `);

    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9505,
      requestedAmountPaise: 40000000n, // ₹4L
      requestedTenureMonths: 12,
      loanPurpose: 'BUSINESS_EXPANSION',
    }, db);

    // Now, before submission, financial profile is updated to ₹7L external borrowing (7L + 4L = 11L > 10L)
    await db.query(`
      UPDATE borrower_financial_profiles
      SET declared_other_p2p_outstanding_paise = 70000000
      WHERE auth_user_id = 9505;
    `);

    // Submit must fail closed despite draft originally being valid
    let submitFailed = false;
    try {
      await BorrowerLoanRequestService.submitRequest({
        loanRequestId: draft.id,
        authUserId: 9505,
        consentAccepted: true,
        ...acceptedDeclarations(),
      }, db);
    } catch (err: any) {
      submitFailed = true;
      assert(err.message.includes('Statutory Limit Breach'), 'Submission must reject when aggregate exposure breaches ₹10L');
    }
    assert(submitFailed, 'Submission must fail closed when aggregate exposure breaches limit prior to submission');
  });

  // ===========================================================================
  // 2. STATUTORY VS INTERNAL POLICY CLASSIFICATION VERIFICATION
  // ===========================================================================
  console.log('\n--- 2. Statutory vs Internal Policy Classification Verification ---');

  await test('2.1 Verify exact classification and authority mapping across all 6 eligibility gates', async () => {
    const elig = await BorrowerLoanRequestService.evaluateBorrowerEligibility(9502, db);
    assert.strictEqual(elig.gates.length, 6, 'Must evaluate all 6 eligibility gates');

    const authGate = elig.gates.find((g) => g.id === 'GATE-AUTH-001');
    assert(authGate, 'GATE-AUTH-001 must exist');
    assert.strictEqual(authGate.classification, 'PLATFORM_SECURITY');
    assert.strictEqual(authGate.authority, 'Bankscart Internal Security Policy & Role-Based Access Controls');

    const kycGate = elig.gates.find((g) => g.id === 'GATE-KYC-001');
    assert(kycGate, 'GATE-KYC-001 must exist');
    assert.strictEqual(kycGate.classification, 'VERIFICATION_PREREQUISITE');
    assert(kycGate.authority.includes('RBI Master Direction – KYC Directions, 2016'));

    const bnkGate = elig.gates.find((g) => g.id === 'GATE-BNK-001');
    assert(bnkGate, 'GATE-BNK-001 must exist');
    assert.strictEqual(bnkGate.classification, 'OPERATIONAL_CONTROL');
    assert(bnkGate.authority.includes('Dual Escrow Servicing Norms'));

    const finGate = elig.gates.find((g) => g.id === 'GATE-FIN-001');
    assert(finGate, 'GATE-FIN-001 must exist');
    assert.strictEqual(finGate.classification, 'INTERNAL_UNDERWRITING');
    assert.strictEqual(finGate.authority, 'Bankscart Board-Approved Underwriting & Affordability Policy v1.0');

    const regGate = elig.gates.find((g) => g.id === 'GATE-REG-001');
    assert(regGate, 'GATE-REG-001 must exist');
    assert.strictEqual(regGate.classification, 'STATUTORY_REQUIREMENT');
    assert(regGate.authority.includes('Paragraph 27 (Aggregate Cap) & Paragraph 30 (Self-Certification)'));

    const uwGate = elig.gates.find((g) => g.id === 'GATE-UW-001');
    assert(uwGate, 'GATE-UW-001 must exist');
    assert.strictEqual(uwGate.classification, 'INTERNAL_UNDERWRITING');
    assert.strictEqual(uwGate.authority, 'Bankscart Board-Approved Participant Eligibility & Credit Assessment Policy');
  });

  // ===========================================================================
  // 3. ILLUSTRATIVE EMI AND FINANCIAL PREVIEW TRANSPARENCY
  // ===========================================================================
  console.log('\n--- 3. Illustrative EMI & Financial Preview Audit ---');

  await test('3.1 calculateIllustrativeEmi computes reducing balance amortization accurately at 13.5% benchmark', async () => {
    const emiPreview = BorrowerLoanRequestService.calculateIllustrativeEmi(
      10000000n, // ₹1,00,000
      12,        // 12 months
      1350       // 13.50% p.a.
    );

    assert.strictEqual(emiPreview.isIllustrative, true);
    assert.strictEqual(emiPreview.annualInterestRateBps, 1350);
    assert.strictEqual(emiPreview.annualInterestRatePercent, 13.5);
    assert.strictEqual(emiPreview.calculationBasis, 'Monthly Reducing Balance Amortization');
    assert(emiPreview.disclaimerText.includes('Model A manual marketplace'));

    // Check calculated EMI is ~₹8,955 (895535 paise)
    const emiRupees = Number(emiPreview.monthlyEmiPaise) / 100;
    assert(emiRupees >= 8950 && emiRupees <= 8960, `EMI should be approx ₹8,955, got ₹${emiRupees}`);

    // Check total repayment and interest
    assert.strictEqual(
      emiPreview.totalRepaymentPaise,
      emiPreview.monthlyEmiPaise * 12n,
      'Total repayment must equal monthly EMI * tenure'
    );
    assert.strictEqual(
      emiPreview.totalInterestPaise,
      emiPreview.totalRepaymentPaise - 10000000n,
      'Total interest must equal total repayment - principal'
    );
  });

  await test('3.2 calculateIllustrativeEmi handles zero-interest scenarios with equal installment division', async () => {
    const emiPreview = BorrowerLoanRequestService.calculateIllustrativeEmi(
      12000000n, // ₹1,20,000
      12,
      0 // 0% interest
    );

    assert.strictEqual(emiPreview.annualInterestRateBps, 0);
    assert.strictEqual(emiPreview.calculationBasis, 'Zero-Interest Equal Installment Division');
    assert.strictEqual(emiPreview.monthlyEmiPaise, 1000000n); // exactly ₹10,000 / month
    assert.strictEqual(emiPreview.totalInterestPaise, 0n);
    assert.strictEqual(emiPreview.totalRepaymentPaise, 12000000n);
  });

  await test('3.3 calculateIllustrativeEmi rejects invalid inputs (negative amount, tenure out of bounds, negative rate)', async () => {
    assert.throws(
      () => BorrowerLoanRequestService.calculateIllustrativeEmi(0n, 12, 1350),
      /Principal amount must be greater than zero/
    );
    assert.throws(
      () => BorrowerLoanRequestService.calculateIllustrativeEmi(100000n, 0, 1350),
      /Tenure must be between 1 and 36 months/
    );
    assert.throws(
      () => BorrowerLoanRequestService.calculateIllustrativeEmi(100000n, 37, 1350),
      /Tenure must be between 1 and 36 months/
    );
    assert.throws(
      () => BorrowerLoanRequestService.calculateIllustrativeEmi(100000n, 12, -100),
      /Interest rate cannot be negative/
    );
  });

  // ===========================================================================
  // 4. MAKER-CHECKER CONCURRENCY & DUAL CONTROL VERIFICATION
  // ===========================================================================
  console.log('\n--- 4. Maker-Checker Concurrency & Dual Control Verification ---');

  await test('4.1 Competing concurrent Checker decisions: First wins, second fails with CONCURRENCY_CONFLICT', async () => {
    // Create draft for user 9502, submit it, start review, maker recommend
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9502,
      requestedAmountPaise: 10000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'EDUCATION',
    }, db);

    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: draft.id,
      authUserId: 9502,
      consentAccepted: true,
      ...acceptedDeclarations(),
    }, db);

    await BorrowerLoanRequestService.startOperationsReview(submitted.id, 9510, 'MAKER', db);

    const recommended = await BorrowerLoanRequestService.submitMakerRecommendation({
      loanRequestId: submitted.id,
      makerUserId: 9510,
      makerRole: 'MAKER',
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Maker recommends approval for next stage.',
    }, db);

    // Checker 1 submits approval
    const checker1 = await BorrowerLoanRequestService.submitCheckerDecision({
      loanRequestId: recommended.id,
      checkerUserId: 9511,
      checkerRole: 'CHECKER',
      decision: 'APPROVE_FOR_NEXT_STAGE',
      notes: 'Checker 1 signs off on application.',
      decisionReason: 'Risk parameters fully verified.',
      incomeExceptionReason: 'Test: income not checked by staff; approved as a recorded exception.',
    }, db);

    assert.strictEqual(checker1.status, 'APPROVED_FOR_NEXT_STAGE');

    // Competing Checker 2 tries to submit decision on same original version
    let checker2Conflict = false;
    try {
      await BorrowerLoanRequestService.submitCheckerDecision({
        loanRequestId: recommended.id,
        checkerUserId: 9512,
        checkerRole: 'CHECKER',
        decision: 'REJECT',
        notes: 'Checker 2 attempts competing rejection.',
        decisionReason: 'Different opinion.',
      }, db);
    } catch (err: any) {
      checker2Conflict = true;
      assert(
        err.message.includes('ALREADY_DECIDED') || err.message.includes('CONCURRENCY_CONFLICT'),
        'Must fail closed with ALREADY_DECIDED or CONCURRENCY_CONFLICT'
      );
    }
    assert(checker2Conflict, 'Competing checker decision must fail closed');
  });

  await test('4.2 Segregation of Duties: Maker 9510 cannot act as Checker on same application', async () => {
    // Create another application for user 9502
    const draft = await BorrowerLoanRequestService.createDraft({
      authUserId: 9502,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 6,
      loanPurpose: 'MEDICAL_EMERGENCY',
    }, db);

    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: draft.id,
      authUserId: 9502,
      consentAccepted: true,
      ...acceptedDeclarations(),
    }, db);

    await BorrowerLoanRequestService.startOperationsReview(submitted.id, 9510, 'MAKER', db);

    const rec = await BorrowerLoanRequestService.submitMakerRecommendation({
      loanRequestId: submitted.id,
      makerUserId: 9510,
      makerRole: 'MAKER',
      recommendation: 'APPROVE_RECOMMENDATION',
      notes: 'Maker notes recorded.',
    }, db);

    // Same user 9510 attempts to act as checker
    let blocked = false;
    try {
      await BorrowerLoanRequestService.submitCheckerDecision({
        loanRequestId: rec.id,
        checkerUserId: 9510,
        checkerRole: 'CHECKER',
        decision: 'APPROVE_FOR_NEXT_STAGE',
        notes: 'Self-checker attempt.',
        decisionReason: 'Approved.',
      }, db);
    } catch (err: any) {
      blocked = true;
      assert(err.message.includes('SEGREGATION_OF_DUTIES_VIOLATION'), 'Must throw SEGREGATION_OF_DUTIES_VIOLATION');
    }
    assert(blocked, 'Maker cannot act as Checker on same application');
  });

  // ===========================================================================
  // 5. PRIVACY, DATA REDACTION & IDOR PROTECTIONS
  // ===========================================================================
  console.log('\n--- 5. Privacy, Redaction & IDOR Protections ---');

  await test('5.1 Internal reviewer notes are strictly redacted from borrower responses', async () => {
    const list = await BorrowerLoanRequestService.listLoanRequests({ authUserId: 9502 }, 9502, false, db);
    assert(list.length > 0, 'Borrower should have requests');
    for (const r of list) {
      assert.strictEqual(r.makerNotes, null, 'Borrower response must have makerNotes = null');
      assert.strictEqual(r.checkerNotes, null, 'Borrower response must have checkerNotes = null');
    }

    // Operations caller sees full notes
    const opsList = await BorrowerLoanRequestService.listLoanRequests({ authUserId: 9502 }, 9510, true, db);
    const decided = opsList.find((r) => r.status === 'APPROVED_FOR_NEXT_STAGE');
    if (decided) {
      assert(decided.makerNotes !== null, 'Operations caller must see makerNotes');
      assert(decided.checkerNotes !== null, 'Operations caller must see checkerNotes');
    }
  });

  await test('5.2 IDOR Protection: Borrower 9501 cannot access Borrower 9502 loan request', async () => {
    const list = await BorrowerLoanRequestService.listLoanRequests({ authUserId: 9502 }, 9502, false, db);
    assert(list.length > 0);
    const targetId = list[0].id;

    let idorBlocked = false;
    try {
      await BorrowerLoanRequestService.getLoanRequestById(targetId, 9501, false, db);
    } catch (err: any) {
      idorBlocked = true;
      assert(err.message.includes('FORBIDDEN_IDOR'), 'Must throw FORBIDDEN_IDOR');
    }
    assert(idorBlocked, 'Borrower 9501 accessing 9502 request must be rejected');
  });

  // ===========================================================================
  // 6. FINANCIAL ISOLATION INVARIANT VERIFICATION
  // ===========================================================================
  console.log('\n--- 6. Financial Isolation Invariant Tests ---');

  await test('6.1 Invariant: Underwriting & Loan Request Lifecycle created ZERO loans in loans table', async () => {
    const currentLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const currentLoans = Number(currentLoansRes.rows[0].cnt);
    assert.strictEqual(
      currentLoans,
      initLoans,
      `Loans table count must remain unchanged (${initLoans} === ${currentLoans})`
    );
  });

  await test('6.2 Invariant: Zero escrow balance instructions or account allocations created', async () => {
    const currentEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    const currentEscrow = Number(currentEscrowRes.rows[0].cnt);
    assert.strictEqual(
      currentEscrow,
      initEscrow,
      `Escrow accounts count must remain unchanged (${initEscrow} === ${currentEscrow})`
    );
  });

  await test('6.3 Invariant: Zero double-entry journal entries created in financial ledger', async () => {
    const currentJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    const currentJournals = Number(currentJournalRes.rows[0].cnt);
    assert.strictEqual(
      currentJournals,
      initJournals,
      `Journal entries count must remain unchanged (${initJournals} === ${currentJournals})`
    );
  });

  console.log('\n=============================================================================');
  console.log(`Phase 20.1 Loan Request Integrity Audit Tests Complete: ${passed} passed, ${failed} failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}
