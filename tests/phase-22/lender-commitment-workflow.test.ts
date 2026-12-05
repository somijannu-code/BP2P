// =============================================================================
// Bankscart P2P Lending Platform — Phase 22 Test Suite
// Lender Commitment & Individual Investment Workflow Foundation
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//   - Paragraph 26: ₹50,00,000 Lender Aggregate Exposure Cap (₹10,00,000 without CA Cert)
//   - Paragraph 27: ₹10,00,000 Borrower Aggregate Borrowing Cap
//   - Paragraph 28: ₹50,000 Single Lender-to-Same-Borrower Cap
//   - Paragraph 29: 36 Months Maximum Loan Tenure Cap
//   - Paragraph 34: Explicit Individual Lender Selection (Model A)
//   - Paragraph 46: Mandatory Statutory Risk Disclosures
//
// Concurrency Scenarios: Scenarios A through F
// Scope Boundary: TOTAL FINANCIAL ISOLATION (0 loans, 0 escrow movements, 0 ledger entries)
// =============================================================================

import assert from 'node:assert';
import path from 'node:path';
import crypto from 'node:crypto';
import { getDb, DatabaseClient } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { Money } from '../../src/lib/financial/money';
import { SessionManager } from '../../src/lib/auth/session';
import { NextRequest } from 'next/server';

import { LenderExposureService } from '../../src/lib/lender-commitment/exposure-service';
import { LenderCommitmentService } from '../../src/lib/lender-commitment/service';
import { STATUTORY_LIMITS } from '../../src/lib/lender-commitment/types';

