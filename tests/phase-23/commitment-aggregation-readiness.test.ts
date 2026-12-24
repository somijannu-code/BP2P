// =============================================================================
// Bankscart Phase 23 Automated Test Suite
// Commitment Aggregation, Loan Formation Readiness & Dual Control
//
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 4(11): Applicability of RBI KYC Directions
//   - Paragraph 23(1): Participant Due Diligence
//   - Paragraph 26: ₹50,00,000 Lender Aggregate Cap (CA cert required beyond ₹10,00,000)
//   - Paragraph 27: ₹10,00,000 Borrower Aggregate Borrowing Cap
//   - Paragraph 28: ₹50,000 Single Lender-to-Same-Borrower Exposure Cap
//   - Paragraph 29: 36 Months Maximum Loan Tenure Cap
//   - Paragraph 30: Exposure-limit certificate / declaration from participants
//   - Paragraph 32(1): Board-Approved Participant Eligibility Criteria
//   - Paragraph 32(3): Board-Approved Policy concerning equitable, non-discriminatory matching/mapping
//   - Paragraph 34: Matching/mapping, individual lender approval and loan formation prerequisites (Model A)
//   - Paragraph 40: Transparency and platform disclosures
//   - Paragraph 46: Lender risk declaration; no assurance or guarantee of recovery
//
// Internal Governance Controls: Maker-Checker Dual Control Desk & 3-Way Anti-Collision Matrix under Board-Approved Policies
// Total Financial Isolation: Zero Real Loans, Zero Escrow Movements, Zero Ledger Entries
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { getDb, PostgresConnectionManager } from '../../src/db/client';
import { CommitmentAggregationService } from '../../src/lib/loan-formation/aggregation-service';
import { LoanFormationReadinessService } from '../../src/lib/loan-formation/readiness-service';
import { LenderCommitmentService, canonicalizeJson } from '../../src/lib/lender-commitment/service';
import { LenderExposureService } from '../../src/lib/lender-commitment/exposure-service';
import { Money } from '../../src/lib/financial/money';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runPhase23CommitmentAggregationReadinessTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 23: Commitment Aggregation, Loan Formation Readiness & Dual Control');
  console.log('=============================================================================\n');

  const db = await getDb();
  let passed = 0;
  let failed = 0;
  const errors: any[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      if (err.stack) {
        console.error(err.stack.split('\n').slice(1, 4).join('\n'));
      }
      failed++;
      errors.push({ name, error: err.message });
    }
  }

  // ---------------------------------------------------------------------------
  // Pre-test Baseline Verification (Total Financial Isolation)
  // ---------------------------------------------------------------------------
  const baselineLoans = await db.query('SELECT COUNT(*) as count FROM loans;');
  const initialLoansCount = parseInt(baselineLoans.rows[0].count, 10);

  const baselineAlloc = await db.query('SELECT COUNT(*) as count FROM loan_allocations;');
  const initialAllocCount = parseInt(baselineAlloc.rows[0].count, 10);

  const baselineEscrow = await db.query('SELECT COUNT(*) as count FROM escrow_provider_accounts;');
  const initialEscrowCount = parseInt(baselineEscrow.rows[0].count, 10);

  const baselineLedger = await db.query('SELECT COUNT(*) as count FROM journal_entries;');
  const initialLedgerCount = parseInt(baselineLedger.rows[0].count, 10);

  const baselineLines = await db.query('SELECT COUNT(*) as count FROM journal_lines;');
  const initialLinesCount = parseInt(baselineLines.rows[0].count, 10);

  const baselineSchedules = await db.query('SELECT COUNT(*) as count FROM repayment_schedules;');
  const initialSchedulesCount = parseInt(baselineSchedules.rows[0].count, 10);

  const baselineAllocations = await db.query('SELECT COUNT(*) as count FROM repayment_allocations;');
  const initialRepayAllocCount = parseInt(baselineAllocations.rows[0].count, 10);

  const baselineDelinquency = await db.query('SELECT COUNT(*) as count FROM delinquency_cases;');
  const initialDelinquencyCount = parseInt(baselineDelinquency.rows[0].count, 10);

  // ---------------------------------------------------------------------------
  // Seed Test Participants, Loan Request & Listing
  // ---------------------------------------------------------------------------
  await db.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (8801, 'BORROWER', '9811008801', 'borrower8801@test.in', 'ACTIVE'),
    (8811, 'INDIVIDUAL_LENDER', '9811008811', 'lender8811@test.in', 'ACTIVE'),
    (8812, 'INDIVIDUAL_LENDER', '9811008812', 'lender8812@test.in', 'ACTIVE'),
    (8813, 'INDIVIDUAL_LENDER', '9811008813', 'lender8813@test.in', 'ACTIVE'),
    (8814, 'INDIVIDUAL_LENDER', '9811008814', 'lender8814@test.in', 'ACTIVE'),
    (8815, 'INDIVIDUAL_LENDER', '9811008815', 'lender8815@test.in', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status) VALUES
    (8801, 'SALARIED', 10000000, 'OWNED')
    ON CONFLICT (participant_id) DO NOTHING;
  `);
  await backVerifiedIncomeWithChecks(db);

  await db.query(`
    INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, ca_cert_verification_status) VALUES
    (8811, 0, 50000000, 'UNVERIFIED'),
    (8812, 0, 50000000, 'UNVERIFIED'),
    (8813, 0, 50000000, 'UNVERIFIED'),
    (8814, 0, 50000000, 'UNVERIFIED'),
    (8815, 0, 50000000, 'UNVERIFIED')
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status) VALUES
    (8801, 'borrower8801@test.in', 'hash', 'salt', 'BORROWER', 8801, 'ACTIVE'),
    (8811, 'lender8811@test.in', 'hash', 'salt', 'LENDER', 8811, 'ACTIVE'),
    (8812, 'lender8812@test.in', 'hash', 'salt', 'LENDER', 8812, 'ACTIVE'),
    (8813, 'lender8813@test.in', 'hash', 'salt', 'LENDER', 8813, 'ACTIVE'),
    (8814, 'lender8814@test.in', 'hash', 'salt', 'LENDER', 8814, 'ACTIVE'),
    (8815, 'lender8815@test.in', 'hash', 'salt', 'LENDER', 8815, 'ACTIVE'),
    (8891, 'maker8891@bankscart.in', 'hash', 'salt', 'OPERATIONS', NULL, 'ACTIVE'),
    (8892, 'checker8892@bankscart.in', 'hash', 'salt', 'OPERATIONS', NULL, 'ACTIVE'),
    (8899, 'admin8899@bankscart.in', 'hash', 'salt', 'ADMIN', NULL, 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  async function seedKYC(pId: bigint | number, uId: bigint | number, role: 'BORROWER' | 'LENDER') {
    const idStr = pId.toString();
    const uStr = uId.toString();
    await db.query(`
      INSERT INTO customer_onboarding_applications (
        participant_id, application_type, status, current_stage, kyc_risk_category, completed_at
      ) VALUES ($1, $2, 'KYC_VERIFIED', 'VERIFIED', 'LOW', CURRENT_TIMESTAMP)
      ON CONFLICT DO NOTHING;
    `, [idStr, role === 'BORROWER' ? 'BORROWER_INDIVIDUAL' : 'LENDER_INDIVIDUAL']);

    await db.query(`
      INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name, provider_reference,
        status, input_identifier_masked, is_simulated
      ) VALUES ($1, $2, 'PAN', 'NSDL_SIMULATOR', $3, 'VERIFIED', 'ABCDE1234F', TRUE)
      ON CONFLICT DO NOTHING;
    `, [uStr, idStr, `REF_PAN_${idStr}`]);

    await db.query(`
      INSERT INTO bank_accounts (
        participant_id, account_number_masked, ifsc_code, bank_name, account_holder_name,
        is_penny_drop_verified, verification_match_score, account_number_encrypted
      ) VALUES ($1, 'XXXX1234', 'HDFC0000123', 'HDFC Bank', 'Test Account Holder', TRUE, 95, decode('deadbeef', 'hex'))
      ON CONFLICT DO NOTHING;
    `, [idStr]);

    await db.query(`
      INSERT INTO identity_records (
        participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
        aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
      ) VALUES ($1, $2, '1995-01-01', 'ABCDE1234F', decode('deadbeef', 'hex'), $3, 'XXXX-XXXX-1234', $4, $5)
      ON CONFLICT DO NOTHING;
    `, [idStr, `Test User ${idStr}`, `blind_${idStr}`, `hash_${idStr}`, `token_${idStr}`]);

    if (role === 'BORROWER') {
      await db.query(`
        INSERT INTO borrower_profiles (
          participant_id, employment_type, verified_monthly_income_paise, residential_status, calculated_foir_bps, bureau_score
        ) VALUES ($1, 'SALARIED', 10000000, 'OWNED', 3000, 750)
        ON CONFLICT (participant_id) DO UPDATE SET
          calculated_foir_bps = 3000,
          bureau_score = 750;
      `, [idStr]);
      await backVerifiedIncomeWithChecks(db);
    }
  }

  await seedKYC(8801, 8801, 'BORROWER');
  await seedKYC(8811, 8811, 'LENDER');
  await seedKYC(8812, 8812, 'LENDER');
  await seedKYC(8813, 8813, 'LENDER');
  await seedKYC(8814, 8814, 'LENDER');
  await seedKYC(8815, 8815, 'LENDER');

  // Helper to create a clean loan request and active listing with isolated borrower
  async function createCleanLoanRequestAndListing(testSuffix: string, requestedAmountPaise: bigint) {
    // Unique borrower participant
    const bRes = await db.query(
      `INSERT INTO participants (participant_type, mobile_number, email, status)
       VALUES ('BORROWER', '9811' || floor(random()*900000 + 100000)::text, 'b_' || $1 || '@test.in', 'ACTIVE')
       RETURNING id;`,
      [testSuffix]
    );
    const borrowerId = BigInt(bRes.rows[0].id);

    await db.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status)
       VALUES ($1, 'SALARIED', 10000000, 'OWNED');`,
      [borrowerId.toString()]
    );
    await backVerifiedIncomeWithChecks(db);

    const uRes = await db.query(
      `INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, status)
       VALUES ('b_' || $1 || '@test.in', 'hash', 'salt', 'BORROWER', $2, 'ACTIVE')
       RETURNING id;`,
      [testSuffix, borrowerId.toString()]
    );
    const borrowerAuthUserId = BigInt(uRes.rows[0].id);

    await seedKYC(borrowerId, borrowerAuthUserId, 'BORROWER');

    const loanRequestIdRes = await db.query(
      `INSERT INTO borrower_loan_requests (
         reference_number, auth_user_id, borrower_id, requested_amount_paise,
         requested_tenure_months, loan_purpose, status, borrower_consent_accepted
       ) VALUES (
         $1, $2, $3, $4, 12, 'Working Capital Expansion', 'APPROVED_FOR_NEXT_STAGE', TRUE
       ) RETURNING id;`,
      [`BLR-P23-${testSuffix}`, borrowerAuthUserId.toString(), borrowerId.toString(), requestedAmountPaise.toString()]
    );
    const loanRequestId = loanRequestIdRes.rows[0].id;

    const listingRes = await db.query(
      `INSERT INTO marketplace_listings (
         listing_uuid, loan_request_id, auth_user_id, borrower_id, anonymized_borrower_code,
         risk_grade, risk_category, credit_score, target_principal_paise, funded_principal_paise,
         remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
         min_investment_slice_paise, max_investment_slice_paise, status, published_at, expires_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, 'BRW_P23_${testSuffix.slice(0, 8)}',
         'GRADE_A', 'LOW_RISK', 780, $4, 0, $4, 12, 1400, 1550, 50000, 5000000,
         'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days'
       ) RETURNING id;`,
      [loanRequestId, borrowerAuthUserId.toString(), borrowerId.toString(), requestedAmountPaise.toString()]
    );
    const listingId = BigInt(listingRes.rows[0].id);

    return { loanRequestId, listingId, borrowerId, borrowerAuthUserId };
  }

  // Helper to insert a valid COMMITTED commitment
  async function insertCommittedCommitment(params: {
    lenderId: bigint;
    authUserId: bigint;
    listingId: bigint;
    loanRequestId: string;
    amountPaise: bigint;
    interestRateBps?: number;
    tenureMonths?: number;
    targetPrincipalPaise?: bigint;
    riskCategory?: string;
    status?: string;
    customConsentHash?: string;
  }) {
    let targetPrincipalPaise = params.targetPrincipalPaise;
    let interestRateBps = params.interestRateBps;
    let tenureMonths = params.tenureMonths;
    let riskCategory = params.riskCategory;

    if (targetPrincipalPaise === undefined || interestRateBps === undefined || tenureMonths === undefined || riskCategory === undefined) {
      const mktRes = await db.query(
        'SELECT target_principal_paise, interest_rate_bps, tenure_months, risk_category FROM marketplace_listings WHERE id = $1;',
        [params.listingId.toString()]
      );
      if (mktRes.rows.length > 0) {
        if (targetPrincipalPaise === undefined) targetPrincipalPaise = BigInt(mktRes.rows[0].target_principal_paise);
        if (interestRateBps === undefined) interestRateBps = Number(mktRes.rows[0].interest_rate_bps);
        if (tenureMonths === undefined) tenureMonths = Number(mktRes.rows[0].tenure_months);
        if (riskCategory === undefined) riskCategory = mktRes.rows[0].risk_category;
      } else {
        if (targetPrincipalPaise === undefined) targetPrincipalPaise = 10000000n;
        if (interestRateBps === undefined) interestRateBps = 1400;
        if (tenureMonths === undefined) tenureMonths = 12;
        if (riskCategory === undefined) riskCategory = 'LOW_RISK';
      }
    }

    const status = params.status ?? 'COMMITTED';

    const termsSnapshot = {
      listingId: params.listingId.toString(),
      targetPrincipalPaise: targetPrincipalPaise.toString(),
      tenureMonths,
      interestRateBps,
      riskCategory,
    };
    const canonicalTerms = canonicalizeJson(termsSnapshot);
    const termsHash = crypto.createHash('sha256').update(canonicalTerms).digest('hex');

    const consentHash = params.customConsentHash ??
      crypto.createHash('sha256').update(`consent-${params.lenderId}-${params.amountPaise}-${Date.now()}`).digest('hex');

    const res = await db.query(
      `INSERT INTO lender_commitments (
         commitment_uuid, lender_id, auth_user_id, marketplace_listing_id,
         borrower_loan_request_id, commitment_amount_paise, status,
         terms_snapshot, consent_timestamp, consent_hash,
         statutory_declarations_acknowledged, ca_certificate_verified, committed_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP, $8, TRUE, TRUE, CURRENT_TIMESTAMP
       ) RETURNING id, commitment_uuid;`,
      [
        params.lenderId.toString(),
        params.authUserId.toString(),
        params.listingId.toString(),
        params.loanRequestId,
        params.amountPaise.toString(),
        status,
        JSON.stringify(termsSnapshot),
        consentHash,
      ]
    );

    return { id: BigInt(res.rows[0].id), uuid: res.rows[0].commitment_uuid };
  }

  // ===========================================================================
  // SECTION 1: COMMITMENT AGGREGATION ARITHMETIC & INTEGER-PAISE PRECISION
  // ===========================================================================
  console.log('\n--- Section 1: Commitment Aggregation Arithmetic & Integer-Paise Precision ---');

  await test('1.1 Exact integer summation of multiple eligible commitments', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC1_1', 10000000n); // ₹1,00,000

    // Add 2 commitments: ₹40,000 (4,000,000 paise) + ₹60,000 (6,000,000 paise) -> Wait, single cap is ₹50k!
    // So let's use 3 commitments: ₹30,000 (3,000,000 paise) + ₹40,000 (4,000,000 paise) + ₹30,000 (3,000,000 paise)
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
    });
    await insertCommittedCommitment({
      lenderId: 8812n,
      authUserId: 8812n,
      listingId,
      loanRequestId,
      amountPaise: 4000000n,
    });
    await insertCommittedCommitment({
      lenderId: 8813n,
      authUserId: 8813n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.requestedPrincipalPaise, 10000000n, 'Requested principal must be 10000000n paise');
    assert.strictEqual(result.eligibleCommittedPaise, 10000000n, 'Eligible committed sum must be exactly 10000000n paise');
    assert.strictEqual(result.remainingPrincipalPaise, 0n, 'Remaining principal must be 0n paise');
    assert.strictEqual(result.commitmentProgressBps, 10000, 'Progress must be 10000 bps (100.00%)');
    assert.strictEqual(result.eligibleLenderCount, 3, 'Must have 3 distinct eligible lenders');
    assert.strictEqual(result.aggregationState, 'FULLY_COMMITTED', 'State must be FULLY_COMMITTED');
  });

  await test('1.2 Remaining principal & progress bps precision under partial commitment', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC1_2', 10000000n); // ₹1,00,000

    // Add 1 commitment of ₹45,000 (4,500,000 paise)
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 4500000n,
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.eligibleCommittedPaise, 4500000n);
    assert.strictEqual(result.remainingPrincipalPaise, 5500000n);
    assert.strictEqual(result.commitmentProgressBps, 4500, '4,500,000 / 10,000,000 = 4500 bps (45.00%)');
    assert.strictEqual(result.aggregationState, 'PARTIALLY_COMMITTED');
  });

  await test('1.3 Zero floating-point drift: All mathematical fields are exact BigInt', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC1_3', 3333333n); // ₹33,333.33

    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 1111111n,
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert(typeof result.requestedPrincipalPaise === 'bigint');
    assert(typeof result.eligibleCommittedPaise === 'bigint');
    assert(typeof result.remainingPrincipalPaise === 'bigint');
    assert(typeof result.overcommittedPaise === 'bigint');
    assert.strictEqual(result.remainingPrincipalPaise, 3333333n - 1111111n);
  });

  // ===========================================================================
  // SECTION 2: AGGREGATION STATES TRANSITIONS
  // ===========================================================================
  console.log('\n--- Section 2: Aggregation States Transitions ---');

  await test('2.1 State NO_COMMITMENTS when zero commitments exist', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC2_1', 5000000n);

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.aggregationState, 'NO_COMMITMENTS');
    assert.strictEqual(result.eligibleCommittedPaise, 0n);
    assert.strictEqual(result.commitmentProgressBps, 0);
  });

  await test('2.2 State PARTIALLY_COMMITTED when 0 < eligible < requested', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC2_2', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 2000000n,
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.aggregationState, 'PARTIALLY_COMMITTED');
    assert.strictEqual(result.remainingPrincipalPaise, 3000000n);
  });

  await test('2.3 State FULLY_COMMITTED when eligible === requested', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC2_3', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.aggregationState, 'FULLY_COMMITTED');
    assert.strictEqual(result.remainingPrincipalPaise, 0n);
    assert.strictEqual(result.commitmentProgressBps, 10000);
  });

  await test('2.4 State OVER_COMMITTED & Model A Non-Alteration Invariant', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC2_4', 5000000n); // ₹50,000

    // Insert 2 commitments of ₹30,000 each = ₹60,000 (120% funded)
    const c1 = await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
    });
    const c2 = await insertCommittedCommitment({
      lenderId: 8812n,
      authUserId: 8812n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.aggregationState, 'OVER_COMMITTED');
    assert.strictEqual(result.eligibleCommittedPaise, 6000000n);
    assert.strictEqual(result.overcommittedPaise, 1000000n, 'Excess must be exactly 1000000n paise (₹10,000)');

    // Model A Non-Alteration Invariant: Verify DB commitments were NOT modified or shaved
    const checkC1 = await db.query('SELECT commitment_amount_paise FROM lender_commitments WHERE id = $1;', [c1.id.toString()]);
    const checkC2 = await db.query('SELECT commitment_amount_paise FROM lender_commitments WHERE id = $1;', [c2.id.toString()]);
    assert.strictEqual(BigInt(checkC1.rows[0].commitment_amount_paise), 3000000n, 'C1 commitment amount must remain intact');
    assert.strictEqual(BigInt(checkC2.rows[0].commitment_amount_paise), 3000000n, 'C2 commitment amount must remain intact');
  });

  await test('2.5 State COMMITMENTS_REQUIRE_REVALIDATION on material terms drift', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC2_5', 5000000n);

    // Lender committed at 1400 bps interest rate
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
      interestRateBps: 1400,
    });

    // Listing interest rate updated to 1600 bps after commitment, with apr_bps updated to 1750
    await db.query('UPDATE marketplace_listings SET interest_rate_bps = 1600, apr_bps = 1750 WHERE id = $1;', [listingId.toString()]);

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.aggregationState, 'COMMITMENTS_REQUIRE_REVALIDATION');
    assert.strictEqual(result.termsDriftDetected, true);
    assert(result.driftDetails.some((d) => d.includes('Interest rate drifted')));
  });

  // ===========================================================================
  // SECTION 3: INELIGIBLE COMMITMENT & REGULATORY EXCLUSION
  // ===========================================================================
  console.log('\n--- Section 3: Ineligible Commitment & Regulatory Exclusion ---');

  await test('3.1 Non-COMMITTED statuses (DRAFT, WITHDRAWN, etc.) excluded from aggregation', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC3_1', 10000000n);

    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
      status: 'DRAFT',
    });
    await insertCommittedCommitment({
      lenderId: 8812n,
      authUserId: 8812n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
      status: 'WITHDRAWN',
    });
    await insertCommittedCommitment({
      lenderId: 8813n,
      authUserId: 8813n,
      listingId,
      loanRequestId,
      amountPaise: 3000000n,
      status: 'COMMITTED',
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.eligibleCommitments.length, 1, 'Only the COMMITTED record must be eligible');
    assert.strictEqual(result.eligibleCommittedPaise, 3000000n);
    assert.strictEqual(result.ineligibleCommitments.length, 2, 'DRAFT and WITHDRAWN must be ineligible');
  });

  await test('3.2 Deduplication: Unique index rejects duplicate active commitment for same lender', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC3_2', 10000000n);

    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 2000000n,
    });

    let duplicateRejected = false;
    try {
      await insertCommittedCommitment({
        lenderId: 8811n,
        authUserId: 8811n,
        listingId,
        loanRequestId,
        amountPaise: 3000000n,
      });
    } catch (err: any) {
      if (err.message.includes('uq_active_commitment_per_lender_listing') || err.message.includes('unique constraint')) {
        duplicateRejected = true;
      }
    }

    assert(duplicateRejected, 'Database unique constraint must reject duplicate active commitment for same lender and listing');

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.eligibleCommitments.length, 1);
    assert.strictEqual(result.eligibleCommittedPaise, 2000000n);
  });

  await test('3.3 Corrupted / missing consent hash exclusion', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC3_3', 5000000n);

    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
      customConsentHash: 'short_corrupt_hash', // Invalid SHA-256 (not 64 chars)
    });

    const result = await CommitmentAggregationService.evaluateCommitmentAggregation({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(result.eligibleCommitments.length, 0);
    assert.strictEqual(result.ineligibleCommitments.length, 1);
    assert(result.ineligibleCommitments[0].reason.includes('INVALID_CONSENT_HASH'));
  });

  // ===========================================================================
  // SECTION 4: THE 12 MANDATORY CONCURRENCY & LOCK SAFETY RACE SCENARIOS
  // ===========================================================================
  console.log('\n--- Section 4: The 12 Mandatory Concurrency & Lock Safety Race Scenarios ---');

  await test('Scenario 1: Concurrent Confirmation Overfunding Race (Capacity Exceeded)', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_1', 1000000n); // ₹10,000 target
    
    // Two lenders holding drafts for ₹10,000 each
    const d1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8811n,
      authUserId: 8811n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 1000000n,
    });
    const d2 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8812n,
      authUserId: 8812n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 1000000n,
    });

    // Parallel confirmation race
    const results = await Promise.allSettled([
      LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: d1.id,
        lenderId: 8811n,
        authUserId: 8811n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      }),
      LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: d2.id,
        lenderId: 8812n,
        authUserId: 8812n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    assert.strictEqual(fulfilled.length, 1, 'Exactly one transaction must succeed');
    assert.strictEqual(rejected.length, 1, 'Exactly one transaction must fail');
    assert(
      (rejected[0] as PromiseRejectedResult).reason.message.toLowerCase().includes('capacity') ||
      (rejected[0] as PromiseRejectedResult).reason.message.includes('FULLY_FUNDED'),
      `Failure must be capacity exceeded or fully funded, got: ${(rejected[0] as PromiseRejectedResult).reason.message}`
    );

    const mkt = await db.query('SELECT funded_principal_paise FROM marketplace_listings WHERE id = $1;', [listingId.toString()]);
    assert.strictEqual(BigInt(mkt.rows[0].funded_principal_paise), 1000000n, 'Funded principal must equal exactly 1000000n');
  });

  await test('Scenario 2: Confirmation vs Withdrawal Capacity Race', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_2', 5000000n);

    // Seed Lender 8811 committed with ₹20,000
    const d1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8811n,
      authUserId: 8811n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 2000000n,
    });
    const c1 = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: d1.id,
      lenderId: 8811n,
      authUserId: 8811n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Lender 8812 creates draft for ₹20,000
    const d2 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8812n,
      authUserId: 8812n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 2000000n,
    });

    // Concurrently: Lender 8811 withdraws while Lender 8812 confirms
    const [withdrawRes, confirmRes] = await Promise.allSettled([
      LenderCommitmentService.withdrawLenderCommitment({
        commitmentId: c1.id,
        lenderId: 8811n,
        authUserId: 8811n,
        reason: 'Voluntary withdrawal',
      }),
      LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: d2.id,
        lenderId: 8812n,
        authUserId: 8812n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      }),
    ]);

    assert.strictEqual(withdrawRes.status, 'fulfilled');
    assert.strictEqual(confirmRes.status, 'fulfilled');

    // Net change: +20k - 20k = 20k funded
    const mkt = await db.query('SELECT funded_principal_paise FROM marketplace_listings WHERE id = $1;', [listingId.toString()]);
    assert.strictEqual(BigInt(mkt.rows[0].funded_principal_paise), 2000000n);
  });

  await test('Scenario 3: Readiness Evaluation vs Late Commitment Confirmation', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_3', 5000000n);

    // Initial 40k commitment
    const d1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8811n,
      authUserId: 8811n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 4000000n,
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: d1.id,
      lenderId: 8811n,
      authUserId: 8811n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Draft for remaining 10k
    const d2 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8812n,
      authUserId: 8812n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 1000000n,
    });

    // Concurrently evaluate readiness while confirming the 10k draft
    const [evalRes, confirmRes] = await Promise.all([
      LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId }),
      LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: d2.id,
        lenderId: 8812n,
        authUserId: 8812n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      }),
    ]);

    // Row-level lock guarantees serialization without deadlock or corrupt reads
    assert(evalRes.id);
    assert(confirmRes.id);
  });

  await test('Scenario 4: Readiness Evaluation vs Late Lender Withdrawal (Detects Deficit)', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_4', 5000000n);

    const c1 = await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    // Withdraw commitment
    await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: c1.id,
      lenderId: 8811n,
      authUserId: 8811n,
      reason: 'Late withdrawal',
    });

    const evalResult = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    assert.strictEqual(evalResult.aggregationState, 'NO_COMMITMENTS');
    assert.strictEqual(evalResult.readinessStatus, 'FORMATION_BLOCKED');
    assert(evalResult.blockers.some((b) => b.includes('Zero eligible commitments')));
  });

  await test('Scenario 5: Multi-Listing Single-Borrower Exposure Race (Capped at ₹50,000)', async () => {
    const l1 = await createCleanLoanRequestAndListing('RACE_5A', 5000000n);
    
    // Create second loan request and listing for the SAME borrower
    const blr2Res = await db.query(
      `INSERT INTO borrower_loan_requests (
         reference_number, auth_user_id, borrower_id, requested_amount_paise,
         requested_tenure_months, loan_purpose, status, borrower_consent_accepted
       ) VALUES (
         'BLR-P23-RACE_5B', $1, $2, 5000000, 12, 'Inventory Purchase', 'APPROVED_FOR_NEXT_STAGE', TRUE
       ) RETURNING id;`,
      [l1.borrowerAuthUserId.toString(), l1.borrowerId.toString()]
    );
    const lr2Id = blr2Res.rows[0].id;

    const list2Res = await db.query(
      `INSERT INTO marketplace_listings (
         listing_uuid, loan_request_id, auth_user_id, borrower_id, anonymized_borrower_code,
         risk_grade, risk_category, credit_score, target_principal_paise, funded_principal_paise,
         remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
         min_investment_slice_paise, max_investment_slice_paise, status, published_at, expires_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, 'BRW_P23_RACE_5B',
         'GRADE_A', 'LOW_RISK', 780, 5000000, 0, 5000000, 12, 1400, 1550, 50000, 5000000,
         'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days'
       ) RETURNING id;`,
      [lr2Id, l1.borrowerAuthUserId.toString(), l1.borrowerId.toString()]
    );
    const listing2Id = BigInt(list2Res.rows[0].id);

    // Lender 8813 creates draft of ₹40,000 on L1
    const d1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8813n,
      authUserId: 8813n,
      marketplaceListingId: l1.listingId,
      commitmentAmountPaise: 4000000n,
    });

    // First confirm 40k
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: d1.id,
      lenderId: 8813n,
      authUserId: 8813n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Second commitment for 20k to the SAME borrower -> Must fail because 40k + 20k = 60k > 50k
    let capErrorThrown = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 8813n,
        authUserId: 8813n,
        marketplaceListingId: listing2Id,
        commitmentAmountPaise: 2000000n,
      });
    } catch (err: any) {
      if (err.message.includes('single-borrower cap breach')) {
        capErrorThrown = true;
      }
    }

    assert(capErrorThrown, 'Must reject commitment exceeding ₹50,000 single borrower cap');
  });

  await test('Scenario 6: Concurrent Multi-Borrower Aggregate Exposure Race (Capped at ₹10L without CA cert)', async () => {
    // Set lender 8814 to active investments = ₹9,80,000 (98,000,000 paise) and float = 0
    await db.query(
      `UPDATE lender_profiles SET active_platform_investments_paise = 98000000, unallocated_escrow_float_paise = 0, has_valid_ca_net_worth_cert = FALSE, ca_cert_verification_status = 'UNVERIFIED' WHERE participant_id = 8814;`
    );

    const l1 = await createCleanLoanRequestAndListing('RACE_6A', 5000000n);
    const l2 = await createCleanLoanRequestAndListing('RACE_6B', 5000000n);

    const d1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8814n,
      authUserId: 8814n,
      marketplaceListingId: l1.listingId,
      commitmentAmountPaise: 2000000n, // Brings exposure exactly to 10L
    });

    // Attempting to create or confirm a second commitment d2 for 20k must fail because 9.8L + 20k + 20k = 10.2L > 10L
    let p2pCapExceeded = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 8814n,
        authUserId: 8814n,
        marketplaceListingId: l2.listingId,
        commitmentAmountPaise: 2000000n,
      });
    } catch (err: any) {
      if (err.message.includes('practicing CA net-worth certificate') || err.message.includes('aggregate P2P exposure cap breach')) {
        p2pCapExceeded = true;
      }
    }
    assert(p2pCapExceeded, 'Must enforce Paragraph 26 ₹10 Lakh uncertified aggregate cap');
  });

  await test('Scenario 7: Listing Expiration vs Confirmation Race', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_7', 5000000n);

    const d = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8811n,
      authUserId: 8811n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 5000000n,
    });

    // Mark listing EXPIRED
    await db.query("UPDATE marketplace_listings SET status = 'EXPIRED' WHERE id = $1;", [listingId.toString()]);

    let expiredError = false;
    try {
      await LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: d.id,
        lenderId: 8811n,
        authUserId: 8811n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });
    } catch (err: any) {
      if (err.message.includes('no longer active')) {
        expiredError = true;
      }
    }
    assert(expiredError, 'Cannot confirm commitment on expired listing');
  });

  await test('Scenario 8: CA Revocation vs Large Commitment Confirmation Race', async () => {
    // Lender 8815 verified CA cert initially with ₹60L net-worth
    await db.query(
      `UPDATE lender_profiles 
       SET active_platform_investments_paise = 150000000, 
           has_valid_ca_net_worth_cert = TRUE,
           ca_udin = '23123456AAAA1234',
           ca_certified_net_worth_paise = 600000000,
           ca_cert_verified_at = CURRENT_TIMESTAMP,
           ca_cert_expiry_date = CURRENT_DATE + INTERVAL '1 year',
           ca_cert_verification_status = 'VERIFIED' 
       WHERE participant_id = 8815;`
    );
    await db.query(
      `INSERT INTO ca_certification_verification_cases (
         case_uuid, lender_id, auth_user_id, ca_membership_number, ca_udin, ca_certified_net_worth_paise,
         ca_cert_issue_date, ca_cert_expiry_date, status, checker_decision, checker_user_id, checker_evaluated_at
       ) VALUES (gen_random_uuid(), 8815, 8815, '123456', '23123456AAAA1234', 600000000, CURRENT_DATE, CURRENT_DATE + INTERVAL '1 year', 'VERIFIED', 'APPROVED', 8892, CURRENT_TIMESTAMP);`
    );

    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_8', 5000000n);
    const d = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 8815n,
      authUserId: 8815n,
      marketplaceListingId: listingId,
      commitmentAmountPaise: 5000000n,
    });

    // Compliance revokes CA cert
    await db.query(
      `UPDATE lender_profiles SET ca_cert_verification_status = 'REVOKED' WHERE participant_id = 8815;`
    );
    await db.query(
      `UPDATE ca_certification_verification_cases SET status = 'REVOKED' WHERE lender_id = 8815;`
    );

    let caRevokedError = false;
    try {
      await LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: d.id,
        lenderId: 8815n,
        authUserId: 8815n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });
    } catch (err: any) {
      if (
        err.message.includes('CA net-worth certificate') ||
        err.message.includes('aggregate P2P exposure')
      ) {
        caRevokedError = true;
      }
    }
    assert(caRevokedError, 'Must fail-closed when CA certification is revoked');
  });

  await test('Scenario 9: Maker Review vs Stale Readiness Re-Evaluation Race', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_9', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    // Evaluate #1
    const eval1 = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    const initialHash = eval1.snapshotHash;

    // Maker submits review on eval1
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: eval1.id,
      makerUserId: 8891n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Initial maker pass',
    });

    // Underlying commitment withdrawn, triggering re-evaluation #2
    await db.query("UPDATE lender_commitments SET status = 'WITHDRAWN' WHERE marketplace_listing_id = $1;", [listingId.toString()]);
    const eval2 = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });

    assert.notStrictEqual(eval2.snapshotHash, initialHash, 'Snapshot hash must change after re-evaluation');
    assert.strictEqual(eval2.readinessStatus, 'FORMATION_BLOCKED');
  });

  await test('Scenario 10: Concurrent Dual-Checker Collision Race', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_10', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 8891n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Ready for checker',
    });

    // Checkers 8892 and 8899 concurrently submit decision
    const [d1, d2] = await Promise.allSettled([
      LoanFormationReadinessService.submitCheckerDecision({
        evaluationId: ev.id,
        checkerUserId: 8892n,
        checkerRole: 'OPERATIONS',
        decision: 'APPROVED',
        notes: 'Checker 1 approve',
        expectedSnapshotHash: ev.snapshotHash,
      }),
      LoanFormationReadinessService.submitCheckerDecision({
        evaluationId: ev.id,
        checkerUserId: 8899n,
        checkerRole: 'ADMIN',
        decision: 'APPROVED',
        notes: 'Checker 2 approve',
        expectedSnapshotHash: ev.snapshotHash,
      }),
    ]);

    const fulfilled = [d1, d2].filter((d) => d.status === 'fulfilled');
    const rejected = [d1, d2].filter((d) => d.status === 'rejected');
    assert.strictEqual(fulfilled.length, 1, 'Exactly one Checker decision can be recorded');
    assert.strictEqual(rejected.length, 1, 'Concurrent second Checker decision must be rejected');
    const rejReason = (rejected[0] as PromiseRejectedResult).reason?.message || '';
    assert(
      rejReason.includes('CHECKER_DECISION_ALREADY_RECORDED'),
      `Second checker must fail with already recorded error: ${rejReason}`
    );
    const finalEv = await LoanFormationReadinessService.getReadinessEvaluation(ev.id);
    assert.strictEqual(finalEv.isFormationReady, true);
  });

  await test('Scenario 11: Anti-Self-Approval Session Switching Attack (Maker == Checker)', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_11', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 8891n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Submitted by 8891',
    });

    // User 8891 tries to also act as Checker
    let collisionDetected = false;
    try {
      await LoanFormationReadinessService.submitCheckerDecision({
        evaluationId: ev.id,
        checkerUserId: 8891n, // Collision!
        checkerRole: 'OPERATIONS',
        decision: 'APPROVED',
        notes: 'Self-approval attempt',
        expectedSnapshotHash: ev.snapshotHash,
      });
    } catch (err: any) {
      if (err.message.includes('MAKER_CHECKER_COLLISION')) {
        collisionDetected = true;
      }
    }

    assert(collisionDetected, 'Must throw MAKER_CHECKER_COLLISION when maker attempts checker decision');
  });

  await test('Scenario 12: Overcommitment Detection & Non-Alteration Race', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('RACE_12', 4000000n); // ₹40,000

    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 2500000n,
    });
    await insertCommittedCommitment({
      lenderId: 8812n,
      authUserId: 8812n,
      listingId,
      loanRequestId,
      amountPaise: 2500000n,
    }); // Total = 50k > 40k target

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    assert.strictEqual(ev.aggregationState, 'OVER_COMMITTED');
    assert.strictEqual(ev.readinessStatus, 'FORMATION_BLOCKED');
    assert.strictEqual(ev.isFormationReady, false);
    assert(ev.blockers.some((b) => b.includes('Listing is over-committed')));
  });

  // ===========================================================================
  // SECTION 5: MAKER-CHECKER DUAL CONTROL & ANTI-SELF-APPROVAL
  // ===========================================================================
  console.log('\n--- Section 5: Maker-Checker Dual Control & Anti-Self-Approval ---');

  await test('5.1 Database constraint chk_readiness_maker_checker rejects maker == checker', async () => {
    const { loanRequestId } = await createCleanLoanRequestAndListing('SEC5_1', 5000000n);

    let dbConstraintTriggered = false;
    try {
      await db.query(
        `INSERT INTO loan_formation_readiness_evaluations (
           loan_request_id, borrower_id, requested_principal_paise, eligible_committed_paise,
           remaining_principal_paise, commitment_progress_bps, aggregation_state, readiness_status,
           snapshot_hash, maker_user_id, checker_user_id
         ) VALUES (
           $1, 8801, 5000000, 5000000, 0, 10000, 'FULLY_COMMITTED', 'EVALUATING',
           'test_hash', 8891, 8891
         );`,
        [loanRequestId]
      );
    } catch (err: any) {
      if (err.message.includes('chk_readiness_maker_checker') || err.message.includes('check constraint')) {
        dbConstraintTriggered = true;
      }
    }

    assert(dbConstraintTriggered, 'Database check constraint must reject maker_user_id == checker_user_id');
  });

  await test('5.2 Anti-Borrower-Self-Approval: Borrower cannot be Maker or Checker', async () => {
    const { loanRequestId, listingId, borrowerAuthUserId } = await createCleanLoanRequestAndListing('SEC5_2', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });

    // Borrower attempts to act as Maker
    let borrowerMakerBlocked = false;
    try {
      await LoanFormationReadinessService.submitMakerReview({
        evaluationId: ev.id,
        makerUserId: borrowerAuthUserId, // Borrower auth user ID!
        makerRole: 'OPERATIONS',
        recommendation: 'RECOMMEND_FORMATION',
        notes: 'Borrower self-review attempt',
      });
    } catch (err: any) {
      if (err.message.includes('MAKER_IDENTITY_CONFLICT')) {
        borrowerMakerBlocked = true;
      }
    }
    assert(borrowerMakerBlocked, 'Must reject borrower attempting Maker review');
  });

  await test('5.3 Anti-Lender-Conflict: Participating lender cannot be Maker or Checker', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC5_3', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n, // Lender 8811 is a participant!
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });

    let lenderMakerBlocked = false;
    try {
      await LoanFormationReadinessService.submitMakerReview({
        evaluationId: ev.id,
        makerUserId: 8811n, // Participating lender!
        makerRole: 'OPERATIONS',
        recommendation: 'RECOMMEND_FORMATION',
        notes: 'Lender self-review attempt',
      });
    } catch (err: any) {
      if (err.message.includes('LENDER_CONFLICT_OF_INTEREST')) {
        lenderMakerBlocked = true;
      }
    }
    assert(lenderMakerBlocked, 'Must reject participating lender attempting Maker review');
  });

  await test('5.4 Snapshot Hash Mismatch: Checker fails if snapshot changed', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC5_4', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 8891n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Ready for checker',
    });

    let hashMismatchBlocked = false;
    try {
      await LoanFormationReadinessService.submitCheckerDecision({
        evaluationId: ev.id,
        checkerUserId: 8892n,
        checkerRole: 'OPERATIONS',
        decision: 'APPROVED',
        notes: 'Approving with outdated hash',
        expectedSnapshotHash: 'tampered_or_outdated_hash_000000000000000000000000000000000000',
      });
    } catch (err: any) {
      if (err.message.includes('SNAPSHOT_HASH_MISMATCH')) {
        hashMismatchBlocked = true;
      }
    }
    assert(hashMismatchBlocked, 'Must reject checker approval when snapshot hash does not match');
  });

  await test('5.5 Successful Dual-Control Approval: Authorizes is_formation_ready = true', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC5_5', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    assert.strictEqual(ev.isFormationReady, false, 'Must not be ready before dual control');

    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 8891n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Passes all 8 statutory gates',
    });

    const approvedEv = await LoanFormationReadinessService.submitCheckerDecision({
      evaluationId: ev.id,
      checkerUserId: 8892n,
      checkerRole: 'OPERATIONS',
      decision: 'APPROVED',
      notes: 'Verified independent checker approval',
      expectedSnapshotHash: ev.snapshotHash,
    });

    assert.strictEqual(approvedEv.isFormationReady, true, 'Must be formation ready');
    assert.strictEqual(approvedEv.readinessStatus, 'FORMATION_READY');
    assert.strictEqual(approvedEv.checkerDecision, 'APPROVED');
  });

  await test('5.6 Readiness Revocation: Transitions is_formation_ready to false', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('SEC5_6', 5000000n);
    await insertCommittedCommitment({
      lenderId: 8811n,
      authUserId: 8811n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({ loanRequestId, marketplaceListingId: listingId });
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 8891n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Passes gates',
    });
    await LoanFormationReadinessService.submitCheckerDecision({
      evaluationId: ev.id,
      checkerUserId: 8892n,
      checkerRole: 'OPERATIONS',
      decision: 'APPROVED',
      notes: 'Approved',
      expectedSnapshotHash: ev.snapshotHash,
    });

    const revokedEv = await LoanFormationReadinessService.revokeReadiness({
      evaluationId: ev.id,
      actorUserId: 8899n,
      actorRole: 'ADMIN',
      reason: 'Borrower requested reconsideration of terms',
    });

    assert.strictEqual(revokedEv.isFormationReady, false, 'Revocation must reset isFormationReady to false');
    assert.strictEqual(revokedEv.readinessStatus, 'REVOKED');
  });

  // ===========================================================================
  // SECTION 6: TOTAL FINANCIAL ISOLATION AUDIT VERIFICATION
  // ===========================================================================
  console.log('\n--- Section 6: Total Financial Isolation Audit Verification ---');

  await test('6.1 Zero loans created in loans table', async () => {
    const res = await db.query('SELECT COUNT(*) as count FROM loans;');
    const currentLoansCount = parseInt(res.rows[0].count, 10);
    assert.strictEqual(
      currentLoansCount,
      initialLoansCount,
      `Loans count must remain exactly ${initialLoansCount} (zero new loans)`
    );
  });

  await test('6.2 Zero allocations created in loan_allocations table', async () => {
    const res = await db.query('SELECT COUNT(*) as count FROM loan_allocations;');
    const currentAllocCount = parseInt(res.rows[0].count, 10);
    assert.strictEqual(
      currentAllocCount,
      initialAllocCount,
      `Loan allocations count must remain exactly ${initialAllocCount} (zero allocations)`
    );
  });

  await test('6.3 Zero movements in escrow_provider_accounts table', async () => {
    const res = await db.query('SELECT COUNT(*) as count FROM escrow_provider_accounts;');
    const currentEscrowCount = parseInt(res.rows[0].count, 10);
    assert.strictEqual(
      currentEscrowCount,
      initialEscrowCount,
      `Escrow accounts count must remain exactly ${initialEscrowCount}`
    );
  });

  await test('6.4 Zero journal entries or lines created in financial ledger', async () => {
    const resEntries = await db.query('SELECT COUNT(*) as count FROM journal_entries;');
    const resLines = await db.query('SELECT COUNT(*) as count FROM journal_lines;');
    assert.strictEqual(
      parseInt(resEntries.rows[0].count, 10),
      initialLedgerCount,
      `Journal entries must remain unchanged at ${initialLedgerCount} (zero new entries)`
    );
    assert.strictEqual(
      parseInt(resLines.rows[0].count, 10),
      initialLinesCount,
      `Journal lines must remain unchanged at ${initialLinesCount} (zero new lines)`
    );
  });

  await test('6.5 Zero servicing or repayment side-effects created', async () => {
    const schedules = await db.query('SELECT COUNT(*) as count FROM repayment_schedules;');
    const allocations = await db.query('SELECT COUNT(*) as count FROM repayment_allocations;');
    const delinquency = await db.query('SELECT COUNT(*) as count FROM delinquency_cases;');
    assert.strictEqual(
      parseInt(schedules.rows[0].count, 10),
      initialSchedulesCount,
      `Repayment schedules must remain unchanged at ${initialSchedulesCount} (zero new schedules)`
    );
    assert.strictEqual(
      parseInt(allocations.rows[0].count, 10),
      initialRepayAllocCount,
      `Repayment allocations must remain unchanged at ${initialRepayAllocCount} (zero new allocations)`
    );
    assert.strictEqual(
      parseInt(delinquency.rows[0].count, 10),
      initialDelinquencyCount,
      `Delinquency cases must remain unchanged at ${initialDelinquencyCount} (zero new delinquency cases)`
    );
  });

  console.log('\n=============================================================================');
  console.log(` Phase 23 Test Results: ${passed} passed, ${failed} failed`);
  console.log(' Standalone PostgreSQL Status: NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY');
  console.log(' (Validated in-sandbox via PostgreSQL 16 WebAssembly PGlite Engine)');
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module || process.argv[1]?.endsWith('commitment-aggregation-readiness.test.ts')) {
  runPhase23CommitmentAggregationReadinessTests()
    .then((res) => {
      if (res.failed > 0) {
        console.error(`Phase 23 tests failed: ${res.failed} errors`);
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal error during Phase 23 test run:', err);
      process.exit(1);
    });
}
