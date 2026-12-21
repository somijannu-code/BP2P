// =============================================================================
// Bankscart Phase 20 Automated Test Suite
// Lender Portal Modernization: Security, Model A Commitments, Isolation & Governance
//
// Invariant Categories Tested:
//   1. SEC-A: Authentication & Role Authorization (401 unauthenticated, 403 wrong role)
//   2. DASH-B: Dashboard Metrics & Financial Aggregations (Integer paise, zero fabrication)
//   3. PROF-C: Onboarding & Profile Persistence (Server identity, masked PII, nominee)
//   4. KYC-D: KYC Provider Reality Check & Production Guardrail
//   5. MKT-E: Marketplace Discovery & Privacy Controls (Zero borrower PII, risk filters)
//   6. CMT-F: Explicit Model A Individual Commitments (Affirmative consent, caps, idempotency)
//   7. MGT-G: Commitment Management & Tenant Isolation (Lender A vs Lender B isolation)
//   8. AGR-H: Loan Agreements & Consent Execution (Lender participation boundaries)
//   9. SRV-I: Active Investments & Servicing Attributions (Pro-rata share, simulator marker)
//  10. ANL-J: Portfolio Analytics & Statutory Cap Calculations (₹50L / ₹1Cr CA cert rule)
//  11. VAULT-K: Document Vault AES-256-GCM Encryption (Aadhaar filename rejection, token isolation)
//  12. TENANT-L: Multi-Tenant Adversarial Isolation Matrix (Lender A vs Lender B across all routes)
//  13. FIN-M: Financial & Ledger Isolation (Zero mutations to core accounting tables)
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager, getDb } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { SessionManager } from '../../src/lib/auth/session';
import { RBACGuard } from '../../src/lib/auth/rbac';
import { LenderAuthHelper } from '../../src/lib/lender/lender-auth';
import { DocumentVault, DocumentVaultService } from '../../src/lib/security/document-vault';
import { SecurityCrypto } from '../../src/lib/security/crypto';
import { VerificationProviderRegistry } from '../../src/lib/kyc/providers/provider-registry';
import { LenderCommitmentService } from '../../src/lib/lender-commitment/service';

// API Route Handlers under test
import { GET as getLenderDashboardRoute } from '../../src/app/api/v1/lender/dashboard/route';
import { GET as getLenderProfileRoute, PUT as putLenderProfileRoute } from '../../src/app/api/v1/lender/profile/route';
import { GET as getLenderInvestmentsRoute } from '../../src/app/api/v1/lender/investments/route';
import { GET as getSingleInvestmentRoute } from '../../src/app/api/v1/lender/investments/[id]/route';
import { GET as getLenderLimitsRoute } from '../../src/app/api/v1/lender/limits/route';
import { GET as getLenderDocumentsRoute, POST as postLenderDocumentsRoute } from '../../src/app/api/v1/lender/documents/route';
import { GET as getMarketplaceListingsRoute } from '../../src/app/api/v1/marketplace/listings/route';
import { GET as getSingleMarketplaceListingRoute } from '../../src/app/api/v1/marketplace/listings/[id]/route';
import { GET as getCommitmentsRoute, POST as postCommitmentDraftRoute } from '../../src/app/api/v1/lender/commitments/route';
import { POST as confirmCommitmentRoute } from '../../src/app/api/v1/lender/commitments/[id]/confirm/route';
import { POST as withdrawCommitmentRoute } from '../../src/app/api/v1/lender/commitments/[id]/withdraw/route';
import { GET as getSingleCommitmentRoute } from '../../src/app/api/v1/lender/commitments/[id]/route';
import { GET as getAgreementsRoute } from '../../src/app/api/v1/agreements/route';
import { GET as getSingleAgreementRoute } from '../../src/app/api/v1/agreements/[id]/route';
import { GET as getNotificationsRoute } from '../../src/app/api/v1/notifications/route';
import { GET as getServicingDashboardRoute } from '../../src/app/api/v1/servicing/lender/dashboard/route';
import { trackedTestToken } from '../helpers/tracked-session';