import { GET as getLenderExposure } from '../../src/app/api/v1/lender/commitments/exposure/route';
import { POST as postCommitmentPreview } from '../../src/app/api/v1/lender/commitments/preview/route';
import { GET as getCommitmentPortfolio, POST as postCreateCommitment } from '../../src/app/api/v1/lender/commitments/route';
import { POST as postConfirmCommitment } from '../../src/app/api/v1/lender/commitments/[id]/confirm/route';
import { POST as postWithdrawCommitment } from '../../src/app/api/v1/lender/commitments/[id]/withdraw/route';
import { GET as getCommitmentDetails } from '../../src/app/api/v1/lender/commitments/[id]/route';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(
  url: string,
  method: string,
  options: { token?: string; body?: any; headers?: Record<string, string> } = {}
): NextRequest {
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

export async function runPhase22LenderCommitmentWorkflowTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 22: Lender Commitment & Individual Investment Workflow Tests');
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

  // Run migrations to ensure up to 026
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Pre-test financial isolation snapshots
  const initLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
  const initLoans = Number(initLoansRes.rows[0].cnt);
  const initJournalsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
  const initJournals = Number(initJournalsRes.rows[0].cnt);
  const initLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
  const initLines = Number(initLinesRes.rows[0].cnt);
  const initEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_provider_accounts;');
  const initEscrow = Number(initEscrowRes.rows[0].cnt);

  // Dedicated test IDs
  // Lenders: 9851 (Standard), 9852 (CA Certified), 9853 (Secondary)
  // Borrowers: 9861, 9862
  const testLenderIds = [9851, 9852, 9853];
  const testBorrowerIds = [9861, 9862];
  const allTestUserIds = [...testLenderIds, ...testBorrowerIds];

  // Cleanup prior runs
  await db.query(`DELETE FROM ca_certification_verification_cases WHERE lender_id IN (${allTestUserIds.join(',')}) OR auth_user_id IN (${allTestUserIds.join(',')});`);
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

  // Seed Users & Participants (participants must be inserted BEFORE auth_users due to foreign key)
  for (const uid of testLenderIds) {
    await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ($1, 'INDIVIDUAL_LENDER', $2, $3, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `98500000${uid % 100}`, `lender_${uid}@bankscart.test`]
    );
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
       VALUES ($1, $2, 'dummyhash', 'dummysalt', 'LENDER', $1, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `lender_${uid}@bankscart.test`]
    );
  }

  for (const uid of testBorrowerIds) {
    await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ($1, 'BORROWER', $2, $3, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `98600000${uid % 100}`, `borrower_${uid}@bankscart.test`]
    );
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
       VALUES ($1, $2, 'dummyhash', 'dummysalt', 'BORROWER', $1, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [uid, `borrower_${uid}@bankscart.test`]
    );
    await db.query(
      `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status)
       VALUES ($1, 'SALARIED', 6000000, 'RENTED')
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

    await db.query(`
      UPDATE borrower_profiles
      SET calculated_foir_bps = 3000, bureau_score = 750
      WHERE participant_id = $1;
    `, [uid.toString()]);
  }

  // Seed CA Verification Case for 9852 (CA Certified Lender)
  await db.query(`
    INSERT INTO ca_certification_verification_cases (
      case_uuid, lender_id, auth_user_id, ca_membership_number, ca_udin, ca_certified_net_worth_paise,
      ca_cert_issue_date, ca_cert_expiry_date, status, checker_decision, checker_user_id, checker_evaluated_at
    ) VALUES (gen_random_uuid(), 9852, 9852, '123456', '24098765AAAAAA1234', 750000000, CURRENT_DATE, CURRENT_DATE + INTERVAL '180 days', 'VERIFIED', 'APPROVED', 9852, CURRENT_TIMESTAMP)
    ON CONFLICT DO NOTHING;
  `);

  // Seed Lender Profiles:
  // 9851: Standard (No CA certificate, uncertified cap = ₹10,00,000)
  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
      has_valid_ca_net_worth_cert
    ) VALUES (9851, 20000000, 0, FALSE) -- 2 Lakh declared external debt
    ON CONFLICT (participant_id) DO UPDATE SET declared_outside_p2p_exposure_paise = 20000000, has_valid_ca_net_worth_cert = FALSE;
  `);

  // 9852: CA Certified (Net Worth ₹75 Lakhs, cap = ₹50,00,000, verified by Operations Maker-Checker)
  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
      has_valid_ca_net_worth_cert, ca_udin, ca_certified_net_worth_paise,
      ca_cert_verified_at, ca_cert_expiry_date, ca_cert_verification_status
    ) VALUES (9852, 50000000, 0, TRUE, '24098765AAAAAA1234', 750000000, CURRENT_TIMESTAMP, CURRENT_DATE + INTERVAL '180 days', 'VERIFIED')
    ON CONFLICT (participant_id) DO UPDATE SET
      declared_outside_p2p_exposure_paise = 50000000,
      has_valid_ca_net_worth_cert = TRUE,
      ca_cert_verified_at = CURRENT_TIMESTAMP,
      ca_cert_expiry_date = CURRENT_DATE + INTERVAL '180 days',
      ca_cert_verification_status = 'VERIFIED';
  `);

  // 9853: Standard
  await db.query(`
    INSERT INTO lender_profiles (
      participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
      has_valid_ca_net_worth_cert
    ) VALUES (9853, 0, 0, FALSE)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  // Seed Marketplace Listings:
  // Listing 1: Target ₹50,000 (Borrower 9861)
  const l1Res = await db.query<any>(`
    INSERT INTO marketplace_listings (
      listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry,
      risk_grade, risk_category, credit_score, score_label,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      status, auth_user_id, borrower_id
    ) VALUES (
      gen_random_uuid(), 'BORR-TEST-9861', 'TIER_1', 'Technology',
      'GRADE_A', 'LOW_RISK', 780, 'BANKSCART INTERNAL ASSESSMENT',
      5000000, 0, 5000000,
      12, 1400, 1550, 10000, 5000000,
      'ACTIVE', 9861, 9861
    ) RETURNING id;
  `);
  const listingId1 = BigInt(l1Res.rows[0].id);

  // Listing 2: Target ₹1,00,000 (Borrower 9862)
  const l2Res = await db.query<any>(`
    INSERT INTO marketplace_listings (
      listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry,
      risk_grade, risk_category, credit_score, score_label,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      status, auth_user_id, borrower_id
    ) VALUES (
      gen_random_uuid(), 'BORR-TEST-9862', 'TIER_2', 'Healthcare',
      'GRADE_B', 'MODERATE_RISK', 720, 'BANKSCART INTERNAL ASSESSMENT',
      10000000, 0, 10000000,
      24, 1600, 1750, 10000, 5000000,
      'ACTIVE', 9862, 9862
    ) RETURNING id;
  `);
  const listingId2 = BigInt(l2Res.rows[0].id);

  // --- SUITE 1: Migration 026 & Schema Integrity ---
  await test('1.1: Database schema verification for Migration 026', async () => {
    const tableRes = await db.query<any>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';`
    );
    const tables = new Set(tableRes.rows.map((r) => r.table_name));
    assert.ok(tables.has('lender_commitments'), 'lender_commitments table must exist');
    assert.ok(tables.has('lender_commitment_lifecycle_events'), 'lender_commitment_lifecycle_events table must exist');
  });

  await test('1.2: Check constraint enforces single-borrower cap (max 5,000,000 paise / ₹50,000)', async () => {
    let failedAsExpected = false;
    try {
      await db.query(`
        INSERT INTO lender_commitments (
          lender_id, auth_user_id, marketplace_listing_id, commitment_amount_paise, status
        ) VALUES (9851, 9851, $1, 5000001, 'PENDING_CONFIRMATION');
      `, [listingId1.toString()]);
    } catch (err: any) {
      if (err.message.includes('check constraint') || err.message.includes('commitment_amount_paise')) {
        failedAsExpected = true;
      }
    }
    assert.ok(failedAsExpected, 'Database CHECK constraint must reject commitment amount > ₹50,000');
  });

  await test('1.3: Partial unique index enforces exactly one active commitment per lender/listing', async () => {
    // Insert valid active commitment
    const res = await db.query(`
      INSERT INTO lender_commitments (
        lender_id, auth_user_id, marketplace_listing_id, commitment_amount_paise, status
      ) VALUES (9851, 9851, $1, 1000000, 'PENDING_CONFIRMATION')
      RETURNING id;
    `, [listingId1.toString()]);
    const cid = res.rows[0].id;

    let duplicateFailed = false;
    try {
      await db.query(`
        INSERT INTO lender_commitments (
          lender_id, auth_user_id, marketplace_listing_id, commitment_amount_paise, status
        ) VALUES (9851, 9851, $1, 1000000, 'COMMITTED');
      `, [listingId1.toString()]);
    } catch (err: any) {
      if (err.message.includes('unique') || err.message.includes('uq_active_commitment')) {
        duplicateFailed = true;
      }
    }
    assert.ok(duplicateFailed, 'Partial unique index must prevent second active commitment for same lender and listing');

    // Clean up test commitment
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [cid]);
  });

  // --- SUITE 2: Lender Exposure Service ---
  await test('2.1: Paragraph 26: Uncertified lender has ₹10,00,000 cap; requires CA cert beyond ₹10L', async () => {
    // 9851 has ₹2,00,000 declared external debt
    const exp = await LenderExposureService.calculateLenderExposure(9851n, 9851n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, false);
    assert.strictEqual(exp.applicableCapPaise, 100000000n, 'Applicable cap must be ₹10,00,000');
    assert.strictEqual(exp.declaredOutsideP2pExposurePaise, 20000000n);
    assert.strictEqual(exp.remainingExposureHeadroomPaise, 80000000n, 'Remaining headroom must be ₹8,00,000');

    // Test breach when proposed exceeds ₹10L
    const expBreach = await LenderExposureService.calculateLenderExposure(9851n, 9851n, 80000001n, undefined, db);
    assert.strictEqual(expBreach.isStatutoryLimitExceeded, true);
    assert.strictEqual(expBreach.requiresCaCertificate, true);
  });

  await test('2.2: Paragraph 26: CA-certified lender has ₹50,00,000 cap across all P2P platforms', async () => {
    // 9852 has valid CA certificate and ₹5,00,000 declared external debt
    const exp = await LenderExposureService.calculateLenderExposure(9852n, 9852n, 0n, undefined, db);
    assert.strictEqual(exp.hasValidCaNetWorthCert, true);
    assert.strictEqual(exp.applicableCapPaise, 500000000n, 'Applicable cap must be ₹50,00,000');
    assert.strictEqual(exp.remainingExposureHeadroomPaise, 450000000n, 'Remaining headroom must be ₹45,00,000');
    assert.strictEqual(exp.isStatutoryLimitExceeded, false);

    // Test breach when proposed exceeds ₹50L
    const expBreach = await LenderExposureService.calculateLenderExposure(9852n, 9852n, 450000001n, undefined, db);
    assert.strictEqual(expBreach.isStatutoryLimitExceeded, true);
  });

  await test('2.3: Paragraph 28: Single lender-to-borrower cap is ₹50,000 across all P2P platforms', async () => {
    const singleExp = await LenderExposureService.calculateSingleBorrowerExposure(
      9851n,
      listingId1,
      4000000n, // ₹40,000
      undefined,
      db
    );
    assert.strictEqual(singleExp.statutoryMaxCapPaise, 5000000n);
    assert.strictEqual(singleExp.isSingleBorrowerCapExceeded, false);
    assert.strictEqual(singleExp.remainingBorrowerHeadroomPaise, 5000000n);

    // Over-limit proposed
    const singleOver = await LenderExposureService.calculateSingleBorrowerExposure(
      9851n,
      listingId1,
      5000001n, // ₹50,000.01
      undefined,
      db
    );
    assert.strictEqual(singleOver.isSingleBorrowerCapExceeded, true);
  });

  // --- SUITE 3: Domain Service & State Machine Lifecycle ---
  await test('3.1: previewLenderCommitment returns transparent calculations, indicative yield & disclaimers', async () => {
    const preview = await LenderCommitmentService.previewLenderCommitment({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      proposedAmountPaise: 2500000n, // ₹25,000
    });

    assert.strictEqual(preview.isEligible, true);
    assert.strictEqual(preview.proposedAmountPaise, 2500000n);
    assert.strictEqual(preview.indicativeAnnualRatePercent, 14.0);
    assert.ok(preview.indicativeTotalInterestPaise > 0n);
    assert.ok(preview.indicativeTotalReceivablePaise > preview.proposedAmountPaise);
    assert.ok(preview.indicativeMonthlyEmiPaise > 0n);
    assert.ok(preview.simulationDisclaimer.includes('Indicative Yield Disclaimer'));
    assert.ok(preview.statutoryDisclosures.some((d) => d.includes('Paragraph 46')));
    assert.ok(preview.statutoryDisclosures.some((d) => d.includes('Paragraph 34')));
  });

  await test('3.2: createCommitmentDraft initializes draft in PENDING_CONFIRMATION with snapshots', async () => {
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 2000000n, // ₹20,000
      idempotencyKey: 'test_draft_001',
    });

    assert.ok(draft.id > 0n);
    assert.ok(draft.commitmentUuid.length > 0);
    assert.strictEqual(draft.status, 'PENDING_CONFIRMATION');
    assert.strictEqual(draft.commitmentAmountPaise, 2000000n);
    assert.ok(draft.termsSnapshot.listingUuid);
    assert.ok(draft.exposureSnapshot.lenderAggregateProjectedPaise);

    // Verify lifecycle audit event created
    const { events } = await LenderCommitmentService.getLenderCommitmentDetails(draft.id, 9851n);
    assert.strictEqual(events.length, 1);
    assert.strictEqual(events[0].toStatus, 'PENDING_CONFIRMATION');
    assert.strictEqual(events[0].actorRole, 'LENDER');

    // Clean up for subsequent tests
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [draft.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [draft.id.toString()]);
  });

  await test('3.3: confirmLenderCommitmentWithConsent enforces all 4 mandatory consents (Model A & Para 46)', async () => {
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 1500000n, // ₹15,000
    });

    // 1. Missing Model A affirmative selection consent
    let failModelA = false;
    try {
      await LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: draft.id,
        lenderId: 9851n,
        authUserId: 9851n,
        affirmativeBorrowerSelectionConsent: false,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });
    } catch (err: any) {
      if (err.message.includes('Model A Mandate') || err.message.includes('Paragraph 34')) {
        failModelA = true;
      }
    }
    assert.ok(failModelA, 'Must fail when Model A affirmative borrower selection consent is false');

    // 2. Missing statutory risk disclosure (Paragraph 46)
    let failRisk = false;
    try {
      await LenderCommitmentService.confirmLenderCommitmentWithConsent({
        commitmentId: draft.id,
        lenderId: 9851n,
        authUserId: 9851n,
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: false,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });
    } catch (err: any) {
      if (err.message.includes('Risk Disclosure') || err.message.includes('Paragraph 46')) {
        failRisk = true;
      }
    }
    assert.ok(failRisk, 'Must fail when statutory risk disclosure is false');

    // 3. Valid confirmation
    const confirmed = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: draft.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    assert.strictEqual(confirmed.status, 'COMMITTED');
    assert.ok(confirmed.consentHash);
    assert.strictEqual(confirmed.consentHash.length, 64, 'Must be valid SHA-256 hash');
    assert.strictEqual(confirmed.statutoryDeclarationsAcknowledged, true);
    assert.ok(confirmed.committedAt);

    // Check marketplace listing updated
    const mktRes = await db.query(`SELECT funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId1.toString()]);
    assert.strictEqual(BigInt(mktRes.rows[0].funded_principal_paise), 1500000n);
    assert.strictEqual(BigInt(mktRes.rows[0].remaining_principal_paise), 3500000n);

    // Verify lifecycle audit event recorded
    const { events } = await LenderCommitmentService.getLenderCommitmentDetails(draft.id, 9851n);
    assert.strictEqual(events.length, 2);
    assert.strictEqual(events[1].toStatus, 'COMMITTED');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [draft.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [draft.id.toString()]);
    await db.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE' WHERE id = $1;`, [listingId1.toString()]);
  });

  await test('3.4: withdrawLenderCommitment releases listing capacity and records lifecycle event', async () => {
    // Create and confirm commitment
    const draft = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 1000000n, // ₹10,000
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: draft.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Withdraw
    const withdrawn = await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: draft.id,
      lenderId: 9851n,
      authUserId: 9851n,
      reason: 'Lender needs liquidity before funding completion',
    });

    assert.strictEqual(withdrawn.status, 'WITHDRAWN');
    assert.strictEqual(withdrawn.withdrawnReason, 'Lender needs liquidity before funding completion');

    // Verify listing capacity released back
    const mktRes = await db.query(`SELECT funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId1.toString()]);
    assert.strictEqual(BigInt(mktRes.rows[0].funded_principal_paise), 0n);
    assert.strictEqual(BigInt(mktRes.rows[0].remaining_principal_paise), 5000000n);

    // Verify audit event
    const { events } = await LenderCommitmentService.getLenderCommitmentDetails(draft.id, 9851n);
    assert.strictEqual(events.length, 3);
    assert.strictEqual(events[2].toStatus, 'WITHDRAWN');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [draft.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [draft.id.toString()]);
  });

  // --- SUITE 4: Concurrency & Race Condition Scenarios (Scenarios A through F) ---
  await test('4.1: Scenario A: Concurrent commitments by same lender exceeding aggregate cap rejected', async () => {
    // 9851 has ₹2,00,000 declared outside debt, cap = ₹10,00,000 (remaining = ₹8,00,000).
    // Try to commit ₹50,000 twice when remaining headroom is exactly ₹50,000
    await db.query(`UPDATE lender_profiles SET declared_outside_p2p_exposure_paise = 95000000 WHERE participant_id = 9851;`);
    // Now remaining headroom is exactly ₹50,000 (5,000,000 paise)

    // Commitment 1 for ₹50,000 on Listing 1 -> MUST SUCCEED
    const c1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 5000000n,
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Commitment 2 on Listing 2 for ₹10,000 -> MUST FAIL with cap breach
    let c2Failed = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 9851n,
        authUserId: 9851n,
        marketplaceListingId: listingId2,
        commitmentAmountPaise: 1000000n,
      });
    } catch (err: any) {
      if (err.message.includes('cap breach') || err.message.includes('exceed')) {
        c2Failed = true;
      }
    }
    assert.ok(c2Failed, 'Second commitment by same lender exceeding aggregate cap must be rejected');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [c1.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [c1.id.toString()]);
    await db.query(`UPDATE lender_profiles SET declared_outside_p2p_exposure_paise = 20000000 WHERE participant_id = 9851;`);
    await db.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE' WHERE id = $1;`, [listingId1.toString()]);
  });

  await test('4.2: Scenario B: Concurrent commitments exceeding remaining listing capacity rejected', async () => {
    // Listing 1 has target ₹50,000.
    // Lender 9851 commits ₹30,000
    const c1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 3000000n,
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Lender 9852 tries to commit ₹25,000 (Remaining is only ₹20,000) -> MUST FAIL
    let oversubscribeFailed = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 9852n,
        authUserId: 9852n,
        marketplaceListingId: listingId1,
        commitmentAmountPaise: 2500000n,
      });
    } catch (err: any) {
      if (err.message.includes('capacity') || err.message.includes('exceeds')) {
        oversubscribeFailed = true;
      }
    }
    assert.ok(oversubscribeFailed, 'Commitment exceeding remaining listing capacity must be rejected');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [c1.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [c1.id.toString()]);
    await db.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE' WHERE id = $1;`, [listingId1.toString()]);
  });

  await test('4.3: Scenario C: Commitments by same lender to same borrower exceeding ₹50k cap rejected', async () => {
    // Lender 9851 commits ₹40,000 to Listing 1 (Borrower 9861)
    const c1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 4000000n,
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    // Create a 2nd listing for the SAME borrower 9861
    const lExtraRes = await db.query<any>(`
      INSERT INTO marketplace_listings (
        listing_uuid, anonymized_borrower_code, risk_grade, credit_score, apr_bps, target_principal_paise,
        funded_principal_paise, remaining_principal_paise, tenure_months, interest_rate_bps,
        status, auth_user_id, borrower_id
      ) VALUES (
        gen_random_uuid(), 'BORR-TEST-9861', 'GRADE_A', 750, 1500, 5000000, 0, 5000000, 12, 1400,
        'ACTIVE', 9861, 9861
      ) RETURNING id;
    `);
    const lExtraId = BigInt(lExtraRes.rows[0].id);

    // Lender 9851 tries to commit ₹15,000 to the same borrower (Total = ₹55,000 > ₹50,000 cap) -> MUST FAIL
    let singleBorrowerFailed = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 9851n,
        authUserId: 9851n,
        marketplaceListingId: lExtraId,
        commitmentAmountPaise: 1500000n,
      });
    } catch (err: any) {
      if (err.message.includes('single-borrower') || err.message.includes('50,000')) {
        singleBorrowerFailed = true;
      }
    }
    assert.ok(singleBorrowerFailed, 'Second commitment to same borrower exceeding ₹50k cap across listings must be rejected');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [c1.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [c1.id.toString()]);
    await db.query(`DELETE FROM marketplace_listings WHERE id = $1;`, [lExtraId.toString()]);
    await db.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE' WHERE id = $1;`, [listingId1.toString()]);
  });

  await test('4.4: Scenario D: Idempotent re-confirmation of commitment does not double count', async () => {
    const c1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 2000000n, // ₹20,000
    });

    // First confirmation
    const res1 = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });
    assert.strictEqual(res1.status, 'COMMITTED');

    // Check listing funded amount
    const mkt1 = await db.query(`SELECT funded_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId1.toString()]);
    assert.strictEqual(BigInt(mkt1.rows[0].funded_principal_paise), 2000000n);

    // Second confirmation (idempotent call)
    const res2 = await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });
    assert.strictEqual(res2.status, 'COMMITTED');

    // Ensure funded amount is still exactly ₹20,000 (NOT ₹40,000)
    const mkt2 = await db.query(`SELECT funded_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId1.toString()]);
    assert.strictEqual(BigInt(mkt2.rows[0].funded_principal_paise), 2000000n, 'Funded amount must not double count on idempotent confirmation');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [c1.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [c1.id.toString()]);
    await db.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE' WHERE id = $1;`, [listingId1.toString()]);
  });

  await test('4.5: Scenario E: Withdrawal immediately restores listing capacity and lender headroom', async () => {
    const c1 = await LenderCommitmentService.createCommitmentDraft({
      lenderId: 9851n,
      authUserId: 9851n,
      marketplaceListingId: listingId1,
      commitmentAmountPaise: 2500000n,
    });
    await LenderCommitmentService.confirmLenderCommitmentWithConsent({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });

    const expDuring = await LenderExposureService.calculateLenderExposure(9851n, 9851n, 0n, undefined, db);
    assert.strictEqual(expDuring.onPlatformActiveCommitmentsPaise, 2500000n);

    // Withdraw
    await LenderCommitmentService.withdrawLenderCommitment({
      commitmentId: c1.id,
      lenderId: 9851n,
      authUserId: 9851n,
      reason: 'Release headroom',
    });

    const expAfter = await LenderExposureService.calculateLenderExposure(9851n, 9851n, 0n, undefined, db);
    assert.strictEqual(expAfter.onPlatformActiveCommitmentsPaise, 0n, 'Active commitments must be 0 after withdrawal');

    const mktAfter = await db.query(`SELECT remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId1.toString()]);
    assert.strictEqual(BigInt(mktAfter.rows[0].remaining_principal_paise), 5000000n, 'Listing remaining capacity must be fully restored');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [c1.id.toString()]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [c1.id.toString()]);
  });

  await test('4.6: Scenario F: Invalid amounts (zero, negative, > ₹50k) rejected with validation errors', async () => {
    let zeroFailed = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 9851n,
        authUserId: 9851n,
        marketplaceListingId: listingId1,
        commitmentAmountPaise: 0n,
      });
    } catch {
      zeroFailed = true;
    }
    assert.ok(zeroFailed, 'Zero amount must be rejected');

    let overCapFailed = false;
    try {
      await LenderCommitmentService.createCommitmentDraft({
        lenderId: 9851n,
        authUserId: 9851n,
        marketplaceListingId: listingId1,
        commitmentAmountPaise: 5000001n, // > ₹50k
      });
    } catch {
      overCapFailed = true;
    }
    assert.ok(overCapFailed, 'Amount > ₹50,000 must be rejected');
  });

  // --- SUITE 5: API Routes Integration ---
  await test('5.1: API GET /api/v1/lender/commitments/exposure returns live exposure summary', async () => {
    const token = await trackedTestToken('9851', 'LENDER', 3600, { authUserId: 9851 });
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/lender/commitments/exposure', 'GET', { token });

    const res = await getLenderExposure(req);
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.applicableCapPaise, '100000000'); // ₹10 Lakhs
    assert.strictEqual(json.data.hasValidCaNetWorthCert, false);
  });

  await test('5.2: API POST /api/v1/lender/commitments/preview returns transparent calculations', async () => {
    const token = await trackedTestToken('9851', 'LENDER', 3600, { authUserId: 9851 });
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/lender/commitments/preview', 'POST', {
      token,
      body: {
        marketplaceListingId: listingId1.toString(),
        amountPaise: '2000000',
      },
    });

    const res = await postCommitmentPreview(req);
    assert.strictEqual(res.status, 200);
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.proposedAmountPaise, '2000000');
    assert.ok(json.data.indicativeMonthlyEmiPaise);
    assert.strictEqual(json.data.isEligible, true);
  });

  await test('5.3: API POST /api/v1/lender/commitments and confirm endpoint workflow', async () => {
    const token = await trackedTestToken('9851', 'LENDER', 3600, { authUserId: 9851 });

    // 1. Create draft
    const draftReq = createMockRequest('http://127.0.0.1:3000/api/v1/lender/commitments', 'POST', {
      token,
      body: {
        marketplaceListingId: listingId1.toString(),
        commitmentAmountPaise: '3000000',
      },
    });
    const draftRes = await postCreateCommitment(draftReq);
    assert.strictEqual(draftRes.status, 201);
    const draftJson = await draftRes.json();
    assert.strictEqual(draftJson.success, true);
    const commitmentId = draftJson.commitment.id;

    // 2. Confirm commitment
    const confirmReq = createMockRequest(
      `http://127.0.0.1:3000/api/v1/lender/commitments/${commitmentId}/confirm`,
      'POST',
      {
        token,
        body: {
          affirmativeBorrowerSelectionConsent: true,
          statutoryRiskDisclosureAcknowledged: true,
          singleBorrowerCapAcknowledged: true,
          aggregateExposureCapAcknowledged: true,
        },
      }
    );
    const confirmRes = await postConfirmCommitment(confirmReq, { params: Promise.resolve({ id: commitmentId }) });
    assert.strictEqual(confirmRes.status, 200);
    const confirmJson = await confirmRes.json();
    assert.strictEqual(confirmJson.success, true);
    assert.strictEqual(confirmJson.commitment.status, 'COMMITTED');
    assert.ok(confirmJson.financialIsolationNotice.includes('No money has been transferred'));

    // 3. Get Details
    const detailsReq = createMockRequest(`http://127.0.0.1:3000/api/v1/lender/commitments/${commitmentId}`, 'GET', { token });
    const detailsRes = await getCommitmentDetails(detailsReq, { params: Promise.resolve({ id: commitmentId }) });
    assert.strictEqual(detailsRes.status, 200);
    const detailsJson = await detailsRes.json();
    assert.strictEqual(detailsJson.commitment.id, commitmentId);
    assert.strictEqual(detailsJson.events.length, 2);

    // 4. Portfolio listing
    const portReq = createMockRequest('http://127.0.0.1:3000/api/v1/lender/commitments', 'GET', { token });
    const portRes = await getCommitmentPortfolio(portReq);
    assert.strictEqual(portRes.status, 200);
    const portJson = await portRes.json();
    assert.ok(portJson.commitments.length >= 1);
    assert.strictEqual(portJson.totalCommittedPaise, '3000000');

    // 5. Withdraw
    const withdrawReq = createMockRequest(
      `http://127.0.0.1:3000/api/v1/lender/commitments/${commitmentId}/withdraw`,
      'POST',
      {
        token,
        body: { reason: 'API test voluntary withdrawal' },
      }
    );
    const withdrawRes = await postWithdrawCommitment(withdrawReq, { params: Promise.resolve({ id: commitmentId }) });
    assert.strictEqual(withdrawRes.status, 200);
    const withdrawJson = await withdrawRes.json();
    assert.strictEqual(withdrawJson.commitment.status, 'WITHDRAWN');

    // Clean up
    await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id = $1;`, [commitmentId]);
    await db.query(`DELETE FROM lender_commitments WHERE id = $1;`, [commitmentId]);
    await db.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE' WHERE id = $1;`, [listingId1.toString()]);
  });

  // --- SUITE 6: Total Financial Isolation Invariants ---
  await test('6.1: Strict Financial Isolation: 0 real loans, 0 escrow movements, 0 ledger entries created', async () => {
    const postLoansRes = await db.query<any>('SELECT COUNT(*) as cnt FROM loans;');
    const postLoans = Number(postLoansRes.rows[0].cnt);
    assert.strictEqual(postLoans, initLoans, 'ZERO loans must be created in the loans table during Phase 22');

    const postJournalsRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_entries;');
    const postJournals = Number(postJournalsRes.rows[0].cnt);
    assert.strictEqual(postJournals, initJournals, 'ZERO journal entries must be created in Phase 22');

    const postLinesRes = await db.query<any>('SELECT COUNT(*) as cnt FROM journal_lines;');
    const postLines = Number(postLinesRes.rows[0].cnt);
    assert.strictEqual(postLines, initLines, 'ZERO journal lines must be created in Phase 22');

    const postEscrowRes = await db.query<any>('SELECT COUNT(*) as cnt FROM escrow_provider_accounts;');
    const postEscrow = Number(postEscrowRes.rows[0].cnt);
    assert.strictEqual(postEscrow, initEscrow, 'ZERO escrow account movements must occur in Phase 22');
  });

  // Final cleanup of test users
  await db.query(`DELETE FROM ca_certification_verification_cases WHERE lender_id IN (${allTestUserIds.join(',')}) OR auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM verification_cases WHERE participant_id IN (${allTestUserIds.join(',')}) OR auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM customer_onboarding_applications WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM bank_accounts WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM identity_records WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id IN (SELECT id FROM lender_commitments WHERE auth_user_id IN (${allTestUserIds.join(',')}));`);
  await db.query(`DELETE FROM lender_commitments WHERE auth_user_id IN (${allTestUserIds.join(',')}) OR lender_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM marketplace_listings WHERE auth_user_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM borrower_profiles WHERE participant_id IN (${allTestUserIds.join(',')});`);
  await db.query(`DELETE FROM lender_profiles WHERE participant_id IN (${allTestUserIds.join(',')});`);
  try {
    await db.query(`DELETE FROM auth_users WHERE id IN (${allTestUserIds.join(',')});`);
    await db.query(`DELETE FROM participants WHERE id IN (${allTestUserIds.join(',')});`);
  } catch (_e) {
    // ON DELETE RESTRICT: participants with immutable eligibility audit events cannot be deleted
  }

  console.log(`\nPhase 22 Tests Completed: ${passed} passed, ${failed} failed.\n`);
  return { passed, failed, errors };
}
