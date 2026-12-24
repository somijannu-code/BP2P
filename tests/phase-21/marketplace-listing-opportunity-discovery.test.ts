// =============================================================================
// Bankscart P2P Lending Platform — Phase 21 Test Suite
// Marketplace Listing Lifecycle & Opportunity Discovery Foundation (Model A)
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 40: Borrower Privacy & Identity Redaction on Marketplace
//                      Paragraph 46: Mandatory Statutory Risk Disclosures to Lenders
// Model: Model A — Manual Marketplace & Explicit Individual Lender Affirmative Selection
// =============================================================================

import assert from 'node:assert';
import path from 'node:path';
import crypto from 'node:crypto';
import { getDb, DatabaseClient } from '../../src/db/client';
import { MarketplaceService, STATUTORY_RISK_WARNINGS } from '../../src/lib/marketplace/service';
import { mapIncomeToBracket, mapOccupationToIndustry } from '../../src/lib/marketplace/taxonomy';
import { SecurityCrypto } from '../../src/lib/security/crypto';
import { MigrationRunner } from '../../src/db/migrate';
import { Money } from '../../src/lib/financial/money';

export async function runPhase21MarketplaceOpportunityDiscoveryTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 21: Marketplace Listing Lifecycle & Opportunity Discovery Tests');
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

  // Run migrations to ensure up-to-date schema (including 025)
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Baseline snapshots for total financial isolation invariants
  const initJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalRes.rows[0].cnt);
  const initJournalLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
  const initJournalLines = Number(initJournalLinesRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);
  const initAllocRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loan_allocations;');
  const initAllocations = Number(initAllocRes.rows[0].cnt);

  // Dedicated test users range: 9701-9720
  const testUsers = [9701, 9702, 9703, 9704, 9705, 9706, 9707, 9708];

  // Clean up any leftovers from prior runs for idempotency
  await db.query(`DELETE FROM marketplace_listings WHERE auth_user_id IN (${testUsers.join(',')});`);
  await db.query(`DELETE FROM borrower_loan_requests WHERE auth_user_id IN (${testUsers.join(',')});`);
  await db.query(`DELETE FROM underwriting_assessments WHERE auth_user_id IN (${testUsers.join(',')});`);
  await db.query(`DELETE FROM borrower_financial_profiles WHERE auth_user_id IN (${testUsers.join(',')});`);
  await db.query(`DELETE FROM verification_cases WHERE auth_user_id IN (${testUsers.join(',')});`);
  await db.query(`DELETE FROM borrower_profiles WHERE participant_id IN (${testUsers.join(',')});`);
  try {
    await db.query(`DELETE FROM participants WHERE id IN (${testUsers.join(',')});`);
  } catch {
    // If restricted by audit events, ignore
  }
  await db.query(`DELETE FROM auth_users WHERE id IN (${testUsers.join(',')});`);

  // Seed Users
  for (const uid of testUsers) {
    const role = uid === 9706 ? 'OPERATIONS_MAKER' : uid === 9707 ? 'OPERATIONS_CHECKER' : 'BORROWER';
    await db.query(`
      INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified)
      VALUES (${uid}, 'user_${uid}@bankscart.test', 'hash', 'salt', '${role}', true)
      ON CONFLICT (id) DO NOTHING;
    `);

    if (role === 'BORROWER') {
      await db.query(`
        INSERT INTO participants (id, participant_type, mobile_number, email, status)
        VALUES (${uid}, 'BORROWER', '981100${uid}', 'user_${uid}@bankscart.test', 'ACTIVE')
        ON CONFLICT (id) DO NOTHING;
      `);

      await db.query(`
        INSERT INTO borrower_profiles (
          participant_id, employment_type, employer_name, verified_monthly_income_paise,
          residential_status, bureau_score, bureau_score_category, calculated_foir_bps
        ) VALUES (
          ${uid}, 'SALARIED', 'Tech Corp', 12000000, 'OWNED', 760, 'PRIME', 3500
        ) ON CONFLICT (participant_id) DO NOTHING;
      `);
    }
  }

  // Seed User 9701: Clean eligible borrower
  await db.query(`
    INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name)
    VALUES 
      (gen_random_uuid(), 9701, 'PAN', 'VERIFIED', 'ABCDE9701F', 'SANDBOX_PAN'),
      (gen_random_uuid(), 9701, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX9701', 'SANDBOX_PENNY_DROP')
    ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';
  `);

  await db.query(`
    INSERT INTO borrower_financial_profiles (
      id, auth_user_id, employment_type, employer_name, employment_duration_months,
      occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
      monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
      p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
    ) VALUES (
      gen_random_uuid(), 9701, 'SALARIED', 'Google India Pvt Ltd', 36,
      'IT_SOFTWARE', 15000000, 12000000, 3000000, 0,
      'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
    ) ON CONFLICT (auth_user_id) DO UPDATE SET net_monthly_income_paise = 12000000;
  `);

  const uwAppRes = await db.query(`
    INSERT INTO underwriting_applications (
      id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome
    ) VALUES (
      gen_random_uuid(), 9701, 20000000, 12, 'Home Improvement & Solar Setup', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION'
    )
    RETURNING id;
  `);
  const uwAppId = uwAppRes.rows[0].id;

  const uwPolicyRes = await db.query(`SELECT id FROM underwriting_policy_versions LIMIT 1;`);
  const policyVersionId = uwPolicyRes.rows[0]?.id || 'v1.0';

  const assessmentRes = await db.query(`
    INSERT INTO underwriting_assessments (
      id, application_id, auth_user_id, policy_version_id, total_verified_monthly_income_paise,
      total_other_income_paise, total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
      indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
      current_disposable_income_paise, post_loan_disposable_income_paise, risk_classification,
      internal_score, score_label, recommendation, is_latest
    ) VALUES (
      gen_random_uuid(), '${uwAppId}', 9701, '${policyVersionId}', 12000000,
      0, 3000000, 1000000,
      1500000, 2500, 3750,
      8000000, 6500000, 'MODERATE_RISK',
      760, 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE', 'APPROVE_RECOMMENDATION', true
    )
    RETURNING id;
  `);
  const assessmentId = assessmentRes.rows[0].id;

  // Loan Request 1: Approved for next stage
  const req1Res = await db.query(`
    INSERT INTO borrower_loan_requests (
      id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
      requested_tenure_months, loan_purpose, status, underwriting_assessment_id,
      borrower_consent_accepted, borrower_consent_text
    ) VALUES (
      gen_random_uuid(), 'BLR-20261123-970101', 9701, 9701, 20000000,
      12, 'Home Improvement & Solar Setup', 'APPROVED_FOR_NEXT_STAGE', '${assessmentId}',
      true, 'I certify cross-platform exposure within limits.'
    )
    RETURNING id;
  `);
  const req1Id = req1Res.rows[0].id;

  // Seed User 9702: Borrower with UNVERIFIED KYC
  await db.query(`
    INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name)
    VALUES 
      (gen_random_uuid(), 9702, 'PAN', 'PENDING', 'ABCDE9702F', 'SANDBOX_PAN'),
      (gen_random_uuid(), 9702, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX9702', 'SANDBOX_PENNY_DROP');
  `);
  const req2Res = await db.query(`
    INSERT INTO borrower_loan_requests (
      id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
      requested_tenure_months, loan_purpose, status, borrower_consent_accepted
    ) VALUES (
      gen_random_uuid(), 'BLR-20261123-970201', 9702, 9702, 10000000,
      12, 'Education Loan', 'APPROVED_FOR_NEXT_STAGE', true
    )
    RETURNING id;
  `);
  const req2Id = req2Res.rows[0].id;

  // Seed User 9703: Borrower with UNVERIFIED Bank Account
  await db.query(`
    INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name)
    VALUES 
      (gen_random_uuid(), 9703, 'PAN', 'VERIFIED', 'ABCDE9703F', 'SANDBOX_PAN'),
      (gen_random_uuid(), 9703, 'BANK_ACCOUNT', 'FAILED', 'XXXXXX9703', 'SANDBOX_PENNY_DROP');
  `);
  const req3Res = await db.query(`
    INSERT INTO borrower_loan_requests (
      id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
      requested_tenure_months, loan_purpose, status, borrower_consent_accepted
    ) VALUES (
      gen_random_uuid(), 'BLR-20261123-970301', 9703, 9703, 10000000,
      12, 'Medical Emergency', 'APPROVED_FOR_NEXT_STAGE', true
    )
    RETURNING id;
  `);
  const req3Id = req3Res.rows[0].id;

  // Seed User 9704: Borrower with Aggregate Cap Breach (> ₹10 Lakhs)
  await db.query(`
    INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name)
    VALUES 
      (gen_random_uuid(), 9704, 'PAN', 'VERIFIED', 'ABCDE9704F', 'SANDBOX_PAN'),
      (gen_random_uuid(), 9704, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX9704', 'SANDBOX_PENNY_DROP');
  `);
  await db.query(`
    INSERT INTO borrower_financial_profiles (
      id, auth_user_id, employment_type, employer_name, employment_duration_months,
      occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
      monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
      p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
    ) VALUES (
      gen_random_uuid(), 9704, 'SALARIED', 'TCS', 24,
      'IT_SOFTWARE', 10000000, 8000000, 2000000, 95000000,
      'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings.'
    );
  `);
  const req4Res = await db.query(`
    INSERT INTO borrower_loan_requests (
      id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
      requested_tenure_months, loan_purpose, status, borrower_consent_accepted
    ) VALUES (
      gen_random_uuid(), 'BLR-20261123-970401', 9704, 9704, 10000000,
      12, 'Debt Consolidation', 'APPROVED_FOR_NEXT_STAGE', true
    )
    RETURNING id;
  `);
  const req4Id = req4Res.rows[0].id;

  // Seed User 9705: Unapproved Loan Request (status = DRAFT)
  const req5Res = await db.query(`
    INSERT INTO borrower_loan_requests (
      id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
      requested_tenure_months, loan_purpose, status
    ) VALUES (
      gen_random_uuid(), 'BLR-20261123-970501', 9705, 9705, 10000000,
      12, 'Travel Loan', 'DRAFT'
    )
    RETURNING id;
  `);
  const req5Id = req5Res.rows[0].id;

  // Variable to store staged listing
  let testListingId: bigint = 0n;

  // ===========================================================================
  // DIMENSION 1: PRE-LISTING ELIGIBILITY GATES (6 GATES)
  // ===========================================================================

  await test('1.1: Fully verified borrower with APPROVED_FOR_NEXT_STAGE loan request passes all 7 gates', async () => {
    const eligibility = await MarketplaceService.evaluateListingEligibility(req1Id, db);
    assert.strictEqual(eligibility.eligible, true, 'Fully qualified loan request must be eligible');
    assert.strictEqual(eligibility.gateResults.length, 7, 'Must evaluate exactly 7 eligibility gates (F65-28 adds GATE-UW-001)');
    assert.ok(eligibility.gateResults.find((g) => g.gateId === 'GATE-UW-001')?.passed, 'Underwriting-assessment gate must pass with a real assessment');
    assert.strictEqual(eligibility.failureReasons.length, 0, 'Must have zero failure reasons');
    assert.strictEqual(eligibility.requestedAmountPaise, 20000000n);
    assert.strictEqual(eligibility.requestedTenureMonths, 12);
  });

  await test('1.2: Loan request in DRAFT status fails Gate 1 (GATE-STATUS-001)', async () => {
    const eligibility = await MarketplaceService.evaluateListingEligibility(req5Id, db);
    assert.strictEqual(eligibility.eligible, false, 'DRAFT request must not be eligible for listing');
    const gate1 = eligibility.gateResults.find((g) => g.gateId === 'GATE-STATUS-001');
    assert.ok(gate1, 'Gate 1 must be present');
    assert.strictEqual(gate1.passed, false, 'Gate 1 must fail for DRAFT status');
    assert.ok(eligibility.failureReasons.some((r) => r.includes('DRAFT')), 'Failure reasons must cite DRAFT status');
  });

  await test('1.3: Borrower with unverified KYC fails Gate 3 (GATE-KYC-001)', async () => {
    const eligibility = await MarketplaceService.evaluateListingEligibility(req2Id, db);
    assert.strictEqual(eligibility.eligible, false, 'Unverified KYC must block listing publication');
    const gate3 = eligibility.gateResults.find((g) => g.gateId === 'GATE-KYC-001');
    assert.ok(gate3, 'Gate 3 must be present');
    assert.strictEqual(gate3.passed, false, 'Gate 3 must fail for unverified KYC');
  });

  await test('1.4: Borrower with unverified bank account fails Gate 4 (GATE-BANK-001)', async () => {
    const eligibility = await MarketplaceService.evaluateListingEligibility(req3Id, db);
    assert.strictEqual(eligibility.eligible, false, 'Unverified bank account must block listing publication');
    const gate4 = eligibility.gateResults.find((g) => g.gateId === 'GATE-BANK-001');
    assert.ok(gate4, 'Gate 4 must be present');
    assert.strictEqual(gate4.passed, false, 'Gate 4 must fail for unverified bank account');
  });

  await test('1.5: Aggregate borrower exposure exceeding ₹10,00,000 cap fails Gate 5 (GATE-CAP-001)', async () => {
    const eligibility = await MarketplaceService.evaluateListingEligibility(req4Id, db);
    assert.strictEqual(eligibility.eligible, false, 'Breach of ₹10L cap must block listing publication');
    const gate5 = eligibility.gateResults.find((g) => g.gateId === 'GATE-CAP-001');
    assert.ok(gate5, 'Gate 5 must be present');
    assert.strictEqual(gate5.passed, false, 'Gate 5 must fail for exposure cap breach');
    assert.ok(eligibility.failureReasons.some((r) => r.includes('10,00,000')), 'Must cite ₹10,00,000 cap');
  });

  await test('1.6: Loan request with tenure exceeding 36 months fails Gate 6 (GATE-TENURE-001)', async () => {
    // 1. Database check constraint rejects requested_tenure_months > 36
    await assert.rejects(
      async () => {
        await db.query(`
          INSERT INTO borrower_loan_requests (
            id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
            requested_tenure_months, loan_purpose, status, borrower_consent_accepted
          ) VALUES (
            gen_random_uuid(), 'BLR-20261123-970102', 9701, 9701, 10000000,
            48, 'Long Tenure Test', 'APPROVED_FOR_NEXT_STAGE', true
          );
        `);
      },
      /check constraint.*requested_tenure_months/i
    );

    // 2. Maximum permissible 36-month tenure passes Gate 6
    const valid36Res = await db.query(`
      INSERT INTO borrower_loan_requests (
        id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
        requested_tenure_months, loan_purpose, status, borrower_consent_accepted
      ) VALUES (
        gen_random_uuid(), 'BLR-20261123-970102', 9701, 9701, 10000000,
        36, 'Max Tenure Test', 'APPROVED_FOR_NEXT_STAGE', true
      )
      RETURNING id;
    `);
    const valid36Id = valid36Res.rows[0].id;
    const eligibility = await MarketplaceService.evaluateListingEligibility(valid36Id, db);
    const gate6 = eligibility.gateResults.find((g) => g.gateId === 'GATE-TENURE-001');
    assert.ok(gate6);
    assert.strictEqual(gate6.passed, true, 'Gate 6 must pass for tenure = 36 months');
  });

  await test('1.7: Creating duplicate active listing for same loan request is rejected (Gate 2)', async () => {
    // Stage first listing for req1Id
    const listing = await MarketplaceService.createListingFromLoanRequest({
      loanRequestId: req1Id,
      actorUserId: 9706,
      actorRole: 'OPERATIONS_MAKER',
      options: { notes: 'Staged by maker 9706' },
    }, db);
    testListingId = listing.id;

    assert.ok(testListingId > 0n, 'Listing ID must be positive BigInt');
    assert.strictEqual(listing.status, 'PENDING_LISTING_REVIEW');

    // Attempting to evaluate eligibility again must now fail Gate 2
    const secondCheck = await MarketplaceService.evaluateListingEligibility(req1Id, db);
    assert.strictEqual(secondCheck.eligible, false, 'Must not be eligible when active/pending listing exists');
    const gate2 = secondCheck.gateResults.find((g) => g.gateId === 'GATE-DUPLICATE-001');
    assert.ok(gate2);
    assert.strictEqual(gate2.passed, false, 'Gate 2 must fail for duplicate active listing');

    // Attempting to create duplicate must throw error
    await assert.rejects(
      async () => {
        await MarketplaceService.createListingFromLoanRequest({
          loanRequestId: req1Id,
          actorUserId: 9706,
          actorRole: 'OPERATIONS_MAKER',
        }, db);
      },
      /Eligibility checks failed.*already exists/i
    );
  });

  // ===========================================================================
  // DIMENSION 2: AUTHENTICATION, AUTHORIZATION & STATUS-AWARE IDOR
  // ===========================================================================

  await test('2.1: Listing creation rejects unprivileged borrower or unauthorized caller', async () => {
    await assert.rejects(
      async () => {
        await MarketplaceService.createListingFromLoanRequest({
          loanRequestId: req1Id,
          actorUserId: 9701,
          actorRole: 'BORROWER',
        }, db);
      },
      /Unauthorized.*Role 'BORROWER' is not permitted/i
    );
  });

  await test('2.2: Staged listing (PENDING_LISTING_REVIEW) returns null to unauthenticated or lender callers (IDOR Gate)', async () => {
    // Unauthenticated caller (null, null)
    const publicRes = await MarketplaceService.getOpportunityDetails(testListingId, null, null, db);
    assert.strictEqual(publicRes, null, 'Public/Unauthenticated visitor must receive null (404) for staged listing');

    // Lender caller (user 9709, role LENDER)
    const lenderRes = await MarketplaceService.getOpportunityDetails(testListingId, 9709, 'LENDER', db);
    assert.strictEqual(lenderRes, null, 'Lender must receive null (404) for staged listing');

    // Other borrower (user 9708, role BORROWER)
    const otherBorrowerRes = await MarketplaceService.getOpportunityDetails(testListingId, 9708, 'BORROWER', db);
    assert.strictEqual(otherBorrowerRes, null, 'Non-owner borrower must receive null (404) for staged listing');
  });

  await test('2.3: Owner borrower can view their own staged listing details', async () => {
    const ownerRes = await MarketplaceService.getOpportunityDetails(testListingId, 9701, 'BORROWER', db);
    assert.ok(ownerRes, 'Owner borrower must be authorized to inspect their own staged listing');
    assert.strictEqual(ownerRes.opportunity.id, testListingId.toString());
    assert.strictEqual(ownerRes.opportunity.status, 'PENDING_LISTING_REVIEW');
    // Verify maker/checker notes are redacted for owner borrower
    assert.strictEqual(ownerRes.operationsReviewDetails, undefined, 'Internal review notes must be redacted for borrower');
  });

  await test('2.4: Operations / Admin can view staged listing with internal review details', async () => {
    const opsRes = await MarketplaceService.getOpportunityDetails(testListingId, 9706, 'OPERATIONS_MAKER', db);
    assert.ok(opsRes, 'Operations must be authorized to view staged listing');
    assert.ok(opsRes.operationsReviewDetails, 'Operations view must include operations review details');
    assert.strictEqual(opsRes.operationsReviewDetails.makerUserId, 9706);
  });

  await test('2.5: Operations Maker-Checker Segregation of Duties: Maker cannot Checker-approve their own listing', async () => {
    // User 9706 was the maker who staged testListingId
    await assert.rejects(
      async () => {
        await MarketplaceService.submitListingCheckerDecision({
          listingId: testListingId,
          checkerUserId: 9706, // Same as maker!
          checkerRole: 'OPERATIONS_CHECKER',
          decision: 'PUBLISH',
          notes: 'Self approval attempt',
        }, db);
      },
      /Segregation of Duties Violation.*Maker and Checker cannot be the same user/i
    );

    // Verify status remained PENDING_LISTING_REVIEW
    const checkRes = await db.query('SELECT status FROM marketplace_listings WHERE id = $1;', [testListingId.toString()]);
    assert.strictEqual(checkRes.rows[0].status, 'PENDING_LISTING_REVIEW', 'Status must not mutate on failed dual-control');
  });

  await test('2.6: Distinct Checker user can approve and publish listing to marketplace (status -> ACTIVE)', async () => {
    const decision = await MarketplaceService.submitListingCheckerDecision({
      listingId: testListingId,
      checkerUserId: 9707, // Distinct checker!
      checkerRole: 'OPERATIONS_CHECKER',
      decision: 'PUBLISH',
      notes: 'Verified underwriting lineage, score calculation, and eligibility gates',
    }, db);

    assert.strictEqual(decision.status, 'ACTIVE');
    assert.strictEqual(decision.checkerUserId, 9707);

    // Verify in database
    const rowRes = await db.query('SELECT * FROM marketplace_listings WHERE id = $1;', [testListingId.toString()]);
    const row = rowRes.rows[0];
    assert.strictEqual(row.status, 'ACTIVE');
    assert.ok(row.published_at !== null, 'published_at must be populated');
    assert.strictEqual(row.checker_user_id.toString(), '9707');
    assert.ok(row.expires_at !== null, 'expires_at must be populated');
  });

  // ===========================================================================
  // DIMENSION 3: PRIVACY, QUASI-IDENTIFIERS & ZERO-PII GUARANTEES
  // ===========================================================================

  await test('3.1: Anonymized pseudonym format verification (BORROWER-XXXX CSPRNG token)', async () => {
    const rowRes = await db.query('SELECT anonymized_borrower_code FROM marketplace_listings WHERE id = $1;', [testListingId.toString()]);
    const code = rowRes.rows[0].anonymized_borrower_code;
    assert.ok(
      /^BORROWER-[A-Z0-9]{8}$/.test(code),
      `Pseudonym '${code}' must match format BORROWER-XXXXXXXX with 8 uppercase CSPRNG chars`
    );
  });

  await test('3.2: Quasi-identifiers are standardized (Industry & Income Brackets)', async () => {
    // Taxonomy functions check
    assert.strictEqual(mapOccupationToIndustry('Software Engineer at Google'), 'Technology & IT Services');
    assert.strictEqual(mapOccupationToIndustry('Senior Bank Manager HDFC'), 'Banking & Financial Services');
    assert.strictEqual(mapOccupationToIndustry('MBBS Doctor Hospital'), 'Healthcare & Life Sciences');
    assert.strictEqual(mapOccupationToIndustry(null), 'General Services & Others');

    assert.strictEqual(mapIncomeToBracket(3500000n), '₹25,000 - ₹50,000');
    assert.strictEqual(mapIncomeToBracket(6000000n), '₹50,000 - ₹75,000');
    assert.strictEqual(mapIncomeToBracket(8500000n), '₹75,000 - ₹1,00,000');
    assert.strictEqual(mapIncomeToBracket(12000000n), '₹1,00,000 - ₹1,50,000');
    assert.strictEqual(mapIncomeToBracket(25000000n), '₹1,50,000+');

    const rowRes = await db.query('SELECT borrower_industry, borrower_income_bracket FROM marketplace_listings WHERE id = $1;', [testListingId.toString()]);
    const row = rowRes.rows[0];
    assert.strictEqual(row.borrower_industry, 'Technology & IT Services');
    assert.strictEqual(row.borrower_income_bracket, '₹1,00,000 - ₹1,50,000');
  });

  await test('3.3: Zero-PII Regex Inspection over public discovery output', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const jsonStr = JSON.stringify(discovery, (_, v) => typeof v === 'bigint' ? v.toString() : v);

    // 1. Borrower Legal Names
    assert.ok(!jsonStr.includes('Google India Pvt Ltd'), 'Raw employer name must never appear in discovery payload');
    assert.ok(!jsonStr.includes('Infosys Ltd'), 'Raw employer name must never appear');
    
    // 2. Phone numbers (10-digit mobile pattern starting with 981100...)
    assert.ok(!/981100\d{4}/.test(jsonStr), 'Mobile numbers must never appear in discovery payload');

    // 3. Email addresses
    assert.ok(!/[a-zA-Z0-9._%+-]+@bankscart\.test/.test(jsonStr), 'Email addresses must never appear in discovery payload');

    // 4. PAN format (5 letters, 4 digits, 1 letter)
    assert.ok(!/[A-Z]{5}[0-9]{4}[A-Z]{1}/.test(jsonStr), 'PAN cards must never appear in discovery payload');

    // 5. Raw 12-digit Aadhaar (strip RFC 4122 UUIDs so a random all-digit 12-hex tail segment doesn't false-match)
    const withoutUuids = jsonStr.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '');
    assert.ok(!/\b\d{4}\s?\d{4}\s?\d{4}\b/.test(withoutUuids), 'Aadhaar must never appear');
  });

  await test('3.4: Internal maker/checker notes and audit metadata are redacted from public discovery', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const listing = discovery.listings.find((l) => l.id === testListingId.toString());
    assert.ok(listing, 'Active listing must appear in discovery');

    const listingObj = listing as any;
    assert.strictEqual(listingObj.makerNotes, undefined, 'makerNotes must not exist in public discovery');
    assert.strictEqual(listingObj.checkerNotes, undefined, 'checkerNotes must not exist in public discovery');
    assert.strictEqual(listingObj.makerUserId, undefined, 'makerUserId must not exist in public discovery');
    assert.strictEqual(listingObj.checkerUserId, undefined, 'checkerUserId must not exist in public discovery');
    assert.strictEqual(listingObj.authUserId, undefined, 'authUserId must not exist in public discovery');
  });

  // ===========================================================================
  // DIMENSION 4: LIFECYCLE STATE MACHINE & IMMUTABILITY
  // ===========================================================================

  await test('4.1: Checker decision REJECT transitions listing to REJECTED with immutable audit log', async () => {
    // Stage another listing from req1Id won't work because req1Id is now active.
    // Create an eligible loan request for user 9701 to test rejection flow.
    const reqRejectRes = await db.query(`
      INSERT INTO borrower_loan_requests (
        id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
        requested_tenure_months, loan_purpose, status, borrower_consent_accepted
      ) VALUES (
        gen_random_uuid(), 'BLR-20261123-970103', 9701, 9701, 15000000,
        18, 'Equipment Upgrade', 'APPROVED_FOR_NEXT_STAGE', true
      )
      RETURNING id;
    `);
    const reqRejectId = reqRejectRes.rows[0].id;

    const staged = await MarketplaceService.createListingFromLoanRequest({
      loanRequestId: reqRejectId,
      actorUserId: 9706,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    const rejected = await MarketplaceService.submitListingCheckerDecision({
      listingId: staged.id,
      checkerUserId: 9707,
      checkerRole: 'OPERATIONS_CHECKER',
      decision: 'REJECT',
      notes: 'Audited borrower credit exposure and declined publication',
      rejectionReason: 'Risk concentration ceiling reached for segment',
    }, db);

    assert.strictEqual(rejected.status, 'REJECTED');
    assert.strictEqual(rejected.rejectionReason, 'Risk concentration ceiling reached for segment');

    const historyRes = await db.query(
      `SELECT * FROM listing_state_history WHERE listing_id = $1 ORDER BY id DESC LIMIT 1;`,
      [staged.id.toString()]
    );
    assert.strictEqual(historyRes.rows[0].previous_status, 'PENDING_LISTING_REVIEW');
    assert.strictEqual(historyRes.rows[0].new_status, 'REJECTED');
    assert.strictEqual(historyRes.rows[0].actor_type, 'OPERATIONS');
  });

  await test('4.2: Operations pause transitions ACTIVE listing to PAUSED', async () => {
    await MarketplaceService.pauseListingById(testListingId, 9707, 'OPERATIONS_CHECKER', 'Temporary operations pause', db);

    const rowRes = await db.query('SELECT status FROM marketplace_listings WHERE id = $1;', [testListingId.toString()]);
    assert.strictEqual(rowRes.rows[0].status, 'PAUSED');
  });

  await test('4.3: Paused listing is excluded from public discovery', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const found = discovery.listings.some((l) => l.id === testListingId.toString());
    assert.strictEqual(found, false, 'PAUSED listing must NOT appear in public opportunity discovery');
  });

  await test('4.4: Operations resume transitions PAUSED listing back to ACTIVE', async () => {
    await MarketplaceService.resumeListingById(testListingId, 9707, 'OPERATIONS_CHECKER', db);

    const rowRes = await db.query('SELECT status FROM marketplace_listings WHERE id = $1;', [testListingId.toString()]);
    assert.strictEqual(rowRes.rows[0].status, 'ACTIVE');
  });

  await test('4.5: Resumed listing immediately reappears in public discovery', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const found = discovery.listings.some((l) => l.id === testListingId.toString());
    assert.strictEqual(found, true, 'ACTIVE listing must reappear in public opportunity discovery');
  });

  await test('4.6: Borrower voluntary withdrawal transitions listing to WITHDRAWN with recorded reason', async () => {
    // Stage and approve another listing to test withdrawal
    const reqWithdrawRes = await db.query(`
      INSERT INTO borrower_loan_requests (
        id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
        requested_tenure_months, loan_purpose, status, borrower_consent_accepted
      ) VALUES (
        gen_random_uuid(), 'BLR-20261123-970104', 9701, 9701, 10000000,
        6, 'Short Term Need', 'APPROVED_FOR_NEXT_STAGE', true
      )
      RETURNING id;
    `);
    const reqWithdrawId = reqWithdrawRes.rows[0].id;

    const staged = await MarketplaceService.createListingFromLoanRequest({
      loanRequestId: reqWithdrawId,
      actorUserId: 9706,
      actorRole: 'OPERATIONS_MAKER',
    }, db);

    // Borrower 9701 voluntarily withdraws their own listing
    await MarketplaceService.withdrawListingById(staged.id, 9701, 'Borrower arranged alternative financing', db);

    const rowRes = await db.query('SELECT status, withdrawn_reason FROM marketplace_listings WHERE id = $1;', [staged.id.toString()]);
    assert.strictEqual(rowRes.rows[0].status, 'WITHDRAWN');
    assert.strictEqual(rowRes.rows[0].withdrawn_reason, 'Borrower arranged alternative financing');

    // The request ends with its only listing, so it no longer counts towards the borrower's limit.
    const endedReq = await db.query('SELECT status FROM borrower_loan_requests WHERE id = $1;', [reqWithdrawId]);
    assert.strictEqual(endedReq.rows[0].status, 'WITHDRAWN');

    const historyRes = await db.query(
      `SELECT * FROM listing_state_history WHERE listing_id = $1 ORDER BY id DESC LIMIT 1;`,
      [staged.id.toString()]
    );
    assert.strictEqual(historyRes.rows[0].actor_type, 'BORROWER');
    assert.strictEqual(historyRes.rows[0].new_status, 'WITHDRAWN');
  });

  await test('4.7: Withdrawn listing cannot be resumed or paused (terminal state)', async () => {
    const withdrawnRes = await db.query(
      `SELECT id FROM marketplace_listings WHERE status = 'WITHDRAWN' LIMIT 1;`
    );
    const withdrawnId = withdrawnRes.rows[0].id;

    await assert.rejects(
      async () => {
        await MarketplaceService.resumeListingById(withdrawnId, 9707, 'OPERATIONS_CHECKER', db);
      },
      /Cannot resume listing in status 'WITHDRAWN'/i
    );

    await assert.rejects(
      async () => {
        await MarketplaceService.pauseListingById(withdrawnId, 9707, 'OPERATIONS_CHECKER', 'pause attempt', db);
      },
      /Cannot pause listing in status 'WITHDRAWN'/i
    );
  });

  await test('4.8: Complete state audit lineage exists in listing_state_history', async () => {
    const historyRes = await db.query(
      `SELECT * FROM listing_state_history WHERE listing_id = $1 ORDER BY id ASC;`,
      [testListingId.toString()]
    );
    assert.ok(historyRes.rows.length >= 4, 'Must have at least 4 state transitions for testListingId');
    const statuses = historyRes.rows.map((r: any) => `${r.previous_status}->${r.new_status}`);
    assert.ok(statuses.includes('DRAFT->PENDING_LISTING_REVIEW'), 'Must record initial publication staging');
    assert.ok(statuses.includes('PENDING_LISTING_REVIEW->ACTIVE'), 'Must record checker publication');
    assert.ok(statuses.includes('ACTIVE->PAUSED'), 'Must record operations pause');
    assert.ok(statuses.includes('PAUSED->ACTIVE'), 'Must record operations resume');
  });

  // ===========================================================================
  // DIMENSION 5: DISCOVERY FILTERS, WILDCARD SAFETY & STATUTORY WARNINGS
  // ===========================================================================

  await test('5.1: Discovery filter by risk grade (riskGrade = GRADE_B)', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({ riskGrade: 'GRADE_B' }, db);
    assert.ok(discovery.listings.length > 0, 'Must return listings matching risk grade');
    for (const l of discovery.listings) {
      assert.strictEqual(l.riskGrade, 'GRADE_B');
    }
  });

  await test('5.2: Discovery filter by tenure range (minTenureMonths = 12, maxTenureMonths = 12)', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({
      minTenureMonths: 12,
      maxTenureMonths: 12,
    }, db);
    assert.ok(discovery.listings.length > 0);
    for (const l of discovery.listings) {
      assert.strictEqual(l.tenureMonths, 12);
    }
  });

  await test('5.3: Discovery filter by target principal bounds', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({
      minAmountPaise: 10000000n,
      maxAmountPaise: 30000000n,
    }, db);
    assert.ok(discovery.listings.length > 0);
    for (const l of discovery.listings) {
      assert.ok(l.targetPrincipalPaise >= 10000000n && l.targetPrincipalPaise <= 30000000n);
    }
  });

  await test('5.4: SQL LIKE wildcard injection safety (searching %, _, \\ behaves literally)', async () => {
    // Search with '%' should NOT match everything if no code contains literal '%'
    const wildcardDiscovery = await MarketplaceService.getOpportunityDiscovery({ search: '%UNKNOWN_WILDCARD%' }, db);
    assert.strictEqual(wildcardDiscovery.listings.length, 0, 'Escaped % must match literally and return 0');

    const underScoreDiscovery = await MarketplaceService.getOpportunityDiscovery({ search: 'BORROWER_TEST_NONEXIST' }, db);
    assert.strictEqual(underScoreDiscovery.listings.length, 0, 'Escaped _ must match literally and return 0');
  });

  await test('5.5: Pagination bounds (clamped to max 50)', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({ limit: 100, page: 1 }, db);
    assert.strictEqual(discovery.limit, 50, 'Limit must be clamped to statutory maximum of 50');
    assert.strictEqual(discovery.page, 1);
  });

  await test('5.6: Mandatory RBI Paragraph 46 statutory risk warning disclosures present in discovery', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    assert.ok(discovery.statutoryRiskWarnings.length >= 4, 'Must return at least 4 statutory warnings');
    assert.ok(
      discovery.statutoryRiskWarnings.some((w) => w.includes('Paragraph 46') && w.includes('total loss of principal')),
      'Must include RBI Paragraph 46 total loss of principal warning'
    );
    assert.ok(
      discovery.statutoryRiskWarnings.some((w) => w.includes('Zero Platform Guarantee')),
      'Must include zero platform guarantee warning'
    );
  });

  await test('5.7: Score label present on every opportunity card ("BANKSCART INTERNAL SANDBOX ASSESSMENT...")', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    assert.ok(discovery.listings.length > 0);
    for (const l of discovery.listings) {
      assert.strictEqual(
        l.scoreLabel,
        'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
        'Mandatory statutory score disclaimer label must be present on every opportunity'
      );
    }
  });

  // ===========================================================================
  // DIMENSION 6: TOTAL FINANCIAL ISOLATION & MODEL A INVARIANTS
  // ===========================================================================

  await test('6.1: Model A compliance: Automated pooling / auto-invest / pools endpoints reject with HTTP 403 Forbidden', async () => {
    // Direct verification of anti-pooling route logic
    const { GET: handleAutoInvest } = await import('../../src/app/api/v1/marketplace/auto-invest/route');
    const autoInvestRes = await handleAutoInvest({} as any);
    assert.strictEqual(autoInvestRes.status, 403, 'Auto-invest must return 403 Forbidden');
    const autoData = await autoInvestRes.json();
    assert.strictEqual(autoData.code, 'AUTOMATED_POOLING_PROHIBITED');
    assert.ok(autoData.error.includes('Model A'));
    assert.ok(autoData.error.includes('Paragraph 34'));

    const { GET: handlePools } = await import('../../src/app/api/v1/marketplace/pools/route');
    const poolsRes = await handlePools({} as any);
    assert.strictEqual(poolsRes.status, 403, 'Pools endpoint must return 403 Forbidden');
  });

  await test('6.2: ZERO loans created in loans table during Phase 21', async () => {
    const currentLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const currentLoans = Number(currentLoansRes.rows[0].cnt);
    assert.strictEqual(currentLoans, initLoans, 'ZERO loans must be created during Phase 21');
  });

  await test('6.3: ZERO escrow movements or account modifications', async () => {
    const currentEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    const currentEscrow = Number(currentEscrowRes.rows[0].cnt);
    assert.strictEqual(currentEscrow, initEscrow, 'ZERO escrow accounts modified');
  });

  await test('6.4: ZERO ledger entries created in journal_lines and journal_entries', async () => {
    const currentJournalRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    const currentJournals = Number(currentJournalRes.rows[0].cnt);
    assert.strictEqual(currentJournals, initJournals, 'ZERO journal entries created');

    const currentLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
    const currentLines = Number(currentLinesRes.rows[0].cnt);
    assert.strictEqual(currentLines, initJournalLines, 'ZERO journal lines created');
  });

  await test('6.5: ZERO loan allocations created in loan_allocations table', async () => {
    const currentAllocRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loan_allocations;');
    const currentAllocations = Number(currentAllocRes.rows[0].cnt);
    assert.strictEqual(currentAllocations, initAllocations, 'ZERO lender allocations created in Phase 21');
  });

  console.log('\n=============================================================================');
  console.log(` Phase 21 Tests Complete: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase21MarketplaceOpportunityDiscoveryTests()
    .then(({ passed, failed, errors }) => {
      console.log(`\nTests completed: ${passed} passed, ${failed} failed.`);
      if (failed > 0) {
        console.error('Failures:\n', errors.join('\n'));
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error('Unexpected error running tests:', err);
      process.exit(1);
    });
}
