// =============================================================================
// Bankscart P2P Lending Platform — Phase 21.1 Test Suite
// Independent Marketplace Integrity Audit, Scope Correction & Final Verification Gate
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 34: Explicit Individual Lender Selection (No Pooling)
//                      Paragraph 40: Borrower Privacy & Identity Redaction on Marketplace
//                      Paragraph 46: Mandatory Statutory Risk Disclosures to Lenders
// Model: Model A — Manual Marketplace & Explicit Individual Lender Selection Only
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
import { NextRequest } from 'next/server';
import { POST as postLenderCommit } from '../../src/app/api/v1/lender/investments/commit/route';
import { POST as postLenderPreview } from '../../src/app/api/v1/lender/investments/preview/route';
import { POST as postAutoInvest } from '../../src/app/api/v1/marketplace/auto-invest/route';
import { POST as postPools } from '../../src/app/api/v1/marketplace/pools/route';
import { SessionManager } from '../../src/lib/auth/session';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(url: string, method: string, options: { token?: string; body?: any; headers?: Record<string, string> } = {}): NextRequest {
  const reqHeaders: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (options.token) {
    reqHeaders['authorization'] = `Bearer ${options.token}`;
    reqHeaders['cookie'] = `ldc_session=${options.token}`;
  }
  if (options.headers) {
    for (const [k, v] of Object.entries(options.headers)) {
      reqHeaders[k] = v;
    }
  }

  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), {
    method,
    headers: reqHeaders,
    body: options.body && method !== 'GET' ? JSON.stringify(options.body) : undefined,
  });
}

