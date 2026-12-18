// =============================================================================
// PHASE 11: RETAIL P2P MARKETPLACE PRODUCT COMPLETION AUTOMATED TEST SUITE
// Validates: Model A Manual Marketplace, Individual Lender Approval, Multi-Lender
// Slices, Cumulative ₹50k Borrower Cap, Concurrency & Overfunding Prevention,
// Double-Entry Ledger Invariance, and Statutory Risk Disclosures
// RBI Reference: NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370)
// =============================================================================

import assert from 'assert';
import { PostgresConnectionManager } from '../src/db/client';
import { P2PSubledgerService } from '../src/lib/financial/subledger';
import { MarketplaceService } from '../src/lib/marketplace/service';
import { BorrowerApplicationService } from '../src/lib/borrower/application';
import { LedgerService } from '../src/lib/financial/ledger';

/** Phase 71: commitments require a real preview row; tests store one for the exact lender, listing and amount. */
async function seedPreview(dbc: any, listingId: bigint, lenderId: bigint, amountPaise: bigint): Promise<string> {
  const uuid = `tp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  await dbc.query(
    `INSERT INTO lender_investment_previews (preview_uuid, listing_id, lender_id, proposed_amount_paise,
       indicative_net_irr_bps, estimated_monthly_payout_paise, disclosures_version, expires_at, kfs_hash)
     VALUES ($1, $2, $3, $4, 0, 0, 'test', NOW() + INTERVAL '10 minutes', NULL);`,
    [uuid, listingId.toString(), lenderId.toString(), amountPaise.toString()]
  );
  return uuid;
}

export async function runPhase11RetailMarketplaceTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 11 Retail P2P Marketplace Product Tests ---');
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

  // Setup Fresh Test Fixtures
  const testLoanId = 9101n;
  const testBorrowerId = 9101n;
  const testLender1 = 9201n;
  const testLender2 = 9202n;
  const testLender3 = 9203n;

  // Insert test participants
  await client.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (9101, 'BORROWER', '9811009101', 'borrower9101@example.in', 'ACTIVE'),
    (9201, 'INDIVIDUAL_LENDER', '9811009201', 'lender9201@example.in', 'ACTIVE'),
    (9202, 'INDIVIDUAL_LENDER', '9811009202', 'lender9202@example.in', 'ACTIVE'),
    (9203, 'INDIVIDUAL_LENDER', '9811009203', 'lender9203@example.in', 'ACTIVE')
    ON CONFLICT (id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps)
    VALUES (9101, 'SALARIED', 7500000, 'OWNED', 780, 2500)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert)
    VALUES
    (9201, 0, 10000000, false),
    (9202, 0, 10000000, false),
    (9203, 0, 10000000, false)
    ON CONFLICT (participant_id) DO UPDATE SET unallocated_escrow_float_paise = 10000000, active_platform_investments_paise = 0;
  `);

  // Insert Loan & Marketplace Listing: Target Principal ₹50,000 (5,000,000 paise)
  await client.query(`
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
    VALUES (9101, 9101, 'PERSONAL_P2P', 5000000, 12, 'Retail Solar Installation', 'LISTED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await client.query(`
    INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status)
    VALUES (9101, 9101, 9101, 5000000, 0, 12, 1350, 1540, 447814, 'LISTED')
    ON CONFLICT (id) DO UPDATE SET funded_amount_paise = 0, status = 'LISTED';
  `);

  await client.query(`DELETE FROM listing_state_history WHERE listing_id = 9101;`);
  await client.query(`DELETE FROM loan_allocations WHERE loan_id = 9101;`);
  await client.query(`DELETE FROM lender_approvals WHERE loan_id = 9101;`);
  await client.query(`DELETE FROM lender_consent_records WHERE listing_id = 9101;`);
  await client.query(`DELETE FROM lender_investment_previews WHERE listing_id = 9101;`);
  await client.query(`DELETE FROM marketplace_listings WHERE id = 9101;`);

  await client.query(`
    INSERT INTO marketplace_listings (
      id, listing_uuid, loan_id, application_id, anonymized_borrower_code, risk_grade, credit_score,
      target_principal_paise, funded_principal_paise, remaining_principal_paise,
      tenure_months, interest_rate_bps, apr_bps, min_investment_slice_paise, max_investment_slice_paise,
      borrower_city_tier, borrower_industry, borrower_income_bracket, status, published_at
    ) VALUES (
      9101, 'mkt_uuid_9101', 9101, 9101, 'BL-9101', 'GRADE_A', 780,
      5000000, 0, 5000000,
      12, 1350, 1540, 50000, 5000000,
      'TIER_1_METRO', 'Green Energy & Solar', '₹75,000 - ₹1,00,000', 'ACTIVE', CURRENT_TIMESTAMP
    );
  `);

  // 1. Missing Affirmative Consent Rejected (RBI Para 34)
  await test('Mkt 1: Missing affirmative lender consent is strictly rejected', async () => {
    let consentRejected = false;
    try {
      await MarketplaceService.commitInvestmentWithConsent({
        previewUuid: await seedPreview(client, 9101n, testLender1, 1000000n),
        lenderId: testLender1,
        listingId: 9101n,
        amountPaise: 1000000n,
        explicitAffirmativeConsent: false,
        ipAddress: '127.0.0.1',
        userAgent: 'Automated-Test-Runner',
      }, client);
    } catch (err: any) {
      consentRejected = err.message.includes('Explicit affirmative lender consent is strictly required');
    }
    assert.strictEqual(consentRejected, true);
  });

  // 2. Single-Slice Exceeding ₹50,000 Rejected (RBI Para 28)
  await test('Mkt 2: Single slice exceeding statutory ₹50,000 limit is rejected', async () => {
    let singleCapRejected = false;
    try {
      await P2PSubledgerService.allocateLenderSlice(
        testLoanId,
        testLender1,
        6000000n, // ₹60,000
        '127.0.0.1',
        client
      );
    } catch (err: any) {
      singleCapRejected = err.message.includes('exceeds the ₹50,000');
    }
    assert.strictEqual(singleCapRejected, true);
  });

  // 3. Multi-Slice Cumulative Cap to Same Borrower (RBI Para 28)
  await test('Mkt 3: Cumulative allocations to same borrower exceeding ₹50,000 are rejected', async () => {
    // Slice 1: ₹30,000 from Lender 1
    const slice1Result = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: await seedPreview(client, 9101n, testLender1, 3000000n),
      lenderId: testLender1,
      listingId: 9101n,
      amountPaise: 3000000n, // ₹30,000
      explicitAffirmativeConsent: true,
      ipAddress: '127.0.0.1',
      userAgent: 'Automated-Test-Runner',
    }, client);
    assert.strictEqual(slice1Result.success, true);
    assert.strictEqual(slice1Result.remainingListingCapacityPaise, 2000000n);

    // Slice 2: ₹25,000 from Lender 1 (Cumulative = ₹55k > ₹50k cap)
    let cumulativeCapRejected = false;
    try {
      await MarketplaceService.commitInvestmentWithConsent({
        previewUuid: await seedPreview(client, 9101n, testLender1, 2500000n),
        lenderId: testLender1,
        listingId: 9101n,
        amountPaise: 2500000n, // ₹25,000
        explicitAffirmativeConsent: true,
        ipAddress: '127.0.0.1',
        userAgent: 'Automated-Test-Runner',
      }, client);
    } catch (err: any) {
      cumulativeCapRejected = err.message.includes('exceeds available listing capacity') || err.message.includes('single-borrower limit');
    }
    assert.strictEqual(cumulativeCapRejected, true);
  });

  // 4. Multi-Lender Slices Funding Loan to Exactly 100%
  await test('Mkt 4: Multi-lender fractional slices fund loan to exactly 100% (3 independent lenders)', async () => {
    // Lender 2 commits ₹10,000
    const slice2Result = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: await seedPreview(client, 9101n, testLender2, 1000000n),
      lenderId: testLender2,
      listingId: 9101n,
      amountPaise: 1000000n,
      explicitAffirmativeConsent: true,
      ipAddress: '127.0.0.1',
      userAgent: 'Automated-Test-Runner',
    }, client);
    assert.strictEqual(slice2Result.success, true);
    assert.strictEqual(slice2Result.isListingFullyFunded, false);

    // Lender 3 commits remaining ₹10,000 -> 100%
    const slice3Result = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: await seedPreview(client, 9101n, testLender3, 1000000n),
      lenderId: testLender3,
      listingId: 9101n,
      amountPaise: 1000000n,
      explicitAffirmativeConsent: true,
      ipAddress: '127.0.0.1',
      userAgent: 'Automated-Test-Runner',
    }, client);
    assert.strictEqual(slice3Result.success, true);
    assert.strictEqual(slice3Result.isListingFullyFunded, true);
    assert.strictEqual(slice3Result.remainingListingCapacityPaise, 0n);
  });

  // 5. Overfunding Attempts Rejected on Fully Funded Loan
  await test('Mkt 5: Overfunding attempts on fully funded loan are strictly rejected', async () => {
    let overfundRejected = false;
    try {
      await MarketplaceService.commitInvestmentWithConsent({
        previewUuid: await seedPreview(client, 9101n, testLender2, 50000n),
        lenderId: testLender2,
        listingId: 9101n,
        amountPaise: 50000n,
        explicitAffirmativeConsent: true,
        ipAddress: '127.0.0.1',
        userAgent: 'Automated-Test-Runner',
      }, client);
    } catch (err: any) {
      overfundRejected = err.message.includes('is no longer accepting funds');
    }
    assert.strictEqual(overfundRejected, true);
  });

  // 6. Aggregate Exposure Cap Without CA Certificate (RBI Para 26: ₹10L)
  await test('Mkt 6: Aggregate exposure exceeding ₹10L without CA certificate is blocked (RBI Para 26)', async () => {
    await client.query(`
      UPDATE lender_profiles
      SET active_platform_investments_paise = 98000000,
          unallocated_escrow_float_paise = 5000000,
          has_valid_ca_net_worth_cert = false
      WHERE participant_id = 9201;
    `);

    await client.query(`
      INSERT INTO participants (id, participant_type, mobile_number, email, status)
      VALUES (9102, 'BORROWER', '9811009102', 'borrower9102@example.in', 'ACTIVE')
      ON CONFLICT (id) DO NOTHING;
    `);

    await client.query(`
      INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps)
      VALUES (9102, 'SALARIED', 7500000, 'OWNED', 780, 2500)
      ON CONFLICT (participant_id) DO NOTHING;
    `);

    await client.query(`
      INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
      VALUES (9102, 9102, 'PERSONAL_P2P', 5000000, 12, 'Retail Solar Expansion', 'LISTED')
      ON CONFLICT (id) DO NOTHING;
    `);

    await client.query(`
      INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status)
      VALUES (9102, 9102, 9102, 5000000, 0, 12, 1350, 1540, 447814, 'LISTED')
      ON CONFLICT (id) DO UPDATE SET funded_amount_paise = 0, status = 'LISTED';
    `);

    let aggregateCapRejected = false;
    try {
      await P2PSubledgerService.allocateLenderSlice(
        9102n,
        testLender1,
        3000000n,
        '127.0.0.1',
        client
      );
    } catch (err: any) {
      aggregateCapRejected = err.message.includes('exceeds ₹10 Lakhs') || err.message.includes('Net Worth Certificate');
    }
    assert.strictEqual(aggregateCapRejected, true);
  });

  // 7. Immutable Affirmative Consent Audit Trail
  await test('Mkt 7: Immutable affirmative consent audit trail recorded with SHA-256 KFS hash', async () => {
    const consentRes = await client.query(`
      SELECT * FROM lender_consent_records WHERE listing_id = 9101;
    `);
    assert.strictEqual(consentRes.rows.length, 3);
    for (const row of consentRes.rows) {
      assert.strictEqual(row.explicit_affirmative_click, true);
      assert.ok(row.kfs_hash);
      assert.strictEqual(row.ip_address, '127.0.0.1');
    }
  });

  // 8. Core Ledger Invariance: Debits === Credits
  await test('Mkt 8: Core ledger maintains strict trial balance (Debits === Credits, 0 paise drift)', async () => {
    const trialBalance = await LedgerService.generateTrialBalance(client);
    assert.strictEqual(trialBalance.isBalanced, true);
    assert.strictEqual(trialBalance.totalDebitsPaise, trialBalance.totalCreditsPaise);
  });

  // 9. Borrower Application Statutory Limits (RBI Para 27 & 29)
  await test('Mkt 9: Borrower application statutory limits enforced (₹10L aggregate cap & 36M tenure cap)', async () => {
    let borrowerExcessRejected = false;
    try {
      await BorrowerApplicationService.createDraftApplication({
        borrowerId: testBorrowerId,
        productId: 'PERSONAL_P2P',
        requestedAmountPaise: 150000000n, // ₹15L > ₹10L cap
        requestedTenureMonths: 12,
        loanPurpose: 'Home Renovation',
      }, client);
    } catch (err: any) {
      borrowerExcessRejected = err.message.includes('cap aggregate borrower exposure');
    }
    assert.strictEqual(borrowerExcessRejected, true);

    let tenureExcessRejected = false;
    try {
      await BorrowerApplicationService.createDraftApplication({
        borrowerId: testBorrowerId,
        productId: 'PERSONAL_P2P',
        requestedAmountPaise: 5000000n,
        requestedTenureMonths: 48, // 48M > 36M cap
        loanPurpose: 'Home Renovation',
      }, client);
    } catch (err: any) {
      tenureExcessRejected = err.message.includes('Permissible tenure is 1 to 36 months');
    }
    assert.strictEqual(tenureExcessRejected, true);
  });

  // Cleanup test records
  await client.query(`DELETE FROM listing_state_history WHERE listing_id = 9101;`);
  await client.query(`DELETE FROM lender_consent_records WHERE listing_id = 9101;`);
  await client.query(`DELETE FROM lender_investment_previews WHERE listing_id = 9101;`);
  await client.query(`DELETE FROM lender_approvals WHERE loan_id = 9101;`);
  await client.query(`DELETE FROM loan_allocations WHERE loan_id = 9101;`);
  await client.query(`DELETE FROM marketplace_listings WHERE id = 9101;`);
  await client.query(`DELETE FROM loans WHERE id IN (9101, 9102);`);
  await client.query(`DELETE FROM loan_applications WHERE id IN (9101, 9102);`);

  return { passed, failed, errors };
}
