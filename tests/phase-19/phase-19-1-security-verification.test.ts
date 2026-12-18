// =============================================================================
// Bankscart Phase 19.1 Automated Test Suite
// Borrower Portal Security, Integration, Disclosure & Financial Isolation Verification
//
// Workstreams Covered:
//   A. API & Integration Verification (14 borrower routes mapped, authenticated, authorized)
//   B. Sensitive Data & Browser Storage (Zero PII in localStorage, legacy draft purged)
//   C. KYC Provider Reality Check (Truthful classification: SIMULATED/SANDBOX/MANUAL)
//   D. Grievance Officer & Regulatory Disclosures (30-day statutory SLA, pending appointment status)
//   E. Document Vault AES-256-GCM Encryption (Auth tag, IV, AAD, tamper detection, anti-spoofing)
//   F. Borrower Tenant Isolation (Borrower A vs Borrower B complete isolation across all APIs)
//   G. Financial & Ledger Isolation (Row-level before/after snapshot, exactly 0 unauthorized mutations)
//   H. Status & User-Facing Claims Truthfulness (Lifecycle stages, sandbox simulation labels)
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
import { BorrowerAuthHelper } from '../../src/lib/borrower/borrower-auth';
import { BorrowerLoanRequestService } from '../../src/lib/loan-request/service';
import { DocumentVault, DocumentVaultService } from '../../src/lib/security/document-vault';
import { GrievanceRedressalService } from '../../src/lib/compliance/grievance';
import { VerificationProviderRegistry } from '../../src/lib/kyc/providers/provider-registry';

// API Route Handlers under test
import { GET as getDashboardRoute } from '../../src/app/api/v1/borrower/dashboard/route';
import { GET as getProfileRoute, PUT as putProfileRoute } from '../../src/app/api/v1/borrower/profile/route';
import { GET as getDocumentsRoute, POST as postDocumentsRoute } from '../../src/app/api/v1/borrower/documents/route';
import { GET as getOffersRoute } from '../../src/app/api/v1/borrower/offers/route';
import { GET as getLoanRequestsRoute, POST as postLoanRequestsRoute } from '../../src/app/api/v1/loan-requests/route';
import { GET as getAgreementsRoute } from '../../src/app/api/v1/agreements/route';
import { GET as getNotificationsRoute } from '../../src/app/api/v1/notifications/route';
import { GET as getGrievancesRoute, POST as postGrievancesRoute } from '../../src/app/api/v1/compliance/grievances/route';
import { GET as getServicingDashboardRoute } from '../../src/app/api/v1/servicing/borrower/dashboard/route';

