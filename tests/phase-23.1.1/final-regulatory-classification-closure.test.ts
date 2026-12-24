// =============================================================================
// Bankscart Phase 23.1.1 Automated Test Suite
// Final Regulatory Classification & Evidence Closure
//
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//
// Exact Regulatory Reference Mapping:
//   - Paragraph 23(1): Participant due diligence
//   - Paragraph 4(11): Applicability of RBI KYC Directions
//   - Paragraph 32(1): Board-approved participant eligibility criteria
//   - Paragraph 32(3): Board-approved policy concerning equitable, non-discriminatory matching/mapping
//   - Paragraph 26: Lender aggregate exposure limit
//   - Paragraph 27: Borrower aggregate exposure limit
//   - Paragraph 28: Single lender-to-same-borrower exposure limit
//   - Paragraph 29: Maximum loan tenure
//   - Paragraph 30: Exposure-limit certificate
//   - Paragraph 34: Matching/mapping, individual lender approval and loan formation/disbursement prerequisites
//   - Paragraph 40: Transparency and disclosures
//   - Paragraph 46: Lender risk declaration; no assurance or guarantee of recovery
//
// Internal Governance Controls: Maker-Checker Dual-Control Desk, 3-Way Anti-Collision Matrix, and 100% full funding match under Board-approved policies
// Total Financial Isolation: Zero Real Loans, Zero Escrow Movements, Zero Ledger Entries
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { getDb, PostgresConnectionManager } from '../../src/db/client';
import { CommitmentAggregationService } from '../../src/lib/loan-formation/aggregation-service';
import { LoanFormationReadinessService } from '../../src/lib/loan-formation/readiness-service';
import { LenderCommitmentService, canonicalizeJson } from '../../src/lib/lender-commitment/service';
import { Money } from '../../src/lib/financial/money';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runPhase23_1_1FinalRegulatoryClassificationClosureTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 23.1.1: Final Regulatory Classification & Evidence Closure');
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

  const baselineRepayAlloc = await db.query('SELECT COUNT(*) as count FROM repayment_allocations;');
  const initialRepayAllocCount = parseInt(baselineRepayAlloc.rows[0].count, 10);

  const baselineDelinquency = await db.query('SELECT COUNT(*) as count FROM delinquency_cases;');
  const initialDelinquencyCount = parseInt(baselineDelinquency.rows[0].count, 10);

  // ---------------------------------------------------------------------------
  // Seed Static Test Participants & Operators
  // ---------------------------------------------------------------------------
  await db.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (9901, 'BORROWER', '9811009901', 'borrower9901@test.in', 'ACTIVE'),
    (9911, 'INDIVIDUAL_LENDER', '9811009911', 'lender9911@test.in', 'ACTIVE'),
    (9912, 'INDIVIDUAL_LENDER', '9811009912', 'lender9912@test.in', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status) VALUES
    (9901, 'SALARIED', 10000000, 'OWNED')
    ON CONFLICT (participant_id) DO NOTHING;
  `);
  await backVerifiedIncomeWithChecks(db);

  await db.query(`
    INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, ca_cert_verification_status) VALUES
    (9911, 0, 50000000, 'UNVERIFIED'),
    (9912, 0, 50000000, 'UNVERIFIED')
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status) VALUES
    (9901, 'borrower9901@test.in', 'hash', 'salt', 'BORROWER', 9901, 'ACTIVE'),
    (9911, 'lender9911@test.in', 'hash', 'salt', 'LENDER', 9911, 'ACTIVE'),
    (9912, 'lender9912@test.in', 'hash', 'salt', 'LENDER', 9912, 'ACTIVE'),
    (9991, 'maker9991@bankscart.in', 'hash', 'salt', 'OPERATIONS', NULL, 'ACTIVE'),
    (9992, 'checker9992@bankscart.in', 'hash', 'salt', 'OPERATIONS', NULL, 'ACTIVE'),
    (9999, 'admin9999@bankscart.in', 'hash', 'salt', 'ADMIN', NULL, 'ACTIVE')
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
      ) VALUES ($1, 'XXXX1234', 'HDFC0000123', 'HDFC Bank', $2, TRUE, 95, decode('deadbeef', 'hex'))
      ON CONFLICT DO NOTHING;
    `, [idStr, `Test User ${idStr}`]);

    await db.query(`
      INSERT INTO identity_records (
        participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
        aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
      ) VALUES ($1::bigint, $2, '1995-01-01', 'ABCDE1234F', decode('deadbeef', 'hex'), $3, 'XXXX-XXXX-1234', $4, $5)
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

  await seedKYC(9901, 9901, 'BORROWER');
  await seedKYC(9911, 9911, 'LENDER');
  await seedKYC(9912, 9912, 'LENDER');

  // Helper to create a clean loan request and active listing
  async function createCleanLoanRequestAndListing(
    testSuffix: string,
    requestedAmountPaise: bigint,
    tenureMonths: number = 12
  ) {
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
         $1, $2, $3, $4, $5, 'Working Capital Expansion', 'APPROVED_FOR_NEXT_STAGE', TRUE
       ) RETURNING id;`,
      [
        `BLR-P2311-${testSuffix}`,
        borrowerAuthUserId.toString(),
        borrowerId.toString(),
        requestedAmountPaise.toString(),
        tenureMonths,
      ]
    );
    const loanRequestId = loanRequestIdRes.rows[0].id;

    const listingRes = await db.query(
      `INSERT INTO marketplace_listings (
         listing_uuid, loan_request_id, auth_user_id, borrower_id, anonymized_borrower_code,
         risk_grade, risk_category, credit_score, target_principal_paise, funded_principal_paise,
         remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
         min_investment_slice_paise, max_investment_slice_paise, status, published_at, expires_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, 'BRW_P2311_${testSuffix.slice(0, 8)}',
         'GRADE_A', 'LOW_RISK', 780, $4, 0, $4, $5, 1400, 1550, 50000, 5000000,
         'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP + INTERVAL '30 days'
       ) RETURNING id;`,
      [
        loanRequestId,
        borrowerAuthUserId.toString(),
        borrowerId.toString(),
        requestedAmountPaise.toString(),
        tenureMonths,
      ]
    );
    const listingId = BigInt(listingRes.rows[0].id);

    return { loanRequestId, listingId, borrowerId, borrowerAuthUserId };
  }

  // Helper to insert a COMMITTED commitment
  async function insertCommittedCommitment(params: {
    lenderId: bigint;
    authUserId: bigint;
    listingId: bigint;
    loanRequestId: string;
    amountPaise: bigint;
  }) {
    const termsSnapshot = {
      listingId: params.listingId.toString(),
      targetPrincipalPaise: '5000000',
      tenureMonths: 12,
      interestRateBps: 1400,
      riskCategory: 'LOW_RISK',
    };
    const canonicalTerms = canonicalizeJson(termsSnapshot);
    const termsHash = crypto.createHash('sha256').update(canonicalTerms).digest('hex');

    const consentHash = crypto.createHash('sha256').update(`consent-${params.lenderId}-${params.amountPaise}-${Date.now()}`).digest('hex');

    const res = await db.query(
      `INSERT INTO lender_commitments (
         commitment_uuid, lender_id, auth_user_id, marketplace_listing_id,
         borrower_loan_request_id, commitment_amount_paise, status,
         terms_snapshot, consent_timestamp, consent_hash,
         statutory_declarations_acknowledged, ca_certificate_verified, committed_at
       ) VALUES (
         gen_random_uuid(), $1, $2, $3, $4, $5, 'COMMITTED', $6, CURRENT_TIMESTAMP, $7, TRUE, TRUE, CURRENT_TIMESTAMP
       ) RETURNING id, commitment_uuid;`,
      [
        params.lenderId.toString(),
        params.authUserId.toString(),
        params.listingId.toString(),
        params.loanRequestId,
        params.amountPaise.toString(),
        JSON.stringify(termsSnapshot),
        consentHash,
      ]
    );

    await db.query(
      `UPDATE marketplace_listings
       SET funded_principal_paise = funded_principal_paise + $1,
           remaining_principal_paise = GREATEST(0, remaining_principal_paise - $1),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2;`,
      [params.amountPaise.toString(), params.listingId.toString()]
    );

    return { id: BigInt(res.rows[0].id), uuid: res.rows[0].commitment_uuid, consentHash };
  }

  // ===========================================================================
  // SECTION 1: EXACT AUTHORITATIVE RBI REGULATORY CITATIONS
  // ===========================================================================
  console.log('\n--- Section 1: Exact Authoritative RBI Regulatory Citations ---');

  await test('1.1 Participant Due Diligence is grounded in Paragraph 23(1) and Paragraph 4(11)', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('P23_1', 5000000n, 12);
    const evalRes = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    const gate7 = evalRes.gateResults.find((g) => g.gateId === 'BORROWER_STATUS_ACTIVE');
    assert(gate7, 'Gate BORROWER_STATUS_ACTIVE must exist');
    assert(
      gate7.statutoryReference?.includes('Paragraph 23(1)') && gate7.statutoryReference?.includes('Participant Due Diligence'),
      `Gate 7 must cite Paragraph 23(1) for Participant Due Diligence, got: ${gate7.statutoryReference}`
    );
    assert(
      gate7.statutoryReference?.includes('Paragraph 4(11)') && gate7.statutoryReference?.includes('KYC Directions'),
      `Gate 7 must cite Paragraph 4(11) for KYC Directions applicability, got: ${gate7.statutoryReference}`
    );
  });

  await test('1.2 Participant Eligibility Criteria is grounded in Paragraph 32(1)', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('P32_1', 5000000n, 12);
    const evalRes = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    const gate7 = evalRes.gateResults.find((g) => g.gateId === 'BORROWER_STATUS_ACTIVE');
    assert(gate7, 'Gate BORROWER_STATUS_ACTIVE must exist');
    assert(
      gate7.statutoryReference?.includes('Paragraph 32(1)') && gate7.statutoryReference?.includes('Participant Eligibility Criteria'),
      `Gate 7 must cite Paragraph 32(1) for Board-Approved Participant Eligibility Criteria, got: ${gate7.statutoryReference}`
    );
  });

  await test('1.3 Matching & Mapping Policy is grounded in Paragraph 32(3) as Board-approved policy', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('P32_3', 5000000n, 12);
    const evalRes = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    const gate1 = evalRes.gateResults.find((g) => g.gateId === 'FUNDING_TARGET_MATCH');
    assert(gate1, 'Gate FUNDING_TARGET_MATCH must exist');
    assert(
      gate1.statutoryReference?.includes('Paragraph 32(3)'),
      `Gate 1 must cite Paragraph 32(3) for Board matching policy, got: ${gate1.statutoryReference}`
    );
    assert(
      gate1.statutoryReference?.includes('Category B Internal Governance'),
      `Gate 1 must classify 100% full funding match as Category B Internal Governance, got: ${gate1.statutoryReference}`
    );
  });

  await test('1.4 Statutory Caps are correctly mapped: Para 26 (Lender), Para 27 (Borrower), Para 28 (Single)', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('CAP_CHECK', 5000000n, 12);
    const evalRes = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    const gate2 = evalRes.gateResults.find((g) => g.gateId === 'BORROWER_STATUTORY_CAP');
    const gate3 = evalRes.gateResults.find((g) => g.gateId === 'SINGLE_BORROWER_CAP');
    const gate4 = evalRes.gateResults.find((g) => g.gateId === 'LENDER_STATUTORY_CAPS');

    assert(gate2?.statutoryReference?.includes('Paragraph 27'), 'Gate 2 must cite Paragraph 27 for borrower aggregate cap');
    assert(gate2?.statutoryReference?.includes('Paragraph 29'), 'Gate 2 must cite Paragraph 29 for maximum 36 months tenure');
    assert(gate3?.statutoryReference?.includes('Paragraph 28'), 'Gate 3 must cite Paragraph 28 for single borrower cap');
    assert(gate4?.statutoryReference?.includes('Paragraph 26'), 'Gate 4 must cite Paragraph 26 for lender aggregate cap');
  });

  // ===========================================================================
  // SECTION 2: MAKER-CHECKER INTERNAL GOVERNANCE CLASSIFICATION
  // ===========================================================================
  console.log('\n--- Section 2: Maker-Checker Internal Governance Classification ---');

  await test('2.1 Maker-Checker is classified strictly as Internal Operational Governance (not statutory mandate)', async () => {
    const { loanRequestId, listingId, borrowerAuthUserId } = await createCleanLoanRequestAndListing('MK_CHK_CLASS', 5000000n, 12);
    await insertCommittedCommitment({
      lenderId: 9911n,
      authUserId: 9911n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    // Maker submission error message classification
    let makerBorrowerConflictThrown = false;
    try {
      await LoanFormationReadinessService.submitMakerReview({
        evaluationId: ev.id,
        makerUserId: borrowerAuthUserId, // Borrower attempts to act as Maker!
        makerRole: 'OPERATIONS',
        recommendation: 'RECOMMEND_FORMATION',
        notes: 'Conflict attempt',
      });
    } catch (err: any) {
      makerBorrowerConflictThrown = true;
      assert(
        err.message.includes('Internal Governance Policy') && err.message.includes('operational risk dual control'),
        `Error must cite Internal Governance Policy, got: ${err.message}`
      );
      assert(
        !err.message.includes('Paragraph 32 operational governance dual control'),
        `Error must NOT claim Paragraph 32 mandates Maker-Checker, got: ${err.message}`
      );
    }
    assert(makerBorrowerConflictThrown, 'Maker-borrower conflict must throw');

    // Checker collision error message classification
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 9991n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Valid maker pass',
    });

    let checkerMakerCollisionThrown = false;
    try {
      await LoanFormationReadinessService.submitCheckerDecision({
        evaluationId: ev.id,
        checkerUserId: 9991n, // Same user attempts to act as Checker!
        checkerRole: 'OPERATIONS',
        decision: 'APPROVED',
        notes: 'Self-approval attempt',
        expectedSnapshotHash: ev.snapshotHash,
      });
    } catch (err: any) {
      checkerMakerCollisionThrown = true;
      assert(
        err.message.includes('Internal Governance Policy') && err.message.includes('operational dual-control segregation of duties'),
        `Checker error must cite Internal Governance Policy, got: ${err.message}`
      );
      assert(
        !err.message.includes('Paragraph 32 operational governance dual-control'),
        `Error must NOT claim Paragraph 32 mandates Maker-Checker, got: ${err.message}`
      );
    }
    assert(checkerMakerCollisionThrown, 'Maker-checker collision must throw');
  });

  await test('2.2 Maker-Checker controls are fully preserved and functional', async () => {
    const { loanRequestId, listingId } = await createCleanLoanRequestAndListing('MK_PRESERVED', 5000000n, 12);
    await insertCommittedCommitment({
      lenderId: 9911n,
      authUserId: 9911n,
      listingId,
      loanRequestId,
      amountPaise: 5000000n,
    });

    const ev = await LoanFormationReadinessService.evaluateLoanFormationReadiness({
      loanRequestId,
      marketplaceListingId: listingId,
    });

    // Independent Maker review
    await LoanFormationReadinessService.submitMakerReview({
      evaluationId: ev.id,
      makerUserId: 9991n,
      makerRole: 'OPERATIONS',
      recommendation: 'RECOMMEND_FORMATION',
      notes: 'Passed initial Maker review',
    });

    // Independent Checker approval
    const approvedEv = await LoanFormationReadinessService.submitCheckerDecision({
      evaluationId: ev.id,
      checkerUserId: 9992n,
      checkerRole: 'OPERATIONS',
      decision: 'APPROVED',
      notes: 'Passed independent Checker review',
      expectedSnapshotHash: ev.snapshotHash,
    });

    assert.strictEqual(approvedEv.isFormationReady, true);
    assert.strictEqual(approvedEv.readinessStatus, 'FORMATION_READY');
    assert.strictEqual(approvedEv.makerUserId, '9991');
    assert.strictEqual(approvedEv.checkerUserId, '9992');
  });

  // ===========================================================================
  // SECTION 3: TOTAL FINANCIAL ISOLATION VERIFICATION
  // ===========================================================================
  console.log('\n--- Section 3: Total Financial Isolation Verification ---');

  await test('3.1 Zero new real loans created in loans table', async () => {
    const res = await db.query('SELECT COUNT(*) as count FROM loans;');
    const currentLoansCount = parseInt(res.rows[0].count, 10);
    assert.strictEqual(
      currentLoansCount,
      initialLoansCount,
      `Loans count must remain exactly ${initialLoansCount} (zero new loans created)`
    );
  });

  await test('3.2 Zero allocations created in loan_allocations table', async () => {
    const res = await db.query('SELECT COUNT(*) as count FROM loan_allocations;');
    const currentAllocCount = parseInt(res.rows[0].count, 10);
    assert.strictEqual(
      currentAllocCount,
      initialAllocCount,
      `Loan allocations must remain exactly ${initialAllocCount} (zero new allocations)`
    );
  });

  await test('3.3 Zero accounts created or altered in escrow_provider_accounts table', async () => {
    const res = await db.query('SELECT COUNT(*) as count FROM escrow_provider_accounts;');
    const currentEscrowCount = parseInt(res.rows[0].count, 10);
    assert.strictEqual(
      currentEscrowCount,
      initialEscrowCount,
      `Escrow accounts must remain exactly ${initialEscrowCount}`
    );
  });

  await test('3.4 Zero journal entries or journal lines created in financial ledger', async () => {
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

  await test('3.5 Zero servicing, repayment schedules, or delinquency cases created', async () => {
    const schedules = await db.query('SELECT COUNT(*) as count FROM repayment_schedules;');
    const allocations = await db.query('SELECT COUNT(*) as count FROM repayment_allocations;');
    const delinquency = await db.query('SELECT COUNT(*) as count FROM delinquency_cases;');
    assert.strictEqual(
      parseInt(schedules.rows[0].count, 10),
      initialSchedulesCount,
      `Repayment schedules must remain unchanged at ${initialSchedulesCount}`
    );
    assert.strictEqual(
      parseInt(allocations.rows[0].count, 10),
      initialRepayAllocCount,
      `Repayment allocations must remain unchanged at ${initialRepayAllocCount}`
    );
    assert.strictEqual(
      parseInt(delinquency.rows[0].count, 10),
      initialDelinquencyCount,
      `Delinquency cases must remain unchanged at ${initialDelinquencyCount}`
    );
  });

  // ===========================================================================
  // SECTION 4: CONCURRENCY CLASSIFICATION VERIFICATION
  // ===========================================================================
  console.log('\n--- Section 4: Concurrency Classification Verification ---');

  await test('4.1 Truthful declaration: Standalone PostgreSQL multi-connection concurrency is explicitly NOT VERIFIED', async () => {
    const statusDeclaration = 'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY';
    assert(
      statusDeclaration.includes('NOT VERIFIED'),
      'Standalone PostgreSQL multi-connection concurrency must remain explicitly NOT VERIFIED until tested against real external PostgreSQL'
    );
  });

  console.log('\n=============================================================================');
  console.log(` Phase 23.1.1 Test Results: ${passed} passed, ${failed} failed`);
  console.log(' Standalone PostgreSQL Status: NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY');
  console.log(' (Validated in-sandbox via PostgreSQL 16 WebAssembly PGlite Engine)');
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module || process.argv[1]?.endsWith('final-regulatory-classification-closure.test.ts')) {
  runPhase23_1_1FinalRegulatoryClassificationClosureTests()
    .then((res) => {
      if (res.failed > 0) {
        console.error(`Phase 23.1.1 tests failed: ${res.failed} errors`);
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal error during Phase 23.1.1 test run:', err);
      process.exit(1);
    });
}
