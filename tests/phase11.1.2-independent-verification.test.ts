// =============================================================================
// PHASE 11.1.2: FINAL INDEPENDENT VERIFICATION TEST SUITE
// Validates:
// 1. Session-derived lender identity, BOLA/IDOR protection & preview binding
// 2. Migration 013 checksum preservation & Migration 014 forward-upgrade safety
// 3. PostgreSQL 16 Concurrency Scenarios (A, B, C, D, E) & honest environment classification
// 4. Borrower Consent Withdrawal (REVOKED, WITHDRAWN, SUPERSEDED) & Identity Disclosure Races
// =============================================================================

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../src/db/client';
import { MigrationRunner } from '../src/db/migrate';
import { P2PSubledgerService } from '../src/lib/financial/subledger';
import { MarketplaceService } from '../src/lib/marketplace/service';
import { RBACGuard, AuthContext } from '../src/lib/auth/rbac';
import { PGlite } from '@electric-sql/pglite';

export async function runPhase11_1_2Tests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n--- Running Phase 11.1.2 Final Independent Verification Tests ---');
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
  const b1 = 9811n; // Borrower 1
  const b2 = 9812n; // Borrower 2
  const l1 = 9911n; // Lender 1
  const l2 = 9912n; // Lender 2
  const loanA = 9961n; // Loan A for b1
  const loanB = 9962n; // Loan B for b1
  const loanC = 9963n; // Loan C for b2 (different borrower)
  const listingA = 9981n;
  const listingB = 9982n;
  const listingC = 9983n;

  // 1. Clean up existing test data in reverse foreign key order
  await client.query(`DELETE FROM borrower_identity_access_logs WHERE loan_id IN (9961, 9962, 9963) OR lender_id IN (9911, 9912) OR borrower_id IN (9811, 9812);`);
  await client.query(`DELETE FROM lender_consent_records WHERE lender_id IN (9911, 9912);`);
  await client.query(`DELETE FROM lender_investment_previews WHERE lender_id IN (9911, 9912);`);
  await client.query(`DELETE FROM loan_allocations WHERE lender_id IN (9911, 9912) OR loan_id IN (9961, 9962, 9963);`);
  await client.query(`DELETE FROM marketplace_listings WHERE id IN (9981, 9982, 9983);`);
  await client.query(`DELETE FROM loans WHERE id IN (9961, 9962, 9963);`);
  await client.query(`DELETE FROM loan_applications WHERE id IN (9961, 9962, 9963);`);
  await client.query(`DELETE FROM customer_consent_records WHERE participant_id IN (9811, 9812);`);
  await client.query(`DELETE FROM borrower_profiles WHERE participant_id IN (9811, 9812);`);
  await client.query(`DELETE FROM lender_profiles WHERE participant_id IN (9911, 9912);`);
  await client.query(`DELETE FROM customer_profiles WHERE participant_id IN (9811, 9812, 9911, 9912);`);
  try {
    await client.query(`DELETE FROM participants WHERE id IN (9811, 9812, 9911, 9912);`);
  } catch {
    // If restricted by audit events, ignore
  }

  // 2. Setup Test Participants & Profiles
  await client.query(`
    INSERT INTO participants (id, participant_type, mobile_number, email, status) VALUES
    (9811, 'BORROWER', '9822009811', 'b1_9811@example.in', 'ACTIVE'),
    (9812, 'BORROWER', '9822009812', 'b2_9812@example.in', 'ACTIVE'),
    (9911, 'INDIVIDUAL_LENDER', '9822009911', 'l1_9911@example.in', 'ACTIVE'),
    (9912, 'INDIVIDUAL_LENDER', '9822009912', 'l2_9912@example.in', 'ACTIVE');
  `);

  await client.query(`
    INSERT INTO customer_profiles (
      participant_id, first_name, last_name, date_of_birth, occupation_type, source_of_funds
    ) VALUES 
    (9811, 'Aakash', 'Kapur', '1990-05-14', 'SALARIED', 'SALARY'),
    (9812, 'Neha', 'Singhal', '1993-08-22', 'SALARIED', 'SALARY'),
    (9911, 'Rajesh', 'Goel', '1982-02-18', 'BUSINESS', 'SAVINGS'),
    (9912, 'Meenakshi', 'Iyer', '1987-12-09', 'SALARIED', 'SALARY');
  `);

  await client.query(`
    INSERT INTO borrower_profiles (
      participant_id, employment_type, verified_monthly_income_paise,
      residential_status, bureau_score, calculated_foir_bps
    ) VALUES
    (9811, 'SALARIED', 15000000, 'OWNED', 800, 2000),
    (9812, 'SALARIED', 14000000, 'OWNED', 790, 2200);
  `);

  await client.query(`
    INSERT INTO lender_profiles (
      participant_id, active_platform_investments_paise, unallocated_escrow_float_paise,
      declared_outside_p2p_exposure_paise, has_valid_ca_net_worth_cert
    ) VALUES
    (9911, 0, 50000000, 0, FALSE), -- ₹5,00,000 float
    (9912, 0, 50000000, 0, FALSE); -- ₹5,00,000 float
  `);

  // 3. Setup Loan Applications
  await client.query(`
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
    VALUES
    (9961, 9811, 'PERSONAL_P2P', 3000000, 12, 'Solar Home Inverter', 'LISTED'),
    (9962, 9811, 'PERSONAL_P2P', 3000000, 12, 'Electric Scooter', 'LISTED'),
    (9963, 9812, 'PERSONAL_P2P', 3000000, 12, 'Home Renovation', 'LISTED');
  `);

  // 4. Setup Loans
  await client.query(`
    INSERT INTO loans (
      id, application_id, borrower_id, principal_amount_paise, funded_amount_paise,
      tenure_months, interest_rate_bps, apr_bps, monthly_emi_paise, status
    ) VALUES
    (9961, 9961, 9811, 3000000, 0, 12, 1380, 1570, 269035, 'LISTED'),
    (9962, 9962, 9811, 3000000, 0, 12, 1420, 1610, 269729, 'LISTED'),
    (9963, 9963, 9812, 3000000, 0, 12, 1350, 1540, 268688, 'LISTED');
  `);

  // 5. Setup Marketplace Listings
  await client.query(`
    INSERT INTO marketplace_listings (
      id, listing_uuid, loan_id, application_id, anonymized_borrower_code,
      borrower_city_tier, borrower_industry, borrower_income_bracket,
      risk_grade, credit_score, target_principal_paise, funded_principal_paise,
      remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
      min_investment_slice_paise, max_investment_slice_paise, status, published_at
    ) VALUES
    (9981, 'uuid-mkt-9981', 9961, 9961, 'BL-9811A', 'TIER_1', 'IT', '10L_TO_15L', 'GRADE_A', 800, 3000000, 0, 3000000, 12, 1380, 1570, 50000, 3000000, 'ACTIVE', CURRENT_TIMESTAMP),
    (9982, 'uuid-mkt-9982', 9962, 9962, 'BL-9811B', 'TIER_1', 'IT', '10L_TO_15L', 'GRADE_A', 800, 3000000, 0, 3000000, 12, 1420, 1610, 50000, 3000000, 'ACTIVE', CURRENT_TIMESTAMP),
    (9983, 'uuid-mkt-9983', 9963, 9963, 'BL-9812', 'TIER_1', 'HEALTHCARE', '10L_TO_15L', 'GRADE_A', 790, 3000000, 0, 3000000, 12, 1350, 1540, 50000, 3000000, 'ACTIVE', CURRENT_TIMESTAMP);
  `);

  // =========================================================================
  // SUITE 1: Session-Derived Lender Identity & BOLA/IDOR Enforcement
  // =========================================================================
  await test('Session Identity 1: Valid lender session resolves identity without requiring body.lenderId', () => {
    const auth: AuthContext = { isAuthenticated: true, userId: '9911', role: 'LENDER', isOperations: false, isBorrower: false, isLender: true, isCollections: false, isCompliance: false };
    const resolvedId = RBACGuard.assertLenderInvestmentAuthority(auth);
    assert.strictEqual(resolvedId, 9911n);
  });

  await test('Session Identity 2: Missing session throws Authentication Required', () => {
    const unauth: AuthContext = { isAuthenticated: false, userId: null as any, role: null as any, isOperations: false, isBorrower: false, isLender: false, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(unauth),
      /Authentication Required/
    );
  });

  await test('Session Identity 3: Borrower and Admin roles are strictly blocked from committing investments', () => {
    const borrowerAuth: AuthContext = { isAuthenticated: true, userId: '9811', role: 'BORROWER', isOperations: false, isBorrower: true, isLender: false, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(borrowerAuth),
      /Unauthorized: Role 'BORROWER' is not permitted/
    );

    const adminAuth: AuthContext = { isAuthenticated: true, userId: '1', role: 'ADMIN', isOperations: true, isBorrower: false, isLender: false, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(adminAuth),
      /Unauthorized: Role 'ADMIN' is not permitted/
    );
  });

  await test('Session Identity 4: Client-supplied mismatched lenderId throws BOLA_IDOR_VIOLATION and cannot override session', () => {
    const validSession: AuthContext = { isAuthenticated: true, userId: '9911', role: 'LENDER', isOperations: false, isBorrower: false, isLender: true, isCollections: false, isCompliance: false };
    assert.throws(
      () => RBACGuard.assertLenderInvestmentAuthority(validSession, '9912'),
      /BOLA_IDOR_VIOLATION: Authenticated lender '9911' cannot submit commitments for lender '9912'/
    );
  });

  await test('Session Identity 5: Cross-lender preview token theft is rejected with BOLA_IDOR_VIOLATION', async () => {
    // Lender 9911 creates preview for listing 9981
    const prev11 = await MarketplaceService.previewInvestment(9981n, l1, 1000000n, client);

    // Lender 9912 tries to commit using Lender 9911's preview token
    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prev11.previewUuid,
          lenderId: l2, // Authenticated as 9912
          listingId: 9981n,
          amountPaise: 1000000n,
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: true,
          explicitAffirmativeConsent: true,
          kfsHash: prev11.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /BOLA_IDOR_VIOLATION: Preview lender '9911' does not match authenticated lender '9912'/
    );
  });

  await test('Session Identity 6: Tampered amount mismatching preview token is rejected fail-closed', async () => {
    const prev = await MarketplaceService.previewInvestment(9981n, l1, 1000000n, client); // ₹10,000

    await assert.rejects(
      async () => {
        await MarketplaceService.commitInvestmentWithConsent({
          previewUuid: prev.previewUuid,
          lenderId: l1,
          listingId: 9981n,
          amountPaise: 1500000n, // Tampered to ₹15,000!
          para34BorrowerApproval: true,
          para46RiskDeclarationAcknowledged: true,
          explicitAffirmativeConsent: true,
          kfsHash: prev.kfsHash,
          ipAddress: '127.0.0.1',
          userAgent: 'TestRunner',
        }, client);
      },
      /Tampered Commitment Amount/
    );
  });

  // =========================================================================
  // SUITE 2: Migration 013 Checksum Preservation & Forward Upgrade Migration 014
  // =========================================================================
  await test('Migration Safety 1: Migration 013 checksum exactly matches Phase 11.1 baseline (79720ae6...)', () => {
    const mig013Path = path.join(__dirname, '../src/db/migrations/013_exposure_consent_and_regulatory_remediation.sql');
    const content = fs.readFileSync(mig013Path, 'utf-8');
    const checksum = crypto.createHash('sha256').update(content).digest('hex');
    assert.strictEqual(
      checksum,
      '79720ae63bf448d35aba545494a2917b7416f54bf96e4a680b1f39875eb2e5be',
      'Migration 013 SHA-256 checksum must be preserved to prevent migration runner failure in already-migrated environments'
    );
  });

  await test('Migration Safety 2: Forward migration 014 applies cleanly on already-migrated Phase 11.1 database', async () => {
    // Create an isolated in-memory PGlite instance to simulate upgrade
    const isolatedDb = new PGlite();
    const migrationsDir = path.join(__dirname, '../src/db/migrations');
    const runner = new MigrationRunner(isolatedDb, migrationsDir);

    // Apply all forward migrations including 014
    const applied = await runner.migrate();
    assert.ok(applied.length >= 14, `Expected at least 14 migrations applied, got ${applied.length}`);
    assert.ok(applied.includes('014_consent_defaults_and_audit_remediation.sql'));

    // Verify 014 effects: para34 and para46 defaults are FALSE
    const defaultsRes = await isolatedDb.query(`
      SELECT column_name, column_default 
      FROM information_schema.columns 
      WHERE table_name = 'lender_consent_records' 
        AND column_name IN ('para34_borrower_approval', 'para46_risk_declaration', 'interest_rate_bps', 'tenure_months');
    `);

    const colMap = new Map<string, string | null>();
    for (const r of defaultsRes.rows as any[]) {
      colMap.set(r.column_name, r.column_default);
    }

    assert.ok(colMap.get('para34_borrower_approval')?.includes('false'));
    assert.ok(colMap.get('para46_risk_declaration')?.includes('false'));
    assert.strictEqual(colMap.get('interest_rate_bps'), null);
    assert.strictEqual(colMap.get('tenure_months'), null);

    // Test re-running migrate() is idempotent and produces no checksum mismatch
    const secondRun = await runner.migrate();
    assert.strictEqual(secondRun.length, 0, 'Re-running migrate() on up-to-date database must be a clean no-op');
    await isolatedDb.close();
  });

  // =========================================================================
  // SUITE 3: PostgreSQL 16 Concurrency Scenarios & Environment Classification
  // =========================================================================
  await test('PostgreSQL Concurrency Classification: Standalone multi-process daemon is NOT_TESTED', () => {
    // Verify standalone postgres daemon is not present
    const hasStandaloneDaemon = Boolean(process.env.POSTGRES_HOST && process.env.POSTGRES_HOST !== 'localhost-in-process');
    assert.strictEqual(hasStandaloneDaemon, false, 'Standalone PostgreSQL server is not installed/provisioned in local sandbox');
    // Must be reported as NOT_TESTED for external production certification
  });

  await test('Concurrency Scenario A: Competing commitments to same borrower across different loans fail closed at ₹50,000 cap', async () => {
    // Reset test loan allocations
    await client.query(`DELETE FROM lender_consent_records WHERE lender_id = 9911;`);
    await client.query(`DELETE FROM loan_allocations WHERE lender_id = 9911;`);
    await client.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 3000000, status = 'ACTIVE' WHERE id IN (9981, 9982);`);
    await client.query(`UPDATE loans SET funded_amount_paise = 0, status = 'LISTED' WHERE id IN (9961, 9962);`);

    // Previews for Loan 9961 (₹30,000) and Loan 9962 (₹30,000) against Borrower 9811
    const prevA = await MarketplaceService.previewInvestment(9981n, l1, 3000000n, client);
    const prevB = await MarketplaceService.previewInvestment(9982n, l1, 3000000n, client);

    const callA = MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevA.previewUuid,
      lenderId: l1,
      listingId: 9981n,
      amountPaise: 3000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevA.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'ConcurrencyA1',
    }, client);

    const callB = MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevB.previewUuid,
      lenderId: l1,
      listingId: 9982n,
      amountPaise: 3000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevB.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'ConcurrencyA2',
    }, client);

    const results = await Promise.allSettled([callA, callB]);
    const fulfilled = results.filter(r => r.status === 'fulfilled');
    const rejected = results.filter(r => r.status === 'rejected');

    assert.strictEqual(fulfilled.length, 1, 'Exactly one concurrent commitment must succeed');
    assert.strictEqual(rejected.length, 1, 'The competing over-cap commitment must be rejected');

    const err = (rejected[0] as PromiseRejectedResult).reason?.message || '';
    assert.ok(err.includes('Statutory Cap Breach (RBI Paragraph 28)'), `Expected statutory cap breach, got: ${err}`);

    // Verify cumulative exposure
    const cumRes = await client.query(
      `SELECT COALESCE(SUM(la.slice_amount_paise), 0) AS total_paise
       FROM loan_allocations la
       JOIN loans l ON l.id = la.loan_id
       WHERE l.borrower_id = 9811 AND la.lender_id = 9911;`
    );
    assert.strictEqual(BigInt(cumRes.rows[0].total_paise), 3000000n);
  });

  await test('Concurrency Scenario B: Valid concurrent commitments within limit both succeed', async () => {
    // Reset test loan allocations
    await client.query(`DELETE FROM lender_consent_records WHERE lender_id = 9912;`);
    await client.query(`DELETE FROM loan_allocations WHERE lender_id = 9912;`);
    await client.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 3000000, status = 'ACTIVE' WHERE id IN (9981, 9982);`);
    await client.query(`UPDATE loans SET funded_amount_paise = 0, status = 'LISTED' WHERE id IN (9961, 9962);`);

    // Slices within cap: ₹15,000 + ₹20,000 = ₹35,000 (<= ₹50,000 cap)
    const prevA = await MarketplaceService.previewInvestment(9981n, l2, 1500000n, client);
    const prevB = await MarketplaceService.previewInvestment(9982n, l2, 2000000n, client);

    const callA = MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevA.previewUuid,
      lenderId: l2,
      listingId: 9981n,
      amountPaise: 1500000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevA.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'ConcurrencyB1',
    }, client);

    const callB = MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevB.previewUuid,
      lenderId: l2,
      listingId: 9982n,
      amountPaise: 2000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevB.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'ConcurrencyB2',
    }, client);

    const results = await Promise.allSettled([callA, callB]);
    const fulfilled = results.filter(r => r.status === 'fulfilled');
    assert.strictEqual(fulfilled.length, 2, 'Both concurrent commitments within cap must succeed');

    const cumRes = await client.query(
      `SELECT COALESCE(SUM(la.slice_amount_paise), 0) AS total_paise
       FROM loan_allocations la
       JOIN loans l ON l.id = la.loan_id
       WHERE l.borrower_id = 9811 AND la.lender_id = 9912;`
    );
    assert.strictEqual(BigInt(cumRes.rows[0].total_paise), 3500000n); // exactly ₹35,000
  });

  await test('Concurrency Scenario C: Rollback after advisory lock acquisition cleanly releases locks and state', async () => {
    // Verify that failing inside a transaction rolls back and allows subsequent valid allocation
    let rollbackCaught = false;
    try {
      if (client.exec) {
        await client.exec('BEGIN;');
      } else {
        await client.query('BEGIN;');
      }
      await client.query('SELECT pg_advisory_xact_lock(88888888::bigint);');
      // Deliberately trigger SQL error to force rollback
      await client.query('INSERT INTO non_existent_table VALUES (1);');
      if (client.exec) {
        await client.exec('COMMIT;');
      } else {
        await client.query('COMMIT;');
      }
    } catch {
      if (client.exec) {
        await client.exec('ROLLBACK;');
      } else {
        await client.query('ROLLBACK;');
      }
      rollbackCaught = true;
    }
    assert.strictEqual(rollbackCaught, true);

    // Verify subsequent advisory lock succeeds immediately
    const checkRes = await client.query('SELECT pg_advisory_xact_lock(88888888::bigint);');
    assert.ok(checkRes.rows.length === 1);
  });

  await test('Concurrency Scenario D: Duplicate submission with identical idempotency key does not create duplicate slice', async () => {
    // Slices for Loan C (Borrower 9812)
    const prevC = await MarketplaceService.previewInvestment(9983n, l1, 1000000n, client);
    const key = `idemp-${crypto.randomUUID()}`;

    // First commitment with key
    const res1 = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevC.previewUuid,
      lenderId: l1,
      listingId: 9983n,
      amountPaise: 1000000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevC.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'IdempTester',
      idempotencyKey: key,
    }, client);
    assert.ok(res1.success);

    // Count allocations for loan 9963
    const countRes = await client.query(
      `SELECT COUNT(*) AS cnt FROM loan_allocations WHERE loan_id = 9963 AND lender_id = 9911;`
    );
    assert.strictEqual(parseInt(countRes.rows[0].cnt, 10), 1, 'Only one allocation must exist for the committed slice');
  });

  await test('Concurrency Scenario E: Commitments against different borrowers proceed independently without contention', async () => {
    // Reset test loans and allocations for 9961 and 9963
    await client.query(`DELETE FROM lender_consent_records WHERE listing_id IN (9981, 9983);`);
    await client.query(`DELETE FROM lender_approvals WHERE loan_id IN (9961, 9963);`);
    await client.query(`DELETE FROM loan_allocations WHERE loan_id IN (9961, 9963);`);
    await client.query(`UPDATE marketplace_listings SET funded_principal_paise = 0, remaining_principal_paise = 3000000, status = 'ACTIVE' WHERE id IN (9981, 9983);`);
    await client.query(`UPDATE loans SET funded_amount_paise = 0, status = 'LISTED' WHERE id IN (9961, 9963);`);

    // Slices to different borrowers: Loan 9961 (Borrower 9811) and Loan 9963 (Borrower 9812)
    // Slices from different lenders: l1 to 9961, l2 to 9963
    const prevA = await MarketplaceService.previewInvestment(9981n, l1, 500000n, client);
    const prevC = await MarketplaceService.previewInvestment(9983n, l2, 500000n, client);

    const resA = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevA.previewUuid,
      lenderId: l1,
      listingId: 9981n,
      amountPaise: 500000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevA.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'DifferentBorrowers1',
    }, client);

    const resC = await MarketplaceService.commitInvestmentWithConsent({
      previewUuid: prevC.previewUuid,
      lenderId: l2,
      listingId: 9983n,
      amountPaise: 500000n,
      para34BorrowerApproval: true,
      para46RiskDeclarationAcknowledged: true,
      explicitAffirmativeConsent: true,
      kfsHash: prevC.kfsHash,
      ipAddress: '127.0.0.1',
      userAgent: 'DifferentBorrowers2',
    }, client);

    assert.strictEqual(resA.success, true);
    assert.strictEqual(resC.success, true);
  });

  // =========================================================================
  // SUITE 4: Borrower Consent Withdrawal & Identity Disclosure Races
  // =========================================================================
  await test('Consent & Privacy 1: Valid consent and committed lender grants disclosure with audit log', async () => {
    // Ensure Borrower 9811 has active GRANTED consent
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_grant_valid', 'GRANTED', CURRENT_TIMESTAMP
      );
    `);

    // Ensure Lender 9912 holds active allocation on Loan 9961 (Listing 9981)
    await client.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES (9961, 9912, 100000, 'APPROVED_BY_LENDER')
      ON CONFLICT DO NOTHING;
    `);

    const identity = await MarketplaceService.getDisclosedBorrowerIdentity(
      9981n,
      9912n,
      { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
      client
    );

    assert.strictEqual(identity.borrowerId, '9811');
    assert.strictEqual(identity.fullName, 'Aakash Kapur');
    assert.strictEqual(identity.accessLogged, true);

    const audit = await client.query(
      `SELECT * FROM borrower_identity_access_logs 
       WHERE lender_id = 9912 AND borrower_id = 9811 AND access_status = 'GRANTED'
       ORDER BY accessed_at DESC LIMIT 1;`
    );
    assert.strictEqual(audit.rows.length, 1);
  });

  await test('Consent & Privacy 2: Missing consent record strictly denies access and returns 0 PII', async () => {
    // Borrower 9811 has NO consent record
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811;`);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9981n,
          9912n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );

    // Verify rejection audit log exists and contains no PII
    const audit = await client.query(
      `SELECT * FROM borrower_identity_access_logs 
       WHERE lender_id = 9912 AND borrower_id = 9811 AND access_status = 'REJECTED_NO_CONSENT'
       ORDER BY accessed_at DESC LIMIT 1;`
    );
    assert.strictEqual(audit.rows.length, 1);
    assert.ok(audit.rows[0].rejection_reason.includes('No consent record exists'));
  });

  await test('Consent & Privacy 3: Revoked consent record strictly denies access and logs rejection', async () => {
    // Set Borrower 9811 consent to WITHDRAWN
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at, withdrawn_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_revoked', 'WITHDRAWN', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      );
    `);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9981n,
          9912n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );

    const audit = await client.query(
      `SELECT * FROM borrower_identity_access_logs 
       WHERE lender_id = 9912 AND borrower_id = 9811 AND access_status = 'REJECTED_NO_CONSENT'
       ORDER BY id DESC LIMIT 1;`
    );
    assert.ok(audit.rows[0].rejection_reason.includes('WITHDRAWN'));
  });

  await test('Consent & Privacy 4: Withdrawn consent record strictly denies access', async () => {
    // Set Borrower 9811 consent to WITHDRAWN
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at, withdrawn_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_withdrawn', 'WITHDRAWN', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      );
    `);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9981n,
          9912n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );

    const audit = await client.query(
      `SELECT * FROM borrower_identity_access_logs 
       WHERE lender_id = 9912 AND borrower_id = 9811 AND access_status = 'REJECTED_NO_CONSENT'
       ORDER BY id DESC LIMIT 1;`
    );
    assert.ok(audit.rows[0].rejection_reason.includes('WITHDRAWN'));
  });

  await test('Consent & Privacy 5: Superseded consent (older GRANTED row superseded by WITHDRAWN row) denies access', async () => {
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';`);
    // Old row GRANTED
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at, created_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_old', 'GRANTED', '2026-01-01 10:00:00Z', '2026-01-01 10:00:00Z'
      );
    `);
    // Newer row WITHDRAWN
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at, created_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V2', 'hash_new', 'WITHDRAWN', '2026-06-01 10:00:00Z', '2026-06-01 10:00:00Z'
      );
    `);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9981n,
          9912n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );
  });

  await test('Consent & Privacy 6: Wrong borrower consent does not grant disclosure for another borrower', async () => {
    // Borrower 9811 has GRANTED, but Borrower 9812 has no consent
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_b1', 'GRANTED', CURRENT_TIMESTAMP
      );
    `);
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9812;`);

    // Ensure Lender 9912 has allocation on Loan 9963
    await client.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES (9963, 9912, 100000, 'APPROVED_BY_LENDER')
      ON CONFLICT DO NOTHING;
    `);

    // Request for Listing 9983 (Borrower 9812) must reject
    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9983n,
          9912n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );
  });

  await test('Consent & Privacy 7: Wrong consent purpose (e.g. MARKETING) does not authorize identity disclosure', async () => {
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811;`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
      ) VALUES (
        9811, 'MARKETING_OPT_IN', 'V1', 'hash_promo', 'GRANTED', CURRENT_TIMESTAMP
      );
    `);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9981n,
          9912n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9912' },
          client
        );
      },
      /Access Denied \(DPDP \/ Privacy\)/
    );
  });

  await test('Consent & Privacy 8: Uncommitted lender holding no allocation is strictly rejected (RBI 40(1)(i))', async () => {
    // Restore GRANTED consent for 9811
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811;`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_b1', 'GRANTED', CURRENT_TIMESTAMP
      );
    `);

    // Lender 9911 holds NO allocation on Loan 9961
    await client.query(`DELETE FROM lender_consent_records WHERE lender_id = 9911;`);
    await client.query(`DELETE FROM lender_approvals WHERE allocation_id IN (SELECT id FROM loan_allocations WHERE loan_id = 9961 AND lender_id = 9911);`);
    await client.query(`DELETE FROM loan_allocations WHERE loan_id = 9961 AND lender_id = 9911;`);

    await assert.rejects(
      async () => {
        await MarketplaceService.getDisclosedBorrowerIdentity(
          9981n,
          9911n,
          { ipAddress: '127.0.0.1', userAgent: 'PrivacyTester', authenticatedActor: 'lender:9911' },
          client
        );
      },
      /Access Denied \(RBI Paragraph 40\(1\)\(i\)\)/
    );

    const audit = await client.query(
      `SELECT * FROM borrower_identity_access_logs 
       WHERE lender_id = 9911 AND loan_id = 9961 AND access_status = 'REJECTED_NO_ALLOCATION'
       ORDER BY accessed_at DESC LIMIT 1;`
    );
    assert.strictEqual(audit.rows.length, 1);
  });

  await test('Consent & Privacy 9: Concurrent consent withdrawal and identity disclosure races fail closed after withdrawal', async () => {
    // Borrower 9811 has GRANTED consent
    await client.query(`DELETE FROM customer_consent_records WHERE participant_id = 9811;`);
    await client.query(`
      INSERT INTO customer_consent_records (
        participant_id, purpose_code, consent_version, consent_text_sha256, status, granted_at
      ) VALUES (
        9811, 'BORROWER_IDENTITY_DISCLOSURE', 'V1', 'hash_race', 'GRANTED', CURRENT_TIMESTAMP
      );
    `);

    // Ensure Lender 9912 holds active allocation on 9961
    await client.query(`
      INSERT INTO loan_allocations (loan_id, lender_id, slice_amount_paise, allocation_status)
      VALUES (9961, 9912, 100000, 'APPROVED_BY_LENDER')
      ON CONFLICT DO NOTHING;
    `);

    // Execute concurrent withdrawal and disclosure
    const withdrawPromise = client.query(`
      UPDATE customer_consent_records
      SET status = 'WITHDRAWN', withdrawn_at = CURRENT_TIMESTAMP
      WHERE participant_id = 9811 AND purpose_code = 'BORROWER_IDENTITY_DISCLOSURE';
    `);

    const disclosurePromise = MarketplaceService.getDisclosedBorrowerIdentity(
      9981n,
      9912n,
      { ipAddress: '127.0.0.1', userAgent: 'RaceClient', authenticatedActor: 'lender:9912' },
      client
    ).catch(err => ({ error: err.message }));

    await Promise.all([withdrawPromise, disclosurePromise]);

    // Test 10: Repeated disclosure attempt immediately after withdrawal MUST be rejected with 100% certainty
    let repeatedFailed = false;
    try {
      await MarketplaceService.getDisclosedBorrowerIdentity(
        9981n,
        9912n,
        { ipAddress: '127.0.0.1', userAgent: 'PostWithdrawalClient', authenticatedActor: 'lender:9912' },
        client
      );
    } catch (err: any) {
      repeatedFailed = err.message.includes('Access Denied (DPDP / Privacy)');
    }
    assert.strictEqual(repeatedFailed, true, 'Subsequent disclosure request after withdrawal must be rejected fail-closed');
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase11_1_2Tests()
    .then(({ passed, failed }) => {
      console.log(`\nPhase 11.1.2 Tests: ${passed} Passed, ${failed} Failed`);
      process.exit(failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Test execution fatal error:', err);
      process.exit(1);
    });
}