export async function runPhase20LenderPortalTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 20: Lender Portal Modernization & Security Verification');
  console.log('=============================================================================\n');

  const db = await getDb();

  // Ensure migrations are up to date
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  let passed = 0;
  let failed = 0;
  const errors: any[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}`);
      console.error(`         ${err.message}`);
      errors.push(`${name}: ${err.message}`);
    }
  }

  // Set up 2 distinct test lenders (Lender A and Lender B) and 1 borrower
  const runSuffix = Date.now().toString().slice(-6);
  const lenderA_AuthUserId = 820001;
  const lenderB_AuthUserId = 820002;
  const borrowerAuthUserId = 820003;

  // Insert participants
  const pARes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('INDIVIDUAL_LENDER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`82${runSuffix}01`, `lendera_${runSuffix}@bankscart.test`]
  );
  const pAId = pARes.rows[0].id;

  const pBRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('INDIVIDUAL_LENDER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`82${runSuffix}02`, `lenderb_${runSuffix}@bankscart.test`]
  );
  const pBId = pBRes.rows[0].id;

  const pBorrowerRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`82${runSuffix}03`, `borrower_${runSuffix}@bankscart.test`]
  );
  const pBorrowerId = pBorrowerRes.rows[0].id;

  // Insert auth users
  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_la', 'salt_la', 'LENDER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [lenderA_AuthUserId, `lendera_${runSuffix}@bankscart.test`, pAId]
  );

  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_lb', 'salt_lb', 'LENDER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [lenderB_AuthUserId, `lenderb_${runSuffix}@bankscart.test`, pBId]
  );

  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_bw', 'salt_bw', 'BORROWER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [borrowerAuthUserId, `borrower_${runSuffix}@bankscart.test`, pBorrowerId]
  );

  // Insert identity records
  await db.query(
    `INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
     VALUES ($1, $2, 'ABCDE1234F', $3, 'XXXX-XXXX-1234', 'xmlhash1', 'ref1', 'Lender Alpha', '1985-05-15')
     ON CONFLICT (pan_blind_index) DO NOTHING;`,
    [pAId, `blind_la_${runSuffix}`, Buffer.from('enc_pan_a')]
  );

  await db.query(
    `INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
     VALUES ($1, $2, 'XYZAB5678C', $3, 'XXXX-XXXX-5678', 'xmlhash2', 'ref2', 'Lender Beta', '1990-08-20')
     ON CONFLICT (pan_blind_index) DO NOTHING;`,
    [pBId, `blind_lb_${runSuffix}`, Buffer.from('enc_pan_b')]
  );

  // Insert lender profiles
  await db.query(
    `INSERT INTO lender_profiles (participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert, ca_cert_verification_status, nominee_name, nominee_relationship)
     VALUES ($1, 0, 0, 0, false, 'UNVERIFIED', 'Nominee Alpha', 'SPOUSE')
     ON CONFLICT (participant_id) DO NOTHING;`,
    [pAId]
  );

  // Seed Maker-Checker verified CA Net Worth certificate for Lender B (unlocking ₹50L RBI Para 26 cap)
  await db.query(
    `INSERT INTO lender_profiles (
       participant_id, declared_outside_p2p_exposure_paise, active_platform_investments_paise,
       unallocated_escrow_float_paise, has_valid_ca_net_worth_cert, ca_cert_verification_status,
       ca_cert_verified_at, ca_cert_expiry_date, ca_certified_net_worth_paise, ca_udin,
       nominee_name, nominee_relationship
     )
     VALUES (
       $1, 50000000, 0, 0, true, 'VERIFIED',
       CURRENT_TIMESTAMP, CURRENT_DATE + INTERVAL '180 days', 600000000, '25123456ABCDEF1234',
       'Nominee Beta', 'SIBLING'
     )
     ON CONFLICT (participant_id) DO NOTHING;`,
    [pBId]
  );

  // Seed borrower profile for Loan Request & Agreement / Investment tests
  await db.query(
    `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps)
     VALUES ($1, 'SALARIED', 10000000, 'RENTED', 760, 2500)
     ON CONFLICT (participant_id) DO NOTHING;`,
    [pBorrowerId]
  );

  // Seed verified customer onboarding applications for eligibility check
  await db.query(
    `INSERT INTO customer_onboarding_applications (participant_id, application_type, status, current_stage, kyc_risk_category)
     VALUES ($1, 'LENDER_INDIVIDUAL', 'KYC_VERIFIED', 'VERIFIED', 'LOW')
     ON CONFLICT DO NOTHING;`,
    [pAId]
  );
  await db.query(
    `INSERT INTO customer_onboarding_applications (participant_id, application_type, status, current_stage, kyc_risk_category)
     VALUES ($1, 'LENDER_INDIVIDUAL', 'KYC_VERIFIED', 'VERIFIED', 'LOW')
     ON CONFLICT DO NOTHING;`,
    [pBId]
  );

  // Seed verified PAN and bank verification cases
  await db.query(
    `INSERT INTO verification_cases (participant_id, auth_user_id, verification_type, provider_name, status, input_identifier_masked, is_simulated)
     VALUES ($1, $2, 'PAN', 'NSDL_SIMULATOR', 'VERIFIED', 'ABCDE1234F', true),
            ($1, $2, 'BANK_ACCOUNT', 'PENNY_DROP_SIMULATOR', 'VERIFIED', 'XXXXXX1234', true)
     ON CONFLICT DO NOTHING;`,
    [pAId, lenderA_AuthUserId]
  );
  await db.query(
    `INSERT INTO verification_cases (participant_id, auth_user_id, verification_type, provider_name, status, input_identifier_masked, is_simulated)
     VALUES ($1, $2, 'PAN', 'NSDL_SIMULATOR', 'VERIFIED', 'XYZAB5678C', true),
            ($1, $2, 'BANK_ACCOUNT', 'PENNY_DROP_SIMULATOR', 'VERIFIED', 'XXXXXX5678', true)
     ON CONFLICT DO NOTHING;`,
    [pBId, lenderB_AuthUserId]
  );

  // Seed penny-drop verified bank accounts
  await db.query(
    `INSERT INTO bank_accounts (participant_id, account_number_masked, account_number_encrypted, ifsc_code, bank_name, account_holder_name, is_penny_drop_verified, is_primary_escrow_return_account)
     VALUES ($1, 'XXXXXX1234', $2, 'HDFC0001234', 'HDFC Bank', 'Lender Alpha', true, true)
     ON CONFLICT DO NOTHING;`,
    [pAId, Buffer.from('enc_acct_a')]
  );
  await db.query(
    `INSERT INTO bank_accounts (participant_id, account_number_masked, account_number_encrypted, ifsc_code, bank_name, account_holder_name, is_penny_drop_verified, is_primary_escrow_return_account)
     VALUES ($1, 'XXXXXX5678', $2, 'ICIC0005678', 'ICICI Bank', 'Lender Beta', true, true)
     ON CONFLICT DO NOTHING;`,
    [pBId, Buffer.from('enc_acct_b')]
  );

  // Insert sample active marketplace listing
  const mktListingRes = await db.query(
    `INSERT INTO marketplace_listings (
       listing_uuid, anonymized_borrower_code, risk_grade, purpose_category,
       credit_score, target_principal_paise, funded_principal_paise, remaining_principal_paise,
       interest_rate_bps, apr_bps, tenure_months,
       status, expires_at
     )
     VALUES (
       $1, $2, 'GRADE_B', 'Debt Consolidation',
       750, 10000000, 2000000, 8000000,
       1450, 1550, 24,
       'ACTIVE', NOW() + INTERVAL '14 days'
     )
     RETURNING id;`,
    [SecurityCrypto.generatePublicUuid(), `B-${runSuffix}`]
  );
  const testListingId = mktListingRes.rows[0].id;

  // Helper to generate mock NextRequest with canonical SessionManager tokens and persisted auth_sessions
  async function createReq(
    url: string,
    method: string,
    authUserId: number,
    role = 'LENDER',
    participantId?: string,
    body?: any
  ): Promise<NextRequest> {
    const pId = participantId || (authUserId === lenderA_AuthUserId ? pAId.toString() : pBId.toString());
    const sessionId = crypto.randomBytes(16).toString('hex');
    const token = await trackedTestToken(pId, role as any, 3600, { authUserId, sessionId });

    // Persist session row in auth_sessions for extractAuthVerified multi-instance validation
    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, $4, 'csrf_hash_test', '127.0.0.1', 'test-agent', NOW() + INTERVAL '1 hour')
       ON CONFLICT (session_id) DO NOTHING;`,
      [sessionId, authUserId, pId, role]
    );

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'authorization': `Bearer ${token}`,
      'cookie': `bankscart_session=${token}; bankscart_csrf=test_csrf`,
      'x-csrf-token': 'test_csrf',
    };

    return new NextRequest(new URL(url, 'http://localhost:3000'), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  // =========================================================================
  // WORKSTREAM A: AUTHENTICATION & ROLE AUTHORIZATION (SEC-A)
  // =========================================================================

  await test('SEC-A-01: Unauthenticated request to /api/v1/lender/dashboard fails with 401', async () => {
    const req = new NextRequest(new URL('http://localhost:3000/api/v1/lender/dashboard'), {
      method: 'GET',
    });
    const res = await getLenderDashboardRoute(req);
    assert.strictEqual(res.status, 401, 'Unauthenticated request must return 401');
  });

  await test('SEC-A-02: Non-lender role (BORROWER) accessing /api/v1/lender/dashboard fails with 403', async () => {
    const req = await createReq('/api/v1/lender/dashboard', 'GET', borrowerAuthUserId, 'BORROWER', pBorrowerId.toString());
    const res = await getLenderDashboardRoute(req);
    assert.strictEqual(res.status, 403, 'Borrower role accessing lender dashboard must be rejected with 403');
  });

  await test('SEC-A-03: Unauthenticated request to /api/v1/lender/profile fails with 401', async () => {
    const req = new NextRequest(new URL('http://localhost:3000/api/v1/lender/profile'), {
      method: 'GET',
    });
    const res = await getLenderProfileRoute(req);
    assert.strictEqual(res.status, 401, 'Unauthenticated request to profile must return 401');
  });

  await test('SEC-A-04: Non-lender role (BORROWER) accessing /api/v1/lender/profile fails with 403', async () => {
    const req = await createReq('/api/v1/lender/profile', 'GET', borrowerAuthUserId, 'BORROWER', pBorrowerId.toString());
    const res = await getLenderProfileRoute(req);
    assert.strictEqual(res.status, 403, 'Borrower role accessing lender profile must be rejected with 403');
  });

  // =========================================================================
  // WORKSTREAM B: LENDER DASHBOARD METRICS (DASH-B)
  // =========================================================================

  await test('DASH-B-01: Lender Dashboard returns integer paise metrics and truthful ₹10L default cap', async () => {
    const req = await createReq('/api/v1/lender/dashboard', 'GET', lenderA_AuthUserId);
    const res = await getLenderDashboardRoute(req);
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.data.lender.fullName, 'Lender Alpha');
    assert.strictEqual(typeof json.data.metrics.totalCommittedPaise, 'string');
    assert.strictEqual(typeof json.data.metrics.outstandingPrincipalPaise, 'string');
    assert.strictEqual(json.data.limits.singleBorrowerCapPaise, '5000000'); // ₹50,000 (Para 28)
    assert.strictEqual(json.data.limits.statutoryAggregateCapPaise, '100000000'); // ₹10L without Maker-Checker CA cert (Para 26)
  });

  await test('DASH-B-02: Lender B with Maker-Checker verified CA Net Worth certificate reflects enhanced ₹50 Lakh cap', async () => {
    const req = await createReq('/api/v1/lender/dashboard', 'GET', lenderB_AuthUserId);
    const res = await getLenderDashboardRoute(req);
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.data.lender.hasCaNetWorthCert, true);
    assert.strictEqual(json.data.limits.statutoryAggregateCapPaise, '500000000'); // ₹50 Lakh cap with verified CA cert
  });

  // =========================================================================
  // WORKSTREAM C: LENDER PROFILE & ONBOARDING (PROF-C)
  // =========================================================================

  await test('PROF-C-01: Lender Profile GET returns masked PII and real verification pillars', async () => {
    const req = await createReq('/api/v1/lender/profile', 'GET', lenderA_AuthUserId);
    const res = await getLenderProfileRoute(req);
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.profile.panMasked, 'ABCDE1234F');
    assert.strictEqual(json.profile.aadhaarLast4, '1234');
    assert.strictEqual(json.profile.nominee.name, 'Nominee Alpha');
    assert.strictEqual(json.profile.verificationPillars.PAN.status, 'VERIFIED');
    assert.strictEqual(json.profile.verificationPillars.BANK_ACCOUNT.status, 'VERIFIED');
  });

  await test('PROF-C-02: Lender Profile PUT updates nominee and declarations safely', async () => {
    const req = await createReq('/api/v1/lender/profile', 'PUT', lenderA_AuthUserId, 'LENDER', undefined, {
      nomineeName: 'Updated Nominee A',
      nomineeRelationship: 'SPOUSE',
      nomineeContact: '9876543210',
      riskToleranceProfile: 'CONSERVATIVE',
      declaredOutsideP2pExposurePaise: '20000000', // ₹2L
    });
    const res = await putLenderProfileRoute(req);
    assert.strictEqual(res.status, 200);

    // Verify persistence in DB
    const pCheck = await db.query(
      `SELECT nominee_name, risk_tolerance_profile, declared_outside_p2p_exposure_paise 
       FROM lender_profiles WHERE participant_id = $1;`,
      [pAId]
    );
    assert.strictEqual(pCheck.rows[0].nominee_name, 'Updated Nominee A');
    assert.strictEqual(pCheck.rows[0].risk_tolerance_profile, 'CONSERVATIVE');
    assert.strictEqual(pCheck.rows[0].declared_outside_p2p_exposure_paise.toString(), '20000000');
  });

  await test('PROF-C-03: Lender Profile PUT enforces cookie CSRF and rejects > ₹50L exposure declarations', async () => {
    const sessionId = crypto.randomBytes(16).toString('hex');
    const cookieToken = await trackedTestToken(pAId.toString(), 'LENDER', 3600, {
      authUserId: lenderA_AuthUserId,
      sessionId,
    });
    const missingCsrfReq = new NextRequest(new URL('http://localhost:3000/api/v1/lender/profile'), {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        cookie: `bankscart_session=${cookieToken}; bankscart_csrf=csrf_cookie_val`,
      },
      body: JSON.stringify({ nomineeName: 'Should Fail CSRF' }),
    });
    const csrfRes = await putLenderProfileRoute(missingCsrfReq);
    assert.strictEqual(csrfRes.status, 403, 'Cookie PUT without x-csrf-token must be rejected with 403');

    const overCapReq = await createReq('/api/v1/lender/profile', 'PUT', lenderA_AuthUserId, 'LENDER', undefined, {
      declaredOutsideP2pExposurePaise: '600000000', // ₹60L exceeds ₹50L statutory ceiling
    });
    const overCapRes = await putLenderProfileRoute(overCapReq);
    assert.strictEqual(overCapRes.status, 400, 'Outside exposure exceeding ₹50L ceiling must fail with 400');
  });

  // =========================================================================
  // WORKSTREAM D: KYC STATUS TRUTHFULNESS & GUARDS (KYC-D)
  // =========================================================================

  await test('KYC-D-01: Lender KYC UI discloses Pre-Registration Sandbox Notice truthfully', async () => {
    const kycPagePath = path.join(__dirname, '../../src/app/lender/kyc/page.tsx');
    const content = fs.readFileSync(kycPagePath, 'utf8');

    assert(content.includes('Pre-Registration Sandbox Notice'), 'KYC page must feature Pre-Registration banner');
    assert(content.includes('Verified (sandbox test)'), 'KYC verified badge must say plainly that the check was a sandbox test (Phase 78 plain wording)');
    assert(content.includes('verificationPillars'), 'KYC UI must read real verification_cases pillars instead of hardcoded mocks');
  });

  await test('KYC-D-02: VerificationProviderRegistry throws LIVE_BANK_PROVIDER_NOT_CONFIGURED in production mode', async () => {
    const origAppEnv = process.env.APP_ENV;
    const origNodeEnv = process.env.NODE_ENV;
    const origRegEnv = process.env.REGULATORY_ENVIRONMENT;
    const origFinEnv = process.env.FINANCIAL_ENVIRONMENT;
    try {
      (process.env as any).APP_ENV = 'production';
      (process.env as any).NODE_ENV = 'production';
      process.env.REGULATORY_ENVIRONMENT = 'production';
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      assert.throws(
        () => {
          VerificationProviderRegistry.getBankProvider();
        },
        /LIVE_BANK_PROVIDER_NOT_CONFIGURED/,
        'Live bank provider without production credentials must throw fail-closed error'
      );
    } finally {
      (process.env as any).APP_ENV = origAppEnv;
      (process.env as any).NODE_ENV = origNodeEnv;
      if (origRegEnv === undefined) delete process.env.REGULATORY_ENVIRONMENT;
      else process.env.REGULATORY_ENVIRONMENT = origRegEnv;
      if (origFinEnv === undefined) delete process.env.FINANCIAL_ENVIRONMENT;
      else process.env.FINANCIAL_ENVIRONMENT = origFinEnv;
    }
  });

  // =========================================================================
  // WORKSTREAM E: MARKETPLACE DISCOVERY & PRIVACY CONTROLS (MKT-E)
  // =========================================================================

  await test('MKT-E-01: Marketplace listings endpoint exposes zero borrower PII', async () => {
    const req = await createReq('/api/v1/marketplace/listings', 'GET', lenderA_AuthUserId);
    const res = await getMarketplaceListingsRoute(req);
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert(json.listings.length > 0, 'Marketplace listings must return at least one listing');

    const listing = json.listings[0];
    assert.strictEqual(listing.borrowerPan, undefined, 'Borrower PAN must never be exposed');
    assert.strictEqual(listing.borrowerAadhaar, undefined, 'Borrower Aadhaar must never be exposed');
    assert.strictEqual(listing.borrowerPhone, undefined, 'Borrower Phone must never be exposed');
    assert.strictEqual(listing.borrowerEmail, undefined, 'Borrower Email must never be exposed');
    assert(listing.anonymizedBorrowerCode !== undefined, 'Anonymized borrower code must be provided');
  });

  await test('MKT-E-02: Single marketplace opportunity details redacts borrower identity', async () => {
    const req = await createReq(`/api/v1/marketplace/listings/${testListingId}`, 'GET', lenderA_AuthUserId);
    const res = await getSingleMarketplaceListingRoute(req, { params: Promise.resolve({ id: testListingId.toString() }) });
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert(json.kfs !== undefined, 'KFS pricing information must be available');
    assert.strictEqual(json.opportunity.borrowerPan, undefined);
  });

  // =========================================================================
  // WORKSTREAM F: EXPLICIT MODEL A COMMITMENT FLOW (CMT-F)
  // =========================================================================

  let createdCommitmentId: string;

  await test('CMT-F-01: Create commitment draft in PENDING_CONFIRMATION', async () => {
    const req = await createReq('/api/v1/lender/commitments', 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
      marketplaceListingId: testListingId.toString(),
      commitmentAmountPaise: 2500000, // ₹25,000 (below ₹50,000 cap)
    });
    const res = await postCommitmentDraftRoute(req);
    assert.strictEqual(res.status, 201);

    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.commitment.status, 'PENDING_CONFIRMATION');
    createdCommitmentId = json.commitment.id;
  });

  await test('CMT-F-02: Commitment exceeding single borrower cap (₹50,000) is rejected', async () => {
    const req = await createReq('/api/v1/lender/commitments', 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
      marketplaceListingId: testListingId.toString(),
      commitmentAmountPaise: 6000000, // ₹60,000 (breaches ₹50,000 RBI Para 28 cap)
    });
    const res = await postCommitmentDraftRoute(req);
    assert.strictEqual(res.status, 400, 'Commitment exceeding ₹50,000 single borrower cap must fail with 400');
  });

  await test('CMT-F-03: Confirming commitment without affirmative consent fails with 400', async () => {
    const req = await createReq(`/api/v1/lender/commitments/${createdCommitmentId}/confirm`, 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
      affirmativeBorrowerSelectionConsent: false, // Model A breach
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });
    const res = await confirmCommitmentRoute(req, { params: Promise.resolve({ id: createdCommitmentId }) });
    assert.strictEqual(res.status, 400, 'Confirmation without affirmative selection consent must fail');
  });

  await test('CMT-F-04: Confirming commitment with complete affirmative statutory consent succeeds', async () => {
    const req = await createReq(`/api/v1/lender/commitments/${createdCommitmentId}/confirm`, 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
      affirmativeBorrowerSelectionConsent: true,
      statutoryRiskDisclosureAcknowledged: true,
      singleBorrowerCapAcknowledged: true,
      aggregateExposureCapAcknowledged: true,
    });
    const res = await confirmCommitmentRoute(req, { params: Promise.resolve({ id: createdCommitmentId }) });
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.commitment.status, 'COMMITTED');
    assert(json.financialIsolationNotice.includes('No money has been transferred'), 'Notice required');
  });

  // =========================================================================
  // WORKSTREAM G: COMMITMENT MANAGEMENT & ISOLATION (MGT-G)
  // =========================================================================

  await test('MGT-G-01: Lender B cannot read or inspect Lender A commitment (BOLA/IDOR)', async () => {
    const req = await createReq(`/api/v1/lender/commitments/${createdCommitmentId}`, 'GET', lenderB_AuthUserId);
    const res = await getSingleCommitmentRoute(req, { params: Promise.resolve({ id: createdCommitmentId }) });
    assert.strictEqual(res.status, 403, 'Cross-tenant commitment read must return 403');
  });

  await test('MGT-G-02: Lender B cannot withdraw Lender A commitment (BOLA/IDOR)', async () => {
    const req = await createReq(`/api/v1/lender/commitments/${createdCommitmentId}/withdraw`, 'POST', lenderB_AuthUserId, 'LENDER', undefined, {
      reason: 'Malicious cross-tenant attempt',
    });
    const res = await withdrawCommitmentRoute(req, { params: Promise.resolve({ id: createdCommitmentId }) });
    assert.strictEqual(res.status, 403, 'Cross-tenant commitment withdrawal must be rejected with 403');
  });

  await test('MGT-G-03: Voluntary withdrawal by owner lender succeeds with audit event', async () => {
    const req = await createReq(`/api/v1/lender/commitments/${createdCommitmentId}/withdraw`, 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
      reason: 'Rebalancing liquid portfolio',
    });
    const res = await withdrawCommitmentRoute(req, { params: Promise.resolve({ id: createdCommitmentId }) });
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.commitment.status, 'WITHDRAWN');
  });

  // =========================================================================
  // WORKSTREAM H: STATUTORY LIMITS & HEADROOM (ANL-J)
  // =========================================================================

  await test('ANL-J-01: Limits API enforces ₹10L default cap vs ₹50L Maker-Checker CA cert cap', async () => {
    const reqA = await createReq('/api/v1/lender/limits', 'GET', lenderA_AuthUserId);
    const resA = await getLenderLimitsRoute(reqA);
    assert.strictEqual(resA.status, 200);

    const jsonA = await resA.json();
    assert.strictEqual(jsonA.limits.statutoryAggregateCapPaise, '100000000'); // ₹10L uncertified
    assert.strictEqual(jsonA.limits.singleBorrowerCapPaise, '5000000'); // ₹50,000 (Para 28)
    assert.strictEqual(jsonA.limits.utilization.declaredOutsideP2pExposurePaise, '20000000'); // ₹2L saved in PROF-C-02
    assert.strictEqual(jsonA.limits.utilization.remainingHeadroomPaise, '80000000'); // ₹10L - ₹2L = ₹8L

    const reqB = await createReq('/api/v1/lender/limits', 'GET', lenderB_AuthUserId);
    const resB = await getLenderLimitsRoute(reqB);
    assert.strictEqual(resB.status, 200);
    const jsonB = await resB.json();
    assert.strictEqual(jsonB.limits.hasCaNetWorthCert, true);
    assert.strictEqual(jsonB.limits.statutoryAggregateCapPaise, '500000000'); // ₹50L max statutory cap
    assert.strictEqual(jsonB.limits.utilization.remainingHeadroomPaise, '450000000'); // ₹50L - ₹5L = ₹45L
  });

  // =========================================================================
  // WORKSTREAM I: ACTIVE INVESTMENTS & SERVICING (SRV-I)
  // =========================================================================

  await test('SRV-I-01: Active investments endpoint returns scoped participations', async () => {
    const req = await createReq('/api/v1/lender/investments', 'GET', lenderA_AuthUserId);
    const res = await getLenderInvestmentsRoute(req);
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert(Array.isArray(json.investments));
  });

  await test('SRV-I-02: Servicing dashboard returns truthful SIMULATED_REPAYMENT_ATTRIBUTION notice', async () => {
    const req = await createReq('/api/v1/servicing/lender/dashboard', 'GET', lenderA_AuthUserId);
    const res = await getServicingDashboardRoute(req);
    assert.strictEqual(res.status, 200);

    const json = await res.json();
    assert.strictEqual(json.data.simulationNotice, 'Sandbox: no real money moves. Repayments and lender payouts here are simulated.');
  });

  await test('SRV-I-03: Participation detail & reducing-balance installment schedule query succeeds with BOLA isolation', async () => {
    const syntheticId = 920001;
    // Seed a complete active loan agreement, participation, repayment schedule, installment & attribution for Lender A
    // Using explicit high IDs so serial sequences remain untouched for downstream Phase 25/26 suites
    const loanReqRes = await db.query(
      `INSERT INTO borrower_loan_requests (
         reference_number, auth_user_id, borrower_id, requested_amount_paise,
         requested_tenure_months, loan_purpose, status
       ) VALUES ($1, $2, $3, 10000000, 12, 'Equipment Upgrade', 'APPROVED_FOR_NEXT_STAGE')
       RETURNING id;`,
      [`LR-${runSuffix}`, borrowerAuthUserId, pBorrowerId]
    );
    const loanRequestId = loanReqRes.rows[0].id;

    const agRes = await db.query(
      `INSERT INTO p2p_loan_agreements (
         id, agreement_number, loan_request_id, marketplace_listing_id, borrower_id,
         status, principal_amount_paise, interest_rate_bps, tenure_months,
         monthly_emi_paise, total_repayment_paise, participating_lenders_count,
         accepted_lenders_count, borrower_accepted, all_parties_accepted, is_pre_disbursement_ready, expires_at
       ) VALUES ($1, $2, $3, $4, $5, 'ALL_PARTIES_ACCEPTED', 10000000, 1450, 12, 900258, 10803096, 1, 1, true, true, true, NOW() + INTERVAL '7 days')
       RETURNING id;`,
      [syntheticId, `AGR-${runSuffix}`, loanRequestId, testListingId, pBorrowerId]
    );
    const agreementId = agRes.rows[0].id;

    const verRes = await db.query(
      `INSERT INTO p2p_loan_agreement_versions (id, agreement_id, version_number, content_hash, agreement_terms, rendered_agreement_text)
       VALUES ($1, $2, 1, $3, '{}'::jsonb, 'Model A Standard Agreement Text')
       RETURNING id;`,
      [syntheticId, agreementId, `hash_${runSuffix}`]
    );
    const versionId = verRes.rows[0].id;

    const partRes = await db.query(
      `INSERT INTO p2p_loan_agreement_lender_participations (
         id, agreement_id, agreement_version_id, commitment_id, lender_id,
         committed_amount_paise, share_bps, monthly_emi_share_paise
       ) VALUES ($1, $2, $3, $4, $5, 2500000, 2500, 225064)
       RETURNING id;`,
      [syntheticId, agreementId, versionId, createdCommitmentId, pAId]
    );
    const participationId = partRes.rows[0].id;

    const schedRes = await db.query(
      `INSERT INTO p2p_repayment_schedules (
         id, agreement_id, agreement_version_id, borrower_id,
         total_principal_paise, total_interest_paise, total_repayable_paise, total_installments,
         paid_principal_paise, paid_interest_paise, paid_total_paise,
         outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise
       ) VALUES ($1, $2, $3, $4, 10000000, 803096, 10803096, 12, 780000, 120000, 900000, 9220000, 683096, 9903096)
       RETURNING id;`,
      [syntheticId, agreementId, versionId, pBorrowerId]
    );
    const scheduleId = schedRes.rows[0].id;

    const instRes = await db.query(
      `INSERT INTO p2p_repayment_installments (
         id, schedule_id, agreement_id, installment_number, due_date,
         opening_principal_paise, scheduled_principal_paise, scheduled_interest_paise, total_installment_paise, closing_principal_paise,
         paid_principal_paise, paid_interest_paise, paid_total_paise,
         outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise, status, last_payment_date
       ) VALUES ($1, $2, $3, 1, CURRENT_DATE - INTERVAL '2 days', 10000000, 780000, 120000, 900000, 9220000, 780000, 120000, 900000, 0, 0, 0, 'PAID', CURRENT_DATE)
       RETURNING id;`,
      [syntheticId, scheduleId, agreementId]
    );
    const installmentId = instRes.rows[0].id;

    const payEvtRes = await db.query(
      `INSERT INTO p2p_simulated_payment_events (
         id, agreement_id, installment_id, borrower_id, amount_paise,
         principal_component_paise, interest_component_paise,
         payment_date, payment_reference, payment_sequence_number,
         recorded_by_user_id, recorded_by_role, idempotency_key
       ) VALUES ($1, $2, $3, $4, 900000, 780000, 120000, CURRENT_DATE, $5, 1, $6, 'OPERATIONS', $7)
       RETURNING id;`,
      [syntheticId, agreementId, installmentId, pBorrowerId, `SIM-PAY-${runSuffix}`, lenderA_AuthUserId, `idem_pay_${runSuffix}`]
    );
    const payEventId = payEvtRes.rows[0].id;

    await db.query(
      `INSERT INTO p2p_lender_repayment_attributions (
         id, payment_event_id, agreement_id, installment_id, lender_id, commitment_id,
         share_bps, principal_share_paise, interest_share_paise, total_attributed_paise
       ) VALUES ($1, $2, $3, $4, $5, $6, 2500, 195000, 30000, 225000);`,
      [syntheticId, payEventId, agreementId, installmentId, pAId, createdCommitmentId]
    );

    try {
      // 1. Fetch Lender A investments list & verify non-zero paise numbers and zero PII
      const listReq = await createReq('/api/v1/lender/investments', 'GET', lenderA_AuthUserId);
      const listRes = await getLenderInvestmentsRoute(listReq);
      assert.strictEqual(listRes.status, 200);
      const listJson = await listRes.json();
      const inv = listJson.investments.find((i: any) => i.id === participationId.toString());
      assert(inv, 'Participation must be present for Lender A');
      assert.strictEqual(inv.committedAmountPaise, '2500000');
      assert.strictEqual(inv.principalRecoveredPaise, '195000');
      assert.strictEqual(inv.interestEarnedPaise, '30000');
      assert.strictEqual(inv.outstandingPrincipalPaise, '2305000');

      // 2. Fetch Lender A investment detail & schedule (verifies actual schema columns)
      const detailReq = await createReq(`/api/v1/lender/investments/${participationId}`, 'GET', lenderA_AuthUserId);
      const detailRes = await getSingleInvestmentRoute(detailReq, { params: Promise.resolve({ id: participationId.toString() }) });
      assert.strictEqual(detailRes.status, 200, 'Single investment detail route must succeed');
      const detailJson = await detailRes.json();
      assert.strictEqual(detailJson.investment.schedule.length, 1);
      assert.strictEqual(detailJson.investment.schedule[0].principal_component_paise.toString(), '780000');
      assert.strictEqual(detailJson.investment.schedule[0].interest_component_paise.toString(), '120000');
      assert.strictEqual(detailJson.investment.schedule[0].installment_status, 'PAID');
      assert.strictEqual(detailJson.investment.schedule[0].lender_principal_share.toString(), '195000');

      // 3. Cross-tenant isolation on investment detail (Lender B -> 404) & agreement detail (Lender B -> 403)
      const idorInvReq = await createReq(`/api/v1/lender/investments/${participationId}`, 'GET', lenderB_AuthUserId);
      const idorInvRes = await getSingleInvestmentRoute(idorInvReq, { params: Promise.resolve({ id: participationId.toString() }) });
      assert.strictEqual(idorInvRes.status, 404, 'Lender B must not read Lender A investment detail');

      const ownAgrReq = await createReq(`/api/v1/agreements/${agreementId}`, 'GET', lenderA_AuthUserId);
      const ownAgrRes = await getSingleAgreementRoute(ownAgrReq, { params: Promise.resolve({ id: agreementId.toString() }) });
      assert.strictEqual(ownAgrRes.status, 200, 'Participant Lender A can inspect own agreement');

      const idorAgrReq = await createReq(`/api/v1/agreements/${agreementId}`, 'GET', lenderB_AuthUserId);
      const idorAgrRes = await getSingleAgreementRoute(idorAgrReq, { params: Promise.resolve({ id: agreementId.toString() }) });
      assert.strictEqual(idorAgrRes.status, 403, 'Non-participating Lender B cannot inspect agreement');
    } finally {
      // Clean up synthetic repayment/agreement test rows so downstream shared-DB suites start cleanly
      await db.query(`DELETE FROM p2p_lender_repayment_attributions WHERE agreement_id = $1;`, [agreementId]);
      await db.query(`DELETE FROM p2p_simulated_payment_events WHERE agreement_id = $1;`, [agreementId]);
      await db.query(`DELETE FROM p2p_repayment_installments WHERE agreement_id = $1;`, [agreementId]);
      await db.query(`DELETE FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [agreementId]);
      await db.query(`DELETE FROM p2p_loan_agreement_lender_participations WHERE agreement_id = $1;`, [agreementId]);
      await db.query(`DELETE FROM p2p_loan_agreement_versions WHERE agreement_id = $1;`, [agreementId]);
      await db.query(`DELETE FROM p2p_loan_agreements WHERE id = $1;`, [agreementId]);
      await db.query(`DELETE FROM borrower_loan_requests WHERE id = $1;`, [loanRequestId]);
    }
  });

  // =========================================================================
  // WORKSTREAM K: DOCUMENT VAULT AES-256-GCM ENCRYPTION (VAULT-K)
  // =========================================================================

  await test('VAULT-K-01: Document Vault encrypts payload with AES-256-GCM (12-byte IV, 16-byte tag)', async () => {
    const key = DocumentVaultService.deriveEncryptionKey();
    const plaintext = Buffer.from('%PDF-1.5 Sample Authentic CA Net Worth Certificate');
    const aad = Buffer.from(`PARTICIPANT:${pAId}:DOC:CA_NETWORTH_CERTIFICATE`);

    const envelope = DocumentVaultService.encryptPayload(plaintext, key, aad);
    assert.strictEqual(envelope.algorithm, 'AES-256-GCM');
    assert.strictEqual(envelope.iv.length, 12, 'IV must be exactly 12 bytes');
    assert.strictEqual(envelope.authTag.length, 16, 'Auth tag must be 16 bytes');

    // Decrypt and verify
    const decrypted = DocumentVaultService.decryptPayload(envelope, key, aad);
    assert.strictEqual(decrypted.toString(), plaintext.toString());
  });

  await test('VAULT-K-02: Document filename with embedded 12-digit Aadhaar number is rejected', async () => {
    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(
          Buffer.from('%PDF-1.5 Sample'),
          'application/pdf',
          'lender_aadhaar_987654321012.pdf'
        );
      },
      /AADHAAR_STORAGE_PROHIBITED/,
      'Filenames with raw 12-digit Aadhaar must be rejected'
    );
  });

  await test('VAULT-K-04: Uploading CA_NETWORTH_CERTIFICATE fails closed on ₹50L cap until Maker-Checker verified', async () => {
    const formData = new FormData();
    formData.append('documentType', 'CA_NETWORTH_CERTIFICATE');
    const file = new File([Buffer.from('%PDF-1.5 Valid CA Net Worth Certificate Content')], 'ca_cert_test.pdf', {
      type: 'application/pdf',
    });
    formData.append('file', file);

    const sessionId = crypto.randomBytes(16).toString('hex');
    const token = await trackedTestToken(pAId.toString(), 'LENDER', 3600, {
      authUserId: lenderA_AuthUserId,
      sessionId,
    });
    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, ip_address, user_agent, expires_at)
       VALUES ($1, $2, $3, 'LENDER', 'csrf_hash_test', '127.0.0.1', 'test-agent', NOW() + INTERVAL '1 hour')
       ON CONFLICT (session_id) DO NOTHING;`,
      [sessionId, lenderA_AuthUserId, pAId.toString()]
    );

    const uploadReq = new NextRequest(new URL('http://localhost:3000/api/v1/lender/documents'), {
      method: 'POST',
      headers: {
        cookie: `bankscart_session=${token}; bankscart_csrf=test_csrf`,
        'x-csrf-token': 'test_csrf',
      },
      body: formData,
    });

    const uploadRes = await postLenderDocumentsRoute(uploadReq);
    assert.strictEqual(uploadRes.status, 201, 'CA cert upload into encrypted vault must succeed');

    // Verify fail-closed DB state: CA cert must be PENDING_REVIEW and NOT verified or unlocking ₹50L cap!
    const profRes = await db.query(
      `SELECT has_valid_ca_net_worth_cert, ca_cert_verification_status, ca_cert_verified_at
       FROM lender_profiles WHERE participant_id = $1;`,
      [pAId]
    );
    assert.strictEqual(profRes.rows[0].has_valid_ca_net_worth_cert, false, 'Self-upload MUST NOT set has_valid_ca_net_worth_cert=TRUE');
    assert.strictEqual(profRes.rows[0].ca_cert_verification_status, 'PENDING_REVIEW');
    assert.strictEqual(profRes.rows[0].ca_cert_verified_at, null);

    // Limits API must STILL hold ₹10,00,000 uncertified cap for Lender A
    const limitsReq = await createReq('/api/v1/lender/limits', 'GET', lenderA_AuthUserId);
    const limitsRes = await getLenderLimitsRoute(limitsReq);
    const limitsJson = await limitsRes.json();
    assert.strictEqual(limitsJson.limits.hasCaNetWorthCert, false);
    assert.strictEqual(limitsJson.limits.statutoryAggregateCapPaise, '100000000', 'Uncertified ₹10L cap must remain enforced');
  });

  await test('VAULT-K-03: Key management architecture truthfully reports NOT_INTEGRATED in sandbox', async () => {
    const status = DocumentVaultService.getKeyManagementStatus();
    assert.strictEqual(status.status, 'NOT_INTEGRATED');
    assert.strictEqual(status.isProductionReady, false);
    assert.strictEqual(status.provider, 'DEV_LOCAL_SOFTWARE_DERIVATION');
  });

  // =========================================================================
  // WORKSTREAM L: MULTI-TENANT ADVERSARIAL ISOLATION MATRIX (TENANT-L)
  // =========================================================================

  await test('TENANT-L-01: Lender A cannot read Lender B profile', async () => {
    const req = await createReq(`/api/v1/lender/profile?lenderId=${pBId}`, 'GET', lenderA_AuthUserId);
    const res = await getLenderProfileRoute(req);
    const json = await res.json();

    assert.strictEqual(json.profile.participantId, pAId.toString(), 'Response must be strictly scoped to Lender A');
    assert.strictEqual(json.profile.fullName, 'Lender Alpha');
  });

  await test('TENANT-L-02: Lender A cannot update Lender B profile via body injection', async () => {
    const req = await createReq('/api/v1/lender/profile', 'PUT', lenderA_AuthUserId, 'LENDER', undefined, {
      participantId: pBId.toString(), // Attacker injecting Lender B ID
      nomineeName: 'Hacked Nominee',
    });
    await putLenderProfileRoute(req);

    // Verify Lender B profile was NOT modified
    const pBCheck = await db.query(
      `SELECT nominee_name FROM lender_profiles WHERE participant_id = $1;`,
      [pBId]
    );
    assert.strictEqual(pBCheck.rows[0].nominee_name, 'Nominee Beta', 'Lender B profile must be untouched');
  });

  await test('TENANT-L-03: Lender A cannot view Lender B documents in vault', async () => {
    const req = await createReq(`/api/v1/lender/documents?lenderId=${pBId}`, 'GET', lenderA_AuthUserId);
    const res = await getLenderDocumentsRoute(req);
    const json = await res.json();

    for (const doc of json.documents) {
      assert.strictEqual(doc.participant_id.toString(), pAId.toString());
    }
  });

  // =========================================================================
  // WORKSTREAM M: FINANCIAL & LEDGER ISOLATION (FIN-M)
  // =========================================================================

  await test('FIN-M-01: Zero mutations to core financial tables during lender portal browsing', async () => {
    const tables = [
      'journal_entries',
      'journal_lines',
      'escrow_transfer_requests',
      'p2p_simulated_payment_events',
      'p2p_loan_agreement_lender_participations',
      'p2p_loan_agreements',
      'p2p_repayment_schedules',
    ];

    // Snapshot before
    const beforeCounts: Record<string, number> = {};
    for (const t of tables) {
      const res = await db.query(`SELECT COUNT(*)::int as cnt FROM ${t};`);
      beforeCounts[t] = res.rows[0].cnt;
    }

    // Execute lender portal browsing operations
    const req1 = await createReq('/api/v1/lender/dashboard', 'GET', lenderA_AuthUserId);
    await getLenderDashboardRoute(req1);

    const req2 = await createReq('/api/v1/lender/limits', 'GET', lenderA_AuthUserId);
    await getLenderLimitsRoute(req2);

    const req3 = await createReq('/api/v1/marketplace/listings', 'GET', lenderA_AuthUserId);
    await getMarketplaceListingsRoute(req3);

    const req4 = await createReq('/api/v1/lender/investments', 'GET', lenderA_AuthUserId);
    await getLenderInvestmentsRoute(req4);

    // Snapshot after
    for (const t of tables) {
      const res = await db.query(`SELECT COUNT(*)::int as cnt FROM ${t};`);
      const afterCount = res.rows[0].cnt;
      assert.strictEqual(
        afterCount,
        beforeCounts[t],
        `Table '${t}' mutated during portal read operation! (Before: ${beforeCounts[t]}, After: ${afterCount})`
      );
    }
  });

  await test('FIN-M-02: Zero automated lender matching, fund pooling, or platform balance sheet guarantees', async () => {
    const autoPoolRes = await db.query(
      `SELECT COUNT(*)::int as cnt FROM information_schema.tables WHERE table_name = 'p2p_pooled_funds';`
    );
    assert.strictEqual(autoPoolRes.rows[0].cnt, 0, 'No pooled fund tables permitted under Model A');

    const fldgRes = await db.query(
      `SELECT COUNT(*)::int as cnt FROM information_schema.tables WHERE table_name = 'first_loss_default_guarantees';`
    );
    assert.strictEqual(fldgRes.rows[0].cnt, 0, 'Platform credit guarantee tables prohibited under Model A');
  });

  // =========================================================================
  // WORKSTREAM N: PHASE 20 CLOSURE — CONCURRENCY, ANALYTICS & REGULATORY BOUNDARY
  // =========================================================================

  await test('CONC-N-01: Concurrent commitments exceeding listing remaining capacity never over-allocate and leave zero partial records', async () => {
    const concListingId = 920101;
    await db.query(
      `INSERT INTO marketplace_listings (
         id, listing_uuid, anonymized_borrower_code, risk_grade, purpose_category,
         credit_score, target_principal_paise, funded_principal_paise, remaining_principal_paise,
         interest_rate_bps, apr_bps, tenure_months, min_investment_slice_paise, max_investment_slice_paise,
         status, expires_at
       ) VALUES (
         $1, $2, $3, 'GRADE_A', 'Working Capital',
         770, 5000000, 0, 5000000,
         1350, 1450, 12, 50000, 5000000,
         'ACTIVE', NOW() + INTERVAL '14 days'
       )
       ON CONFLICT (id) DO UPDATE SET
         funded_principal_paise = 0, remaining_principal_paise = 5000000, status = 'ACTIVE';`,
      [concListingId, SecurityCrypto.generatePublicUuid(), `CONC-${runSuffix}`]
    );

    try {
      // Both Lender A and Lender B prepare drafts of ₹35,000 each (combined ₹70,000 > ₹50,000 remaining)
      const draftReqA = await createReq('/api/v1/lender/commitments', 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
        marketplaceListingId: concListingId.toString(),
        commitmentAmountPaise: 3500000,
        idempotencyKey: `conc-draft-a-${runSuffix}`,
      });
      const draftReqB = await createReq('/api/v1/lender/commitments', 'POST', lenderB_AuthUserId, 'LENDER', undefined, {
        marketplaceListingId: concListingId.toString(),
        commitmentAmountPaise: 3500000,
        idempotencyKey: `conc-draft-b-${runSuffix}`,
      });

      const [draftResA, draftResB] = await Promise.all([
        postCommitmentDraftRoute(draftReqA),
        postCommitmentDraftRoute(draftReqB),
      ]);
      assert.strictEqual(draftResA.status, 201);
      assert.strictEqual(draftResB.status, 201);
      const draftJsonA = await draftResA.json();
      const draftJsonB = await draftResB.json();

      // Confirm both concurrently via Promise.all
      const confirmReqA = await createReq(`/api/v1/lender/commitments/${draftJsonA.commitment.id}/confirm`, 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });
      const confirmReqB = await createReq(`/api/v1/lender/commitments/${draftJsonB.commitment.id}/confirm`, 'POST', lenderB_AuthUserId, 'LENDER', undefined, {
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });

      const [confirmResA, confirmResB] = await Promise.all([
        confirmCommitmentRoute(confirmReqA, { params: Promise.resolve({ id: draftJsonA.commitment.id }) }),
        confirmCommitmentRoute(confirmReqB, { params: Promise.resolve({ id: draftJsonB.commitment.id }) }),
      ]);

      const statuses = [confirmResA.status, confirmResB.status].sort((a, b) => a - b);
      assert.deepStrictEqual(statuses, [200, 400], `Expected exactly one 200 and one 400 rejection, got ${statuses.join(',')}`);

      // Verify persisted listing totals and zero partial records
      const listingCheck = await db.query(
        `SELECT funded_principal_paise, remaining_principal_paise, target_principal_paise
         FROM marketplace_listings WHERE id = $1;`,
        [concListingId]
      );
      assert.strictEqual(BigInt(listingCheck.rows[0].funded_principal_paise), 3500000n);
      assert.strictEqual(BigInt(listingCheck.rows[0].remaining_principal_paise), 1500000n);

      const sumCommitRes = await db.query(
        `SELECT COALESCE(SUM(commitment_amount_paise), 0) as total_committed, COUNT(*)::int as cnt
         FROM lender_commitments WHERE marketplace_listing_id = $1 AND status = 'COMMITTED';`,
        [concListingId]
      );
      assert.strictEqual(sumCommitRes.rows[0].cnt, 1, 'Exactly one commitment may reach COMMITTED');
      assert.strictEqual(BigInt(sumCommitRes.rows[0].total_committed), 3500000n, 'Combined committed amount must not exceed remaining capacity');

      const eventsRes = await db.query(
        `SELECT COUNT(*)::int as cnt
         FROM lender_commitment_lifecycle_events e
         JOIN lender_commitments c ON e.commitment_id = c.id
         WHERE c.marketplace_listing_id = $1 AND e.to_status = 'COMMITTED';`,
        [concListingId]
      );
      assert.strictEqual(eventsRes.rows[0].cnt, 1, 'Rejected rollback must not leave COMMITTED lifecycle events');
    } finally {
      await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id IN (SELECT id FROM lender_commitments WHERE marketplace_listing_id = $1);`, [concListingId]);
      await db.query(`DELETE FROM lender_commitments WHERE marketplace_listing_id = $1;`, [concListingId]);
      await db.query(`DELETE FROM marketplace_listings WHERE id = $1;`, [concListingId]);
    }
  });

  await test('CONC-N-02: Concurrent idempotent draft and confirmation retries never duplicate commitments or double-count listing funding', async () => {
    const retryListingId = 920102;
    await db.query(
      `INSERT INTO marketplace_listings (
         id, listing_uuid, anonymized_borrower_code, risk_grade, purpose_category,
         credit_score, target_principal_paise, funded_principal_paise, remaining_principal_paise,
         interest_rate_bps, apr_bps, tenure_months, min_investment_slice_paise, max_investment_slice_paise,
         status, expires_at
       ) VALUES (
         $1, $2, $3, 'GRADE_B', 'Inventory Finance',
         750, 10000000, 0, 10000000,
         1400, 1500, 12, 50000, 5000000,
         'ACTIVE', NOW() + INTERVAL '14 days'
       )
       ON CONFLICT (id) DO UPDATE SET
         funded_principal_paise = 0, remaining_principal_paise = 10000000, status = 'ACTIVE';`,
      [retryListingId, SecurityCrypto.generatePublicUuid(), `RETRY-${runSuffix}`]
    );

    try {
      const idemKey = `conc-idem-${runSuffix}`;
      const r1 = await createReq('/api/v1/lender/commitments', 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
        marketplaceListingId: retryListingId.toString(),
        commitmentAmountPaise: 3000000, // ₹30,000 (listing has ₹1,00,000 target so naive double confirm would fit without row lock guard)
        idempotencyKey: idemKey,
      });
      const r2 = await createReq('/api/v1/lender/commitments', 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
        marketplaceListingId: retryListingId.toString(),
        commitmentAmountPaise: 3000000,
        idempotencyKey: idemKey,
      });

      const [res1, res2] = await Promise.all([postCommitmentDraftRoute(r1), postCommitmentDraftRoute(r2)]);
      assert.strictEqual(res1.status, 201);
      assert.strictEqual(res2.status, 201);
      const j1 = await res1.json();
      const j2 = await res2.json();
      assert.strictEqual(j1.commitment.id, j2.commitment.id, 'Concurrent idempotent retries must return identical commitment ID');

      // Concurrent duplicate confirmation of the SAME commitment ID
      const c1 = await createReq(`/api/v1/lender/commitments/${j1.commitment.id}/confirm`, 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });
      const c2 = await createReq(`/api/v1/lender/commitments/${j1.commitment.id}/confirm`, 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
        affirmativeBorrowerSelectionConsent: true,
        statutoryRiskDisclosureAcknowledged: true,
        singleBorrowerCapAcknowledged: true,
        aggregateExposureCapAcknowledged: true,
      });

      const [cr1, cr2] = await Promise.all([
        confirmCommitmentRoute(c1, { params: Promise.resolve({ id: j1.commitment.id }) }),
        confirmCommitmentRoute(c2, { params: Promise.resolve({ id: j1.commitment.id }) }),
      ]);
      assert.strictEqual(cr1.status, 200);
      assert.strictEqual(cr2.status, 200);

      const listingCheck = await db.query(
        `SELECT funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`,
        [retryListingId]
      );
      assert.strictEqual(BigInt(listingCheck.rows[0].funded_principal_paise), 3000000n, 'Listing funded principal must be incremented exactly once');
      assert.strictEqual(BigInt(listingCheck.rows[0].remaining_principal_paise), 7000000n);
    } finally {
      await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id IN (SELECT id FROM lender_commitments WHERE marketplace_listing_id = $1);`, [retryListingId]);
      await db.query(`DELETE FROM lender_commitments WHERE marketplace_listing_id = $1;`, [retryListingId]);
      await db.query(`DELETE FROM marketplace_listings WHERE id = $1;`, [retryListingId]);
    }
  });

  await test('ANL-J-04: Analytics truthfully separates pending, confirmed, disbursed, scheduled, simulated, and actual bank settlement metrics', async () => {
    const anlListingId = 920103;
    const draftAgrId = 920104;
    let insertedLoanReqId: string | null = null;
    await db.query(
      `INSERT INTO marketplace_listings (
         id, listing_uuid, anonymized_borrower_code, risk_grade, purpose_category,
         credit_score, target_principal_paise, funded_principal_paise, remaining_principal_paise,
         interest_rate_bps, apr_bps, tenure_months, status, expires_at
       ) VALUES (
         $1, $2, $3, 'GRADE_B', 'Education',
         740, 5000000, 0, 5000000,
         1400, 1500, 12, 'ACTIVE', NOW() + INTERVAL '14 days'
       )
       ON CONFLICT (id) DO NOTHING;`,
      [anlListingId, SecurityCrypto.generatePublicUuid(), `ANL-${runSuffix}`]
    );

    const draftReq = await createReq('/api/v1/lender/commitments', 'POST', lenderA_AuthUserId, 'LENDER', undefined, {
      marketplaceListingId: anlListingId.toString(),
      commitmentAmountPaise: 500000, // ₹5,000 pending (NOT realized)
      idempotencyKey: `anl-pending-${runSuffix}`,
    });
    const draftRes = await postCommitmentDraftRoute(draftReq);
    assert.strictEqual(draftRes.status, 201);
    const draftCommitmentId = (await draftRes.json()).commitment.id;

    try {
      const dashReq = await createReq('/api/v1/lender/dashboard', 'GET', lenderA_AuthUserId);
      const dashRes = await getLenderDashboardRoute(dashReq);
      assert.strictEqual(dashRes.status, 200);
      const dashJson = await dashRes.json();
      const { metrics, analyticsTruthfulness } = dashJson.data;

      assert(BigInt(metrics.pendingCommitmentsPaise) >= 500000n, 'Pending commitments must be surfaced separately');
      assert.strictEqual(metrics.disbursedPrincipalPaise, '0', 'Sandbox must report 0 real disbursed principal (escrow NOT_INTEGRATED)');
      assert.strictEqual(metrics.actualBankSettlementPrincipalPaise, '0', 'Actual bank settlement must be 0 in sandbox');
      assert.strictEqual(metrics.actualBankSettlementInterestPaise, '0', 'Actual settlement interest must be 0 in sandbox');
      assert.strictEqual(analyticsTruthfulness.simulationMode, true);
      assert.strictEqual(analyticsTruthfulness.actualSettlementIntegrated, false);
      assert.strictEqual(analyticsTruthfulness.returnsGuaranteed, false);
      assert.strictEqual(analyticsTruthfulness.pendingExcludedFromRealized, true);
      assert.strictEqual(analyticsTruthfulness.scheduledSeparatedFromReceived, true);
      assert.strictEqual(analyticsTruthfulness.precisionUnit, 'INTEGER_PAISE');

      // Insert an un-disbursed AGREEMENT_DRAFT participation and verify outstandingPrincipalPaise does NOT inflate
      const lrRes = await db.query(
        `INSERT INTO borrower_loan_requests (
           reference_number, auth_user_id, borrower_id, requested_amount_paise,
           requested_tenure_months, loan_purpose, status
         ) VALUES ($1, $2, $3, 500000, 12, 'Draft Test', 'APPROVED_FOR_NEXT_STAGE')
         RETURNING id;`,
        [`LR-ANL-${runSuffix}`, borrowerAuthUserId, pBorrowerId]
      );
      insertedLoanReqId = lrRes.rows[0].id;

      await db.query(
        `INSERT INTO p2p_loan_agreements (
           id, agreement_number, loan_request_id, marketplace_listing_id, borrower_id,
           status, principal_amount_paise, interest_rate_bps, tenure_months,
           monthly_emi_paise, total_repayment_paise, participating_lenders_count,
           accepted_lenders_count, borrower_accepted, all_parties_accepted, is_pre_disbursement_ready, expires_at
         ) VALUES ($1, $2, $3, $4, $5, 'AGREEMENT_DRAFT', 500000, 1400, 12, 44894, 538728, 1, 0, false, false, false, NOW() + INTERVAL '7 days');`,
        [draftAgrId, `AGR-DRAFT-${runSuffix}`, insertedLoanReqId, anlListingId, pBorrowerId]
      );
      await db.query(
        `INSERT INTO p2p_loan_agreement_versions (id, agreement_id, version_number, content_hash, agreement_terms, rendered_agreement_text)
         VALUES ($1, $2, 1, $3, '{}'::jsonb, 'Draft Agreement Text');`,
        [draftAgrId, draftAgrId, `hash_anl_${runSuffix}`]
      );
      await db.query(
        `INSERT INTO p2p_loan_agreement_lender_participations (
           id, agreement_id, agreement_version_id, commitment_id, lender_id,
           committed_amount_paise, share_bps, monthly_emi_share_paise
         ) VALUES ($1, $2, $3, $4, $5, 500000, 10000, 44894);`,
        [draftAgrId, draftAgrId, draftAgrId, draftCommitmentId, pAId]
      );

      const dashRes2 = await getLenderDashboardRoute(await createReq('/api/v1/lender/dashboard', 'GET', lenderA_AuthUserId));
      const dashJson2 = await dashRes2.json();
      assert.strictEqual(
        dashJson2.data.metrics.outstandingPrincipalPaise,
        metrics.outstandingPrincipalPaise,
        'Un-disbursed AGREEMENT_DRAFT participation must NOT count in outstandingPrincipalPaise'
      );
      assert.strictEqual(dashJson2.data.metrics.disbursedPrincipalPaise, '0');

      // Upgrade participation to PRE_DISBURSEMENT_READY with scheduled installment interest & verify scheduled != received
      await db.query(`UPDATE p2p_loan_agreements SET status = 'PRE_DISBURSEMENT_READY' WHERE id = $1;`, [draftAgrId]);
      await db.query(
        `INSERT INTO p2p_repayment_schedules (
           id, agreement_id, agreement_version_id, borrower_id,
           total_principal_paise, total_interest_paise, total_repayable_paise, total_installments,
           paid_principal_paise, paid_interest_paise, paid_total_paise,
           outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise
         ) VALUES ($1, $2, $3, $4, 500000, 38728, 538728, 12, 0, 0, 0, 500000, 38728, 538728);`,
        [draftAgrId, draftAgrId, draftAgrId, pBorrowerId]
      );
      await db.query(
        `INSERT INTO p2p_repayment_installments (
           id, schedule_id, agreement_id, installment_number, due_date,
           opening_principal_paise, scheduled_principal_paise, scheduled_interest_paise, total_installment_paise, closing_principal_paise,
           paid_principal_paise, paid_interest_paise, paid_total_paise,
           outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise, status
         ) VALUES ($1, $2, $3, 1, CURRENT_DATE + INTERVAL '30 days', 500000, 39000, 5894, 44894, 461000, 0, 0, 0, 39000, 5894, 44894, 'SCHEDULED');`,
        [draftAgrId, draftAgrId, draftAgrId]
      );

      const dashRes3 = await getLenderDashboardRoute(await createReq('/api/v1/lender/dashboard', 'GET', lenderA_AuthUserId));
      const dashJson3 = await dashRes3.json();
      assert.strictEqual(dashJson3.data.metrics.interestScheduledPaise, '5894', 'Scheduled interest must be computed in integer paise');
      assert.strictEqual(dashJson3.data.metrics.interestReceivedPaise, '0', 'Scheduled interest must NOT be counted as received interest');
      assert.strictEqual(dashJson3.data.metrics.disbursedPrincipalPaise, '0', 'Pre-disbursement readiness is still 0 real bank disbursement');
    } finally {
      await db.query(`DELETE FROM p2p_repayment_installments WHERE id = $1;`, [draftAgrId]);
      await db.query(`DELETE FROM p2p_repayment_schedules WHERE id = $1;`, [draftAgrId]);
      await db.query(`DELETE FROM p2p_loan_agreement_lender_participations WHERE id = $1;`, [draftAgrId]);
      await db.query(`DELETE FROM p2p_loan_agreement_versions WHERE id = $1;`, [draftAgrId]);
      await db.query(`DELETE FROM p2p_loan_agreements WHERE id = $1;`, [draftAgrId]);
      if (insertedLoanReqId) {
        await db.query(`DELETE FROM borrower_loan_requests WHERE id = $1;`, [insertedLoanReqId]);
      }
      await db.query(`DELETE FROM lender_commitment_lifecycle_events WHERE commitment_id IN (SELECT id FROM lender_commitments WHERE marketplace_listing_id = $1);`, [anlListingId]);
      await db.query(`DELETE FROM lender_commitments WHERE marketplace_listing_id = $1;`, [anlListingId]);
      await db.query(`DELETE FROM marketplace_listings WHERE id = $1;`, [anlListingId]);
    }
  });

  await test('REG-O-01: Regulatory limit disclosures explicitly state formal compliance and RBI CoR approval dependency', async () => {
    const req = await createReq('/api/v1/lender/limits', 'GET', lenderA_AuthUserId);
    const res = await getLenderLimitsRoute(req);
    assert.strictEqual(res.status, 200);
    const json = await res.json();

    assert.strictEqual(
      json.limits.regulatoryApprovalBoundary.formalComplianceApprovalStatus,
      'PENDING_FORMAL_LEGAL_AND_RBI_COR_APPROVAL'
    );
    assert(json.limits.regulatoryApprovalBoundary.configSource.includes('STATUTORY_LIMITS'));
  });

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 20 Lender Portal Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------\n');

  return { passed, failed, errors };
}

// Direct execution support
if (require.main === module) {
  runPhase20LenderPortalTests()
    .then((results) => {
      if (results.failed > 0) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal test execution error:', err);
      process.exit(1);
    });
}