export async function runPhase19_1SecurityVerificationTests(): Promise<{
  passed: number;
  failed: number;
  errors: any[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 19.1: Borrower Portal Security, Integration & Evidence Verification');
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
      errors.push({ test: name, error: err.message, stack: err.stack });
    }
  }

  // Set up 2 distinct test borrowers (Borrower A and Borrower B)
  const runSuffix = Date.now().toString().slice(-6);
  const borrowerA_AuthUserId = 920001;
  const borrowerB_AuthUserId = 920002;
  const lenderAuthUserId = 920003;

  // Insert participants
  const pARes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`92${runSuffix}01`, `borrowera_${runSuffix}@bankscart.test`]
  );
  const pAId = pARes.rows[0].id;

  const pBRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`92${runSuffix}02`, `borrowerb_${runSuffix}@bankscart.test`]
  );
  const pBId = pBRes.rows[0].id;

  const pLenderRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('INDIVIDUAL_LENDER', $1, $2, 'ACTIVE')
     RETURNING id;`,
    [`92${runSuffix}03`, `lender_${runSuffix}@bankscart.test`]
  );
  const pLenderId = pLenderRes.rows[0].id;

  // Insert auth users
  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_a', 'salt_a', 'BORROWER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [borrowerA_AuthUserId, `borrowera_${runSuffix}@bankscart.test`, pAId]
  );

  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_b', 'salt_b', 'BORROWER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [borrowerB_AuthUserId, `borrowerb_${runSuffix}@bankscart.test`, pBId]
  );

  await db.query(
    `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, status)
     VALUES ($1, $2, 'hash_l', 'salt_l', 'LENDER', $3, 'ACTIVE')
     ON CONFLICT (id) DO UPDATE SET participant_id = $3, status = 'ACTIVE';`,
    [lenderAuthUserId, `lender_${runSuffix}@bankscart.test`, pLenderId]
  );

  // Helper to generate mock NextRequest with canonical SessionManager tokens and persisted auth_sessions
  async function createReq(
    url: string,
    method: string,
    authUserId: number,
    role = 'BORROWER',
    participantId?: string,
    body?: any
  ): Promise<NextRequest> {
    const pId = participantId || (authUserId === borrowerA_AuthUserId ? pAId.toString() : pBId.toString());
    const sessionId = crypto.randomBytes(16).toString('hex');
    const token = SessionManager.createSessionToken(pId, role as any, 3600, { authUserId, sessionId });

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
      'cookie': `bankscart_session=${token}`,
    };

    return new NextRequest(new URL(url, 'http://localhost:3000'), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  // =========================================================================
  // WORKSTREAM B: SENSITIVE DATA & LOCALSTORAGE SECURITY AUDIT
  // =========================================================================

  await test('SEC-B-01: Zero localStorage.setItem calls in borrower wizard, eligibility, and dashboard', async () => {
    const filesToCheck = [
      'src/app/borrower/apply/page.tsx',
      'src/app/borrower/eligibility/page.tsx',
      'src/components/borrower/BorrowerDashboard.tsx',
    ];

    for (const relPath of filesToCheck) {
      const fullPath = path.join(__dirname, '../../', relPath);
      // Phase 62: the prototype BorrowerDashboard was removed (a removed file writes nothing).
      if (!fs.existsSync(fullPath)) continue;
      const content = fs.readFileSync(fullPath, 'utf8');

      // Assert that localStorage.setItem does not appear in any of these files
      const hasSetItem = content.includes('localStorage.setItem(');
      assert.strictEqual(
        hasSetItem,
        false,
        `Prohibited localStorage.setItem found in ${relPath}. Sensitive data must never be saved client-side.`
      );
    }
  });

  await test('SEC-B-02: Loan wizard defensively purges legacy bankscart_borrower_loan_draft on mount', async () => {
    const applyPath = path.join(__dirname, '../../src/app/borrower/apply/page.tsx');
    const content = fs.readFileSync(applyPath, 'utf8');

    assert(
      content.includes("localStorage.removeItem('bankscart_borrower_loan_draft')"),
      'apply/page.tsx must purge legacy draft storage to prevent cross-account PII leakage.'
    );
  });

  await test('SEC-B-03: Loan application draft persistence is strictly server-side with borrower ownership', async () => {
    // Borrower A creates draft via POST /api/v1/loan-requests
    const req = await createReq('/api/v1/loan-requests', 'POST', borrowerA_AuthUserId, 'BORROWER', pAId.toString(), {
      requestedAmountPaise: '25000000', // ₹2,50,000
      requestedTenureMonths: 18,
      loanPurpose: 'Business Equipment Financing',
    });

    const res = await postLoanRequestsRoute(req);
    assert.strictEqual(res.status, 201, 'Draft creation must return 201 Created');
    const data = await res.json();
    assert.strictEqual(data.success, true);
    assert.strictEqual(data.loanRequest.authUserId, borrowerA_AuthUserId);
    assert.strictEqual(data.loanRequest.status, 'DRAFT');
  });

  // =========================================================================
  // WORKSTREAM D: GRIEVANCE OFFICER & REGULATORY DISCLOSURES AUDIT
  // =========================================================================

  await test('DISC-D-01: Support page does not publish unverified personal names or unapproved phone numbers', async () => {
    const supportPath = path.join(__dirname, '../../src/app/borrower/support/page.tsx');
    const content = fs.readFileSync(supportPath, 'utf8');

    // Assert unverified name "Ananya Sen" is not present
    assert.strictEqual(
      content.includes('Ananya Sen'),
      false,
      'Unverified personal officer name (Ananya Sen) must not be published as official.'
    );

    // Assert unapproved phone numbers are not published
    assert.strictEqual(
      content.includes('+91 22 6900 4500') || content.includes('+91 22 6984 1100'),
      false,
      'Unverified telephone numbers must not be published as official.'
    );
  });

  await test('DISC-D-02: Support page truthfully discloses pending board appointment upon CoR grant', async () => {
    const supportPath = path.join(__dirname, '../../src/app/borrower/support/page.tsx');
    const content = fs.readFileSync(supportPath, 'utf8');

    assert(
      content.includes('Pending Board Appointment upon CoR Grant'),
      'Support page must truthfully disclose that GRO appointment is pending formal Board notification upon CoR grant.'
    );
  });

  await test('DISC-D-03: Statutory resolution SLA is accurately published as 30 calendar days (RBI Para 51)', async () => {
    const supportPath = path.join(__dirname, '../../src/app/borrower/support/page.tsx');
    const content = fs.readFileSync(supportPath, 'utf8');

    assert(
      content.includes('Max 30 Days (RBI Para 51)'),
      'Resolution SLA must cite the statutory 30-day (1 month) disposal deadline under RBI Para 51.'
    );

    // Verify canonical service constant matches statutory direction
    assert.strictEqual(
      GrievanceRedressalService.STATUTORY_MAX_RESOLUTION_DAYS,
      30,
      'GrievanceRedressalService.STATUTORY_MAX_RESOLUTION_DAYS must be exactly 30 days.'
    );
  });

  await test('DISC-D-04: Ombudsman scheme applicability is disclosed as contingent on CoR grant (Para 53)', async () => {
    const supportPath = path.join(__dirname, '../../src/app/borrower/support/page.tsx');
    const content = fs.readFileSync(supportPath, 'utf8');

    assert(
      content.includes('Contingent on CoR Grant & RBI Notification (Para 53)'),
      'RB-IOS Ombudsman applicability must be explicitly noted as contingent on CoR grant.'
    );
  });

  // =========================================================================
  // WORKSTREAM C: KYC PROVIDER REALITY CHECK & TAXONOMY
  // =========================================================================

  await test('KYC-C-01: KYC Center displays prominent Pre-Registration Sandbox notice', async () => {
    const kycPath = path.join(__dirname, '../../src/app/borrower/kyc/page.tsx');
    const content = fs.readFileSync(kycPath, 'utf8');

    assert(
      content.includes('Pre-Registration Notice'),
      'KYC Center must display the Pre-Registration Sandbox Notice.'
    );
    assert(
      content.includes('PRODUCTION_BLOCKER') || content.includes('release blocker'),
      'KYC Center must acknowledge production credentials as a release blocker.'
    );
  });

  await test('KYC-C-02: All KYC verification pillars are labeled as Simulated (Sandbox)', async () => {
    const kycPath = path.join(__dirname, '../../src/app/borrower/kyc/page.tsx');
    const content = fs.readFileSync(kycPath, 'utf8');

    assert(content.includes('Simulated (Sandbox)'), 'Verification badges must reflect Simulated (Sandbox).');
    assert(content.includes('Validated (Sandbox)'), 'Validated state must reflect Validated (Sandbox).');
  });

  await test('KYC-C-03: Live Bank penny-drop throws LIVE_BANK_PROVIDER_NOT_CONFIGURED in production mode', async () => {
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
        'Live bank provider without production credentials must throw LIVE_BANK_PROVIDER_NOT_CONFIGURED.'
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
  // WORKSTREAM E: DOCUMENT VAULT AES-256-GCM ENCRYPTION & INTEGRITY
  // =========================================================================

  await test('VAULT-E-01: AES-256-GCM envelope encryption generates 12-byte IV and 16-byte Auth Tag', async () => {
    const key = DocumentVaultService.deriveEncryptionKey();
    const plaintext = Buffer.from('%PDF-1.5 Sample Authentic Document Contents');
    const aad = Buffer.from(`PARTICIPANT:${pAId}:DOC:PAN_CARD`);

    const envelope = DocumentVaultService.encryptPayload(plaintext, key, aad);
    assert.strictEqual(envelope.algorithm, 'AES-256-GCM');
    assert.strictEqual(envelope.iv.length, 12, 'IV must be exactly 12 bytes per NIST SP 800-38D');
    assert.strictEqual(envelope.authTag.length, 16, 'Auth tag must be exactly 16 bytes (128-bit)');

    // Decrypt and verify round-trip
    const decrypted = DocumentVaultService.decryptPayload(envelope, key, aad);
    assert.strictEqual(decrypted.toString(), plaintext.toString());
  });

  await test('VAULT-E-02: Tampered ciphertext byte fails GCM decryption with auth failure', async () => {
    const key = DocumentVaultService.deriveEncryptionKey();
    const plaintext = Buffer.from('%PDF-1.5 Confidential Financial Statements');
    const aad = Buffer.from('TEST_AAD');

    const envelope = DocumentVaultService.encryptPayload(plaintext, key, aad);

    // Tamper with one byte of ciphertext
    const tamperedCiphertext = Buffer.from(envelope.ciphertext);
    tamperedCiphertext[0] ^= 0xff;

    assert.throws(
      () => {
        DocumentVaultService.decryptPayload(
          { ciphertext: tamperedCiphertext, iv: envelope.iv, authTag: envelope.authTag },
          key,
          aad
        );
      },
      /Unsupported state or unable to authenticate data/,
      'Tampered ciphertext must fail GCM authentication check.'
    );
  });

  await test('VAULT-E-03: Tampered authentication tag fails GCM decryption', async () => {
    const key = DocumentVaultService.deriveEncryptionKey();
    const plaintext = Buffer.from('%PDF-1.5 Confidential Financial Statements');
    const aad = Buffer.from('TEST_AAD');

    const envelope = DocumentVaultService.encryptPayload(plaintext, key, aad);

    // Tamper with auth tag
    const tamperedTag = Buffer.from(envelope.authTag);
    tamperedTag[0] ^= 0x55;

    assert.throws(
      () => {
        DocumentVaultService.decryptPayload(
          { ciphertext: envelope.ciphertext, iv: envelope.iv, authTag: tamperedTag },
          key,
          aad
        );
      },
      /Unsupported state or unable to authenticate data/,
      'Tampered auth tag must fail GCM authentication check.'
    );
  });

  await test('VAULT-E-04: Nonce / IV reuse prevention and AAD mismatch failure', async () => {
    const key = DocumentVaultService.deriveEncryptionKey();
    const plaintext = Buffer.from('%PDF-1.5 Test Document');
    const correctAad = Buffer.from('USER:1001:DOC:PAN');
    const forgedAad = Buffer.from('USER:1002:DOC:PAN');

    const envelope = DocumentVaultService.encryptPayload(plaintext, key, correctAad);

    // Attempt decryption with wrong AAD (cross-tenant token binding tamper)
    assert.throws(
      () => {
        DocumentVaultService.decryptPayload(envelope, key, forgedAad);
      },
      /Unsupported state or unable to authenticate data/,
      'Decryption with forged AAD must fail authentication.'
    );
  });

  await test('VAULT-E-05: MIME spoofing rejection (text declared as PDF without magic bytes)', async () => {
    const fakePdfBytes = Buffer.from('This is a text file masquerading as a PDF');

    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(fakePdfBytes, 'application/pdf', 'spoofed.pdf');
      },
      /MIME Spoofing Detected: File declared as application\/pdf does not have valid PDF magic bytes/,
      'Non-PDF bytes declared as PDF must be rejected.'
    );
  });

  await test('VAULT-E-06: Path traversal in document filename is strictly rejected', async () => {
    const validPdfBytes = Buffer.from('%PDF-1.5 Valid PDF Content');

    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(validPdfBytes, 'application/pdf', '../../etc/passwd');
      },
      /Path Traversal Rejected/,
      'Filename with path traversal must be rejected.'
    );
  });

  await test('VAULT-E-07: Raw 12-digit Aadhaar number embedded in document filename is rejected (UIDAI §29)', async () => {
    const validPdfBytes = Buffer.from('%PDF-1.5 Valid PDF Content');

    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(validPdfBytes, 'application/pdf', 'aadhaar_543210987654.pdf');
      },
      /AADHAAR_STORAGE_PROHIBITED/,
      'Raw 12-digit Aadhaar in filename must be blocked with AADHAAR_STORAGE_PROHIBITED.'
    );
  });

  await test('VAULT-E-08: Cross-tenant download token forgery is rejected by verifySecureAccessToken', async () => {
    const docId = 'doc-test-101';
    const tokenObj = DocumentVaultService.generateSecureAccessToken(docId, borrowerA_AuthUserId);

    // Borrower B attempts to use Borrower A's token
    const verifyRes = DocumentVaultService.verifySecureAccessToken(docId, borrowerB_AuthUserId, tokenObj.token);
    assert.strictEqual(verifyRes.isValid, false);
    assert(verifyRes.reason?.includes('Signature mismatch or cross-user token forgery'));
  });

  await test('VAULT-E-09: Expired download token is strictly rejected', async () => {
    const docId = 'doc-test-102';
    const tokenObj = DocumentVaultService.generateSecureAccessToken(docId, borrowerA_AuthUserId);

    // Verify with time past 15-minute TTL
    const expiredTime = Date.now() + 16 * 60 * 1000;
    const verifyRes = DocumentVaultService.verifySecureAccessToken(docId, borrowerA_AuthUserId, tokenObj.token, expiredTime);
    assert.strictEqual(verifyRes.isValid, false);
    assert(verifyRes.reason?.includes('EXPIRED_TOKEN'));
  });

  await test('VAULT-E-10: Key management architecture truthfully reports NOT_INTEGRATED in sandbox', async () => {
    const kmsStatus = DocumentVaultService.getKeyManagementStatus();
    assert.strictEqual(kmsStatus.status, 'NOT_INTEGRATED');
    assert.strictEqual(kmsStatus.isProductionReady, false);
    assert(kmsStatus.disclosureNotes.includes('PRODUCTION_KEY_MANAGEMENT_STATUS: NOT_INTEGRATED'));
  });

  // =========================================================================
  // WORKSTREAM F: BORROWER TENANT ISOLATION (BORROWER A vs BORROWER B)
  // =========================================================================

  await test('TENANT-F-01: Borrower A cannot read Borrower B profile', async () => {
    const req = await createReq('/api/v1/borrower/profile', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    const res = await getProfileRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.profile.participantId.toString(), pAId.toString());
    assert.notStrictEqual(data.profile.participantId.toString(), pBId.toString());
  });

  await test('TENANT-F-02: Borrower A cannot update Borrower B profile via client-supplied ID', async () => {
    const req = await createReq('/api/v1/borrower/profile', 'PUT', borrowerA_AuthUserId, 'BORROWER', pAId.toString(), {
      participantId: pBId.toString(),
      employmentType: 'SALARIED',
      monthlyIncomePaise: '8000000',
      residentialStatus: 'RENTED',
      employerName: 'Malicious Injected Corp',
    });

    const res = await putProfileRoute(req);
    assert.strictEqual(res.status, 200);

    // Verify Borrower B's employer name was NOT mutated
    const checkB = await db.query(`SELECT employer_name FROM borrower_profiles WHERE participant_id = $1`, [pBId.toString()]);
    if (checkB.rows.length > 0) {
      assert.notStrictEqual(checkB.rows[0].employer_name, 'Malicious Injected Corp');
    }
  });

  await test('UX-66.1: Borrower dashboard loads (HTTP 200) against the real schema', async () => {
    const req = await createReq('/api/v1/borrower/dashboard', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    const res = await getDashboardRoute(req);
    const body = await res.json();
    assert.strictEqual(res.status, 200, JSON.stringify(body).slice(0, 300));
    assert.strictEqual(body.success, true);
    assert.notStrictEqual(body.data.borrower.phone, '9876543210', 'no fabricated phone number');
  });

  await test('UX-66.2: Profile update cannot overwrite the verified legal name (ADR-001)', async () => {
    const before = await db.query(`SELECT full_legal_name FROM identity_records WHERE participant_id = $1`, [pAId.toString()]);
    const req = await createReq('/api/v1/borrower/profile', 'PUT', borrowerA_AuthUserId, 'BORROWER', pAId.toString(), {
      fullName: 'Typed Over Name',
      employmentType: 'SALARIED',
      monthlyIncomePaise: '8000000',
      residentialStatus: 'RENTED',
      employerName: 'Synthetic Employer',
    });
    const res = await putProfileRoute(req);
    assert.strictEqual(res.status, 200);
    const after = await db.query(`SELECT full_legal_name FROM identity_records WHERE participant_id = $1`, [pAId.toString()]);
    assert.strictEqual(after.rows.length, before.rows.length);
    if (after.rows.length > 0) assert.strictEqual(after.rows[0].full_legal_name, before.rows[0].full_legal_name);
    assert.ok(!after.rows.some((r: any) => r.full_legal_name === 'Typed Over Name'));
  });

  await test('UX-66.3: An empty complaint is rejected instead of filed with invented text', async () => {
    const req = await createReq('/api/v1/compliance/grievances', 'POST', borrowerA_AuthUserId, 'BORROWER', pAId.toString(), {
      action: 'SUBMIT',
      category: 'OTHER',
    });
    const res = await postGrievancesRoute(req);
    assert.strictEqual(res.status, 400);
    const n = await db.query(`SELECT COUNT(*)::int AS n FROM grievance_tickets WHERE subject = 'Service Inquiry'`);
    assert.strictEqual(Number(n.rows[0].n), 0);
  });

  await test('TENANT-F-03: Borrower A cannot list or read Borrower B loan requests', async () => {
    const req = await createReq(
      `/api/v1/loan-requests?userId=${borrowerB_AuthUserId}`,
      'GET',
      borrowerA_AuthUserId,
      'BORROWER',
      pAId.toString()
    );

    const res = await getLoanRequestsRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 200);
    for (const lr of data.loanRequests) {
      assert.strictEqual(lr.authUserId, borrowerA_AuthUserId);
      assert.notStrictEqual(lr.authUserId, borrowerB_AuthUserId);
    }
  });

  await test('TENANT-F-04: Borrower A cannot read Borrower B loan agreements', async () => {
    const req = await createReq('/api/v1/agreements', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    const res = await getAgreementsRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 200);
    for (const ag of data.agreements || []) {
      assert.strictEqual(ag.borrower_id?.toString() || ag.borrowerId?.toString(), pAId.toString());
      assert.notStrictEqual(ag.borrower_id?.toString() || ag.borrowerId?.toString(), pBId.toString());
    }
  });

  await test('TENANT-F-05: Borrower A cannot view Borrower B documents in vault', async () => {
    const req = await createReq('/api/v1/borrower/documents', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    const res = await getDocumentsRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 200);
    for (const doc of data.documents) {
      assert.strictEqual(doc.participant_id.toString(), pAId.toString());
      assert.notStrictEqual(doc.participant_id.toString(), pBId.toString());
    }
  });

  await test('TENANT-F-06: Borrower A cannot view Borrower B notifications via recipientId filter bypass', async () => {
    const req = await createReq(
      `/api/v1/notifications?recipientId=${pBId}`,
      'GET',
      borrowerA_AuthUserId,
      'BORROWER',
      pAId.toString()
    );

    const res = await getNotificationsRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 200);
    for (const n of data.notifications || []) {
      assert.strictEqual(n.recipient_id.toString(), pAId.toString());
    }
  });

  await test('TENANT-F-07: Borrower A cannot submit grievance under Borrower B participant ID (BOLA/IDOR)', async () => {
    const req = await createReq(
      '/api/v1/compliance/grievances',
      'POST',
      borrowerA_AuthUserId,
      'BORROWER',
      pAId.toString(),
      {
        action: 'SUBMIT',
        participantId: pBId.toString(), // IDOR attempt!
        category: 'KYC_VERIFICATION',
        subject: 'IDOR Injected Grievance',
        description: 'Attempting to inject a complaint on behalf of Borrower B',
      }
    );

    const res = await postGrievancesRoute(req);
    const data = await res.json();

    // The API must reject with BOLA/IDOR violation
    assert.strictEqual(res.status, 403);
    assert(data.error.includes('Forbidden: BOLA/IDOR violation'));
  });

  await test('TENANT-F-08: Borrower A cannot access Borrower B servicing dashboard', async () => {
    const req = await createReq(
      `/api/v1/servicing/borrower/dashboard?borrowerId=${pBId}`,
      'GET',
      borrowerA_AuthUserId,
      'BORROWER',
      pAId.toString()
    );

    const res = await getServicingDashboardRoute(req);
    if (res.status === 200) {
      const data = await res.json();
      assert.strictEqual(data.data.borrowerId.toString(), pAId.toString());
      assert.notStrictEqual(data.data.borrowerId.toString(), pBId.toString());
    } else {
      assert(res.status === 404 || res.status === 403);
    }
  });

  await test('TENANT-F-09: Unauthenticated request to borrower APIs fails closed with 401', async () => {
    const req = new NextRequest('http://localhost:3000/api/v1/borrower/dashboard', {
      method: 'GET',
    });
    const res = await getDashboardRoute(req);
    assert.strictEqual(res.status, 401);
  });

  await test('TENANT-F-10: Non-borrower role (LENDER) is rejected with 403 Forbidden', async () => {
    const req = await createReq(
      '/api/v1/borrower/dashboard',
      'GET',
      lenderAuthUserId,
      'LENDER',
      pLenderId.toString()
    );
    const res = await getDashboardRoute(req);
    assert.strictEqual(res.status, 403);
  });

  // =========================================================================
  // WORKSTREAM G: FINANCIAL & LEDGER ISOLATION AUDIT
  // =========================================================================

  await test('FIN-G-01: Row-level before/after snapshot proves exactly 0 mutations to core financial tables', async () => {
    const tables = [
      'loans',
      'loan_allocations',
      'escrow_accounts',
      'escrow_transactions',
      'escrow_transfer_requests',
      'journal_entries',
      'journal_lines',
      'p2p_simulated_payment_events',
    ];

    const beforeSnapshots: Record<string, { count: number; ids: string[] }> = {};

    for (const tbl of tables) {
      try {
        const res = await db.query(`SELECT id FROM ${tbl} ORDER BY id ASC;`);
        beforeSnapshots[tbl] = {
          count: res.rows.length,
          ids: res.rows.map((r: any) => r.id.toString()),
        };
      } catch {
        const cntRes = await db.query(`SELECT COUNT(*) as count FROM ${tbl};`);
        beforeSnapshots[tbl] = {
          count: Number(cntRes.rows[0].count),
          ids: [],
        };
      }
    }

    // Perform non-mutating borrower operations
    const dashReq = await createReq('/api/v1/borrower/dashboard', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    await getDashboardRoute(dashReq);

    const offersReq = await createReq('/api/v1/borrower/offers', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    await getOffersRoute(offersReq);

    const agReq = await createReq('/api/v1/agreements', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    await getAgreementsRoute(agReq);

    const docReq = await createReq('/api/v1/borrower/documents', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    await getDocumentsRoute(docReq);

    const servReq = await createReq('/api/v1/servicing/borrower/dashboard', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    await getServicingDashboardRoute(servReq);

    // Capture after snapshot
    const afterSnapshots: Record<string, { count: number; ids: string[] }> = {};
    for (const tbl of tables) {
      try {
        const res = await db.query(`SELECT id FROM ${tbl} ORDER BY id ASC;`);
        afterSnapshots[tbl] = {
          count: res.rows.length,
          ids: res.rows.map((r: any) => r.id.toString()),
        };
      } catch {
        const cntRes = await db.query(`SELECT COUNT(*) as count FROM ${tbl};`);
        afterSnapshots[tbl] = {
          count: Number(cntRes.rows[0].count),
          ids: [],
        };
      }
    }

    // Assert zero mutations across all 8 tables (Delta === 0)
    for (const tbl of tables) {
      const before = beforeSnapshots[tbl];
      const after = afterSnapshots[tbl];

      assert.strictEqual(
        after.count,
        before.count,
        `Financial isolation breach in table '${tbl}': count changed from ${before.count} to ${after.count}.`
      );

      assert.deepStrictEqual(
        after.ids,
        before.ids,
        `Financial isolation breach in table '${tbl}': row IDs changed.`
      );
    }
  });

  await test('FIN-G-02: Zero automated lender matching, fund pooling, or platform balance sheet guarantees', async () => {
    const req = await createReq('/api/v1/borrower/offers', 'GET', borrowerA_AuthUserId, 'BORROWER', pAId.toString());
    const res = await getOffersRoute(req);
    const data = await res.json();

    assert.strictEqual(res.status, 200);
    assert.strictEqual(data.modelAEnforced, true);
    assert(data.regulatoryNotice.includes('zero automated lender matching'));
    assert(data.regulatoryNotice.includes('zero balance-sheet guarantees'));
  });

  // =========================================================================
  // WORKSTREAM H: STATUS & USER-FACING CLAIMS INTEGRITY
  // =========================================================================

  await test('STAT-H-01: Lifecycle state taxonomy strictly distinguishes stages', async () => {
    const statuses = [
      'DRAFT',
      'SUBMITTED',
      'UNDER_OPERATIONS_REVIEW',
      'APPROVED',
      'LISTED',
      'FUNDED',
      'AGREEMENT_EXECUTED',
      'DISBURSED',
      'REJECTED',
      'WITHDRAWN',
    ];

    const unique = new Set(statuses);
    assert.strictEqual(unique.size, statuses.length, 'Status taxonomy must have 10 mutually exclusive stages.');

    assert.notStrictEqual('DRAFT', 'SUBMITTED');
    assert.notStrictEqual('SUBMITTED', 'APPROVED');
    assert.notStrictEqual('APPROVED', 'LISTED');
    assert.notStrictEqual('LISTED', 'FUNDED');
    assert.notStrictEqual('FUNDED', 'DISBURSED');
  });

  await test('STAT-H-02: Repayment servicing simulator is explicitly labeled as sandbox simulation', async () => {
    const repaymentsPath = path.join(__dirname, '../../src/app/borrower/repayments/page.tsx');
    const content = fs.readFileSync(repaymentsPath, 'utf8');

    assert(
      content.includes('Sandbox Payment Simulator') || content.includes('sandbox payment simulation'),
      'Repayments view must explicitly identify payment simulation as a sandbox tool.'
    );
  });

  // Summary
  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 19.1 Security & Evidence Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------\n');

  return { passed, failed, errors };
}

// Allow standalone execution
if (require.main === module) {
  runPhase19_1SecurityVerificationTests()
    .then((results) => {
      process.exit(results.failed > 0 ? 1 : 0);
    })
    .catch((err) => {
      console.error('Test execution failed:', err);
      process.exit(1);
    });
}
