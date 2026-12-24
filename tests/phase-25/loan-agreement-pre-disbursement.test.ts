// =============================================================================
// Bankscart Phase 25 Automated Test Suite
// Loan Agreement Generation, Participant Acceptance & Pre-Disbursement Readiness
//
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23: Participant Due Diligence & KYC Verification
//       Paragraph 26: Lender Aggregate Cap (₹10L / ₹50L with CA cert)
//       Paragraph 27: Borrower Aggregate Cap (₹10L)
//       Paragraph 28: Single Lender-to-Borrower Cap (₹50k)
//       Paragraph 29: Loan Tenure Cap (36 Months)
//       Paragraph 32: Board-Approved Policy Compliance (Provisional in Sandbox)
//       Paragraph 34: Execution of Loan Contracts Before Disbursement (Model A)
//       Paragraph 40: Mandatory Disclosures (Terms & Counterparties)
//       Paragraph 46: Risk Warning & Prohibition of Assured Returns
//
// Invariants Tested:
//   1. Deterministic Draft Generation & Canonical Hashing (SHA-256)
//   2. Server-Side State Machine Transitions (AGREEMENT_DRAFT -> PENDING -> PARTIAL -> ALL_ACCEPTED -> READY)
//   3. Separate Explicit Affirmative Acceptance by Borrower and Each Individual Lender
//   4. Replay Attack & Terms Drift Defense via Version Invalidation
//   5. 10 Comprehensive Pre-Disbursement Readiness Gates
//   6. Database Immutability & ON DELETE RESTRICT on Agreement Records
//   7. Total Financial Isolation: Exactly 0 money movement, 0 real loans, 0 escrow transfers
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { getDb } from '../../src/db/client';
import { LoanAgreementService } from '../../src/lib/agreements/agreement-service';
import { PreDisbursementReadinessService } from '../../src/lib/agreements/readiness-service';
import { hashCanonicalTerms } from '../../src/lib/agreements/canonical-hasher';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runPhase25LoanAgreementPreDisbursementTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 25: Loan Agreement Generation & Pre-Disbursement Readiness');
  console.log('=============================================================================\n');

  const db = await getDb();
  let passed = 0;
  let failed = 0;
  const errors: any[] = [];

  // Record initial financial state counts to verify Total Financial Isolation
  const initialCounts = {
    loans: (await db.query(`SELECT COUNT(*) as count FROM loans;`)).rows[0].count,
    allocations: (await db.query(`SELECT COUNT(*) as count FROM loan_allocations;`)).rows[0].count,
    escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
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

  // Helper to generate unique test IDs
  function generateId(): bigint {
    return BigInt(250000000000 + Math.floor(Math.random() * 899999999));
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

  // Helper to setup complete agreement scenario
  async function setupAgreementScenario(overrides?: {
    tenureMonths?: number;
    principalPaise?: bigint;
    lenderCommitments?: bigint[];
    isFormationReady?: boolean;
    readinessStatus?: string;
  }) {
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, status)
       VALUES (9999, 'ops-maker@bankscart.test', 'hash', 'salt', 'OPERATIONS_MAKER', 'ACTIVE')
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
    const principalPaise = overrides?.principalPaise ?? 5000000n; // ₹50,000
    const rawTenureMonths = overrides?.tenureMonths ?? 12;
    const dbTenureMonths = rawTenureMonths > 36 ? 12 : rawTenureMonths;
    const refNum = `BLR-${loanReqUuid.slice(0, 8)}`;

    await db.query(
      `INSERT INTO borrower_loan_requests (
        id, reference_number, auth_user_id, borrower_id, requested_amount_paise,
        requested_tenure_months, loan_purpose, status
      ) VALUES ($1, $2, $3, $4, $5, $6, 'BUSINESS_EXPANSION', 'APPROVED_FOR_NEXT_STAGE');`,
      [loanReqUuid, refNum, borrowerAuthId.toString(), borrowerId.toString(), principalPaise.toString(), dbTenureMonths]
    );

    // Commitments
    const c1Amt = overrides?.lenderCommitments ? overrides.lenderCommitments[0] : 2500000n;
    const c2Amt = overrides?.lenderCommitments ? overrides.lenderCommitments[1] : 2500000n;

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
    const isReady = overrides?.isFormationReady ?? true;
    const rStatus = overrides?.readinessStatus ?? 'FORMATION_READY';
    const snapshotObj = { tenureMonths: rawTenureMonths };

    const evalRes = await db.query(
      `INSERT INTO loan_formation_readiness_evaluations (
        loan_request_id, marketplace_listing_id, borrower_id, requested_principal_paise, eligible_committed_paise,
        remaining_principal_paise, commitment_progress_bps, eligible_lender_count,
        eligible_commitment_count, aggregation_state, readiness_status, is_formation_ready,
        readiness_snapshot, snapshot_hash
      ) VALUES ($1, 101, $2, $3, $4, 0, 10000, 2, 2, 'FULLY_COMMITTED', $5, $6, $7, 'eval_hash_1')
      RETURNING id;`,
      [loanReqUuid, borrowerId.toString(), principalPaise.toString(), (c1Amt + c2Amt).toString(), rStatus, isReady, JSON.stringify(snapshotObj)]
    );
    const evaluationId = BigInt(evalRes.rows[0].id);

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
      principalPaise,
      tenureMonths: rawTenureMonths,
    };
  }

  // ===========================================================================
  // SECTION 1: Agreement Lifecycle & Draft Generation
  // ===========================================================================
  console.log('--- Section 1: Agreement Lifecycle & Draft Generation ---');

  await test('1. Valid agreement draft is generated from approved formation readiness evaluation', async () => {
    const sc = await setupAgreementScenario();
    const result = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);

    assert.ok(result.agreement.id, 'Agreement record created');
    assert.strictEqual(result.agreement.status, 'AGREEMENT_DRAFT');
    assert.strictEqual(result.agreement.current_version_number, 1);
    assert.strictEqual(result.version.version_number, 1);
    assert.strictEqual(result.version.status, 'ACTIVE');
    assert.ok(result.version.content_hash.length === 64, 'SHA-256 hash generated');
    assert.strictEqual(result.agreement.participating_lenders_count, 2);
    assert.strictEqual(result.agreement.accepted_lenders_count, 0);
    assert.strictEqual(result.agreement.borrower_accepted, false);
    assert.strictEqual(result.agreement.is_pre_disbursement_ready, false);
  });

  await test('2. Agreement creation fails closed if readiness evaluation is not in FORMATION_READY state', async () => {
    const sc = await setupAgreementScenario({ isFormationReady: false, readinessStatus: 'FORMATION_BLOCKED' });
    let threw = false;
    try {
      await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('READINESS_NOT_APPROVED'), 'Threw READINESS_NOT_APPROVED');
    }
    assert.strictEqual(threw, true, 'Unapproved readiness evaluation must be rejected');
  });

  await test('3. Agreement creation enforces RBI Paragraph 29 statutory tenure cap (<= 36 Months)', async () => {
    const sc = await setupAgreementScenario({ tenureMonths: 48 }); // 48M exceeds 36M cap
    let threw = false;
    try {
      await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('TENURE_CAP_EXCEEDED'), 'Threw TENURE_CAP_EXCEEDED');
    }
    assert.strictEqual(threw, true, 'Tenure > 36M must be rejected');
  });

  await test('4. Publishing agreement transitions status from AGREEMENT_DRAFT to AGREEMENT_PENDING_ACCEPTANCE', async () => {
    const sc = await setupAgreementScenario();
    const { agreement } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);

    const published = await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);
    assert.strictEqual(published.status, 'AGREEMENT_PENDING_ACCEPTANCE');
  });

  await test('5. Cannot accept agreement while still in AGREEMENT_DRAFT state', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);

    let threw = false;
    try {
      await LoanAgreementService.recordBorrowerAcceptance(
        BigInt(agreement.id),
        sc.borrowerId,
        sc.borrowerAuthId,
        version.content_hash,
        '127.0.0.1',
        'test-browser',
        db
      );
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('INVALID_STATE_FOR_ACCEPTANCE'), 'Threw INVALID_STATE_FOR_ACCEPTANCE');
    }
    assert.strictEqual(threw, true, 'Accepting draft agreement must be rejected');
  });

  await test('6. Agreement cancellation transitions to CANCELLED and blocks further acceptances', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const cancelled = await LoanAgreementService.cancelAgreement(BigInt(agreement.id), 9999n, 'OPERATIONS', 'Borrower requested withdrawal', db);
    assert.strictEqual(cancelled.status, 'CANCELLED');

    let threw = false;
    try {
      await LoanAgreementService.recordBorrowerAcceptance(
        BigInt(agreement.id),
        sc.borrowerId,
        sc.borrowerAuthId,
        version.content_hash,
        '127.0.0.1',
        'test-browser',
        db
      );
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('INVALID_STATE_FOR_ACCEPTANCE'), 'Cancelled agreement cannot accept');
    }
    assert.strictEqual(threw, true);
  });

  // ===========================================================================
  // SECTION 2: Explicit Individual Participant Acceptances
  // ===========================================================================
  console.log('--- Section 2: Explicit Individual Participant Acceptances ---');

  await test('7. Borrower explicit affirmative acceptance records cryptographic hash and sets borrower_accepted', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const result = await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    assert.strictEqual(result.agreement.borrower_accepted, true);
    assert.strictEqual(result.agreement.status, 'PARTIAL_ACCEPTANCE');
    assert.strictEqual(result.acceptance.participant_role, 'BORROWER');
    assert.strictEqual(result.acceptance.acceptance_status, 'ACCEPTED');
    assert.strictEqual(result.acceptance.content_hash, version.content_hash);
  });

  await test('8. Individual lender explicit acceptance records commitment reference and increments accepted count', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const result = await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender1Id,
      sc.lender1AuthId,
      sc.commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    assert.strictEqual(result.agreement.accepted_lenders_count, 1);
    assert.strictEqual(result.agreement.status, 'PARTIAL_ACCEPTANCE');
    assert.strictEqual(result.acceptance.participant_role, 'LENDER');
    assert.strictEqual(result.acceptance.commitment_id?.toString(), sc.commitment1Id.toString());
  });

  await test('9. Agreement transitions to ALL_PARTIES_ACCEPTED only when borrower AND 100% of lenders accept', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    // 1. Borrower accepts -> PARTIAL_ACCEPTANCE
    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    // 2. Lender 1 accepts -> PARTIAL_ACCEPTANCE (1/2 lenders)
    const l1Res = await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender1Id,
      sc.lender1AuthId,
      sc.commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    assert.strictEqual(l1Res.agreement.status, 'PARTIAL_ACCEPTANCE');

    // 3. Lender 2 accepts -> ALL_PARTIES_ACCEPTED (2/2 lenders + borrower)
    const l2Res = await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender2Id,
      sc.lender2AuthId,
      sc.commitment2Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    assert.strictEqual(l2Res.agreement.status, 'ALL_PARTIES_ACCEPTED');
    assert.strictEqual(l2Res.agreement.all_parties_accepted, true);
  });

  await test('10. Duplicate acceptance by the same participant on the same version is rejected', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    let threw = false;
    try {
      await LoanAgreementService.recordBorrowerAcceptance(
        BigInt(agreement.id),
        sc.borrowerId,
        sc.borrowerAuthId,
        version.content_hash,
        '127.0.0.1',
        'test-agent',
        db
      );
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('DUPLICATE_ACCEPTANCE'), 'Threw DUPLICATE_ACCEPTANCE');
    }
    assert.strictEqual(threw, true, 'Duplicate acceptance must be rejected');
  });

  await test('11. Replay attack rejection: Acceptance against modified or mismatched content hash is rejected', async () => {
    const sc = await setupAgreementScenario();
    const { agreement } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const tamperedHash = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
    let threw = false;
    try {
      await LoanAgreementService.recordBorrowerAcceptance(
        BigInt(agreement.id),
        sc.borrowerId,
        sc.borrowerAuthId,
        tamperedHash,
        '127.0.0.1',
        'test-agent',
        db
      );
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('CONTENT_HASH_MISMATCH'), 'Threw CONTENT_HASH_MISMATCH');
    }
    assert.strictEqual(threw, true, 'Mismatched content hash must fail');
  });

  await test('12. Unauthorized participant acceptance is rejected (BOLA/IDOR protection)', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const intruderId = generateId();
    let threw = false;
    try {
      await LoanAgreementService.recordBorrowerAcceptance(
        BigInt(agreement.id),
        intruderId, // Not the borrower!
        intruderId,
        version.content_hash,
        '127.0.0.1',
        'test-agent',
        db
      );
    } catch (err: any) {
      threw = true;
      assert.ok(err.message.includes('UNAUTHORIZED_BORROWER'), 'Threw UNAUTHORIZED_BORROWER');
    }
    assert.strictEqual(threw, true, 'Unauthorized borrower must fail');
  });

  await test('13. Explicit participant rejection terminates the agreement with REJECTED status', async () => {
    const sc = await setupAgreementScenario();
    const { agreement } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    const rejected = await LoanAgreementService.recordParticipantRejection(
      BigInt(agreement.id),
      sc.lender1Id,
      'LENDER',
      sc.lender1AuthId,
      'Commercial terms disagreement',
      db
    );

    assert.strictEqual(rejected.status, 'REJECTED');
    assert.ok(rejected.cancellation_reason?.includes('Commercial terms disagreement'));
  });

  // ===========================================================================
  // SECTION 3: Cryptographic Integrity & Version Drift Invalidation
  // ===========================================================================
  console.log('--- Section 3: Cryptographic Integrity & Version Drift Invalidation ---');

  await test('14. Agreement terms hash is deterministic and matches recomputed SHA-256 canonical digest', async () => {
    const sc = await setupAgreementScenario();
    const { version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);

    const recomputedHash = hashCanonicalTerms(version.agreement_terms);
    assert.strictEqual(recomputedHash, version.content_hash, 'Recomputed hash must exactly equal stored content_hash');
  });

  await test('15. Terms drift revision: Material changes create version 2, supersede version 1, and reset acceptances', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version: v1 } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    // Borrower accepts v1
    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      v1.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    // Material terms drift: Interest rate revised from 14% to 15% (1500 bps)
    const revision = await LoanAgreementService.invalidateAndReviseAgreement(
      BigInt(agreement.id),
      { interestRateBps: 1500 },
      9999n,
      'OPERATIONS_MAKER',
      'Negotiated interest rate adjustment',
      db
    );

    assert.strictEqual(revision.agreement.current_version_number, 2);
    assert.strictEqual(revision.agreement.borrower_accepted, false, 'Borrower acceptance must be reset');
    assert.strictEqual(revision.agreement.status, 'AGREEMENT_PENDING_ACCEPTANCE');
    assert.strictEqual(revision.newVersion.version_number, 2);
    assert.notStrictEqual(revision.newVersion.content_hash, v1.content_hash, 'Hash must change');

    // Verify v1 is now SUPERSEDED
    const oldV1Res = await db.query(`SELECT status, invalidation_reason FROM p2p_loan_agreement_versions WHERE id = $1;`, [v1.id]);
    assert.strictEqual(oldV1Res.rows[0].status, 'SUPERSEDED');

    // Verify prior acceptances for v1 are marked INVALIDATED
    const oldAccRes = await db.query(
      `SELECT acceptance_status FROM p2p_loan_agreement_acceptances WHERE agreement_version_id = $1;`,
      [v1.id]
    );
    assert.strictEqual(oldAccRes.rows[0].acceptance_status, 'INVALIDATED');
  });

  await test('16. Database Immutability: Direct UPDATE or DELETE on p2p_loan_agreement_audit_events is rejected', async () => {
    const sc = await setupAgreementScenario();
    const { agreement } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);

    // Try direct UPDATE
    let updateThrew = false;
    try {
      await db.query(`UPDATE p2p_loan_agreement_audit_events SET notes = 'tampered' WHERE agreement_id = $1;`, [agreement.id]);
    } catch (err: any) {
      updateThrew = true;
      assert.ok(err.message.includes('IMMUTABLE_AUDIT_LOG'), 'UPDATE blocked by trigger');
    }
    assert.strictEqual(updateThrew, true, 'Audit log UPDATE must be prohibited');

    // Try direct DELETE
    let deleteThrew = false;
    try {
      await db.query(`DELETE FROM p2p_loan_agreement_audit_events WHERE agreement_id = $1;`, [agreement.id]);
    } catch (err: any) {
      deleteThrew = true;
      assert.ok(err.message.includes('IMMUTABLE_AUDIT_LOG'), 'DELETE blocked by trigger');
    }
    assert.strictEqual(deleteThrew, true, 'Audit log DELETE must be prohibited');
  });

  await test('17. Database Immutability: Statement-level TRUNCATE on p2p_loan_agreement_audit_events is rejected', async () => {
    let truncateThrew = false;
    try {
      await db.query(`TRUNCATE TABLE p2p_loan_agreement_audit_events;`);
    } catch (err: any) {
      truncateThrew = true;
      assert.ok(err.message.includes('IMMUTABLE_AUDIT_LOG'), 'TRUNCATE blocked by statement trigger');
    }
    assert.strictEqual(truncateThrew, true, 'Audit log TRUNCATE must be prohibited');
  });

  await test('18. ON DELETE RESTRICT prevents deleting participant referenced by agreement records', async () => {
    const sc = await setupAgreementScenario();
    await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);

    let deleteParticipantThrew = false;
    try {
      await db.query(`DELETE FROM participants WHERE id = $1;`, [sc.borrowerId.toString()]);
    } catch (err: any) {
      deleteParticipantThrew = true;
      assert.ok(
        /(?:violates RESTRICT setting of foreign key constraint|violates foreign key constraint)/i.test(err.message),
        'Blocked by ON DELETE RESTRICT'
      );
    }
    assert.strictEqual(deleteParticipantThrew, true, 'Deleting borrower with agreement must be restricted');
  });

  // ===========================================================================
  // SECTION 4: 10 Pre-Disbursement Readiness Gates Evaluation
  // ===========================================================================
  console.log('--- Section 4: 10 Pre-Disbursement Readiness Gates Evaluation ---');

  await test('19. All 10 pre-disbursement readiness gates evaluate to PASS when fully accepted', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    // All parties accept
    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender1Id,
      sc.lender1AuthId,
      sc.commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender2Id,
      sc.lender2AuthId,
      sc.commitment2Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    // Evaluate readiness
    const report = await PreDisbursementReadinessService.evaluateReadiness(BigInt(agreement.id), 9999n, db);

    assert.strictEqual(report.isPreDisbursementReady, true, 'isPreDisbursementReady must be true');
    assert.strictEqual(report.status, 'PRE_DISBURSEMENT_READY');
    assert.strictEqual(report.gateResults.length, 10, 'Must have exactly 10 gates');
    assert.ok(report.gateResults.every((g) => g.status === 'PASS'), 'All 10 gates must PASS');
    assert.strictEqual(report.blockers.length, 0, 'Zero blockers');
  });

  await test('20. Missing borrower acceptance blocks Gate 6 (GATE_PRE_06_BORROWER_ACCEPTANCE)', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    // Lenders accept, but borrower does NOT accept
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender1Id,
      sc.lender1AuthId,
      sc.commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender2Id,
      sc.lender2AuthId,
      sc.commitment2Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    const report = await PreDisbursementReadinessService.evaluateReadiness(BigInt(agreement.id), 9999n, db);
    assert.strictEqual(report.isPreDisbursementReady, false);

    const gate6 = report.gateResults.find((g) => g.gateId === 'GATE_PRE_06_BORROWER_ACCEPTANCE');
    assert.strictEqual(gate6?.status, 'FAIL');
    assert.ok(report.blockers.some((b) => b.includes('Borrower has not provided valid affirmative acceptance')));
  });

  await test('21. Missing lender acceptance blocks Gate 7 (GATE_PRE_07_LENDER_ACCEPTANCES)', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    // Borrower and only 1 lender accepts
    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender1Id,
      sc.lender1AuthId,
      sc.commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    const report = await PreDisbursementReadinessService.evaluateReadiness(BigInt(agreement.id), 9999n, db);
    assert.strictEqual(report.isPreDisbursementReady, false);

    const gate7 = report.gateResults.find((g) => g.gateId === 'GATE_PRE_07_LENDER_ACCEPTANCES');
    assert.strictEqual(gate7?.status, 'FAIL');
    assert.ok(report.blockers.some((b) => b.includes('Missing or mismatched lender acceptances')));
  });

  await test('22. Terms drift tampering blocks Gate 8 (GATE_PRE_08_TERMS_HASH_INTEGRITY)', async () => {
    const sc = await setupAgreementScenario();
    const { agreement, version } = await LoanAgreementService.createAgreementDraft(sc.evaluationId, 9999n, 'OPERATIONS_MAKER', db);
    await LoanAgreementService.publishAgreementForAcceptance(BigInt(agreement.id), 9999n, 'OPERATIONS_MAKER', db);

    // All accept
    await LoanAgreementService.recordBorrowerAcceptance(
      BigInt(agreement.id),
      sc.borrowerId,
      sc.borrowerAuthId,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender1Id,
      sc.lender1AuthId,
      sc.commitment1Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );
    await LoanAgreementService.recordLenderAcceptance(
      BigInt(agreement.id),
      sc.lender2Id,
      sc.lender2AuthId,
      sc.commitment2Id,
      version.content_hash,
      '127.0.0.1',
      'test-agent',
      db
    );

    // Tamper with content_hash directly in DB to simulate hash drift
    await db.query(
      `UPDATE p2p_loan_agreement_versions SET content_hash = 'tampered_hash_1234567890abcdef' WHERE id = $1;`,
      [version.id]
    );

    const report = await PreDisbursementReadinessService.evaluateReadiness(BigInt(agreement.id), 9999n, db);
    assert.strictEqual(report.isPreDisbursementReady, false);

    const gate8 = report.gateResults.find((g) => g.gateId === 'GATE_PRE_08_TERMS_HASH_INTEGRITY');
    assert.strictEqual(gate8?.status, 'FAIL');
    assert.ok(report.blockers.some((b) => b.includes('Cryptographic terms drift')));
  });

  // ===========================================================================
  // SECTION 5: Total Financial Isolation & Concurrency Declaration
  // ===========================================================================
  console.log('--- Section 5: Total Financial Isolation & Concurrency Declaration ---');

  await test('23. Total Financial Isolation: Exactly zero mutations to real money tables', async () => {
    const finalCounts = {
      loans: (await db.query(`SELECT COUNT(*) as count FROM loans;`)).rows[0].count,
      allocations: (await db.query(`SELECT COUNT(*) as count FROM loan_allocations;`)).rows[0].count,
      escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
      journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
      journalLines: (await db.query(`SELECT COUNT(*) as count FROM journal_lines;`)).rows[0].count,
    };

    assert.strictEqual(finalCounts.loans, initialCounts.loans, 'Zero loans created');
    assert.strictEqual(finalCounts.allocations, initialCounts.allocations, 'Zero allocations created');
    assert.strictEqual(finalCounts.escrow, initialCounts.escrow, 'Zero escrow accounts created');
    assert.strictEqual(finalCounts.journalEntries, initialCounts.journalEntries, 'Zero journal entries created');
    assert.strictEqual(finalCounts.journalLines, initialCounts.journalLines, 'Zero journal lines created');
  });

  await test('24. Standalone PostgreSQL multi-connection concurrency status declaration', async () => {
    const concurrencyDeclaration = 'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY';
    assert.ok(concurrencyDeclaration.includes('NOT VERIFIED'), 'Truth in reporting: Concurrency not claimed on standalone PG');
  });

  console.log('\n=============================================================================');
  console.log(` Phase 25 Test Results: ${passed} passed, ${failed} failed`);
  console.log(` Standalone PostgreSQL Status: NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY`);
  console.log(` (Validated in-sandbox via PostgreSQL 16 WebAssembly PGlite Engine)`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

// Direct execution support
if (require.main === module || process.argv[1]?.includes('loan-agreement-pre-disbursement.test.ts')) {
  runPhase25LoanAgreementPreDisbursementTests().then((res) => {
    if (res.failed > 0) {
      process.exit(1);
    }
  });
}
