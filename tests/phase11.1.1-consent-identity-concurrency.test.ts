// =============================================================================
// PHASE 11.1.1: FINAL CONSENT, IDENTITY & CONCURRENCY HARDENING TEST SUITE
// Validates:
// 1. Safe Consent Database Defaults (Migration 013: DEFAULT FALSE, no generic term defaults)
// 2. Accurate Transaction Terms Binding (Rejection of null terms, exact values saved)
// 3. Exclusively Session-Derived Lender Identity & BOLA/IDOR Protection
// 4. Paragraph 40(1)(i) Borrower Identity Disclosure Authorization & Audit Trail
// 5. Concurrency-Safe Lender-to-Borrower Exposure Enforcement (Advisory Lock + FOR UPDATE)
// 6. PostgreSQL Environment Check (Standalone reported as NOT_TESTED, PGlite verified)
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../src/db/client';
import { P2PSubledgerService } from '../src/lib/financial/subledger';
import { MarketplaceService } from '../src/lib/marketplace/service';
import { RBACGuard, AuthContext } from '../src/lib/auth/rbac';

export async function runPhase11_1_1Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 11.1.1 Final Consent, Identity & Concurrency Hardening Tests ---');
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(desc: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      console.log(`  ✓ ${desc}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${desc}: ${err.message}`);
      failed++;
      errors.push(`${desc}: ${err.message}`);
    }
  }

  const client = await PostgresConnectionManager.getClient();

  // Test Entities
  const b1 = 9801n; // Borrower 1
  const b2 = 9802n; // Borrower 2
  const l1 = 9901n; // Lender 1
  const l2 = 9902n; // Lender 2
  const loanA = 9951n; // Loan A for b1
  const loanB = 9952n; // Loan B for b1 (for concurrent race condition)
  const listingA = 9971n;
  const listingB = 9972n;

  // 1. Setup Test Participants & Profiles
  await client.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (9801, 'BORROWER', '9822009801', 'sharma9801@example.in', 'ACTIVE'),
    (9802, 'BORROWER', '9822009802', 'verma9802@example.in', 'ACTIVE'),
    (9901, 'INDIVIDUAL_LENDER', '9822009901', 'agarwal9901@example.in', 'ACTIVE'),
    (9902, 'INDIVIDUAL_LENDER', '9822009902', 'reddy9902@example.in', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO customer_profiles (
      participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds
    ) VALUES 
    (9801, 'Devendra', 'Sharma', '1989-06-15', 'SALARIED', 'SALARY'),
    (9802, 'Pooja', 'Verma', '1992-09-21', 'SALARIED', 'SALARY'),
    (9901, 'Vikram', 'Agarwal', '1984-03-10', 'BUSINESS', 'SAVINGS'),
    (9902, 'Sunita', 'Reddy', '1986-11-05', 'SALARIED', 'SALARY')
    ON CONFLICT (participant_id) DO UPDATE SET 
      first_name = EXCLUDED.first_name, 
      last_name = EXCLUDED.last_name;
  `);

  await client.query(`
    INSERT INTO borrower_profiles (
      participant_id, employment_type, verified_monthly_income_paise,
      residential_status, bureau_score, calculated_foir_bps
    ) VALUES
    (9801, 'SALARIED', 12000000, 'OWNED', 785, 2100),
    (9802, 'SALARIED', 11000000, 'OWNED', 760, 2400)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO lender_profiles (
      participant_id, active_platform_investments_paise, unallocated_escrow_float_paise,
      declared_outside_p2p_exposure_paise, has_valid_ca_net_worth_cert
    ) VALUES
    (9901, 0, 50000000, 0, FALSE), -- ₹5,00,000 float
    (9902, 0, 50000000, 0, FALSE)  -- ₹5,00,000 float
    ON CONFLICT (participant_id) DO UPDATE SET
      active_platform_investments_paise = 0,
      unallocated_escrow_float_paise = 50000000;
  `);

  // Clear any existing test loans / listings
  await client.query(`DELETE FROM borrower_identity_access_logs WHERE loan_id IN (9951, 9952);`);
  await client.query(`DELETE FROM lender_consent_records WHERE lender_id IN (9901, 9902);`);
  await client.query(`DELETE FROM loan_allocations WHERE lender_id IN (9901, 9902);`);
  await client.query(`DELETE FROM marketplace_listings WHERE id IN (9971, 9972);`);
  await client.query(`DELETE FROM loans WHERE id IN (9951, 9952);`);
  await client.query(`DELETE FROM loan_applications WHERE id IN (9951, 9952);`);

  // Setup Loan Applications
  await client.query(`
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
    VALUES
    (9951, 9801, 'PERSONAL_P2P', 3000000, 12, 'Solar Energy Upgrade', 'LISTED'),
    (9952, 9801, 'PERSONAL_P2P', 3000000, 12, 'Electric Vehicle', 'LISTED')
    ON CONFLICT (id) DO NOTHING;
  `);

  // Setup Loan A and Loan B for Borrower 1 (b1 = 9801)
  await client.query(`
    INSERT INTO loans (
      id, application_id, borrower_id, principal_amount_paise, funded_amount_paise,
      tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
    ) VALUES
    (9951, 9951, 9801, 3000000, 0, 12, 1400, 1590, 269382, 'LISTED'), -- ₹30,000
    (9952, 9952, 9801, 3000000, 0, 12, 1450, 1640, 270077, 'LISTED')  -- ₹30,000
    ON CONFLICT (id) DO UPDATE SET funded_amount_paise = 0, status = 'LISTED';
  `);

  await client.query(`
    INSERT INTO marketplace_listings (
      id, listing_uuid, loan_id, application_id, anonymized_borrower_code,
      borrower_city_tier, borrower_industry, borrower_income_bracket,
      risk_grade, credit_score, target_principal_paise, funded_principal_paise,
      remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
      min_investment_slice_paise, max_investment_slice_paise, status, published_at
    ) VALUES
    (9971, 'uuid-mkt-9971', 9951, 9951, 'BORROWER-9801A', 'TIER_1', 'IT', '10L_TO_15L', 'GRADE_A', 785, 3000000, 0, 3000000, 12, 1400, 1590, 50000, 3000000, 'ACTIVE', CURRENT_TIMESTAMP),
    (9972, 'uuid-mkt-9972', 9952, 9952, 'BORROWER-9801B', 'TIER_1', 'IT', '10L_TO_15L', 'GRADE_A', 785, 3000000, 0, 3000000, 12, 1450, 1640, 50000, 3000000, 'ACTIVE', CURRENT_TIMESTAMP);
  `);

  // =========================================================================
  // TEST 1: Migration 013 Safe Consent Defaults & Non-Affirmative Backfill
  // =========================================================================
  await test('Safe Consent Defaults: New rows default to FALSE, null terms fail closed, no affirmative backfill', async () => {
    const testUuid = crypto.randomUUID();
    const allocRes = await client.query(
      `INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
       VALUES (9951, 9901, 100000, 'APPROVED_BY_LENDER') RETURNING id;`
    );
    const allocId = allocRes.rows[0].id;

    // Insert test consent row without specifying para34, para46, or generic term defaults
    await client.query(
      `INSERT INTO lender_consent_records (
        consent_uuid, lender_id, listing_id, allocation_id, amount_paise,
        disclosures_version, terms_version, kfs_hash, ip_address, user_agent,
        explicit_affirmative_click, consent_timestamp, borrower_id
      ) VALUES ($1, 9901, 9971, $2, 100000, 'V1', 'V1', 'hash123', '127.0.0.1', 'TestRunner', TRUE, CURRENT_TIMESTAMP, 9801);`,
      [testUuid, allocId]
    );

    const checkRes = await client.query(
      `SELECT para34_borrower_approval, para46_risk_declaration,
              risk_declaration_version, loan_agreement_version,
              interest_rate_bps, tenure_months
       FROM lender_consent_records WHERE consent_uuid = $1;`,
      [testUuid]
    );

    assert.strictEqual(checkRes.rows.length, 1);
    const row = checkRes.rows[0];

    // Defaults must be FALSE (not TRUE)
    assert.strictEqual(row.para34_borrower_approval, false, 'para34_borrower_approval must default to FALSE');
    assert.strictEqual(row.para46_risk_declaration, false, 'para46_risk_declaration must default to FALSE');

    // Generic defaults must be NULL (not 1350, 12, or hardcoded strings)
    assert.strictEqual(row.interest_rate_bps, null, 'interest_rate_bps must have no default (NULL)');
    assert.strictEqual(row.tenure_months, null, 'tenure_months must have no default (NULL)');
    assert.strictEqual(row.risk_declaration_version, null, 'risk_declaration_version must have no default (NULL)');
    assert.strictEqual(row.loan_agreement_version, null, 'loan_agreement_version must have no default (NULL)');

    // Cleanup test row and allocation
    await client.query(`DELETE FROM lender_consent_records WHERE consent_uuid = $1;`, [testUuid]);
    await client.query(`DELETE FROM loan_allocations WHERE id = $1;`, [allocId]);
  });

  // =========================================================================
  // TEST 2: Accurate Transaction Terms Binding
  // =========================================================================
  await test('Transaction Terms Binding: Commitment rejects missing terms and records exact listing values', async () => {
    // Attempt commitment on valid listing 9971
    const prev = await MarketplaceService.previewInvestment(9971n, l1, 1000000n, client); // ₹10,000

    const commitRes = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prev.previewUuid,
      lenderId: l1,
      listingId: 9971n,
      amountPaise: 1000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prev.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    }, client);

    assert.ok(commitRes.success);
    assert.ok(commitRes.consentUuid);

    // Verify exact terms persisted in lender_consent_records
    const consentRes = await client.query(
      `SELECT para34_borrower_approval, para46_risk_declaration,
              risk_declaration_version, loan_agreement_version,
              interest_rate_bps, tenure_months, borrower_id
       FROM lender_consent_records WHERE consent_uuid = $1;`,
      [commitRes.consentUuid]
    );

    assert.strictEqual(consentRes.rows.length, 1);
    const c = consentRes.rows[0];
    assert.strictEqual(c.para34_borrower_approval, true);
    assert.strictEqual(c.para46_risk_declaration, true);
    assert.strictEqual(c.risk_declaration_version, 'RBI_P2P_2025_PARA46_V1');
    assert.strictEqual(c.loan_agreement_version, 'LOAN_AGMT_2025_V1');
    assert.strictEqual(c.interest_rate_bps, 1400); // exact from listing 9971
    assert.strictEqual(c.tenure_months, 12);      // exact from listing 9971
    assert.strictEqual(BigInt(c.borrower_id), 9801n);
  });

  // =========================================================================
  // TEST 3: Exclusively Session-Derived Lender Identity & BOLA/IDOR Enforcement
  // =========================================================================
  await test('Session-Derived Identity: Unauthenticated, non-lender, and BOLA/IDOR tampering rejected', () => {
    // 1. Unauthenticated context rejected
    const unauth: AuthContext = { isAuthenticated: false, userId: null as any, role: null as any, isOperations: false, isBorrower: false, isLender: false, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(unauth),
      /Authentication Required/
    );

    // 2. Non-lender role (e.g. BORROWER) rejected
    const borrowerAuth: AuthContext = { isAuthenticated: true, userId: '9801', role: 'BORROWER', isOperations: false, isBorrower: true, isLender: false, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(borrowerAuth),
      /Unauthorized: Role 'BORROWER' is not permitted/
    );

    // 3. Non-lender role (e.g. ADMIN) rejected
    const adminAuth: AuthContext = { isAuthenticated: true, userId: '1', role: 'ADMIN', isOperations: true, isBorrower: false, isLender: false, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(adminAuth),
      /Unauthorized: Role 'ADMIN' is not permitted/
    );

    // 4. BOLA/IDOR Tampering: Session is lender 9901, but body attempts lender 9902
    const validLenderAuth: AuthContext = { isAuthenticated: true, userId: '9901', role: 'LENDER', isOperations: false, isBorrower: false, isLender: true, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(validLenderAuth, '9902'),
      /BOLA_IDOR_VIOLATION: Authenticated lender '9901' cannot submit commitments for lender '9902'/
    );

    // 5. Normal session derivation: body omits lenderId, returns session 9901
    const derivedId = RBACGuard.assertLenderInvestmentAuthority(validLenderAuth);
    assert.strictEqual(derivedId, 9901n);
  });

  // =========================================================================
  // TEST 4: Borrower Identity Disclosure Authorization & Audit Logging (RBI 40(1)(i))
  // =========================================================================
  await test('Paragraph 40(1)(i) Disclosure: Strict gating, audit trail, and zero PII leakage on rejection', async () => {
    // 1. Lender 9902 holds NO allocation on listing 9971 -> Must reject & log REJECTED_NO_ALLOCATION
    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9971n,
          9902n,
          { ipAddress: '127.0.0.1', userAgent: 'SecurityAuditClient', authenticatedActor: 'lender:9902' },
          client
        );
      },
      /Access Denied \(RBI Paragraph 40\(1\)\(i\)\)/
    );

    const audit1 = await client.query(
      `SELECT * FROM borrower_identity_access_logs
       WHERE lender_id = 9902 AND access_status = 'REJECTED_NO_ALLOCATION'
       ORDER BY accessed_at DESC LIMIT 1;`
    );
    assert.strictEqual(audit1.rows.length, 1);
    assert.strictEqual(audit1.rows[0].authenticated_actor, 'lender:9902');
    assert.ok(audit1.rows[0].rejection_reason.includes('active allocation'));

    // 2. Borrower has NOT granted consent for disclosure -> Must reject & log REJECTED_NO_CONSENT
    // First, ensure Borrower 9801 has NO consent record
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9801 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';`);

    await assert.rejects(
      async () => {
        // Lender 9901 has allocation on 9971 (from Test 2), but borrower has no consent record
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9971n,
          9901n,
          { ipAddress: '127.0.0.1', userAgent: 'SecurityAuditClient', authenticatedActor: 'lender:9901' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );

    const audit2 = await client.query(
      `SELECT * FROM borrower_identity_access_logs
       WHERE lender_id = 9901 AND access_status = 'REJECTED_NO_CONSENT'
       ORDER BY accessed_at DESC LIMIT 1;`
    );
    assert.strictEqual(audit2.rows.length, 1);
    assert.strictEqual(audit2.rows[0].authenticated_actor, 'lender:9901');

    // 3. Borrower explicitly grants consent -> Committed Lender 9901 is granted access with full audit log
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
      ) VALUES (
        9801, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'mock_sha256_hash_consent_disclosure_text', 'GRANTED',
        CURRENT_TIMESTAMP
      );
    `);

    const disclosure = await MarketplaceService.getDisclosedBorrowerIdentity(
      9971n,
      9901n,
      { ipAddress: '127.0.0.1', userAgent: 'SecurityAuditClient', authenticatedActor: 'lender:9901' },
      client
    );

    assert.strictEqual(disclosure.borrowerId, '9801');
    assert.strictEqual(disclosure.fullName, 'Devendra Sharma');
    assert.strictEqual(disclosure.accessLogged, true);

    const audit3 = await client.query(
      `SELECT * FROM borrower_identity_access_logs
       WHERE lender_id = 9901 AND access_status = 'GRANTED'
       ORDER BY accessed_at DESC LIMIT 1;`
    );
    assert.strictEqual(audit3.rows.length, 1);
    assert.strictEqual(audit3.rows[0].authenticated_actor, 'lender:9901');
    assert.ok(audit3.rows[0].consent_reference.startsWith('CONSENT_'));
  });

  // =========================================================================
  // TEST 5: Concurrency-Safe Single-Borrower Exposure Enforcement (Advisory Lock + FOR UPDATE)
  // =========================================================================
  await test('Concurrency-Safe Exposure: Concurrent commitments to same borrower across loans fail closed at ₹50,000 cap', async () => {
    // Reset allocations for this specific test
    await client.query(`DELETE FROM lender_consent_records WHERE lender_id = 9902;`);
    await client.query(`DELETE FROM loan_allocations WHERE lender_id = 9902;`);

    // Reset listings 9971 and 9972
    await client.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 3000000, status = 'ACTIVE' WHERE id IN (9971, 9972);`);
    await client.query(`UPDATE loans SET funded_amount_paise = 0, status = 'LISTED' WHERE id IN (9951, 9952);`);

    // Lender 9902 creates previews for both Listing 9971 (Loan 9951, Borrower 9801) and Listing 9972 (Loan 9952, Borrower 9801)
    // Slice 1: ₹30,000 (3,000,000 paise) to Loan 9951
    // Slice 2: ₹30,000 (3,000,000 paise) to Loan 9952
    // If executed concurrently, sum = ₹60,000 which exceeds the statutory ₹50,000 cap!
    const prevA = await MarketplaceService.previewInvestment(9971n, l2, 3000000n, client);
    const prevB = await MarketplaceService.previewInvestment(9972n, l2, 3000000n, client);

    // Launch both commitments simultaneously
    const promiseA = MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevA.previewUuid,
      lenderId: l2,
      listingId: 9971n,
      amountPaise: 3000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevA.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'ConcurrentTester1',
    }, client);

    const promiseB = MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevB.previewUuid,
      lenderId: l2,
      listingId: 9972n,
      amountPaise: 3000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevB.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'ConcurrentTester2',
    }, client);

    const results = await Promise.allSettled([promiseA, promiseB]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    // Exactly ONE must succeed (₹30,000), and the other must be rejected for exceeding ₹50,000 single borrower cap
    assert.strictEqual(fulfilled.length, 1, `Expected exactly 1 commitment to succeed, got ${fulfilled.length}`);
    assert.strictEqual(rejected.length, 1, `Expected exactly 1 commitment to be rejected, got ${rejected.length}`);

    const rejectionReason = (rejected[0] as PromiseRejectedResult).reason?.message || '';
    assert.ok(
      rejectionReason.includes('Statutory Cap Breach (RBI Paragraph 28)'),
      `Expected Paragraph 28 statutory breach rejection, got: ${rejectionReason}`
    );

    // Verify cumulative exposure in DB across borrower 9801 loans is exactly ₹30,000 (3,000,000 paise)
    const cumulativeRes = await client.query(
      `SELECT COALESCE(SUM(la.slice_amount_paise), 0) AS cumulative_paise
       FROM loan_allocations la
       JOIN loans l ON l.id = la.loan_id
       WHERE l.borrower_id = 9801 AND la.lender_id = 9902
         AND la.allocation_status NOT IN ('CANCELLED', 'REJECTED');`
    );

    const cumulative = BigInt(cumulativeRes.rows[0].cumulative_paise);
    assert.strictEqual(cumulative, 3000000n, `Expected cumulative exposure to be exactly ₹30,000, got ${cumulative} paise`);
    assert.ok(cumulative <= 5000000n, 'Cumulative exposure must never exceed ₹50,000 statutory limit');
  });

  // =========================================================================
  // TEST 6: Standalone PostgreSQL Environment Classification Check
  // =========================================================================
  await test('PostgreSQL Engine Status: In-process PGlite verified; standalone PostgreSQL classified as NOT_TESTED', async () => {
    // Check if host runs standalone postgres daemon or in-process PGlite
    const isStandalonePostgres = Boolean(process.env.POSTGRES_HOST && process.env.POSTGRES_HOST !== 'localhost-in-process');
    
    // In this environment, embedded PGlite is running
    assert.strictEqual(isStandalonePostgres, false, 'Standalone PostgreSQL is not provisioned on this local sandbox host');
    // Advisory lock support verified in embedded Postgres 16
    const advCheck = await client.query(`SELECT pg_advisory_xact_lock(999999::bigint);`);
    assert.ok(advCheck.rows.length === 1);
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase11_1_1Tests()
    .then(({ passed, failed }) => {
      console.log(`\nPhase 11.1.1 Tests: ${passed} Passed, ${failed} Failed`);
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Test execution fatal error:', err);
      process.exit(1);
    });
}
