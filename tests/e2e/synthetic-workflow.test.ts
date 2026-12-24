// =============================================================================
// Phase 4 End-to-End Synthetic Workflow Integration Test
// Validates Complete Borrower-to-Lender Model A Lifecycle:
//   1. Borrower Application Draft & Submission
//   2. Underwriting Engine Evaluation (1000-point scorecard + knockouts)
//   3. Core Loan Generation (APPROVED_FOR_LISTING)
//   4. Operations Review & Marketplace Listing Publication (BL-XXXX Anonymization)
//   5. Lender Discovery & Investment Preview (KFS generation)
//   6. Explicit Affirmative Consent Commitment (Lender 1 commits ₹30,000)
//   7. Co-funding to 100% (Lender 2 commits remaining ₹20,000)
//   8. Transition to FULLY_FUNDED & Pre-Disbursement Subledger State Freeze
//   9. Concurrency & Over-funding Protection (Attempt to over-fund strictly rejected)
//  10. Phase 4 Boundary Invariant: Strictly Zero Live Disbursements / Transfers
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { BorrowerApplicationService } from '../../src/lib/borrower/application';
import { UnderwritingEngine } from '../../src/lib/underwriting/engine';
import { MarketplaceService } from '../../src/lib/marketplace/service';
import path from 'path';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runSyntheticWorkflowTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Phase 4 End-to-End Synthetic Workflow Integration Test ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // 1. Setup Base Master Data: Lending Product & Participants
  await db.exec(`
    INSERT INTO loan_products (
      id, name, min_amount_paise, max_amount_paise,
      min_tenure_months, max_tenure_months, min_interest_rate_bps,
      max_interest_rate_bps, platform_fee_bps
    ) VALUES (
      'PERSONAL_P2P', 'Prime Personal P2P Loan',
      500000, 5000000, 3, 36, 1200, 2400, 200
    );

    -- Borrower: Ramesh Sharma (Participant 901)
    INSERT INTO participants (id, participant_type, mobile_number, email, status)
    VALUES (901, 'BORROWER', '9811888001', 'ramesh.sharma@example.in', 'ACTIVE');

    INSERT INTO borrower_profiles (
      participant_id, employment_type, verified_monthly_income_paise,
      residential_status, bureau_score, calculated_foir_bps
    ) VALUES (
      901, 'SALARIED', 7500000, 'OWNED', 780, 2200
    );

    -- Lender A: Priya Mehta (Participant 911) with ₹1,00,000 escrow float
    -- Lender B: Vikram Verma (Participant 912) with ₹50,000 escrow float
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (911, 'INDIVIDUAL_LENDER', '9811888011', 'priya.mehta@example.in', 'ACTIVE'),
    (912, 'INDIVIDUAL_LENDER', '9811888012', 'vikram.verma@example.in', 'ACTIVE');

    INSERT INTO lender_profiles (
      participant_id, active_platform_investments_paise, unallocated_escrow_float_paise, has_valid_ca_net_worth_cert
    ) VALUES
    (911, 0, 10000000, false),
    (912, 0, 5000000, false);
  `);
  await backVerifiedIncomeWithChecks(db);

  try {
    // -------------------------------------------------------------------------
    // STAGE 1: Borrower Draft Application Creation
    // -------------------------------------------------------------------------
    console.log('\n[Stage 1] Borrower Loan Origination & Draft Persistence');
    const draftApp = await BorrowerApplicationService.createDraftApplication(
      {
        borrowerId: 901n,
        productId: 'PERSONAL_P2P',
        requestedAmountPaise: 5000000n, // ₹50,000 (Maximum statutory cap)
        requestedTenureMonths: 12,
        loanPurpose: 'Medical & Healthcare Procedure',
      },
      db
    );

    assert(draftApp.id > 0n, `Draft application created with ID ${draftApp.id}`);
    assert(draftApp.status === 'DRAFT', 'Initial application status is DRAFT');
    assert(draftApp.requestedAmountPaise === 5000000n, 'Requested amount is ₹50,000 (5,000,000 paise)');

    // -------------------------------------------------------------------------
    // STAGE 2: Borrower Draft Update & Validation
    // -------------------------------------------------------------------------
    console.log('\n[Stage 2] Borrower Application Update & Submission');
    const updatedDraft = await BorrowerApplicationService.updateApplicationDraft(
      draftApp.id,
      901n,
      {
        loanPurpose: 'Urgent Family Healthcare Needs',
      },
      db
    );
    assert(updatedDraft.loanPurpose === 'Urgent Family Healthcare Needs', 'Application draft successfully updated');

    const submittedApp = await BorrowerApplicationService.submitApplication(draftApp.id, 901n, true, db);
    assert(submittedApp.status === 'SUBMITTED', 'Application transitioned from DRAFT to SUBMITTED');

    // -------------------------------------------------------------------------
    // STAGE 3: Automated Underwriting & Core Loan Approval
    // -------------------------------------------------------------------------
    console.log('\n[Stage 3] Automated Underwriting & Core Loan Approval');
    const underwriting = await UnderwritingEngine.evaluateApplication(submittedApp.id, db);
    assert(underwriting.decision === 'APPROVED', 'Prime borrower evaluated and APPROVED by Underwriting Engine');
    assert(underwriting.scorecard.totalCreditScore >= 750, `Applicant scored ${underwriting.scorecard.totalCreditScore}/1000`);
    assert(underwriting.scorecard.assignedRiskGrade === 'GRADE_A' || underwriting.scorecard.assignedRiskGrade === 'GRADE_B', `Assigned Grade: ${underwriting.scorecard.assignedRiskGrade}`);
    assert(underwriting.knockouts.length === 0, 'Zero knockouts triggered');

    // Verify loan entity created in database
    const loanRes = await db.query<any>(
      `SELECT id, status, principal_amount_paise, interest_rate_bps FROM loans WHERE application_id = $1;`,
      [submittedApp.id.toString()]
    );
    assert(loanRes.rows.length === 1, 'Core loan record created in database');
    const loanId = BigInt(loanRes.rows[0].id);
    assert(loanRes.rows[0].status === 'APPROVED_FOR_LISTING', 'Loan status is APPROVED_FOR_LISTING');
    assert(BigInt(loanRes.rows[0].principal_amount_paise) === 5000000n, 'Loan principal is ₹50,000');

    // -------------------------------------------------------------------------
    // STAGE 4: Operations Review & Marketplace Listing Publication
    // -------------------------------------------------------------------------
    console.log('\n[Stage 4] Operations Review & Anonymized Marketplace Listing');
    const listing = await MarketplaceService.publishListing(
      loanId,
      'ops_manager_01',
      {
        borrowerCityTier: 'TIER_1_METRO',
        borrowerIndustry: 'Information Technology',
        borrowerIncomeBracket: '₹75,000 - ₹1,00,000',
      },
      db
    );

    assert(listing.id > 0n, `Listing published with ID ${listing.id}`);
    assert(listing.status === 'ACTIVE', 'Marketplace listing status is ACTIVE');
    assert(listing.anonymizedBorrowerCode.startsWith('BL-'), `Anonymized borrower code generated: ${listing.anonymizedBorrowerCode}`);
    assert(listing.targetPrincipalPaise === 5000000n, 'Target principal is ₹50,000');
    assert(listing.remainingPrincipalPaise === 5000000n, 'Initial remaining principal is ₹50,000');
    assert(listing.fundingPercent === 0, 'Initial funding percent is 0%');

    // -------------------------------------------------------------------------
    // STAGE 5: Lender 1 Discovery, Preview & Affirmative Commitment
    // -------------------------------------------------------------------------
    console.log('\n[Stage 5] Lender 1 Selection & Explicit Affirmative Commitment');
    const preview1 = await MarketplaceService.previewInvestment(
      listing.id,
      911n,
      3000000n, // ₹30,000
      db
    );

    assert(Boolean(preview1.previewUuid), 'Lender 1 investment preview UUID generated');
    assert(preview1.proposedAmountPaise === 3000000n, 'Preview proposed amount is ₹30,000');
    assert(preview1.estimatedMonthlyPayoutPaise > 0n, 'Monthly repayment cashflow calculated');
    assert(Boolean(preview1.kfsHash), 'Cryptographic KFS hash generated');

    const commit1 = await MarketplaceService.commitInvestmentWithConsent(
      {
        previewUuid: preview1.previewUuid,
        lenderId: 911n,
        listingId: listing.id,
        amountPaise: 3000000n,
        explicitAffirmativeConsent: true, // EXPLICIT AFFIRMATIVE CLICK
        ipAddress: '192.168.1.101',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      },
      db
    );

    assert(commit1.success, 'Lender 1 commitment recorded successfully');
    assert(commit1.remainingListingCapacityPaise === 2000000n, 'Remaining capacity is ₹20,000');
    assert(!commit1.isListingFullyFunded, 'Listing remains ACTIVE (60% funded)');

    // Verify Lender 1 allocation in Subledger
    const alloc1Res = await db.query<any>(
      `SELECT * FROM loan_allocations WHERE loan_id = $1 AND lender_id = 911;`,
      [loanId.toString()]
    );
    assert(alloc1Res.rows.length === 1, 'Lender 1 subledger allocation record created');
    assert(BigInt(alloc1Res.rows[0].slice_amount_paise) === 3000000n, 'Lender 1 allocated exactly ₹30,000');

    // -------------------------------------------------------------------------
    // STAGE 6: Lender 2 Co-funding & 100% Fully Funded Lifecycle Transition
    // -------------------------------------------------------------------------
    console.log('\n[Stage 6] Lender 2 Co-funding & 100% Fully Funded Transition');
    const preview2 = await MarketplaceService.previewInvestment(
      listing.id,
      912n,
      2000000n, // Remaining ₹20,000
      db
    );

    const commit2 = await MarketplaceService.commitInvestmentWithConsent(
      {
        previewUuid: preview2.previewUuid,
        lenderId: 912n,
        listingId: listing.id,
        amountPaise: 2000000n,
        explicitAffirmativeConsent: true,
        ipAddress: '192.168.1.102',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
      db
    );

    assert(commit2.success, 'Lender 2 commitment recorded successfully');
    assert(commit2.remainingListingCapacityPaise === 0n, 'Remaining listing capacity is 0 paise');
    assert(commit2.isListingFullyFunded, 'Listing is now 100% FULLY_FUNDED');

    // Verify marketplace listing status in DB
    const finalListingRes = await db.query<any>(
      `SELECT status, funded_principal_paise, remaining_principal_paise FROM marketplace_listings WHERE id = $1;`,
      [listing.id.toString()]
    );
    assert(finalListingRes.rows[0].status === 'FULLY_FUNDED', 'Marketplace listing status transitioned to FULLY_FUNDED');
    assert(BigInt(finalListingRes.rows[0].funded_principal_paise) === 5000000n, 'Funded principal equals target ₹50,000');
    assert(BigInt(finalListingRes.rows[0].remaining_principal_paise) === 0n, 'Remaining principal is 0 paise');

    // Verify underlying loan entity status
    const finalLoanRes = await db.query<any>(
      `SELECT status, updated_at FROM loans WHERE id = $1;`,
      [loanId.toString()]
    );
    assert(finalLoanRes.rows[0].status === 'FULLY_FUNDED', 'Underlying loan entity transitioned to FULLY_FUNDED');
    assert(Boolean(finalLoanRes.rows[0].updated_at), 'Updated timestamp recorded on loan entity');

    // -------------------------------------------------------------------------
    // STAGE 7: Invariant Checks: Zero Over-funding & Phase 4 Boundary
    // -------------------------------------------------------------------------
    console.log('\n[Stage 7] Invariant Verification: Over-funding & Phase 4 Pre-Disbursement Lock');

    // Attempt to commit to fully funded listing
    let overfundBlocked = false;
    try {
      const overPreview = await MarketplaceService.previewInvestment(listing.id, 911n, 500000n, db);
      await MarketplaceService.commitInvestmentWithConsent(
        {
          previewUuid: overPreview.previewUuid,
          lenderId: 911n,
          listingId: listing.id,
          amountPaise: 500000n,
          explicitAffirmativeConsent: true,
          ipAddress: '192.168.1.101',
          userAgent: 'TestAgent',
        },
        db
      );
    } catch (err: any) {
      if (
        err.message.includes('cannot accept new investment') ||
        err.message.includes('not active') ||
        err.message.includes('exceeds remaining') ||
        err.message.includes('Cannot preview investment')
      ) {
        overfundBlocked = true;
      }
    }
    assert(overfundBlocked, 'System strictly blocked attempt to commit to fully funded listing (Zero Over-Funding Invariant)');

    // Verify Phase 4 Boundary: Strictly ZERO live disbursements / bank releases
    const disbCheck = await db.query<any>(
      `SELECT count(*) as count FROM loans WHERE status = 'DISBURSED' OR disbursed_at IS NOT NULL;`
    );
    assert(Number(disbCheck.rows[0].count) === 0, 'Zero live disbursements executed in Phase 4 (Strict Pre-Disbursement Lock)');

  } catch (err: any) {
    failed++;
    errors.push(`Synthetic workflow failure: ${err.message}`);
    console.error('Workflow error:', err);
  }

  return { passed, failed, errors };
}

if (require.main === module) {
  runSyntheticWorkflowTests().then(({ passed, failed, errors }) => {
    console.log(`\nSynthetic Workflow Test Results: ${passed} Passed, ${failed} Failed`);
    if (failed > 0) {
      console.error('Errors:', errors);
      process.exit(1);
    }
  });
}
