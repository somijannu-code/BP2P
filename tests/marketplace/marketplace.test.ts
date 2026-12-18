// =============================================================================
// Manual P2P Marketplace (Model A) Automated Test Suite
// Verifies: Listing publication, anonymized discovery, two-step explicit commitment,
//           affirmative consent enforcement, concurrency protection, and zero over-funding.
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { MarketplaceService } from '../../src/lib/marketplace/service';
import path from 'path';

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

export async function runMarketplaceTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  function assert(condition: boolean, testName: string) {
    if (condition) {
      passed++;
      console.log(`  ✓ ${testName}`);
    } else {
      failed++;
      errors.push(`Assertion failed: ${testName}`);
      console.error(`  ✗ ${testName}`);
    }
  }

  console.log('\n--- Running Manual P2P Marketplace Tests (Model A) ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Setup Test Fixtures:
  // 1 Borrower, 2 Lenders, Product, Application, Approved Loan
  await db.exec(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (701, 'BORROWER', '9811777001', 'borrower701@test.com', 'ACTIVE'),
    (711, 'INDIVIDUAL_LENDER', '9811777011', 'lender711@test.com', 'ACTIVE'),
    (712, 'INDIVIDUAL_LENDER', '9811777012', 'lender712@test.com', 'ACTIVE');

    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps) VALUES
    (701, 'SALARIED', 7500000, 'RENTED', 760, 2400);

    -- Lender 711 has ₹1,00,000 float, Lender 712 has ₹50,000 float
    INSERT INTO lender_profiles (participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert) VALUES
    (711, 0, 10000000, false),
    (712, 0, 5000000, false);

    INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps) VALUES
    ('P2P_PROD', 'Standard P2P', 1000000, 5000000, 1, 36, 1200, 2400, 200);

    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
    (701, 701, 'P2P_PROD', 5000000, 24, 'Medical Expense', 'APPROVED');

    -- Loan of ₹50,000 (5,000,000 paise) @ 16.50% for 24M
    INSERT INTO loans (id, application_id, borrower_id, principal_amount_paise, funded_amount_paise, tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status) VALUES
    (701, 701, 701, 5000000, 0, 24, 1650, 1850, 245000, 'APPROVED_FOR_LISTING');

    -- F65-28: a listing must carry a real underwriting evaluation (no fabricated grade/score fallback).
    INSERT INTO underwriting_rule_sets (id, name, version, is_active, min_score, max_foir_bps, rules_config)
    VALUES ('UW_DEFAULT_V1', 'Standard P2P Underwriting Rules', 1, true, 600, 5500, '{}') ON CONFLICT (id) DO NOTHING;
    INSERT INTO underwriting_evaluations (evaluation_uuid, application_id, borrower_id, rule_set_id, bureau_score_points, leverage_foir_points,
      cashflow_banking_points, employment_vintage_points, identity_fraud_points, total_credit_score, calculated_foir_bps, assigned_risk_grade,
      recommended_interest_rate_bps, decision, input_snapshot_json) VALUES
    ('f6528-mkt-eval-701', 701, 701, 'UW_DEFAULT_V1', 260, 200, 160, 120, 90, 830, 2400, 'GRADE_A', 1650, 'APPROVED', '{}');
  `);

  // Test 1: Publish Loan to Marketplace by Operations
  let listingId = 0n;
  try {
    const listing = await MarketplaceService.publishListing(
      701n,
      'ops_manager_01',
      {
        borrowerCityTier: 'TIER_1_METRO',
        borrowerIndustry: 'Healthcare Services',
        borrowerIncomeBracket: '₹75,000 - ₹1,00,000',
      },
      db
    );

    assert(listing.id > 0n, `Listing published with ID ${listing.id}`);
    assert(listing.status === 'ACTIVE', 'Listing status is ACTIVE');
    assert(listing.anonymizedBorrowerCode.startsWith('BL-'), `Anonymized borrower code generated: ${listing.anonymizedBorrowerCode}`);
    assert(listing.targetPrincipalPaise === 5000000n, 'Target principal is ₹50,000 (5,000,000 paise)');
    assert(listing.remainingPrincipalPaise === 5000000n, 'Remaining principal is ₹50,000 (5,000,000 paise)');
    assert(listing.fundingPercent === 0, 'Initial funding percent is 0%');

    listingId = listing.id;
    const carried = await db.query<any>(`SELECT risk_grade, credit_score FROM marketplace_listings WHERE id = $1;`, [listing.id.toString()]);
    assert(carried.rows[0].risk_grade === 'GRADE_A' && Number(carried.rows[0].credit_score) === 830, 'Listing carries the exact evaluated grade and score (F65-28)');

    // Verify Loan Status in DB
    const loanRes = await db.query<any>(`SELECT status FROM loans WHERE id = 701;`);
    assert(loanRes.rows[0].status === 'LISTED', 'Loan status updated to LISTED');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Marketplace Discovery & Anonymity Inspection
  try {
    const active = await MarketplaceService.getActiveListings(undefined, db);
    assert(active.length >= 1, 'Active listings returned from marketplace');
    const ourListing = active.find(l => l.id === listingId);
    assert(ourListing !== undefined, 'Found our published listing in active listings');
    assert(ourListing!.anonymizedBorrowerCode === 'BL-1701', 'Borrower code is anonymized BL-1701');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Step 1 — Investment Preview (₹30,000 commitment by Lender 711)
  let previewUuid = '';
  try {
    const preview = await MarketplaceService.previewInvestment(
      listingId,
      711n,
      3000000n, // ₹30,000
      db
    );

    assert(Boolean(preview.previewUuid), 'Investment preview generated UUID');
    assert(preview.proposedAmountPaise === 3000000n, 'Proposed amount is ₹30,000 (3,000,000 paise)');
    assert(preview.estimatedMonthlyPayoutPaise > 0n, `Estimated monthly payout is ${preview.estimatedMonthlyPayoutPaise} paise`);
    assert(Boolean(preview.kfsHash), 'KFS cryptographic hash generated');
    assert(preview.statutoryWarnings.length > 0, 'Statutory risk warnings included in preview');
    previewUuid = preview.previewUuid;
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Step 2 — Rejection when Affirmative Consent is False (Model A Strict Rule)
  try {
    let consentRejected = false;
    try {
      await MarketplaceService.commitInvestmentWithConsent(
        {
          previewUuid,
          lenderId: 711n,
          listingId,
          amountPaise: 3000000n,
          explicitAffirmativeConsent: false, // VIOLATION!
          ipAddress: '192.168.1.101',
          userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('Statutory Breach') && err.message.includes('affirmative lender consent')) {
        consentRejected = true;
      }
    }
    assert(consentRejected, 'Rejects commitment when explicit affirmative consent is false or missing');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 5: Step 2 — Valid Affirmative Commitment (Lender 711 commits ₹30,000)
  try {
    const commit1 = await MarketplaceService.commitInvestmentWithConsent(
      {
        previewUuid,
        lenderId: 711n,
        listingId,
        amountPaise: 3000000n,
        explicitAffirmativeConsent: true, // EXPLICIT AFFIRMATIVE CLICK
        ipAddress: '192.168.1.101',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      },
      db
    );

    assert(commit1.success, 'Commitment successfully recorded');
    assert(commit1.allocationId > 0n, `Subledger allocation ID created: ${commit1.allocationId}`);
    assert(commit1.remainingListingCapacityPaise === 2000000n, 'Remaining listing capacity is now ₹20,000 (2,000,000 paise)');
    assert(!commit1.isListingFullyFunded, 'Listing is not yet fully funded (60% funded)');

    // Verify Immutable Consent Record in DB
    const consentRes = await db.query<any>(
      `SELECT * FROM lender_consent_records WHERE consent_uuid = $1;`,
      [commit1.consentUuid]
    );
    assert(consentRes.rows.length === 1, 'Immutable affirmative consent record found in DB');
    assert(consentRes.rows[0].explicit_affirmative_click === true, 'Consent record has explicit_affirmative_click = TRUE');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 6: Over-Funding Concurrency Protection (Attempting to invest ₹25,000 when only ₹20,000 remains)
  try {
    let overfundRejected = false;
    try {
      await MarketplaceService.commitInvestmentWithConsent(
        {
          previewUuid: await seedPreview(db, listingId, 712n, 2500000n),
          lenderId: 712n,
          listingId,
          amountPaise: 2500000n, // ₹25,000 requested but only ₹20,000 remains!
          explicitAffirmativeConsent: true,
          ipAddress: '192.168.1.102',
          userAgent: 'Mozilla/5.0',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('Over-funding Rejected') || err.message.includes('exceeds available listing capacity')) {
        overfundRejected = true;
      }
    }
    assert(overfundRejected, 'Rejects investment amount exceeding remaining listing capacity');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 7: Second Lender Completes Remaining ₹20,000 -> Listing Reaches FULLY_FUNDED
  try {
    const commit2 = await MarketplaceService.commitInvestmentWithConsent(
      {
        previewUuid: await seedPreview(db, listingId, 712n, 2000000n),
        lenderId: 712n,
        listingId,
        amountPaise: 2000000n, // Exactly ₹20,000
        explicitAffirmativeConsent: true,
        ipAddress: '192.168.1.102',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)',
      },
      db
    );

    assert(commit2.success, 'Second lender commitment succeeded');
    assert(commit2.remainingListingCapacityPaise === 0n, 'Remaining listing capacity is exactly 0 paise');
    assert(commit2.isListingFullyFunded, 'Listing is now FULLY_FUNDED (100% committed)');

    // Verify Marketplace Listing status in DB
    const listRes = await db.query<any>(`SELECT status, funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`, [listingId.toString()]);
    assert(listRes.rows[0].status === 'FULLY_FUNDED', 'Marketplace listing status transitioned to FULLY_FUNDED');
    assert(BigInt(listRes.rows[0].funded_principal_paise) === 5000000n, 'Funded principal is exactly 5,000,000 paise (₹50,000)');
    assert(BigInt(listRes.rows[0].remaining_principal_paise) === 0n, 'Remaining principal is exactly 0 paise');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}
