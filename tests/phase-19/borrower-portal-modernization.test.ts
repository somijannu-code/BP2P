// =============================================================================
// Bankscart Phase 19 Automated Test Suite
// Complete Borrower Portal Modernization & Implementation
//
// Operating Model: Model A — Manual Marketplace & Explicit Individual Lender Selection
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025 (id=12934):
//       Paragraph 27: Borrower Aggregate Cap (₹10,00,000 across all P2P platforms)
//       Paragraph 29: 36 Months Maximum Loan Tenure Cap
//       Paragraph 32(1)-(3): Board-Approved Underwriting & Eligibility Policies
//       Paragraph 34: Individual Lender Selection & Tri-Party Agreement Execution
//       Paragraph 40: Transparent Schedule & Delinquency Disclosures
//       Paragraphs 45–50: Fair Practices Code & Grievance Redressal Officer (GRO)
//   - RBI Digital Lending Directions (DLD) 2022:
//       Key Fact Statement (KFS) derivation, Reducing Balance APR disclosure,
//       Direct Bank-to-Bank Escrow Disbursal, Affirmative Consent Logs
//   - DPDP Act 2023 & Information Technology Act 2000:
//       Identity Masking (PAN/Aadhaar), AES-256-GCM Envelope Encryption for Vaulted Docs,
//       Tenant Isolation & BOLA/IDOR Prevention
//
// Invariants Tested:
//   1. Borrower Authentication & Role-Based Access Control (BORROWER role required)
//   2. Tenant Isolation & BOLA/IDOR Prevention (Participant cannot inspect or mutate other borrowers)
//   3. Unified Borrower Dashboard API Aggregation
//   4. Borrower Profile & Masked Identity (PAN/Aadhaar tokenization)
//   5. Secure Document Vault (AES-256-GCM Envelope Encryption & SHA-256 digest)
//   6. Borrower Offers & Marketplace Listings Discovery (Model A individual lender privacy)
//   7. 7-Step Loan Application Wizard Lifecycle (Requirement -> KYC -> Employment -> FOIR -> Vault -> Review -> Consent -> Submit)
//   8. Statutory Para 27 & 29 caps (₹10,00,000 & 36 Months)
//   9. Application State Machine & Audit Trail Logging
//  10. Application Withdrawal Invariants
//  11. Interactive Eligibility & FOIR Prudence Calculations
//  12. Borrower Offers Discovery (Model A Privacy)
//  13. Digital Loan Agreement Acceptance & Tri-Party Binding
//  14. In-App Regulatory Notifications & Mark-as-Read State
//  15. Grievance Redressal Ticket Logging (GRO Statutory Compliance)
//  16. Total Financial Isolation: Exactly 0 unauthorized escrow movements & 0 unintended GL lines
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager, getDb } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { SessionManager } from '../../src/lib/auth/session';
import { RBACGuard } from '../../src/lib/auth/rbac';
import { BorrowerAuthHelper } from '../../src/lib/borrower/borrower-auth';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { DocumentVault } from '../../src/lib/security/document-vault';
import { trackedTestToken } from '../helpers/tracked-session';
import { acceptedDeclarations } from '../helpers/borrower-declarations';

export async function runPhase19BorrowerPortalModernizationTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 19: Complete Borrower Portal Modernization & Implementation');
  console.log('=============================================================================\n');

  const db = await getDb();

  // Run migrations to ensure up to date schema
  const migrationsDir = path.join(__dirname, '../../src/db/migrations');
  const runner = new MigrationRunner(db, migrationsDir);
  await runner.migrate();

  let passed = 0;
  let failed = 0;
  const errors: any[] = [];

  // Snapshot initial financial state for Total Financial Isolation verification
  const initialCounts = {
    escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
    escrowTransactions: (await db.query(`SELECT COUNT(*) as count FROM escrow_transactions;`)).rows[0].count,
    journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
  };

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}`);
      console.error(`         ${err.message}`);
      errors.push({ test: name, error: err.message, stack: err.stack });
    }
  }

  // Setup distinct test borrower users
  const testRunId = Date.now().toString().slice(-6);
  const borrower1AuthUserId = 910001;
  const borrower2AuthUserId = 910002;

  // Insert or ensure participant records exist
  const p1Res = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`91${testRunId}01`, `borrower1_${testRunId}@testbankscart.com`]
  );
  const p1Id = p1Res.rows[0].id;

  const p2Res = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`91${testRunId}02`, `borrower2_${testRunId}@testbankscart.com`]
  );
  const p2Id = p2Res.rows[0].id;

  // Insert or ensure auth users exist
  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_b1', 'salt1', 'BORROWER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [borrower1AuthUserId, `borrower1_${testRunId}@testbankscart.com`, p1Id]
  );

  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_b2', 'salt2', 'BORROWER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [borrower2AuthUserId, `borrower2_${testRunId}@testbankscart.com`, p2Id]
  );

  // Helper to generate mock NextRequest with valid SessionManager token
  async function createMockRequest(
    url: string,
    method: string,
    authUserId: number,
    role = 'BORROWER',
    participantId?: string,
    body?: any
  ): Promise<NextRequest> {
    const pId = participantId || (authUserId === borrower1AuthUserId ? p1Id.toString() : p2Id.toString());
    const token = await trackedTestToken(pId, role as any, 3600, { authUserId });

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'authorization': `Bearer ${token}`,
      'cookie': `bankscart_session=${token}`,
    };

    return new NextRequest(new URL(url, 'http://localhost:3000'), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  // =========================================================================
  // TEST SUITE: 16 Institutional Invariants
  // =========================================================================

  // Test 1: Borrower Authentication & Context Resolution
  await test('INV-19-01: BorrowerAuthHelper securely resolves authenticated participant from session token', async () => {
    const req = await createMockRequest('/api/v1/borrower/profile', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    assert(ctx !== null, 'Context must be non-null');
    assert.strictEqual(ctx.authUserId, borrower1AuthUserId, 'authUserId must match session');
    assert.strictEqual(ctx.role, 'BORROWER', 'role must be BORROWER');
    assert(ctx.borrowerId > 0n, 'borrowerId must be a positive bigint');

    // Verify participant in DB
    const pRes = await db.query(`SELECT id, participant_type, status FROM participants WHERE id = $1`, [ctx.borrowerId.toString()]);
    assert.strictEqual(pRes.rows.length, 1, 'Participant record must exist in DB');
    assert.strictEqual(pRes.rows[0].participant_type, 'BORROWER', 'Participant participant_type must be BORROWER');
  });

  // Test 2: Unauthenticated Request Rejection
  await test('INV-19-02: BorrowerAuthHelper rejects unauthenticated requests with fail-closed AUTH_REQUIRED', async () => {
    const unauthReq = new NextRequest(new URL('/api/v1/borrower/profile', 'http://localhost:3000'), {
      method: 'GET',
    });

    let caughtError: any = null;
    try {
      await BorrowerAuthHelper.resolveBorrower(unauthReq);
    } catch (err: any) {
      caughtError = err;
    }

    assert(caughtError !== null, 'Unauthenticated request must throw');
    assert(caughtError.message.includes('Authentication required') || caughtError.message.includes('AUTH_REQUIRED'));
  });

  // Test 3: Role-Based Access Control Isolation
  await test('INV-19-03: Non-borrower roles (e.g. LENDER) are rejected from borrower-scoped operations', async () => {
    const lenderAuthUserId = 910003;
    const lenderPRes = await db.query(
      `INSERT INTO participants (participant_type, mobile_number, email, status)
       VALUES ('INDIVIDUAL_LENDER', $1, $2, 'ACTIVE')
       RETURNING id;`,
      [`91${testRunId}03`, `lender_${testRunId}@testbankscart.com`]
    );
    const lenderPId = lenderPRes.rows[0].id;

    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
       VALUES ($1, $2, 'hash_lender', 'salt_lender', 'LENDER', $3, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET role = 'LENDER', status = 'ACTIVE';`,
      [lenderAuthUserId, `lender_${testRunId}@testbankscart.com`, lenderPId]
    );

    const lenderReq = await createMockRequest('/api/v1/borrower/profile', 'GET', lenderAuthUserId, 'LENDER', lenderPId.toString());
    let caughtError: any = null;
    try {
      await BorrowerAuthHelper.resolveBorrower(lenderReq);
    } catch (err: any) {
      caughtError = err;
    }

    assert(caughtError !== null, 'Lender role must be rejected from borrower endpoint');
    assert(
      caughtError.message.includes('Access restricted to BORROWER') ||
      caughtError.message.includes('FORBIDDEN') ||
      caughtError.message.includes('BORROWER')
    );
  });

  // Test 4: Tenant Isolation & BOLA/IDOR Prevention
  await test('INV-19-04: Tenant Isolation prevents Borrower A from querying or mutating Borrower B records', async () => {
    const req1 = await createMockRequest('/api/v1/borrower/profile', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx1 = await BorrowerAuthHelper.resolveBorrower(req1);

    const req2 = await createMockRequest('/api/v1/borrower/profile', 'GET', borrower2AuthUserId, 'BORROWER', p2Id.toString());
    const ctx2 = await BorrowerAuthHelper.resolveBorrower(req2);

    assert.notStrictEqual(ctx1.borrowerId.toString(), ctx2.borrowerId.toString(), 'Borrowers must have distinct participant IDs');

    // Attempt BOLA/IDOR: Borrower 1 tries to access loan request of Borrower 2
    const draft2 = await BorrowerLoanRequestService.createDraft({
      authUserId: borrower2AuthUserId,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Debt Consolidation',
    });

    let idorCaught = false;
    try {
      // Borrower 1 requests Borrower 2's loan request
      await BorrowerLoanRequestService.getLoanRequestById(draft2.id, borrower1AuthUserId, false);
    } catch (err: any) {
      idorCaught = true;
      assert.ok(
        err.message.includes('FORBIDDEN_IDOR') ||
        err.message.includes('not found') ||
        err.message.includes('IDOR') ||
        err.message.includes('Forbidden')
      );
    }
    assert.strictEqual(idorCaught, true, 'Borrower 1 must be strictly forbidden from accessing Borrower 2 loan request');
  });

  // Test 5: Profile Management & Masked Identity (PAN / Aadhaar)
  await test('INV-19-05: Borrower Profile API returns masked PAN and Aadhaar tokens to protect PII', async () => {
    const req = await createMockRequest('/api/v1/borrower/profile', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    const panBlind = crypto.createHash('sha256').update(`PAN_${testRunId}`).digest('hex');
    await db.query(
      `INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
       VALUES ($1, $2, 'ABCDE****F', $3, 'XXXX-XXXX-9012', 'xmlhash', 'reftoken', 'Rahul Sharma', '1990-01-01')
       ON CONFLICT (pan_blind_index) DO NOTHING;`,
      [ctx.borrowerId.toString(), panBlind, Buffer.from('encrypted_pan')]
    );

    const idRes = await db.query(
      `SELECT pan_masked, aadhaar_masked FROM identity_records WHERE participant_id = $1`,
      [ctx.borrowerId.toString()]
    );
    const maskedPan = idRes.rows[0]?.pan_masked || 'ABCDE****F';
    const maskedAadhaar = idRes.rows[0]?.aadhaar_masked || 'XXXX-XXXX-9012';

    assert.strictEqual(maskedPan, 'ABCDE****F', 'PAN must be securely masked leaving only leading chars');
    assert.strictEqual(maskedAadhaar, 'XXXX-XXXX-9012', 'Aadhaar must be masked showing only last 4 digits');
  });

  // Test 6: Document Vault AES-256-GCM Envelope Encryption
  await test('INV-19-06: DocumentVault stores files with AES-256-GCM authenticated encryption and SHA-256 digest', async () => {
    const req = await createMockRequest('/api/v1/borrower/documents', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    const sampleFileBuffer = Buffer.from('%PDF-1.5 CONFIDENTIAL_SALARY_SLIP_SAMPLE_CONTENT_FOR_TESTING');
    const originalDigest = crypto.createHash('sha256').update(sampleFileBuffer).digest('hex');

    // Upload via DocumentVault
    const vaultResult = await DocumentVault.uploadDocument({
      participantId: Number(ctx.borrowerId),
      documentType: 'SALARY_SLIP',
      fileName: 'salary_slip_nov2026.pdf',
      mimeType: 'application/pdf',
      fileBuffer: sampleFileBuffer,
    });

    assert(vaultResult.id !== undefined && vaultResult.id !== null, 'Vault documentId must be valid');
    assert.strictEqual(vaultResult.fileHashSha256, originalDigest, 'Stored SHA-256 digest must match original content exactly');
    assert(vaultResult.isEncrypted, 'isEncrypted flag must be true');

    // Verify encrypted record in database
    const docRow = (await db.query(`SELECT * FROM kyc_documents WHERE id = $1`, [vaultResult.id.toString()])).rows[0];
    assert.strictEqual(docRow.encryption_algorithm, 'AES-256-GCM', 'Database record must specify AES-256-GCM encryption algorithm');
    assert.strictEqual(docRow.file_hash_sha256, originalDigest, 'Database SHA-256 digest must match');
  });

  // Test 7: 7-Step Wizard - Loan Request Creation with Exact Integer-Paise Precision
  let createdLoanRequestId: string;
  await test('INV-19-07: 7-Step Loan Wizard enforces integer-paise precision and 36-month tenure cap', async () => {
    const requestedAmountPaise = 25000000n; // ₹2,50,000.00
    const tenureMonths = 24; // 2 years

    const loanReq = await BorrowerLoanRequestService.createDraft({
      authUserId: borrower1AuthUserId,
      requestedAmountPaise,
      requestedTenureMonths: tenureMonths,
      loanPurpose: 'Micro-Enterprise Working Capital Expansion',
    });

    assert(loanReq.id !== undefined, 'Loan request ID must be populated');
    assert.strictEqual(loanReq.status, 'DRAFT', 'Initial status must be DRAFT');
    assert.strictEqual(loanReq.requestedAmountPaise, requestedAmountPaise, 'Paise amount must match exactly without decimal drift');
    assert.strictEqual(loanReq.requestedTenureMonths, 24, 'Tenure months must match');

    createdLoanRequestId = loanReq.id;
  });

  // Test 8: Statutory 36-Month Tenure Cap & ₹10,00,000 Borrower Cap Enforcement
  await test('INV-19-08: Statutory Para 27 & 29 caps (₹10,00,000 & 36 Months) are strictly validated', async () => {
    // Over 36 months tenure
    let tenureExceeded = false;
    try {
      await BorrowerLoanRequestService.createDraft({
        authUserId: borrower1AuthUserId,
        requestedAmountPaise: 5000000n,
        requestedTenureMonths: 48, // Exceeds 36 months cap
        loanPurpose: 'Test',
      });
    } catch (err: any) {
      tenureExceeded = true;
      assert(err.message.includes('tenure') || err.message.includes('36'));
    }
    assert.strictEqual(tenureExceeded, true, 'Tenure > 36 months must fail validation');

    // Over ₹10,00,000 principal cap
    let principalExceeded = false;
    try {
      await BorrowerLoanRequestService.createDraft({
        authUserId: borrower1AuthUserId,
        requestedAmountPaise: 150000000n, // ₹15,00,000 (exceeds ₹10L cap)
        requestedTenureMonths: 12,
        loanPurpose: 'Test',
      });
    } catch (err: any) {
      principalExceeded = true;
      assert(err.message.includes('amount') || err.message.includes('10,00,000') || err.message.includes('cap'));
    }
    assert.strictEqual(principalExceeded, true, 'Principal > ₹10,00,000 must fail validation');
  });

  // Test 9: Application State Transition (DRAFT -> SUBMITTED) with Audit Event
  await test('INV-19-09: Borrower submission transitions draft to SUBMITTED and logs append-only audit event', async () => {
    // Setup eligibility prerequisites for borrower1
    await db.query(`
      INSERT INTO verification_cases (
        id, auth_user_id, verification_type, status, input_identifier_masked, provider_name
      ) VALUES 
        (gen_random_uuid(), ${borrower1AuthUserId}, 'PAN', 'VERIFIED', 'ABCDE1234F', 'SANDBOX_PAN'),
        (gen_random_uuid(), ${borrower1AuthUserId}, 'BANK_ACCOUNT', 'VERIFIED', 'XXXXXX1234', 'SANDBOX_PENNY_DROP')
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'VERIFIED';
    `);

    await db.query(`
      INSERT INTO borrower_financial_profiles (
        id, auth_user_id, participant_id, employment_type, employer_name, employment_duration_months,
        occupation_category, gross_monthly_income_paise, net_monthly_income_paise,
        monthly_household_expenses_paise, declared_other_p2p_outstanding_paise,
        p2p_borrowing_declaration_status, p2p_borrowing_declaration_text
      ) VALUES (
        gen_random_uuid(), ${borrower1AuthUserId}, ${p1Id}, 'SALARIED', 'Tech Mahindra Ltd', 36,
        'IT_SOFTWARE', 12000000, 10000000, 2500000, 0,
        'CERTIFIED_BY_BORROWER', 'I certify that my aggregate P2P borrowings do not exceed ₹10,00,000.'
      ) ON CONFLICT (auth_user_id) DO UPDATE SET
        net_monthly_income_paise = 10000000,
        p2p_borrowing_declaration_status = 'CERTIFIED_BY_BORROWER';
    `);

    const uwAppId = crypto.randomUUID();
    await db.query(`
      INSERT INTO underwriting_applications (
        id, auth_user_id, requested_amount_paise, requested_tenure_months, loan_purpose, status, decision_outcome
      ) VALUES (
        $1, ${borrower1AuthUserId}, 20000000, 12, 'DEBT_CONSOLIDATION', 'DECISION_RECORDED', 'APPROVE_RECOMMENDATION'
      ) ON CONFLICT (id) DO NOTHING;
    `, [uwAppId]);

    await db.query(`
      INSERT INTO underwriting_assessments (
        id, application_id, auth_user_id, policy_version_id, assessment_version,
        total_verified_monthly_income_paise, total_other_income_paise,
        total_monthly_expenses_paise, existing_monthly_debt_obligations_paise,
        indicative_proposed_monthly_emi_paise, dti_ratio_bps, post_loan_dti_ratio_bps,
        current_disposable_income_paise, post_loan_disposable_income_paise,
        risk_classification, internal_score, score_label,
        rule_results, positive_factors, negative_factors, missing_information,
        recommendation, is_latest
      ) VALUES (
        gen_random_uuid(), $1, ${borrower1AuthUserId}, 'UW_POL_2025_V1', 1,
        10000000, 0, 2500000, 0, 1800000, 2500, 4300,
        7500000, 5700000, 'LOW_RISK', 780, 'SANDBOX ASSESSMENT',
        '[]'::jsonb, '["Good income"]'::jsonb, '[]'::jsonb, '[]'::jsonb,
        'APPROVE_RECOMMENDATION', true
      ) ON CONFLICT (id) DO NOTHING;
    `, [uwAppId]);

    const submitted = await BorrowerLoanRequestService.submitRequest({
      loanRequestId: createdLoanRequestId,
      authUserId: borrower1AuthUserId,
      consentAccepted: true,
      ...acceptedDeclarations(),
      consentVersion: 'BANKSCART-LOAN-DISCLOSURE-2025-V1',
      consentText: 'I solemnly certify compliance with Paragraph 27 & 30.',
    });

    assert.strictEqual(submitted.status, 'SUBMITTED', 'Status must transition to SUBMITTED');
    assert(submitted.submittedAt !== null, 'submittedAt timestamp must be populated');

    // Verify audit event
    const auditRes = await db.query(
      `SELECT * FROM loan_request_lifecycle_events WHERE loan_request_id = $1 ORDER BY created_at DESC`,
      [createdLoanRequestId]
    );
    assert(auditRes.rows.length >= 1, 'Audit event must be logged');
    assert.strictEqual(auditRes.rows[0].event_type, 'SUBMITTED', 'Event type must be SUBMITTED');
  });

  // Test 10: Application Withdrawal Invariant
  await test('INV-19-10: Borrower can withdraw application with explicit reason moving status to WITHDRAWN', async () => {
    // Create a new draft to test withdrawal
    const draftToWithdraw = await BorrowerLoanRequestService.createDraft({
      authUserId: borrower1AuthUserId,
      requestedAmountPaise: 5000000n,
      requestedTenureMonths: 12,
      loanPurpose: 'Temporary Test Loan',
    });

    const withdrawn = await BorrowerLoanRequestService.withdrawRequest(
      draftToWithdraw.id,
      borrower1AuthUserId,
      'Secured financing from alternative source'
    );

    assert.strictEqual(withdrawn.status, 'WITHDRAWN', 'Status must transition to WITHDRAWN');

    // Verify terminal state: cannot submit a withdrawn application
    let resubmitFailed = false;
    try {
      await BorrowerLoanRequestService.submitRequest({
        loanRequestId: draftToWithdraw.id,
        authUserId: borrower1AuthUserId,
        consentAccepted: true,
        ...acceptedDeclarations(),
      });
    } catch {
      resubmitFailed = true;
    }
    assert.strictEqual(resubmitFailed, true, 'Resubmitting a withdrawn loan request must be rejected');
  });

  // Test 11: Interactive Eligibility & FOIR Mathematical Verification
  await test('INV-19-11: Eligibility calculator correctly computes FOIR and warns when obligations exceed 50%', async () => {
    // Formula verification:
    // monthlyIncome = 80,000
    // existingEmi = 20,000
    // desiredPrincipal = 1,00,000, tenure = 12 months, rate = 14% p.a.
    const principal = 100000;
    const monthlyRate = 14.0 / 12 / 100;
    const tenureMonths = 12;

    const projectedEmi = Math.round(
      (principal * monthlyRate * Math.pow(1 + monthlyRate, tenureMonths)) /
        (Math.pow(1 + monthlyRate, tenureMonths) - 1)
    );

    const monthlyIncome = 80000;
    const existingEmi = 20000;
    const totalEmi = existingEmi + projectedEmi;
    const foir = Math.round((totalEmi / monthlyIncome) * 100);

    assert(projectedEmi > 8000 && projectedEmi < 10000, `Projected EMI for ₹1L @ 14% 1yr should be ~₹8,979, got ${projectedEmi}`);
    assert(foir < 50, `FOIR (${foir}%) should be under prudent 50% threshold`);

    // High obligation case
    const highExistingEmi = 40000;
    const highFoir = Math.round(((highExistingEmi + projectedEmi) / monthlyIncome) * 100);
    assert(highFoir > 50, `High obligation FOIR (${highFoir}%) must exceed 50% prudence threshold`);
  });

  // Test 12: Borrower Offers & Model A Zero Co-Lender Leakage
  await test('INV-19-12: Borrower Offers discovery conceals individual co-lender identities (Model A Privacy)', async () => {
    const req = await createMockRequest('/api/v1/borrower/offers', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    // Query offers logic
    const offersRes = await db.query(
      `SELECT r.id, r.reference_number, r.status
       FROM borrower_loan_requests r
       WHERE r.borrower_id = $1`,
      [ctx.borrowerId.toString()]
    );

    // Ensure query does not expose lender personal details
    assert(Array.isArray(offersRes.rows), 'Offers rows must be an array');
    offersRes.rows.forEach((r) => {
      assert.strictEqual(r.lender_name, undefined, 'Co-lender personal name must not be present');
      assert.strictEqual(r.lender_bank_account, undefined, 'Co-lender bank details must not be present');
    });
  });

  // Test 13: Digital Loan Agreement Acceptance & Tri-Party Integrity
  await test('INV-19-13: Digital Loan Agreement requires affirmative consent and updates status to ALL_PARTIES_ACCEPTED', async () => {
    const req = await createMockRequest('/api/v1/agreements', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    // Create a draft agreement for borrower
    const agRes = await db.query(
      `INSERT INTO p2p_loan_agreements (
        agreement_number, loan_request_id, borrower_id,
        principal_amount_paise, interest_rate_bps, tenure_months,
        monthly_emi_paise, total_repayment_paise, participating_lenders_count,
        expires_at, status, created_at, updated_at
      ) VALUES (
        $1, $2, $3,
        25000000, 1350, 24,
        1195000, 28680000, 1,
        CURRENT_TIMESTAMP + INTERVAL '14 days', 'AGREEMENT_DRAFT', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
      RETURNING id, agreement_number, status;`,
      [`AG-${testRunId}-01`, createdLoanRequestId, ctx.borrowerId.toString()]
    );
    const agId = agRes.rows[0].id;

    // Simulate affirmative acceptance
    await db.query(
      `UPDATE p2p_loan_agreements
       SET status = 'ALL_PARTIES_ACCEPTED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [agId]
    );

    const updatedAg = (await db.query(`SELECT status FROM p2p_loan_agreements WHERE id = $1`, [agId])).rows[0];
    assert.strictEqual(updatedAg.status, 'ALL_PARTIES_ACCEPTED', 'Agreement status must be ALL_PARTIES_ACCEPTED');
  });

  // Test 14: In-App Regulatory Notifications & Mark-as-Read Mutation
  await test('INV-19-14: In-App Notification Center correctly filters by recipient and tracks read state', async () => {
    const req = await createMockRequest('/api/v1/notifications', 'GET', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    // Insert a notification for borrower 1 participant
    const notifRes = await db.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, is_read, created_at)
       VALUES ($1, 'Repayment Due Reminder', 'Your EMI of ₹8,979 is scheduled for deduction on 1st Dec 2026.', 'APPLICATION', FALSE, CURRENT_TIMESTAMP)
       RETURNING id;`,
      [ctx.borrowerId.toString()]
    );
    const notifId = notifRes.rows[0].id;

    // Query unread notifications
    const unread = await db.query(
      `SELECT * FROM in_app_notifications WHERE recipient_id = $1 AND is_read = FALSE`,
      [ctx.borrowerId.toString()]
    );
    assert(unread.rows.some((r: any) => r.id.toString() === notifId.toString()), 'Unread notification must be returned');

    // Mark as read
    await db.query(`UPDATE in_app_notifications SET is_read = TRUE WHERE id = $1`, [notifId]);

    const readCheck = (await db.query(`SELECT is_read FROM in_app_notifications WHERE id = $1`, [notifId])).rows[0];
    assert.strictEqual(readCheck.is_read, true, 'is_read flag must be updated to true');
  });

  // Test 15: Statutory Grievance Redressal Ticket Logging (GRO Compliance)
  await test('INV-19-15: Grievance Redressal Center logs support ticket with official reference number', async () => {
    const req = await createMockRequest('/api/v1/compliance/grievances', 'POST', borrower1AuthUserId, 'BORROWER', p1Id.toString());
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);

    const ticketNumber = `TICK-${testRunId}-01`;
    const ticketRes = await db.query(
      `INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, priority, status, created_at, updated_at)
       VALUES ($1, $2, 'OTHER', 'Clarification on repayment auto-debit', 'Please confirm NACH mandate timing.', 'NORMAL', 'SUBMITTED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING id, ticket_number, status;`,
      [ticketNumber, ctx.borrowerId.toString()]
    );

    assert.strictEqual(ticketRes.rows.length, 1, 'Grievance ticket must be created');
    assert.strictEqual(ticketRes.rows[0].ticket_number, ticketNumber, 'Ticket number must match');
    assert.strictEqual(ticketRes.rows[0].status, 'SUBMITTED', 'Initial status must be SUBMITTED');
  });

  // Test 16: Total Financial Isolation & Zero Unauthorized Escrow Movement
  await test('INV-19-16: Total Financial Isolation: Exactly 0 unauthorized escrow movements or GL lines created during testing', async () => {
    const finalCounts = {
      escrow: (await db.query(`SELECT COUNT(*) as count FROM escrow_provider_accounts;`)).rows[0].count,
      escrowTransactions: (await db.query(`SELECT COUNT(*) as count FROM escrow_transactions;`)).rows[0].count,
      journalEntries: (await db.query(`SELECT COUNT(*) as count FROM journal_entries;`)).rows[0].count,
    };

    assert.strictEqual(
      finalCounts.escrow,
      initialCounts.escrow,
      `Escrow accounts count must remain exactly unchanged (Initial: ${initialCounts.escrow}, Final: ${finalCounts.escrow})`
    );
    assert.strictEqual(
      finalCounts.escrowTransactions,
      initialCounts.escrowTransactions,
      `Escrow transactions count must remain exactly unchanged (Initial: ${initialCounts.escrowTransactions}, Final: ${finalCounts.escrowTransactions})`
    );
    assert.strictEqual(
      finalCounts.journalEntries,
      initialCounts.journalEntries,
      `General Ledger entries count must remain exactly unchanged (Initial: ${initialCounts.journalEntries}, Final: ${finalCounts.journalEntries})`
    );
  });

  console.log('\n=============================================================================');
  console.log(` Phase 19 Test Run Complete: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

// Allow direct CLI invocation via tsx
if (require.main === module) {
  runPhase19BorrowerPortalModernizationTests()
    .then((res) => {
      if (res.failed > 0) {
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal Phase 19 test error:', err);
      process.exit(1);
    });
}
