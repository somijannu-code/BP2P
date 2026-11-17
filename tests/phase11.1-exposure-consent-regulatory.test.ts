// =============================================================================
// PHASE 11.1: FINANCIAL EXPOSURE, CONSENT & REGULATORY ACCURACY TEST SUITE
// Validates:
// 1. Cross-loan cumulative ₹50,000 lender-to-borrower cap (RBI Paragraph 28)
// 2. Aggregate exposure caps: ₹10L CA trigger vs ₹50L hard ceiling (RBI Paragraph 26)
// 3. Server-side identity derivation and BOLA/IDOR protection (RBACGuard)
// 4. Statutory separation of Paragraph 34 approval & Paragraph 46 risk declaration
// 5. Tamper-evident KFS hash & preview token binding
// 6. Paragraph 40(1)(i) borrower identity disclosure gating & audit logging
// =============================================================================

import assert from 'assert';
import { PostgresConnectionManager } from '../src/db/client';
import { P2PSubledgerService } from '../src/lib/financial/subledger';
import { MarketplaceService } from '../src/lib/marketplace/service';
import { RBACGuard, AuthContext } from '../src/lib/auth/rbac';

export async function runPhase11_1Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 11.1 Financial Exposure, Consent & Regulatory Tests ---');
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
  const b1 = 9301n; // Borrower 1
  const l1 = 9401n; // Lender 1
  const l2 = 9402n; // Lender 2
  const loanA = 9501n; // Loan A for b1
  const loanB = 9502n; // Loan B for b1 (cross-loan cumulative test)

  // 1. Setup Test Participants
  await client.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (9301, 'BORROWER', '9822009301', 'sharma9301@example.in', 'ACTIVE'),
    (9302, 'BORROWER', '9822009302', 'sharma9302@example.in', 'ACTIVE'),
    (9401, 'INDIVIDUAL_LENDER', '9822009401', 'mehta9401@example.in', 'ACTIVE'),
    (9402, 'INDIVIDUAL_LENDER', '9822009402', 'rao9402@example.in', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO customer_profiles (
      participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds
    ) VALUES (
      9301, 'Anand', 'Sharma', '1988-04-12', 'SALARIED', 'SALARY'
    ) ON CONFLICT (participant_id) DO UPDATE SET first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name;
  `);

  await client.query(`
    INSERT INTO borrower_profiles (
      participant_id, employment_type, verified_monthly_income_paise,
      residential_status, bureau_score, calculated_foir_bps
    ) VALUES
    (9301, 'SALARIED', 9500000, 'OWNED', 790, 2200),
    (9302, 'SALARIED', 9500000, 'OWNED', 790, 2200)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO lender_profiles (
      participant_id, active_platform_investments_paise, unallocated_escrow_float_paise,
      has_valid_ca_net_worth_cert, outside_exposure_verification_status
    ) VALUES
    (9401, 0, 10000000, false, 'UNVERIFIED_SELF_DECLARATION'),
    (9402, 0, 10000000, false, 'UNVERIFIED_SELF_DECLARATION')
    ON CONFLICT (participant_id) DO UPDATE SET
      unallocated_escrow_float_paise = 10000000,
      active_platform_investments_paise = 0,
      has_valid_ca_net_worth_cert = false;
  `);

  // Setup Loan A (₹30,000), Loan B (₹30,000) and Loan C (₹50,000)
  await client.query(`
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
    VALUES
    (9501, 9301, 'PERSONAL_P2P', 3000000, 12, 'Home Solar Panel', 'LISTED'),
    (9502, 9301, 'PERSONAL_P2P', 3000000, 12, 'Electric Two-Wheeler', 'LISTED'),
    (9503, 9302, 'PERSONAL_P2P', 5000000, 12, 'Educational Degree', 'LISTED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status)
    VALUES
    (9501, 9501, 9301, 3000000, 0, 12, 1350, 1540, 268688, 'LISTED'),
    (9502, 9502, 9301, 3000000, 0, 12, 1400, 1590, 269382, 'LISTED'),
    (9503, 9503, 9302, 5000000, 0, 12, 1350, 1540, 447814, 'LISTED')
    ON CONFLICT (id) DO UPDATE SET funded_amount_paise = 0, status = 'LISTED';
  `);

  // Clean allocations, consents and listings for clean test run
  await client.query(`DELETE FROM listing_state_history WHERE listing_id IN (9501, 9502, 9503);`);
  await client.query(`DELETE FROM loan_allocations WHERE loan_id IN (9501, 9502, 9503);`);
  await client.query(`DELETE FROM lender_approvals WHERE loan_id IN (9501, 9502, 9503);`);
  await client.query(`DELETE FROM lender_consent_records WHERE listing_id IN (9501, 9502, 9503);`);
  await client.query(`DELETE FROM lender_investment_previews WHERE listing_id IN (9501, 9502, 9503);`);
  await client.query(`DELETE FROM borrower_identity_access_logs WHERE loan_id IN (9501, 9502, 9503);`);
  await client.query(`DELETE FROM marketplace_listings WHERE id IN (9501, 9502, 9503);`);

  await client.query(`
    INSERT INTO marketplace_listings (
      id, listing_uuid, loan_id, application_id, anonymized_borrower_code, risk_grade, credit_score,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      borrower_city_tier, borrower_industry, borrower_income_bracket, status, published_at
    ) VALUES
    (9501, 'mkt_9501', 9501, 9501, 'BL-9301-A', 'GRADE_A', 790, 3000000, 0, 3000000, 12, 1350, 1540, 50000, 3000000, 'Tier 1 Metro', 'IT', '₹95,000', 'ACTIVE', CURRENT_TIMESTAMP),
    (9502, 'mkt_9502', 9502, 9502, 'BL-9301-B', 'GRADE_A', 790, 3000000, 0, 3000000, 12, 1400, 1590, 50000, 3000000, 'Tier 1 Metro', 'IT', '₹95,000', 'ACTIVE', CURRENT_TIMESTAMP),
    (9503, 'mkt_9503', 9503, 9503, 'BL-9302', 'GRADE_A', 790, 5000000, 0, 5000000, 12, 1350, 1540, 50000, 5000000, 'Tier 1 Metro', 'IT', '₹95,000', 'ACTIVE', CURRENT_TIMESTAMP);
  `);

  // Grant DPDP Consent for borrower identity disclosure
  await client.query(`
    INSERT INTO customer_consent_records (
      participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
    ) VALUES (
      9301, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'mock_sha256_hash_consent_disclosure_text', 'GRANTED',
      CURRENT_TIMESTAMP
    );
  `);

  // =========================================================================
  // TEST 1: Cross-Loan Cumulative ₹50,000 Cap (RBI Paragraph 28)
  // =========================================================================
  await test('Cross-loan cumulative exposure: ₹30k slice to Loan A succeeds, ₹30k slice to Loan B rejected (>₹50k)', async () => {
    // 1. Preview & Commit ₹30,000 (3,000,000 paise) to Loan A
    const prevA = await MarketplaceService.previewInvestment(9501n, l1, 3000000n, client);
    assert.strictEqual(prevA.proposedAmountPaise, 3000000n);

    const commitA = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevA.previewUuid,
      lenderId: l1,
      listingId: 9501n,
      amountPaise: 3000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      kfsHash: prevA.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    }, client);
    assert.strictEqual(commitA.success, true);
    assert.strictEqual(commitA.committedAmountPaise, 3000000n);

    // 2. Attempt to commit ₹30,000 to Loan B (same borrower b1).
    // Cumulative would be ₹60,000 > ₹50,000 cap!
    const prevB = await MarketplaceService.previewInvestment(9502n, l1, 3000000n, client);

    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prevB.previewUuid,
          lenderId: l1,
          listingId: 9502n,
          amountPaise: 3000000n,
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: true,
          kfsHash: prevB.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /RBI Paragraph 28/
    );

    // 3. Commit exactly ₹20,000 (2,000,000 paise) to Loan B (bringing total to exactly ₹50,000)
    const prevB2 = await MarketplaceService.previewInvestment(9502n, l1, 2000000n, client);
    const commitB2 = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevB2.previewUuid,
      lenderId: l1,
      listingId: 9502n,
      amountPaise: 2000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      kfsHash: prevB2.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'TestRunner',
    }, client);
    assert.strictEqual(commitB2.success, true);

    // 4. Any further commitment to Loan A or Loan B for this borrower must fail
    const prevB3 = await MarketplaceService.previewInvestment(9502n, l1, 50000n, client);
    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prevB3.previewUuid,
          lenderId: l1,
          listingId: 9502n,
          amountPaise: 50000n,
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: true,
          kfsHash: prevB3.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /RBI Paragraph 28/
    );
  });

  // =========================================================================
  // TEST 2: Paragraph 26 Aggregate Exposure: ₹10L CA Cert Trigger vs ₹50L Hard Ceiling
  // =========================================================================
  await test('Paragraph 26 aggregate exposure: ₹10L CA cert requirement vs ₹50L platform ceiling', async () => {
    // Set Lender 2 active platform investments to ₹9,80,000 (98,000,000 paise)
    await client.query(`
      UPDATE lender_profiles
      SET active_platform_investments_paise = 98000000,
          has_valid_ca_net_worth_cert = false
      WHERE participant_id = 9402;
    `);

    // Proposing ₹30,000 would push exposure to ₹10,10,000 (> ₹10L CA trigger)
    await assert.rejects(
      async () => {
        await MarketplaceService.previewInvestment(9503n, l2, 3000000n, client);
      },
      /CA Certificate Required \(RBI Paragraph 26\)/
    );

    // Grant CA Net Worth Certificate
    await client.query(`
      UPDATE lender_profiles
      SET has_valid_ca_net_worth_cert = true
      WHERE participant_id = 9402;
    `);

    // Now previewing ₹30,000 succeeds
    const prevOk = await MarketplaceService.previewInvestment(9503n, l2, 3000000n, client);
    assert.ok(prevOk.previewUuid);

    // Attempting to exceed ₹50,00,000 hard ceiling across all platforms
    // Lender has declared outside exposure of ₹49,80,000 + ₹50,000 float
    // DB check constraint: 0 + 1000000 + 498000000 = 499,000,000 <= 500,000,000 (valid!)
    await client.query(`
      UPDATE lender_profiles
      SET active_platform_investments_paise = 0,
          declared_outside_p2p_exposure_paise = 498000000,
          unallocated_escrow_float_paise = 5000000
      WHERE participant_id = 9402;
    `);

    await assert.rejects(
      async () => {
        await MarketplaceService.previewInvestment(9503n, l2, 3000000n, client);
      },
      /Statutory Cap Breach \(RBI Paragraph 26\)/
    );
  });

  // =========================================================================
  // TEST 3: Server-Side Identity Derivation & BOLA / IDOR Protection
  // =========================================================================
  await test('RBACGuard BOLA/IDOR protection: Rejects client-supplied mismatched lenderId', async () => {
    const authLender: AuthContext = {
      role: 'LENDER',
      userId: '9401',
      isAuthenticated: true,
      isBorrower: false,
      isLender: true,
      isOperations: false,
      isCollections: false,
      isCompliance: false,
    };

    // 1. Matches authenticated lender
    const derivedId = RBACGuard.assertLenderInvestmentAuthority(authLender, '9401');
    assert.strictEqual(derivedId, 9401n);

    // 2. Mismatched client lenderId triggers BOLA_IDOR_VIOLATION
    assert.throws(
      () => {
        RBACGuard.assertLenderInvestmentAuthority(authLender, '9402');
      },
      /BOLA_IDOR_VIOLATION/
    );

    // 3. Non-lender role (BORROWER) rejected
    const authBorrower: AuthContext = {
      ...authLender,
      role: 'BORROWER',
      isLender: false,
      isBorrower: true,
      userId: '9301',
    };

    assert.throws(
      () => {
        RBACGuard.assertLenderInvestmentAuthority(authBorrower, '9301');
      },
      /Unauthorized: Role 'BORROWER' is not permitted/
    );
  });

  // =========================================================================
  // TEST 4: Statutory Separation of Paragraph 34 Approval & Paragraph 46 Risk Declaration
  // =========================================================================
  await test('Statutory separation: Paragraph 34 and Paragraph 46 must both be independently affirmative', async () => {
    const prev = await MarketplaceService.previewInvestment(9503n, l2, 100000n, client);

    // 1. Missing Paragraph 34 Borrower Approval
    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prev.previewUuid,
          lenderId: l2,
          listingId: 9503n,
          amountPaise: 100000n,
          para34BorrowerApproval: false,
          para46RiskDeclarationAcknowledged: true,
          kfsHash: prev.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /Statutory Breach \(RBI Paragraph 34\)/
    );

    // 2. Missing Paragraph 46 Risk Declaration
    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prev.previewUuid,
          lenderId: l2,
          listingId: 9503n,
          amountPaise: 100000n,
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: false,
          kfsHash: prev.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /Statutory Breach \(RBI Paragraph 46\)/
    );
  });

  // =========================================================================
  // TEST 5: Tamper-Evident KFS Hash & Preview Expiration Binding
  // =========================================================================
  await test('Tamper protection: Altered KFS hash and expired preview tokens fail closed', async () => {
    const prev = await MarketplaceService.previewInvestment(9503n, l2, 100000n, client);

    // 1. Altered KFS Hash
    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prev.previewUuid,
          lenderId: l2,
          listingId: 9503n,
          amountPaise: 100000n,
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: true,
          kfsHash: 'tampered_hash_00000000000000000000000000000000000000000000000000000',
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /KFS Hash Mismatch/
    );

    // 2. Expired Preview Token
    await client.query(`
      UPDATE lender_investment_previews
      SET expires_at = CURRENT_TIMESTAMP - INTERVAL '10 minutes'
      WHERE preview_uuid = $1;
    `, [prev.previewUuid]);

    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prev.previewUuid,
          lenderId: l2,
          listingId: 9503n,
          amountPaise: 100000n,
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: true,
          kfsHash: prev.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /Preview Expired or Invalid/
    );
  });

  // =========================================================================
  // TEST 6: Paragraph 40(1)(i) Borrower Identity Disclosure & Privacy Controls
  // =========================================================================
  await test('Paragraph 40(1)(i) privacy: Uncommitted lender rejected, committed lender audited on access', async () => {
    // 1. Uncommitted Lender 9402 attempts to view borrower identity for Listing 9501
    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9501n,
          l2,
          { ipAddress: '127.0.0.1', userAgent: 'TestRunner' },
          client
        );
      },
      /Access Denied \(RBI Paragraph 40\(1\)\(i\)\)/
    );

    // 2. Committed Lender 9401 (who holds allocation on 9501) requests borrower identity
    const identity = await MarketplaceService.getDisclosedBorrowerIdentity(
      9501n,
      l1,
      { ipAddress: '127.0.0.1', userAgent: 'TestRunner' },
      client
    );

    assert.strictEqual(identity.borrowerId, '9301');
    assert.strictEqual(identity.fullName, 'Anand Sharma');
    assert.strictEqual(identity.accessLogged, true);

    // 3. Verify audit log entry in borrower_identity_access_logs
    const logRes = await client.query(`
      SELECT * FROM borrower_identity_access_logs
      WHERE lender_id = 9401 AND borrower_id = 9301 AND loan_id = 9501;
    `);
    assert.strictEqual(logRes.rows.length >= 1, true);
    assert.strictEqual(logRes.rows[0].access_type, 'COMMITTED_LENDER_DISCLOSURE');

    // 4. If borrower revokes consent, access is blocked
    await client.query(`
      UPDATE customer_consent_records
      SET status = 'WITHDRAWN'
      WHERE participant_id = 9301 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';
    `);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9501n,
          l1,
          { ipAddress: '127.0.0.1', userAgent: 'TestRunner' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase11_1Tests().then((res) => {
    console.log(`\nPhase 11.1 Test Suite Finished: ${res.passed} passed, ${res.failed} failed.`);
    process.exit(res.failed > 0 ? 1 : 0);
  });
}
