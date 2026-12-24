// =============================================================================
// Explainable Credit Assessment & Underwriting Rule Engine Automated Test Suite
// Verifies: 1,000-point scorecard, knock-out triggers, risk grading, and maker-checker reviews
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { UnderwritingEngine } from '../../src/lib/underwriting/engine';
import path from 'path';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runUnderwritingTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Credit Underwriting Engine Tests ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Setup Test Fixtures: 3 Borrowers with distinct risk profiles
  await db.exec(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (601, 'BORROWER', '9899222331', 'prime601@test.com', 'ACTIVE'),
    (602, 'BORROWER', '9899222332', 'borderline602@test.com', 'ACTIVE'),
    (603, 'BORROWER', '9899222333', 'subprime603@test.com', 'ACTIVE');

    -- Borrower 601: Prime Salaried (CIBIL 790, FOIR 20%, ₹80k monthly income)
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps) VALUES
    (601, 'SALARIED', 8000000, 'OWNED', 790, 2000);

    -- Borrower 602: Borderline (CIBIL 650, FOIR 45%, ₹35k monthly income)
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps) VALUES
    (602, 'SALARIED', 3500000, 'RENTED', 650, 4500);

    -- Borrower 603: High Leverage (CIBIL 710, FOIR 52%, ₹40k monthly income)
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps) VALUES
    (603, 'BUSINESS_OWNER', 4000000, 'RENTED', 710, 5200);

    INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps) VALUES
    ('P2P_PROD', 'Standard P2P', 1000000, 5000000, 1, 36, 1200, 2800, 200);

    -- Applications:
    -- App 601: ₹50,000 for 24 months
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
    (601, 601, 'P2P_PROD', 5000000, 24, 'Personal Travel', 'SUBMITTED');

    -- App 602: ₹30,000 for 12 months
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
    (602, 602, 'P2P_PROD', 3000000, 12, 'Gadget Purchase', 'SUBMITTED');

    -- App 603: ₹50,000 for 12 months (will push FOIR > 55%)
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status) VALUES
    (603, 603, 'P2P_PROD', 5000000, 12, 'Business Expansion', 'SUBMITTED');
  `);
  await backVerifiedIncomeWithChecks(db);

  // Test 1: Prime Borrower Auto-Approval (Grade A Scorecard)
  try {
    const res1 = await UnderwritingEngine.evaluateApplication(601n, db);
    assert(res1.decision === 'APPROVED', 'Prime borrower 601 is APPROVED');
    assert(res1.scorecard.assignedRiskGrade === 'GRADE_A', 'Assigned Risk Grade is GRADE_A');
    assert(res1.scorecard.totalCreditScore >= 850, `Score is >= 850: got ${res1.scorecard.totalCreditScore}`);
    assert(res1.scorecard.recommendedInterestRateBps === 1350, 'Recommended interest rate is 13.50% (1350 bps)');
    assert(res1.loanId !== undefined && res1.loanId > 0n, 'Loan record created in loans table');

    // Verify Loan in DB
    const loanRes = await db.query<any>(`SELECT status, principal_amount_paise FROM loans WHERE id = $1;`, [res1.loanId!.toString()]);
    assert(loanRes.rows[0].status === 'APPROVED_FOR_LISTING', 'Loan record has status APPROVED_FOR_LISTING');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Borderline Borrower Triggers Manual Review
  let taskId = 0n;
  try {
    const res2 = await UnderwritingEngine.evaluateApplication(602n, db);
    assert(res2.decision === 'MANUAL_REVIEW', 'Borderline borrower 602 routed to MANUAL_REVIEW');
    assert(res2.manualTaskId !== undefined && res2.manualTaskId > 0n, `Manual review task created with ID ${res2.manualTaskId}`);
    taskId = res2.manualTaskId!;

    // Verify Application Status
    const appRes = await db.query<any>(`SELECT status FROM loan_applications WHERE id = 602;`);
    assert(appRes.rows[0].status === 'IN_UNDERWRITING', 'Application status updated to IN_UNDERWRITING');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Operations Maker-Checker Review Approval
  try {
    const reviewRes = await UnderwritingEngine.resolveManualReview(
      taskId,
      'APPROVE',
      'credit_mgr_01',
      'Approved after salary slips and bank statement verification',
      db
    );

    assert(reviewRes.success, 'Manual review resolved successfully');
    assert(reviewRes.newStatus === 'APPROVED', 'Task status is APPROVED');

    // Verify Application is now APPROVED and Loan exists
    const appRes = await db.query<any>(`SELECT status FROM loan_applications WHERE id = 602;`);
    assert(appRes.rows[0].status === 'APPROVED', 'Application status updated to APPROVED');

    const loanRes = await db.query<any>(`SELECT status FROM loans WHERE application_id = 602;`);
    assert(loanRes.rows.length === 1, 'Loan contract record created for approved manual review');
    assert(loanRes.rows[0].status === 'APPROVED_FOR_LISTING', 'Loan status is APPROVED_FOR_LISTING');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Hard Knock-Out Trigger (KO-LEV-001: FOIR > 55%) Rejection
  try {
    const res3 = await UnderwritingEngine.evaluateApplication(603n, db);
    assert(res3.decision === 'REJECTED', 'High-leverage borrower 603 is REJECTED');
    assert(res3.knockouts.includes('KO-LEV-001'), 'Knock-out code KO-LEV-001 flagged');
    assert(res3.adverseReasons.length > 0, 'Adverse action reason provided');

    // Verify Application is REJECTED
    const appRes = await db.query<any>(`SELECT status FROM loan_applications WHERE id = 603;`);
    assert(appRes.rows[0].status === 'REJECTED', 'Application status updated to REJECTED');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}
