// =============================================================================
// Phase 22.1: Independent Commitment Integrity, Exposure Concurrency,
//             CA Certification & Funding Boundary Audit Tests
//
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 26: ₹50,00,000 Lender Aggregate Cap (₹10,00,000 without verified CA Net-Worth Cert)
//   - Paragraph 27: ₹10,00,000 Borrower Aggregate Cap
//   - Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//   - Paragraph 29: 36 Months Maximum Loan Tenure Cap
//   - Paragraph 34: Explicit Individual Lender Affirmative Approval (Model A) & Maker-Checker Dual Control
//   - Paragraph 46: Mandatory Statutory Risk Disclosures
//
// Scope Boundary: TOTAL FINANCIAL ISOLATION (0 loans, 0 escrow movements, 0 ledger entries)
// =============================================================================

import assert from 'assert';
import { PostgresConnectionManager, getDb } from '../../src/db/client';
import { LenderCommitmentService } from '../../src/lib/lender-commitment/service';
import { LenderExposureService } from '../../src/lib/lender-commitment/exposure-service';
import { CaCertificationService } from '../../src/lib/compliance/ca-certification-service';
import { Money } from '../../src/lib/financial/money';

export async function runPhase22_1CommitmentIntegrityAuditTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 22.1: Independent Commitment Integrity & CA Certification Audit Tests');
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

  // Record baseline financial counts for Total Financial Isolation verification
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);
  const initJournalsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalsRes.rows[0].cnt);
  const initLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
  const initLines = Number(initLinesRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_provider_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);
  const initAllocsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loan_allocations;');
  const initAllocs = Number(initAllocsRes.rows[0].cnt);

  // Dedicated test IDs
  // Lenders: 9951 (Uncertified), 9952 (Maker-Checker Verified), 9953 (Attacker / Target for IDOR)
  // Ops Users: 9971 (Ops Maker), 9972 (Ops Checker), 9973 (Admin)
  // Borrowers: 9961, 9962
  const testLenderIds = [9951, 9952, 9953];
  const testOpsIds = [9971, 9972, 9973];
  const testBorrowerIds = [9961, 9962];
  const allTestUserIds = [...testLenderIds, ...testOpsIds, ...testBorrowerIds];

  // Cleanup prior runs
  await db.query(`DELETE FROM ca_certification_verification_cases WHERE auth_user_id IN (${allTestUserIds.join(',')}) OR lender_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM verification_cases WHERE participant_id IN (${allTestUserIds.join(',')}) OR auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM customer_onboarding_applications WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM bank_accounts WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM identity_records WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id IN (SELECT id FROM lender_commitments WHERE auth_user_id IN (${allTestUserIds.join(',')}));`);
  await db.query(`DELETE FROM lender_commitments WHERE auth_user_id IN (${allTestUserIds.join(',')}) OR lender_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM marketplace_listings WHERE auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM borrower_loan_requests WHERE auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM lender_profiles WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM borrower_profiles WHERE participant_id IN (${allTestUserIds.join(',')});`);
  try {
    await db.query(`DELETE FROM auth_users WHERE id IN (${allTestUserIds.join(',')});`);
    await db.query(`DELETE FROM participants WHERE id IN (${allTestUserIds.join(',')});`);
  } catch (_e) {
    // ON DELETE RESTRICT: participants with immutable eligibility audit events cannot be deleted
  }

  // Seed Participants & Auth Users
  for (const uid of testLenderIds) {
    await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ($1, 'INDIVIDUAL_LENDER', $2, $3, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `990000${uid}`, `lender${uid}@sandbox.test`]
    );
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified, status, participant_id)
       VALUES ($1, $2, 'hash', 'salt', 'LENDER', true, 'ACTIVE', $1)
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `lender${uid}@sandbox.test`]
    );
  }

  for (const uid of testOpsIds) {
    const role = uid === 9971 ? 'OPERATIONS_MAKER' : uid === 9972 ? 'OPERATIONS' : 'ADMIN';
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified, status, participant_id)
       VALUES ($1, $2, 'hash', 'salt', $3, true, 'ACTIVE', NULL)
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `ops${uid}@bankscart.test`, role]
    );
  }

  for (const uid of testBorrowerIds) {
    await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ($1, 'BORROWER', $2, $3, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `990000${uid}`, `borrower${uid}@sandbox.test`]
    );
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, email_verified, status, participant_id)
       VALUES ($1, $2, 'hash', 'salt', 'BORROWER', true, 'ACTIVE', $1)
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `borrower${uid}@sandbox.test`]
    );
    await db.query(
      `INSERT INTO borrower_profiles (
         participant_id, employment_type, employer_name, verified_monthly_income_paise, residential_status
       ) VALUES ($1, 'SALARIED', 'Enterprise Tech Ltd', 15000000, 'OWNED')
       ON CONFLICT (participant_id) DO NOTHING;`,
      [uid]
    );
  }

  // Seed KYC for Test Participants
  for (const uid of testLenderIds) {
    await db.query(`
      INSERT INTO customer_onboarding_applications (
        participant_id, application_type, status, current_stage, kyc_risk_category, completed_at
      ) VALUES ($1, 'LENDER_INDIVIDUAL', 'KYC_VERIFIED', 'VERIFIED', 'LOW', CURRENT_TIMESTAMP)
      ON CONFLICT DO NOTHING;
    `, [uid.toString()]);

    await db.query(`
      INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name, provider_reference,
        status, input_identifier_masked, is_simulated
      ) VALUES ($1, $1, 'PAN', 'NSDL_SIMULATOR', $2, 'VERIFIED', 'ABCDE1234F', TRUE)
      ON CONFLICT DO NOTHING;
    `, [uid.toString(), `REF_PAN_${uid}`]);

    await db.query(`
      INSERT INTO bank_accounts (
        participant_id, account_number_masked, ifsc_code, bank_name, account_holder_name,
        is_penny_drop_verified, verification_match_score, account_number_encrypted
      ) VALUES ($1, 'XXXX1234', 'HDFC0000123', 'HDFC Bank', 'Test Account Holder', TRUE, 95, decode('deadbeef', 'hex'))
      ON CONFLICT DO NOTHING;
    `, [uid.toString()]);

    await db.query(`
      INSERT INTO identity_records (
        participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
        aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
      ) VALUES ($1, $2, '1990-01-01', 'ABCDE1234F', decode('deadbeef', 'hex'), $3, 'XXXX-XXXX-1234', $4, $5)
      ON CONFLICT DO NOTHING;
    `, [uid.toString(), `Lender ${uid}`, `blind_lnd_${uid}`, `hash_lnd_${uid}`, `token_lnd_${uid}`]);
  }

  for (const uid of testBorrowerIds) {
    await db.query(`
      INSERT INTO customer_onboarding_applications (
        participant_id, application_type, status, current_stage, kyc_risk_category, completed_at
      ) VALUES ($1, 'BORROWER_INDIVIDUAL', 'KYC_VERIFIED', 'VERIFIED', 'LOW', CURRENT_TIMESTAMP)
      ON CONFLICT DO NOTHING;
    `, [uid.toString()]);

    await db.query(`
      INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name, provider_reference,
        status, input_identifier_masked, is_simulated
      ) VALUES ($1, $1, 'PAN', 'NSDL_SIMULATOR', $2, 'VERIFIED', 'ABCDE1234F', TRUE)
      ON CONFLICT DO NOTHING;
    `, [uid.toString(), `REF_PAN_${uid}`]);

    await db.query(`
      INSERT INTO bank_accounts (
        participant_id, account_number_masked, ifsc_code, bank_name, account_holder_name,
        is_penny_drop_verified, verification_match_score, account_number_encrypted
      ) VALUES ($1, 'XXXX1234', 'HDFC0000123', 'HDFC Bank', 'Test Account Holder', TRUE, 95, decode('deadbeef', 'hex'))
      ON CONFLICT DO NOTHING;
    `, [uid.toString()]);

    await db.query(`
      INSERT INTO identity_records (
        participant_id, full_legal_name, date_of_birth, pan_masked, pan_encrypted, pan_blind_index,
        aadhaar_masked, aadhaar_xml_hash, uidai_ref_token
      ) VALUES ($1, $2, '1995-01-01', 'ABCDE1234F', decode('deadbeef', 'hex'), $3, 'XXXX-XXXX-1234', $4, $5)
      ON CONFLICT DO NOTHING;
    `, [uid.toString(), `Borrower ${uid}`, `blind_brw_${uid}`, `hash_brw_${uid}`, `token_brw_${uid}`]);
  }

  // Seed Lender Profiles
  // 9951: Uncertified lender (0 external exposure)
  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
      has_valid_ca_net_worth_cert, ca_cert_verification_status
    ) VALUES (9951, 0, 0, FALSE, 'UNVERIFIED')
    ON CONFLICT (participant_id) DO UPDATE SET has_valid_ca_net_worth_cert = FALSE;
  `);

  // 9952: Initially uncertified profile for Maker-Checker lifecycle testing
  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
      has_valid_ca_net_worth_cert, ca_cert_verification_status
    ) VALUES (9952, 0, 0, FALSE, 'UNVERIFIED')
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  // 9953: Secondary lender for IDOR and multi-lender concurrency
  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
      has_valid_ca_net_worth_cert, ca_cert_verification_status
    ) VALUES (9953, 0, 0, FALSE, 'UNVERIFIED')
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  // Seed Marketplace Listings
  // Listing 1: Target ₹1,00,000, 24M tenure, 14.5% interest (Borrower 9961)
  const l1Res = await db.query<any>(`
    INSERT INTO marketplace_listings (
      listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry,
      risk_grade, risk_category, credit_score, score_label,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      status, expires_at, auth_user_id, borrower_id
    ) VALUES (
      gen_random_uuid(), 'BRW-9961-A', 'TIER_1_METRO', 'Information Technology',
      'GRADE_A', 'LOW_RISK', 775, 'BANKSCART INTERNAL ASSESSMENT',
      10000000, 0, 10000000,
      24, 1450, 1680, 10000, 5000000,
      'ACTIVE', CURRENT_TIMESTAMP + INTERVAL '30 days', 9961, 9961
    ) RETURNING id;
  `);
  const listingId1 = BigInt(l1Res.rows[0].id);

  // Listing 2: Target ₹50,000, 12M tenure, 15.0% interest (Borrower 9962)
  const l2Res = await db.query<any>(`
    INSERT INTO marketplace_listings (
      listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry,
      risk_grade, risk_category, credit_score, score_label,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      status, expires_at, auth_user_id, borrower_id
    ) VALUES (
      gen_random_uuid(), 'BRW-9962-B', 'TIER_2', 'Healthcare',
      'GRADE_B', 'MODERATE_RISK', 720, 'BANKSCART INTERNAL ASSESSMENT',
      5000000, 0, 5000000,
      12, 1500, 1720, 10000, 5000000,
      'ACTIVE', CURRENT_TIMESTAMP + INTERVAL '30 days', 9962, 9962
    ) RETURNING id;
  `);
  const listingId2 = BigInt(l2Res.rows[0].id);

  // Listing 3: Another listing for Borrower 9961 (Target ₹50,000) for cross-listing same borrower test
  const l3Res = await db.query<any>(`
    INSERT INTO marketplace_listings (
      listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry,
      risk_grade, risk_category, credit_score, score_label,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      status, expires_at, auth_user_id, borrower_id
    ) VALUES (
      gen_random_uuid(), 'BRW-9961-A', 'TIER_1_METRO', 'Information Technology',
      'GRADE_A', 'LOW_RISK', 775, 'BANKSCART INTERNAL ASSESSMENT',
      5000000, 0, 5000000,
      12, 1400, 1620, 10000, 5000000,
      'ACTIVE', CURRENT_TIMESTAMP + INTERVAL '30 days', 9961, 9961
    ) RETURNING id;
  `);
  const listingId3 = BigInt(l3Res.rows[0].id);

  // =============================================================================
  // SECTION 1: CRITICAL AUDIT — CA CERTIFICATION & LENDER EXPOSURE
  // =============================================================================

  await test('1.1: Fail-Safe Rule: Database boolean has_valid_ca_net_worth_cert = true ALONE fail-safes to ₹10L cap', async () => {
    // Manually tamper DB boolean without verified timestamp or Maker-Checker record
    await db.query(
      `UPDATE lender_profiles 
       SET has_valid_ca_net_worth_cert = TRUE,
           ca_cert_verified_at = NULL,
           ca_certified_net_worth_paise = NULL
       WHERE participant_id = 9951;`
    );

    const exp = await LenderExposureService.calculateLenderExposure(9951n, 9951n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false, 'Boolean alone must NOT be accepted as valid certification');
    assert.strictEqual(exp.applicableCapPaise, 100000000n, 'Uncertified cap must strictly remain ₹10,00,000');
  });

  await test('1.2: Fail-Safe Rule: Expired CA certificate fail-safes to ₹10L cap even with verified timestamp', async () => {
    // Verified in past, but expired 10 days ago
    await db.query(
      `UPDATE lender_profiles 
       SET has_valid_ca_net_worth_cert = TRUE,
           ca_cert_verified_at = CURRENT_TIMESTAMP - INTERVAL '375 days',
           ca_cert_expiry_date = CURRENT_DATE - INTERVAL '10 days',
           ca_certified_net_worth_paise = 750000000,
           ca_cert_verification_status = 'VERIFIED'
       WHERE participant_id = 9951;`
    );

    const exp = await LenderExposureService.calculateLenderExposure(9951n, 9951n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false, 'Expired certificate must NOT grant higher cap');
    assert.strictEqual(exp.applicableCapPaise, 100000000n, 'Expired certificate must fail-safe to ₹10,00,000');
  });

  await test('1.3: Fail-Safe Rule: Insufficient certified net worth (< ₹50L) fail-safes to ₹10L cap', async () => {
    // Net worth only ₹25 Lakhs (less than statutory ₹50L minimum per Paragraph 26)
    await db.query(
      `UPDATE lender_profiles 
       SET has_valid_ca_net_worth_cert = TRUE,
           ca_cert_verified_at = CURRENT_TIMESTAMP,
           ca_cert_expiry_date = CURRENT_DATE + INTERVAL '180 days',
           ca_certified_net_worth_paise = 250000000, -- ₹25 Lakhs
           ca_cert_verification_status = 'VERIFIED'
       WHERE participant_id = 9951;`
    );

    const exp = await LenderExposureService.calculateLenderExposure(9951n, 9951n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false, 'Net worth < ₹50L must fail-safe');
    assert.strictEqual(exp.applicableCapPaise, 100000000n, 'Must fail-safe to ₹10,00,000 cap');
  });

  let verificationCaseId: bigint;

  await test('1.4: CA Certification Submission: Status starts in PENDING_MAKER, cap remains ₹10L', async () => {
    // Reset 9952 to clean uncertified profile
    await db.query(`UPDATE lender_profiles SET has_valid_ca_net_worth_cert = FALSE, ca_cert_verified_at = NULL WHERE participant_id = 9952;`);

    const caCase = await CaCertificationService.submitCertificateForVerification({
      lenderId: 9952n,
      authUserId: 9952n,
      caMembershipNumber: '123456',
      caFirmRegistrationNumber: '001234N',
      caUdin: '25123456ABCDEF1234',
      caCertifiedNetWorthPaise: 750000000n, // ₹75 Lakhs
      issueDate: new Date().toISOString().slice(0, 10),
      documentId: 'DOC_VAULT_CA_9952',
    }, db);

    verificationCaseId = caCase.id;
    assert.strictEqual(caCase.status, 'PENDING_MAKER');
    assert.strictEqual(caCase.makerUserId, null);
    assert.strictEqual(caCase.checkerUserId, null);

    // Profile cap must still be ₹10,00,000
    const exp = await LenderExposureService.calculateLenderExposure(9952n, 9952n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false);
    assert.strictEqual(exp.applicableCapPaise, 100000000n);
  });

  await test('1.5: Maker Review: Operations Maker recommends approval; case moves to PENDING_CHECKER', async () => {
    // Anti-self review check: Lender 9952 cannot act as Maker for their own case
    await assert.rejects(
      async () => {
        await CaCertificationService.submitMakerReview({
          caseId: verificationCaseId,
          makerUserId: 9952n, // Self-review attempt!
          recommendation: 'RECOMMEND_APPROVE',
          notes: 'Self-approval attempt',
        }, db);
      },
      /MAKER_SELF_REVIEW_PROHIBITED/,
      'Lender must not be allowed to act as Maker on their own certification'
    );

    // Legitimate Maker review by Ops Maker (9971)
    const reviewedCase = await CaCertificationService.submitMakerReview({
      caseId: verificationCaseId,
      makerUserId: 9971n,
      recommendation: 'RECOMMEND_APPROVE',
      notes: 'UDIN verified on ICAI portal. Certified net worth is ₹75 Lakhs.',
    }, db);

    assert.strictEqual(reviewedCase.status, 'PENDING_CHECKER');
    assert.strictEqual(reviewedCase.makerUserId, 9971n);
    assert.strictEqual(reviewedCase.makerRecommendation, 'RECOMMEND_APPROVE');

    // Cap must STILL be ₹10,00,000 until Checker decides
    const exp = await LenderExposureService.calculateLenderExposure(9952n, 9952n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false);
    assert.strictEqual(exp.applicableCapPaise, 100000000n);
  });

  await test('1.6: Dual Control Segregation: Checker CANNOT be same user as Maker (Anti-Collision)', async () => {
    // Maker 9971 attempts to also act as Checker on the same case
    await assert.rejects(
      async () => {
        await CaCertificationService.submitCheckerDecision({
          caseId: verificationCaseId,
          checkerUserId: 9971n, // Collision attempt! Same as Maker
          decision: 'APPROVED',
          notes: 'Self-checker attempt',
        }, db);
      },
      /MAKER_CHECKER_COLLISION/,
      'Checker cannot be the same user as the Maker'
    );
  });

  await test('1.7: Checker Approval: Independent Checker (9972) approves; activates ₹50L cap with audit trail', async () => {
    const decidedCase = await CaCertificationService.submitCheckerDecision({
      caseId: verificationCaseId,
      checkerUserId: 9972n, // Independent Checker
      decision: 'APPROVED',
      notes: 'Independent check complete. UDIN valid and net-worth meets Paragraph 26 directions.',
    }, db);

    assert.strictEqual(decidedCase.status, 'VERIFIED');
    assert.strictEqual(decidedCase.checkerUserId, 9972n);
    assert.strictEqual(decidedCase.checkerDecision, 'APPROVED');

    // Exposure recalculated: Higher cap of ₹50,00,000 is now active!
    const exp = await LenderExposureService.calculateLenderExposure(9952n, 9952n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, true);
    assert.strictEqual(exp.applicableCapPaise, 500000000n, 'Applicable cap must be ₹50,00,000');
    assert.strictEqual(exp.isStatutoryLimitExceeded, false);

    // Verify audit event was logged
    const auditRes = await db.query(
      `SELECT * FROM audit_events WHERE target_entity_id = $1 AND action_type = 'CA_CERT_CHECKER_DECIDED';`,
      [verificationCaseId.toString()]
    );
    assert.strictEqual(auditRes.rows.length, 1, 'Audit record for Checker decision must exist');
    assert.strictEqual(auditRes.rows[0].actor_role, 'OPERATIONS_CHECKER');
  });

  await test('1.8: Revocation: Operations revokes CA certificate; immediately reverts to ₹10L cap', async () => {
    const revokedCase = await CaCertificationService.revokeCertificate({
      caseId: verificationCaseId,
      actorUserId: 9973n, // Admin
      reason: 'ICAI disciplinary notice against certifying auditor',
    }, db);

    assert.strictEqual(revokedCase.status, 'REVOKED');

    // Immediately reverts to ₹10L uncertified cap
    const exp = await LenderExposureService.calculateLenderExposure(9952n, 9952n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false, 'Revoked certificate must not be valid');
    assert.strictEqual(exp.applicableCapPaise, 100000000n, 'Must immediately revert to ₹10,00,000');
  });

  // Re-verify 9952 for subsequent exposure tests
  await db.query(`
    UPDATE lender_profiles 
    SET has_valid_ca_net_worth_cert = TRUE,
        ca_cert_verified_at = CURRENT_TIMESTAMP,
        ca_cert_expiry_date = CURRENT_DATE + INTERVAL '180 days',
        ca_certified_net_worth_paise = 750000000,
        ca_cert_verification_status = 'VERIFIED'
    WHERE participant_id = 9952;
  `);

  // =============================================================================
  // SECTION 2: AGGREGATE EXPOSURE INTEGRITY & DOUBLE-COUNTING AUDIT
  // =============================================================================

  let draftCommitmentId: bigint;

  await test('2.1: Double-Counting Prevention: Draft creation & confirmation do NOT double-count against lender cap', async () => {
    // 9951 (Uncertified, cap = ₹10L). Seed declared external exposure of ₹9,60,000 (headroom = ₹40,000)
    await db.query(`
      UPDATE lender_profiles 
      SET declared_outside_p2p_exposure_paise = 96000000,
          has_valid_ca_net_worth_cert = FALSE
      WHERE participant_id = 9951;
    `);

    // Create draft for ₹40,000 (4,000,000 paise). Fits exactly within ₹40k headroom!
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9951n,
      authUserId: 9951n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 4000000n,
    });
    draftCommitmentId = draft.id;
    assert.strictEqual(draft.status, 'PENDING_CONFIRMATION');

    // Confirm the draft. If double-counting occurred, it would calculate 9.6L + 40k (draft) + 40k (proposed) = 10.4L > 10L!
    // With fix DEF-22.1-03, confirmation excludes current draft and succeeds cleanly!
    const confirmed = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: draft.id,
      lenderId: 9951n,
      authUserId: 9951n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    assert.strictEqual(confirmed.status, 'COMMITTED');
    assert.strictEqual(confirmed.commitmentAmountPaise, 4000000n);
  });

  await test('2.2: Double-Counting Prevention: Draft confirmation does NOT double-count against ₹50k single-borrower cap', async () => {
    // Clean up draft from 2.1 by withdrawing it
    await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: draftCommitmentId,
      lenderId: 9951n,
      authUserId: 9951n,
      reason: 'Cleanup for next test',
    });

    // Reset external debt to 0
    await db.query(`UPDATE lender_profiles SET declared_outside_p2p_exposure_paise = 0 WHERE participant_id = 9951;`);

    // Create draft for ₹40,000 (4,000,000 paise) to Borrower 9961
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9951n,
      authUserId: 9951n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 4000000n,
    });

    // Confirm draft. If double-counting occurred, existing (40k) + proposed (40k) = 80k > 50k cap!
    // With fix, it succeeds without error.
    const confirmed = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: draft.id,
      lenderId: 9951n,
      authUserId: 9951n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    assert.strictEqual(confirmed.status, 'COMMITTED');

    // Now attempt a second commitment of ₹20,000 to the SAME borrower on Listing 3 (40k + 20k = 60k > 50k)
    // Must be rejected!
    await assert.rejects(
      async () => {
        await LenderCommitmentService.createCommitmentDraft({
          lenderId: 9951n,
          authUserId: 9951n,
          marketplaceListingId: listingId3,
          commitmentAmountPaise: 2000000n, // ₹20,000
        });
      },
      /Statutory single-borrower cap breach/,
      'Must reject commitments to same borrower exceeding ₹50,000 across multiple listings'
    );
  });

  await test('2.3: Cross-Listing Simultaneous Commitments exceeding lender cap are rejected', async () => {
    // 9953 has 0 external exposure. Cap = ₹10L.
    // Set external exposure to ₹9,80,000 (Headroom = ₹20,000)
    await db.query(`UPDATE lender_profiles SET declared_outside_p2p_exposure_paise = 98000000 WHERE participant_id = 9953;`);

    // First commitment of ₹15,000 on Listing 2
    const c1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9953n,
      authUserId: 9953n,
      marketplaceListingId: listingId2,
      commitmentAmountPaise: 1500000n, // ₹15,000
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9953n,
      authUserId: 9953n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Second commitment of ₹10,000 on Listing 1 (9.8L + 15k + 10k = 10.05L > 10L)
    await assert.rejects(
      async () => {
        await LenderCommitmentService.createCommitmentDraft({
          lenderId: 9953n,
          authUserId: 9953n,
          marketplaceListingId: listingId1,
          commitmentAmountPaise: 1000000n, // ₹10,000
        });
      },
      /Statutory aggregate P2P exposure cap breach/,
      'Commitment exceeding aggregate cap across listings must be rejected'
    );
  });

  // =============================================================================
  // SECTION 3: WITHDRAWAL & LIFECYCLE INTEGRITY AUDIT
  // =============================================================================

  await test('3.1: Double-Withdrawal Race: Repeated withdrawal is idempotent and capacity is restored EXACTLY ONCE', async () => {
    // Listing 2 had ₹15,000 committed by 9953.
    const listBefore = await db.query(`SELECT funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId2.toString()]);
    const fundedBefore = BigInt(listBefore.rows[0].funded_principal_paise);
    assert.strictEqual(fundedBefore, 1500000n);

    // Fetch the commitment of 9953 on listing 2
    const commitRes = await db.query(`SELECT id FROM lender_commitments WHERE lender_id = 9953 AND marketplace_listing_id = $1 AND status = 'COMMITTED';`, [listingId2.toString()]);
    const commitId = BigInt(commitRes.rows[0].id);

    // Call 1: Withdraw
    const w1 = await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: commitId,
      lenderId: 9953n,
      authUserId: 9953n,
      reason: 'Lender decided to reallocate funds',
    });
    assert.strictEqual(w1.status, 'WITHDRAWN');

    const listMid = await db.query(`SELECT funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId2.toString()]);
    assert.strictEqual(BigInt(listMid.rows[0].funded_principal_paise), 0n, 'Funded principal restored to 0');
    assert.strictEqual(BigInt(listMid.rows[0].remaining_principal_paise), 5000000n, 'Remaining principal restored to ₹50,000');

    // Call 2: Duplicate Withdrawal (Simulated double-withdraw race / retry)
    const w2 = await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: commitId,
      lenderId: 9953n,
      authUserId: 9953n,
      reason: 'Repeated network retry',
    });
    assert.strictEqual(w2.status, 'WITHDRAWN');

    // Invariant check: Capacity must NOT be restored a second time!
    const listAfter = await db.query(`SELECT funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId2.toString()]);
    assert.strictEqual(BigInt(listAfter.rows[0].funded_principal_paise), 0n, 'Funded principal must remain 0 and not become negative');
    assert.strictEqual(BigInt(listAfter.rows[0].remaining_principal_paise), 5000000n, 'Remaining principal must NOT exceed target principal');
  });

  await test('3.2: Confirm-vs-Withdraw Race: Confirmation after withdrawal is rejected', async () => {
    // 9952 creates a draft on Listing 2
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9952n,
      authUserId: 9952n,
      marketplaceListingId: listingId2,
      commitmentAmountPaise: 2500000n, // ₹25,000
    });

    // Withdraw the draft while in PENDING_CONFIRMATION
    await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: draft.id,
      lenderId: 9952n,
      authUserId: 9952n,
      reason: 'Withdrawn before confirmation',
    });

    // Attempt to confirm the withdrawn commitment
    await assert.rejects(
      async () => {
        await LenderCommitmentService.confirmLenderCommitmentWithConsent({
          commitmentId: draft.id,
          lenderId: 9952n,
          authUserId: 9952n,
          affirmativeBorrowerSelectionConsent: true,
          statutoryRiskDisclosureAcknowledged: true,
          singleBorrowerCapAcknowledged: true,
          aggregateExposureCapAcknowledged: true,
        });
      },
      /Commitment cannot be confirmed in its current status \(WITHDRAWN\)/,
      'Must reject confirmation of already withdrawn commitment'
    );
  });

  // =============================================================================
  // SECTION 4: CONSENT INTEGRITY & TERMS DRIFT AUDIT
  // =============================================================================

  await test('4.1: Missing or partial affirmative consents are strictly rejected', async () => {
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9952n,
      authUserId: 9952n,
      marketplaceListingId: listingId2,
      commitmentAmountPaise: 2000000n, // ₹20,000
    });

    // Missing Model A affirmative consent
    await assert.rejects(
      async () => {
        await LenderCommitmentService.confirmLenderCommitmentWithConsent({
          commitmentId: draft.id,
          lenderId: 9952n,
          authUserId: 9952n,
          affirmativeBorrowerSelectionConsent: false, // Falsified / omitted!
          statutoryRiskDisclosureAcknowledged: true,
          singleBorrowerCapAcknowledged: true,
          aggregateExposureCapAcknowledged: true,
        });
      },
      /Model A Mandate/,
      'Must reject confirmation without Model A consent'
    );

    // Missing Statutory Risk Disclosure
    await assert.rejects(
      async () => {
        await LenderCommitmentService.confirmLenderCommitmentWithConsent({
          commitmentId: draft.id,
          lenderId: 9952n,
          authUserId: 9952n,
          affirmativeBorrowerSelectionConsent: true,
          statutoryRiskDisclosureAcknowledged: false, // Omitted!
          singleBorrowerCapAcknowledged: true,
          aggregateExposureCapAcknowledged: true,
        });
      },
      /Mandatory Risk Disclosure/,
      'Must reject confirmation without Paragraph 46 risk disclosure'
    );
  });

  await test('4.2: Terms Drift Detection: Altering listing interest rate after draft creation rejects confirmation', async () => {
    // Listing 2 was 1500 bps (15.0%). Create draft.
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9953n,
      authUserId: 9953n,
      marketplaceListingId: listingId2,
      commitmentAmountPaise: 1000000n, // ₹10,000
    });

    // Simulate an operations or marketplace update that altered interest rate to 1600 bps
    await db.query(`UPDATE marketplace_listings SET interest_rate_bps = 1600 WHERE id = $1;`, [listingId2.toString()]);

    // Attempt confirmation: must fail with TERMS_CHANGED
    await assert.rejects(
      async () => {
        await LenderCommitmentService.confirmLenderCommitmentWithConsent({
          commitmentId: draft.id,
          lenderId: 9953n,
          authUserId: 9953n,
          affirmativeBorrowerSelectionConsent: true,
          statutoryRiskDisclosureAcknowledged: true,
          singleBorrowerCapAcknowledged: true,
          aggregateExposureCapAcknowledged: true,
        });
      },
      /TERMS_CHANGED/,
      'Must reject confirmation when underlying listing interest rate has changed'
    );

    // Restore listing rate
    await db.query(`UPDATE marketplace_listings SET interest_rate_bps = 1500 WHERE id = $1;`, [listingId2.toString()]);
  });

  // =============================================================================
  // SECTION 5: SECURITY, IDOR & API PERMISSIONS AUDIT
  // =============================================================================

  await test('5.1: IDOR Prevention: Lender 9951 cannot view Lender 9952 commitment details', async () => {
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9952n,
      authUserId: 9952n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 1500000n,
    });

    // Lender 9951 attempts to inspect Lender 9952 commitment
    await assert.rejects(
      async () => {
        await LenderCommitmentService.getLenderCommitmentDetails(
          draft.id,
          9951n, // Attacker lender ID
          false  // Not operations
        );
      },
      /Unauthorized/,
      'Cross-tenant commitment inspection must be rejected with Unauthorized'
    );

    // Unauthenticated caller (lenderId = undefined, isOperations = false)
    await assert.rejects(
      async () => {
        await LenderCommitmentService.getLenderCommitmentDetails(
          draft.id,
          undefined,
          false
        );
      },
      /Unauthorized/,
      'Undefined lender caller must be rejected with Unauthorized'
    );
  });

  await test('5.2: IDOR Prevention: Lender 9951 cannot withdraw Lender 9952 commitment', async () => {
    // 9952 creates a draft on Listing 3
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9952n,
      authUserId: 9952n,
      marketplaceListingId: listingId3,
      commitmentAmountPaise: 1000000n,
    });

    await assert.rejects(
      async () => {
        await LenderCommitmentService.withdrawLenderCommitment({
          commitmentId: draft.id,
          lenderId: 9951n, // Attacker ID
          authUserId: 9951n,
          reason: 'Malicious withdrawal attempt',
        });
      },
      /Unauthorized/,
      'Cross-tenant commitment withdrawal must be rejected'
    );
  });

  await test('5.3: Database Check Constraint rejects amounts > ₹50,000 at SQL level', async () => {
    // Direct SQL insert attempt with 5,000,001 paise (₹50,000.01)
    await assert.rejects(
      async () => {
        await db.query(`
          INSERT INTO lender_commitments (
            lender_id, auth_user_id, marketplace_listing_id, commitment_amount_paise, status
          ) VALUES (9951, 9951, $1, 5000001, 'PENDING_CONFIRMATION');
        `, [listingId1.toString()]);
      },
      /check constraint/i,
      'DB check constraint must reject commitment amount > ₹50,000'
    );
  });

  // =============================================================================
  // SECTION 6: STRICT FINANCIAL ISOLATION & FUNDING BOUNDARY AUDIT
  // =============================================================================

  await test('6.1: Strict Financial Isolation: 0 real loans, 0 escrow movements, 0 ledger entries created during Phase 22.1', async () => {
    const finalLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const finalLoans = Number(finalLoansRes.rows[0].cnt);
    assert.strictEqual(finalLoans, initLoans, `Zero real loans created (init=${initLoans}, final=${finalLoans})`);

    const finalJournalsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    const finalJournals = Number(finalJournalsRes.rows[0].cnt);
    assert.strictEqual(finalJournals, initJournals, `Zero double-entry journal entries created (init=${initJournals}, final=${finalJournals})`);

    const finalLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
    const finalLines = Number(finalLinesRes.rows[0].cnt);
    assert.strictEqual(finalLines, initLines, `Zero journal lines created (init=${initLines}, final=${finalLines})`);

    const finalEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_provider_accounts;');
    const finalEscrow = Number(finalEscrowRes.rows[0].cnt);
    assert.strictEqual(finalEscrow, initEscrow, `Zero escrow balance movements or accounts created (init=${initEscrow}, final=${finalEscrow})`);

    const finalAllocsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loan_allocations;');
    const finalAllocs = Number(finalAllocsRes.rows[0].cnt);
    assert.strictEqual(finalAllocs, initAllocs, `Zero loan allocations created (init=${initAllocs}, final=${finalAllocs})`);
  });

  // Final cleanup of test users
  await db.query(`DELETE FROM ca_certification_verification_cases WHERE auth_user_id IN (${allTestUserIds.join(',')}) OR lender_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM verification_cases WHERE participant_id IN (${allTestUserIds.join(',')}) OR auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM customer_onboarding_applications WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM bank_accounts WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM identity_records WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id IN (SELECT id FROM lender_commitments WHERE auth_user_id IN (${allTestUserIds.join(',')}));`);
  await db.query(`DELETE FROM lender_commitments WHERE auth_user_id IN (${allTestUserIds.join(',')}) OR lender_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM marketplace_listings WHERE auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM borrower_loan_requests WHERE auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM borrower_profiles WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM lender_profiles WHERE participant_id IN (${allTestUserIds.join(',')});`);
  try {
    await db.query(`DELETE FROM auth_users WHERE id IN (${allTestUserIds.join(',')});`);
    await db.query(`DELETE FROM participants WHERE id IN (${allTestUserIds.join(',')});`);
  } catch (_e) {
    // ON DELETE RESTRICT: participants with immutable eligibility audit events cannot be deleted
  }

  console.log(`\nPhase 22.1 Tests Completed: ${passed} passed, ${failed} failed.\n`);
  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase22_1CommitmentIntegrityAuditTests().then((res) => {
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
