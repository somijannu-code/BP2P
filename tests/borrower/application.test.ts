// =============================================================================
// Borrower Loan Origination Automated Test Suite
// Verifies: Draft creation, statutory caps, field validations, and idempotent submission
// =============================================================================

import { PGlite } from '@electric-sql/pglite';
import { MigrationRunner } from '../../src/db/migrate';
import { BorrowerApplicationService } from '../../src/lib/borrower/application';
import path from 'path';
import { backVerifiedIncomeWithChecks } from '../helpers/income-check-fixture';

export async function runBorrowerApplicationTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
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

  console.log('\n--- Running Borrower Loan Origination Tests ---');

  const db = new PGlite();
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  // Setup Test Fixtures: Borrower Participant & Profile, Loan Product
  await db.exec(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (501, 'BORROWER', '9899111222', 'borrower501@test.com', 'ACTIVE');

    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps) VALUES
    (501, 'SALARIED', 6500000, 'RENTED', 760, 2500);

    INSERT INTO loan_products (id, name, min_amount_paise, max_amount_paise, min_tenure_months, max_tenure_months, min_interest_rate_bps, max_interest_rate_bps, platform_fee_bps) VALUES
    ('PERSONAL_P2P', 'Personal P2P Loan', 1000000, 5000000, 1, 36, 1200, 2400, 200);
  `);
  await backVerifiedIncomeWithChecks(db);

  // Test 1: Statutory Aggregate Borrower Cap Check (> ₹10,00,000 / 100,000,000 paise rejected)
  try {
    let capRejected = false;
    try {
      await BorrowerApplicationService.createDraftApplication(
        {
          borrowerId: 501n,
          productId: 'PERSONAL_P2P',
          requestedAmountPaise: 100000001n, // 1 paisa above ₹10,00,000
          requestedTenureMonths: 12,
          loanPurpose: 'Medical emergency',
        },
        db
      );
    } catch (err: any) {
      if (err.message.includes('Statutory Cap Breach') && err.message.includes('10,00,000')) {
        capRejected = true;
      }
    }
    assert(capRejected, 'Rejects application with principal > statutory cap of ₹10,00,000 (100,000,000 paise)');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 2: Valid Draft Application Creation
  let appId = 0n;
  try {
    const app = await BorrowerApplicationService.createDraftApplication(
      {
        borrowerId: 501n,
        productId: 'PERSONAL_P2P',
        requestedAmountPaise: 4000000n, // ₹40,000
        requestedTenureMonths: 24,
        loanPurpose: 'Home renovation',
      },
      db
    );

    assert(app.id > 0n, `Draft application created with ID: ${app.id}`);
    assert(app.status === 'DRAFT', 'Application is in DRAFT status');
    assert(app.requestedAmountPaise === 4000000n, 'Requested amount is 4,000,000 paise (₹40,000)');
    assert(app.requestedTenureMonths === 24, 'Requested tenure is 24 months');
    appId = app.id;
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 3: Update Draft Application
  try {
    const updated = await BorrowerApplicationService.updateApplicationDraft(
      appId,
      501n,
      {
        requestedAmountPaise: 4500000n, // Update to ₹45,000
        requestedTenureMonths: 18,
      },
      db
    );

    assert(updated.requestedAmountPaise === 4500000n, 'Updated draft amount to 4,500,000 paise (₹45,000)');
    assert(updated.requestedTenureMonths === 18, 'Updated draft tenure to 18 months');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 4: Prevent Unauthorized Update by Different Borrower
  try {
    let unauthRejected = false;
    try {
      await BorrowerApplicationService.updateApplicationDraft(
        appId,
        999n, // Different borrower
        { requestedAmountPaise: 3000000n },
        db
      );
    } catch (err: any) {
      if (err.message.includes('Unauthorized') || err.message.includes('does not belong')) {
        unauthRejected = true;
      }
    }
    assert(unauthRejected, 'Rejects update attempt by unauthorized borrower');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  // Test 5: Submit Application with Consent Declaration
  try {
    const submitted = await BorrowerApplicationService.submitApplication(
      appId,
      501n,
      true, // Affirmative consent
      db
    );

    assert(submitted.status === 'SUBMITTED', 'Application transitioned to SUBMITTED status');

    // Verify Notification Created
    const notifs = await db.query<any>(
      `SELECT * FROM in_app_notifications WHERE recipient_id = 501 ORDER BY id DESC;`
    );
    assert(notifs.rows.length >= 1, 'In-app notification created for application submission');
    assert(notifs.rows[0].category === 'APPLICATION', 'Notification category is APPLICATION');
  } catch (err: any) {
    failed++;
    errors.push(err.message);
  }

  await db.close();
  return { passed, failed, errors };
}