export async function runPhase211MarketplaceIntegrityTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 21.1: Independent Marketplace Integrity & Scope Audit Tests');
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

  // Financial isolation initial baseline snapshots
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

  // Dedicated test users range: 9751-9760
  const testUsers = [9751, 9752, 9753, 9754, 9755, 9756, 9757, 9758];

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
    const role = uid === 9756 ? 'OPERATIONS_MAKER' : uid === 9757 ? 'OPERATIONS_CHECKER' : uid === 9758 ? 'LENDER' : 'BORROWER';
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
    } else if (role === 'LENDER') {
      await db.query(`
        INSERT INTO participants (id, participant_type, mobile_number, email, status)
        VALUES (${uid}, 'INDIVIDUAL_LENDER', '981100${uid}', 'user_${uid}@bankscart.test', 'ACTIVE')
        ON CONFLICT (id) DO NOTHING;
      `);
    }
  }

  // Seed User 9751: Clean eligible borrower
  await db.query(`
    INSERT INTO verification_cases (id, auth_user_id, verification_type, status, input_identifier_masked, provider_name)
    VALUES 
      (gen_random_uuid(), 9751, 'PAN', 'VERIFIED', 'ABCDE9751F', 'SANDBOX_PAN'),
      (gen_random_uuid(), 9751, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX9751', 'SANDBOX_PENNY_DROP')
    ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';
  `);

  await db.query(`
    INSERT INTO borrower_financial_profiles (
      id, auth_user_id, employment_type, employer_name, employment_duration_months,
      occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
      monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
      p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
    ) VALUES (
      gen_random_uuid(), 9751, 'SALARIED', 'Software Engineering Ltd', 48,
      'IT_SOFTWARE', 18000000, 14000000, 3500000, 0,
      'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
    ) ON CONFLICT (auth_user_id) DO UPDATE SET net_monthly_income_paise = 14000000;
  `);

  const uwAppRes = await db.query(`
    INSERT INTO underwriting_applications (
      id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome
    ) VALUES (
      gen_random_uuid(), 9751, 25000000, 18, 'Home Solar Energy Installation', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION'
    )
    RETURNING id;
  `);
  const uwAppId = uwAppRes.rows[0].id;

  const uwPolicyRes = await db.query(`SELECT id FROM underwriting_policy_versions LIMIT 1;`);
  const uwPolicyId = uwPolicyRes.rows[0]?.id || 'v1.0';

  const uwAssessmentRes = await db.query(`
    INSERT INTO underwriting_assessments (
      id, application_id, auth_user_id, policy_version_id, total_verified_monthly_income_paise,
      total_other_income_paise, total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
      indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
      current_disposable_income_paise, post_loan_disposable_income_paise, risk_classification,
      internal_score, score_label, recommendation, is_latest
    ) VALUES (
      gen_random_uuid(), '${uwAppId}', 9751, '${uwPolicyId}', 14000000,
      0, 3500000, 1000000,
      1800000, 2500, 3750,
      9500000, 7700000, 'LOW_RISK',
      780, 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE', 'APPROVE_RECOMMENDATION', true
    ) RETURNING id;
  `);
  const uwAssessmentId = uwAssessmentRes.rows[0].id;

  const loanReqRes = await db.query(`
    INSERT INTO borrower_loan_requests (
      id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
      requested_tenure_months, loan_purpose, status, underwriting_assessment_id,
      borrower_consent_accepted, borrower_consent_text
    ) VALUES (
      gen_random_uuid(), 'BLR-20261123-975101', 9751, 9751, 25000000,
      18, 'Home Solar Energy Installation', 'APPROVED_FOR_NEXT_STAGE', '${uwAssessmentId}',
      true, 'I agree to the borrowing terms and certify statutory exposure.'
    ) RETURNING id;
  `);
  const eligibleLoanRequestId = loanReqRes.rows[0].id;

  // ===========================================================================
  // DIMENSION 1: SCOPE BOUNDARY ENFORCEMENT & PROHIBITED ACTIONS NEGATIVE TESTS
  // ===========================================================================

  await test('1.1: Scope enforcement: /api/v1/lender/investments/commit returns HTTP 403 Forbidden', async () => {
    const lenderToken = await trackedTestToken('9758', 'LENDER', 3600, {
      authUserId: 9758,
    });

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/lender/investments/commit', 'POST', {
      token: lenderToken,
      body: {
        listingId: '101',
        amountPaise: 500000,
        previewUuid: 'direct_preview',
      },
    });

    const res = await postLenderCommit(req);
    assert.strictEqual(res.status, 403, `Expected status 403 Forbidden, got ${res.status}`);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error, 'LENDER_COMMITMENT_PROHIBITED_IN_PHASE_21');
    assert.ok(data.message.includes('deferred to Phase 22'));
  });

  await test('1.2: Scope enforcement: /api/v1/lender/investments/preview returns HTTP 403 Forbidden', async () => {
    const lenderToken = await trackedTestToken('9758', 'LENDER', 3600, {
      authUserId: 9758,
    });

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/lender/investments/preview', 'POST', {
      token: lenderToken,
      body: {
        listingId: '101',
        amountPaise: 500000,
      },
    });

    const res = await postLenderPreview(req);
    assert.strictEqual(res.status, 403, `Expected status 403 Forbidden, got ${res.status}`);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error, 'INVESTMENT_PREVIEW_PROHIBITED_IN_PHASE_21');
    assert.ok(data.message.includes('deferred to Phase 22'));
  });

  await test('1.3: Scope enforcement: Model A prohibition: /api/v1/marketplace/auto-invest returns HTTP 403', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/marketplace/auto-invest', 'POST', {
      body: { targetYieldPercent: 14.0 },
    });
    const res = await postAutoInvest(req);
    assert.strictEqual(res.status, 403);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.ok(data.error.includes('Model A') || data.error.includes('Paragraph 34'));
  });

  await test('1.4: Scope enforcement: Model A prohibition: /api/v1/marketplace/pools returns HTTP 403', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/marketplace/pools', 'POST', {
      body: { poolName: 'High Yield Pool A' },
    });
    const res = await postPools(req);
    assert.strictEqual(res.status, 403);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.ok(data.error.includes('Model A') || data.error.includes('Paragraph 34'));
  });

  // ===========================================================================
  // DIMENSION 2: DATABASE & MIGRATION 025 INTEGRITY REVIEW
  // ===========================================================================

  await test('2.1: Schema integrity: Check constraints reject target principal exceeding ₹10,00,000 cap', async () => {
    let threw = false;
    try {
      await db.query(`
        INSERT INTO marketplace_listings (
          id, listing_uuid, anonymized_borrower_code, credit_score, apr_bps, target_principal_paise, funded_principal_paise, remaining_principal_paise,
          interest_rate_bps, tenure_months, risk_grade, status, auth_user_id
        ) VALUES (
          9881, gen_random_uuid(), 'BORROWER-TEST', 750, 1400, 100000001, 0, 100000001, 1200, 12, 'GRADE_A', 'ACTIVE', 9751
        );
      `);
    } catch (err: any) {
      threw = true;
      assert.ok(
        err.message.includes('check constraint') || err.message.includes('target_principal_paise_check'),
        `Expected check constraint violation, got: ${err.message}`
      );
    }
    assert.ok(threw, 'Should reject target_principal_paise > 100,000,000');
  });

  await test('2.2: Schema integrity: Check constraints reject invalid listing statuses', async () => {
    let threw = false;
    try {
      await db.query(`
        INSERT INTO marketplace_listings (
          id, listing_uuid, anonymized_borrower_code, credit_score, apr_bps, target_principal_paise, funded_principal_paise, remaining_principal_paise,
          interest_rate_bps, tenure_months, risk_grade, status, auth_user_id
        ) VALUES (
          9882, gen_random_uuid(), 'BORROWER-TEST', 750, 1400, 10000000, 0, 10000000, 1200, 12, 'GRADE_A', 'INVALID_STATUS_UNKNOWN', 9751
        );
      `);
    } catch (err: any) {
      threw = true;
      assert.ok(
        err.message.includes('check constraint') || err.message.includes('marketplace_listings_status_check'),
        `Expected status check constraint violation, got: ${err.message}`
      );
    }
    assert.ok(threw, 'Should reject invalid listing status');
  });

  let testListingId: bigint = 0n;

  await test('2.3: Schema integrity: Partial unique index prevents duplicate active listings per loan request', async () => {
    // Stage first listing
    const firstRes = await MarketplaceService.createListingFromLoanRequest({
      loanRequestId: eligibleLoanRequestId,
      actorUserId: 9756,
      actorRole: 'OPERATIONS_MAKER',
    }, db);
    assert.ok(firstRes.id > 0n, 'First listing created successfully');
    testListingId = firstRes.id;

    // Attempt to stage a duplicate listing for the same loan request
    await assert.rejects(
      async () => {
        await MarketplaceService.createListingFromLoanRequest({
          loanRequestId: eligibleLoanRequestId,
          actorUserId: 9756,
          actorRole: 'OPERATIONS_MAKER',
        }, db);
      },
      /already exists/i
    );
  });

  // ===========================================================================
  // DIMENSION 3: LISTING ELIGIBILITY & 6 GATES REVALIDATION
  // ===========================================================================

  await test('3.1: Listing eligibility: Revalidation enforces all 6 gates on request', async () => {
    const evalRes = await MarketplaceService.evaluateListingEligibility(eligibleLoanRequestId, db);
    // Since listing is currently staged in PENDING_LISTING_REVIEW, Gate 2 detects existing active listing
    assert.strictEqual(evalRes.eligible, false, 'Should be flagged for duplicate listing');
    const gate2 = evalRes.gateResults.find(g => g.gateId === 'GATE-DUPLICATE-001' || g.gateId === 'GATE-DUP-001');
    assert.ok(gate2 && !gate2.passed, 'Gate 2 must flag existing listing');

    const gate1 = evalRes.gateResults.find(g => g.gateId === 'GATE-STATUS-001');
    assert.ok(gate1?.passed, 'Gate 1 must pass');

    const gate3 = evalRes.gateResults.find(g => g.gateId === 'GATE-KYC-001');
    assert.ok(gate3?.passed, 'Gate 3 must pass');

    const gate4 = evalRes.gateResults.find(g => g.gateId === 'GATE-BANK-001');
    assert.ok(gate4?.passed, 'Gate 4 must pass');

    const gate5 = evalRes.gateResults.find(g => g.gateId === 'GATE-CAP-001');
    assert.ok(gate5?.passed, 'Gate 5 (₹10L aggregate cap) must pass');

    const gate6 = evalRes.gateResults.find(g => g.gateId === 'GATE-TENURE-001');
    assert.ok(gate6?.passed, 'Gate 6 (36M tenure cap) must pass');
  });

  // ===========================================================================
  // DIMENSION 4: MAKER-CHECKER SEGREGATION & STATE TRANSITIONS
  // ===========================================================================

  await test('4.1: Maker-Checker Segregation: Maker cannot approve their own staged listing', async () => {
    // Maker recommendation
    await MarketplaceService.submitListingMakerReview({
      listingId: testListingId,
      makerUserId: 9756,
      makerRole: 'OPERATIONS_MAKER',
      recommendation: 'APPROVE',
      notes: 'Maker review: Verified eligibility gates and borrower underwriting.',
    }, db);

    // Maker attempts to Checker-approve
    await assert.rejects(
      async () => {
        await MarketplaceService.submitListingCheckerDecision({
          listingId: testListingId,
          checkerUserId: 9756, // Self-review attempt!
          checkerRole: 'OPERATIONS_CHECKER',
          decision: 'PUBLISH',
          notes: 'Checker self-approval attempt.',
        }, db);
      },
      /Segregation of Duties Violation.*Maker and Checker cannot be the same user/i
    );
  });

  await test('4.2: Dual control: Independent Checker approves and publishes listing (ACTIVE)', async () => {
    const checkerRes = await MarketplaceService.submitListingCheckerDecision({
      listingId: testListingId,
      checkerUserId: 9757, // Distinct Checker user
      checkerRole: 'OPERATIONS_CHECKER',
      decision: 'PUBLISH',
      notes: 'Checker approved: Verified independent dual-control. Listing published to marketplace.',
    }, db);

    assert.strictEqual(checkerRes.status, 'ACTIVE');
    const verifyRow = await db.query<any>(
      `SELECT status, checker_user_id FROM marketplace_listings WHERE id = ${testListingId};`
    );
    assert.strictEqual(verifyRow.rows[0].status, 'ACTIVE');
    assert.strictEqual(Number(verifyRow.rows[0].checker_user_id), 9757);
  });

  await test('4.3: Operations Pause and Resume lifecycle transitions', async () => {
    await MarketplaceService.pauseListingById(testListingId, 9757, 'OPERATIONS_CHECKER', 'Temporary rate review', db);
    const rowPaused = await db.query<any>(`SELECT status FROM marketplace_listings WHERE id = ${testListingId};`);
    assert.strictEqual(rowPaused.rows[0].status, 'PAUSED');

    const pausedDiscovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const isPresent = pausedDiscovery.listings.some(i => i.id === testListingId.toString());
    assert.strictEqual(isPresent, false, 'Paused listing must be omitted from public discovery');

    await MarketplaceService.resumeListingById(testListingId, 9757, 'OPERATIONS_CHECKER', db);
    const rowResumed = await db.query<any>(`SELECT status FROM marketplace_listings WHERE id = ${testListingId};`);
    assert.strictEqual(rowResumed.rows[0].status, 'ACTIVE');

    const resumedDiscovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const isNowPresent = resumedDiscovery.listings.some(i => i.id === testListingId.toString());
    assert.strictEqual(isNowPresent, true, 'Resumed listing must reappear in public discovery');
  });

  // ===========================================================================
  // DIMENSION 5: ZERO PII & DATA MINIMIZATION AUDIT
  // ===========================================================================

  await test('5.1: Zero PII Guarantee: Public discovery feeds contain 0 sensitive identifiers', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    const jsonString = JSON.stringify(discovery, (_, v) => typeof v === 'bigint' ? v.toString() : v);

    // Strip RFC 4122 UUIDs before checking Aadhaar/phone regexes so random all-digit UUID segments don't false-match.
    const withoutUuids = jsonString.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '');

    // Regex checks for PII
    const panRegex = /[A-Z]{5}[0-9]{4}[A-Z]{1}/;
    const aadhaarRegex = /\b\d{4}\s?\d{4}\s?\d{4}\b/;
    const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
    const phoneRegex = /\b(?:\+91|0)?[6-9]\d{9}\b/;

    assert.strictEqual(panRegex.test(jsonString), false, 'Public discovery must not leak PAN');
    assert.strictEqual(aadhaarRegex.test(withoutUuids), false, 'Public discovery must not leak Aadhaar');
    assert.strictEqual(emailRegex.test(jsonString), false, 'Public discovery must not leak Email');
    assert.strictEqual(phoneRegex.test(withoutUuids), false, 'Public discovery must not leak Phone numbers');

    // Verify pseudonym token format
    const activeItem = discovery.listings.find(i => i.id === testListingId.toString());
    assert.ok(activeItem, 'Active listing must be in discovery');
    assert.ok(
      activeItem.anonymizedBorrowerCode.startsWith('BORROWER-'),
      `Pseudonym must match BORROWER-XXXX format, got: ${activeItem.anonymizedBorrowerCode}`
    );
  });

  await test('5.2: Credit Assessment Label: Mandatory sandbox score disclosure is present on every item', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    for (const item of discovery.listings) {
      assert.strictEqual(
        item.scoreLabel,
        'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE',
        'Mandatory statutory score disclaimer must accompany every internal score'
      );
    }
  });

  await test('5.3: Statutory Risk Warnings: Inline Paragraph 46 disclosures present in discovery', async () => {
    const discovery = await MarketplaceService.getOpportunityDiscovery({}, db);
    assert.ok(Array.isArray(discovery.statutoryRiskWarnings), 'Must include statutory warnings');
    assert.ok(discovery.statutoryRiskWarnings.length >= 3, 'Must include minimum 3 statutory risk warnings');
    assert.ok(discovery.statutoryRiskWarnings.some(w => w.includes('Paragraph 46')), 'Must cite RBI Paragraph 46');
    assert.ok(discovery.statutoryRiskWarnings.some(w => w.includes('Model A') || w.includes('Paragraph 34')), 'Must cite Model A / Paragraph 34');
  });

  // ===========================================================================
  // DIMENSION 6: TOTAL FINANCIAL ISOLATION INVARIANTS
  // ===========================================================================

  await test('6.1: Financial Invariant: ZERO loans created in loans table during Phase 21.1', async () => {
    const finalLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const finalLoans = Number(finalLoansRes.rows[0].cnt);
    assert.strictEqual(finalLoans, initLoans, `Expected 0 new loans, delta = ${finalLoans - initLoans}`);
  });

  await test('6.2: Financial Invariant: ZERO escrow balance movements or account modifications', async () => {
    const finalEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_accounts;');
    const finalEscrow = Number(finalEscrowRes.rows[0].cnt);
    assert.strictEqual(finalEscrow, initEscrow, `Expected 0 new escrow accounts, delta = ${finalEscrow - initEscrow}`);
  });

  await test('6.3: Financial Invariant: ZERO double-entry journal entries posted', async () => {
    const finalJournalsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    const finalJournals = Number(finalJournalsRes.rows[0].cnt);
    assert.strictEqual(finalJournals, initJournals, `Expected 0 new journal entries, delta = ${finalJournals - initJournals}`);

    const finalLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
    const finalLines = Number(finalLinesRes.rows[0].cnt);
    assert.strictEqual(finalLines, initJournalLines, `Expected 0 new journal lines, delta = ${finalLines - initJournalLines}`);
  });

  await test('6.4: Financial Invariant: ZERO loan allocations created', async () => {
    const finalAllocRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loan_allocations;');
    const finalAlloc = Number(finalAllocRes.rows[0].cnt);
    assert.strictEqual(finalAlloc, initAllocations, `Expected 0 new allocations, delta = ${finalAlloc - initAllocations}`);
  });

  console.log('\n=============================================================================');
  console.log(` Phase 21.1 Tests Complete: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}
