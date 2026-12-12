// =============================================================================
// Phase 18.1: Independent Security, Privacy & Verification Integrity Test Suite
// Repository: lendenclub-p2p-platform
// Focus Areas:
//   1. Aadhaar Privacy Boundary (UIDAI §29 Strict Enforcement & Adversarial Payloads)
//   2. Maker-Checker Authorization, Dual Control & Concurrency Integrity
//   3. Verification State Integrity & Tamper-Resistance (No Status Downgrades)
//   4. Sensitive Data Leakage & Cryptographic Envelope Protection
//   5. Document Upload Security (Magic Bytes, MIME Spoofing & Path Traversal)
//   6. Consent Lifecycle (Affirmative Grant, Withdrawal & Statutory Gates)
//   7. Concurrency, Race Condition & Idempotency Testing
//   8. Financial Ledger & Escrow Zero-Mutation Proof
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { getDb, DatabaseClient } from '@/db/client';
import { SessionManager } from '@/lib/auth/session';
import { SecurityCrypto } from '@/lib/security/crypto';
import { VerificationService } from '@/lib/kyc/verification-service';
import { AadhaarDigilockerAdapter } from '@/lib/kyc/adapters/aadhaar-adapter';
import { DocumentVaultService } from '@/lib/security/document-vault';
import { SandboxDocumentProvider } from '@/lib/kyc/providers/sandbox-document-provider';
import { ConsentManagementService } from '@/lib/consent/manager';
import { OnboardingService } from '@/lib/onboarding/onboarding-service';
import { POST as postPan } from '@/app/api/v1/onboarding/verification/pan/route';
import { POST as postBank } from '@/app/api/v1/onboarding/verification/bank/route';
import { POST as postCkyc } from '@/app/api/v1/onboarding/verification/ckyc/route';
import { POST as postConsent, DELETE as deleteConsent } from '@/app/api/v1/onboarding/verification/consent/route';
import { POST as postRetry } from '@/app/api/v1/onboarding/verification/retry/route';
import { POST as postReview } from '@/app/api/v1/onboarding/verification/review/route';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(url: string, method: string, options: { token?: string; body?: any; headers?: Record<string, string> } = {}): NextRequest {
  const headers = new Headers({
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  });

  if (options.token) {
    headers.set('authorization', `Bearer ${options.token}`);
    headers.set('Cookie', `p2p_session=${options.token}; csrf_token=mock-csrf-token`);
    headers.set('x-csrf-token', 'mock-csrf-token');
  }

  const init: RequestInit = {
    method,
    headers,
  };

  if (options.body && method !== 'GET' && method !== 'HEAD') {
    init.body = JSON.stringify(options.body);
  }

  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), init as any);
}

export async function runPhase18_1IndependentSecurityAuditTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const test = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      errors.push(`${name}: ${err.message}`);
      console.error(`  [FAIL] ${name}: ${err.message}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 18.1: Independent Security, Privacy & Verification Integrity Suite');
  console.log('=============================================================================');

  const db: DatabaseClient = await getDb();

  // Helper to insert test auth users
  const createTestUser = async (email: string, role: string, fullName: string) => {
    const userRes = await db.query<any>(
      `INSERT INTO auth_users (email, role, password_hash, password_salt, email_verified)
       VALUES ($1, $2, 'hash_scrypt_dummy', 'salt_dummy_16bytes', TRUE)
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role
       RETURNING id;`,
      [email, role]
    );
    const userId = userRes.rows[0].id;

    const partRes = await db.query<any>(
      `INSERT INTO participants (participant_type, status, email, mobile_number)
       VALUES ($1, 'ACTIVE', $2, $3)
       RETURNING id;`,
      [role === 'LENDER' ? 'INDIVIDUAL_LENDER' : 'BORROWER', email, `+9198${Math.floor(10000000 + Math.random() * 90000000)}`]
    );
    const participantId = partRes.rows[0].id;

    await db.query(`UPDATE auth_users SET participant_id = $1 WHERE id = $2;`, [participantId, userId]);

    await db.query(
      `INSERT INTO onboarding_progress (auth_user_id, participant_id, selected_role, current_step, state, completed_steps)
       VALUES ($1, $2, $3, 'BASIC_PROFILE', 'PROFILE_COMPLETED', '["EMAIL_VERIFICATION", "ROLE_SELECTION"]')
       ON CONFLICT (auth_user_id) DO UPDATE SET state = 'PROFILE_COMPLETED';`,
      [userId, participantId, role === 'LENDER' ? 'LENDER' : 'BORROWER']
    );

    const sessionToken = await trackedTestToken(String(participantId), role as any, 3600, {
      authUserId: Number(userId),
    });

    return { userId, participantId, sessionToken };
  };

  const borrower = await createTestUser(`borrower.p181.${Date.now()}@test.bankscart.local`, 'BORROWER', 'Sunil Kumar');
  const makerOp = await createTestUser(`maker.p181.${Date.now()}@test.bankscart.local`, 'OPERATIONS', 'Ramesh Maker');
  const checkerComp = await createTestUser(`checker.p181.${Date.now()}@test.bankscart.local`, 'COMPLIANCE', 'Anita Checker');
  const attacker = await createTestUser(`attacker.p181.${Date.now()}@test.bankscart.local`, 'BORROWER', 'Mallory Malicious');

  // ---------------------------------------------------------------------------
  // 1. Aadhaar Privacy Boundary (UIDAI Section 29 Strict Compliance)
  // ---------------------------------------------------------------------------
  console.log('\n--- 1. Aadhaar Privacy Boundary (UIDAI §29 Strict Enforcement) ---');

  await test('1.1 SecurityCrypto.assertNoRawAadhaar detects raw 12-digit Aadhaar in plain strings', async () => {
    assert.throws(
      () => SecurityCrypto.assertNoRawAadhaar('234567890123'),
      /AADHAAR_STORAGE_PROHIBITED/,
      'Must reject 12-digit continuous Aadhaar number'
    );
    assert.throws(
      () => SecurityCrypto.assertNoRawAadhaar('2345 6789 0123'),
      /AADHAAR_STORAGE_PROHIBITED/,
      'Must reject space-formatted Aadhaar number'
    );
    assert.throws(
      () => SecurityCrypto.assertNoRawAadhaar('2345-6789-0123'),
      /AADHAAR_STORAGE_PROHIBITED/,
      'Must reject hyphen-formatted Aadhaar number'
    );
  });

  await test('1.2 SecurityCrypto.assertNoRawAadhaar detects raw Aadhaar inside deeply nested JSON', async () => {
    const nestedPayload = {
      user: {
        profile: {
          identification: {
            metadata: {
              rawIdentifier: '345678901234',
            },
          },
        },
      },
    };
    assert.throws(
      () => SecurityCrypto.assertNoRawAadhaar(nestedPayload),
      /AADHAAR_STORAGE_PROHIBITED/,
      'Must reject Aadhaar inside deep object hierarchy'
    );
  });

  await test('1.3 PAN endpoint rejects raw Aadhaar submitted in any parameter (400)', async () => {
    const res = await postPan(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/pan', 'POST', {
        token: borrower.sessionToken,
        body: { pan: '234567890123', declaredName: 'Sunil Kumar' },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'AADHAAR_STORAGE_PROHIBITED');
  });

  await test('1.4 Bank endpoint rejects raw Aadhaar submitted in declaredName or notes (400)', async () => {
    const res = await postBank(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/bank', 'POST', {
        token: borrower.sessionToken,
        body: {
          accountNumber: '50100234567890',
          ifscCode: 'HDFC0001234',
          declaredName: 'Sunil Kumar Aadhaar: 234567890123',
        },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'AADHAAR_STORAGE_PROHIBITED');
  });

  await test('1.5 CKYC endpoint rejects raw Aadhaar submitted as identifier (400)', async () => {
    const res = await postCkyc(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/ckyc', 'POST', {
        token: borrower.sessionToken,
        body: {
          identifier: '234567890123',
          identifierType: 'PAN',
          fullName: 'Sunil Kumar',
        },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'AADHAAR_STORAGE_PROHIBITED');
  });

  await test('1.6 Consent endpoint rejects raw Aadhaar embedded in consentText (400)', async () => {
    const res = await postConsent(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/consent', 'POST', {
        token: borrower.sessionToken,
        body: {
          purposeCode: 'PAN_VERIFICATION',
          consentText: 'I consent with Aadhaar 234567890123 for PAN check.',
          affirmative: true,
        },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'AADHAAR_STORAGE_PROHIBITED');
  });

  // ---------------------------------------------------------------------------
  // 2. Maker-Checker Authorization, Dual Control & Concurrency Integrity
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Maker-Checker Authorization & Concurrency Integrity ---');

  let reviewCaseId = '';

  await test('2.1 Setup test case in MANUAL_REVIEW status', async () => {
    const caseRes = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, review_status,
        normalized_result, is_simulated
      ) VALUES ($1, $2, 'DOCUMENT', 'SANDBOX_DOC_MOCK', 'SIM-DOC-FLAGGED', 'MANUAL_REVIEW', 'PASSPORT.PDF', 'REVIEW_PENDING', '{"reason": "AMBIGUOUS"}'::jsonb, TRUE)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET
        status = 'MANUAL_REVIEW', review_status = 'REVIEW_PENDING', reviewer_user_id = NULL, reviewer_decision = NULL
      RETURNING id;`,
      [borrower.userId, borrower.participantId]
    );
    reviewCaseId = caseRes.rows[0].id;
    assert.ok(reviewCaseId);
  });

  await test('2.2 Dual Control Gate: Checker decision fails if Maker has not recommended first (400)', async () => {
    const res = await postReview(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/review', 'POST', {
        token: checkerComp.sessionToken,
        body: {
          action: 'CHECKER_DECIDE',
          caseId: reviewCaseId,
          decision: 'APPROVED',
          notes: 'Unilateral checker approval attempt without maker review',
        },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'MAKER_RECOMMENDATION_REQUIRED');
  });

  await test('2.3 Anti-Self-Review: Operations user cannot act as Maker on their own verification case (403)', async () => {
    // Insert a case belonging to makerOp
    const selfCase = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, review_status, is_simulated
      ) VALUES ($1, $2, 'DOCUMENT', 'SANDBOX_DOC_MOCK', 'SIM-SELF', 'MANUAL_REVIEW', 'MY_DOC.PDF', 'REVIEW_PENDING', TRUE)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'MANUAL_REVIEW', review_status = 'REVIEW_PENDING'
      RETURNING id;`,
      [makerOp.userId, makerOp.participantId]
    );

    const res = await postReview(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/review', 'POST', {
        token: makerOp.sessionToken,
        body: {
          action: 'MAKER_RECOMMEND',
          caseId: selfCase.rows[0].id,
          recommendation: 'APPROVE',
          notes: 'Self-review attempt on my own case.',
        },
      })
    );
    const body = await res.json();
    assert.strictEqual(res.status, 403, `Expected 403 but got ${res.status}: ${JSON.stringify(body)}`);
    assert.strictEqual(body.code, 'SEGREGATION_OF_DUTIES_VIOLATION');
  });

  await test('2.4 Authorized Operations user submits valid Maker Recommendation', async () => {
    const res = await postReview(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/review', 'POST', {
        token: makerOp.sessionToken,
        body: {
          action: 'MAKER_RECOMMEND',
          caseId: reviewCaseId,
          recommendation: 'APPROVE',
          notes: 'Name match verified against supporting document.',
        },
      })
    );
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.case.reviewStatus, 'REVIEW_IN_PROGRESS');
  });

  await test('2.5 Segregation of Duties: Maker cannot act as Checker on the same case (403)', async () => {
    const res = await postReview(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/review', 'POST', {
        token: makerOp.sessionToken, // Same user who submitted maker review
        body: {
          action: 'CHECKER_DECIDE',
          caseId: reviewCaseId,
          decision: 'APPROVED',
        },
      })
    );
    assert.strictEqual(res.status, 403);
    const body = await res.json();
    assert.ok(
      body.code === 'FORBIDDEN' || body.code === 'SEGREGATION_OF_DUTIES_VIOLATION',
      'Maker must be prohibited from acting as Checker'
    );
  });

  await test('2.6 Distinct Compliance Checker approves case and logs immutable review event', async () => {
    const res = await postReview(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/review', 'POST', {
        token: checkerComp.sessionToken,
        body: {
          action: 'CHECKER_DECIDE',
          caseId: reviewCaseId,
          decision: 'APPROVED',
          notes: 'Compliance verified and approved.',
        },
      })
    );
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.case.status, 'VERIFIED');
    assert.strictEqual(body.case.reviewStatus, 'VERIFIED_BY_REVIEW');

    // Confirm immutable audit log entry
    const auditRes = await db.query<any>(
      `SELECT * FROM verification_review_events WHERE case_id = $1 ORDER BY id DESC LIMIT 1;`,
      [reviewCaseId]
    );
    assert.strictEqual(auditRes.rows[0].action_type, 'CHECKER_APPROVED');
    assert.strictEqual(Number(auditRes.rows[0].actor_user_id), checkerComp.userId);
  });

  await test('2.7 Decision Overwrite Protection: Finalized decision cannot be modified (400)', async () => {
    const res = await postReview(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/review', 'POST', {
        token: checkerComp.sessionToken,
        body: {
          action: 'CHECKER_DECIDE',
          caseId: reviewCaseId,
          decision: 'REJECTED',
          notes: 'Attempting to overwrite finalized approval',
        },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'ALREADY_DECIDED');
  });

  // ---------------------------------------------------------------------------
  // 3. Verification State Integrity & Tamper-Resistance
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Verification State Integrity & Tamper-Resistance ---');

  await test('3.1 Re-verification cannot downgrade an already VERIFIED case to FAILED', async () => {
    // 1. Grant consent
    await postConsent(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/consent', 'POST', {
        token: borrower.sessionToken,
        body: { purposeCode: 'PAN_VERIFICATION', affirmative: true },
      })
    );

    // 2. Perform valid verification -> VERIFIED
    const validRes = await postPan(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/pan', 'POST', {
        token: borrower.sessionToken,
        body: { pan: 'ABCDE1234F', declaredName: 'Sunil Kumar' },
      })
    );
    assert.strictEqual(validRes.status, 200);

    // 3. Attempt subsequent re-verification with invalid / mismatched input
    const secondRes = await postPan(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/pan', 'POST', {
        token: borrower.sessionToken,
        body: { pan: 'ABCDE1234F', declaredName: 'MISMATCHED NAME' },
      })
    );
    assert.strictEqual(secondRes.status, 200);
    const body = await secondRes.json();
    // Must remain VERIFIED (idempotent, never downgraded)
    assert.strictEqual(body.case.status, 'VERIFIED');

    // Confirm database row status is VERIFIED
    const dbCase = await db.query<any>(
      `SELECT status FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN'`,
      [borrower.userId]
    );
    assert.strictEqual(dbCase.rows[0].status, 'VERIFIED');
  });

  await test('3.2 Retry Manipulation: Cannot retry an already VERIFIED case (400 CANNOT_RETRY)', async () => {
    const panCase = await db.query<any>(
      `SELECT id FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN'`,
      [borrower.userId]
    );
    const res = await postRetry(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/retry', 'POST', {
        token: borrower.sessionToken,
        body: { caseId: panCase.rows[0].id },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'CANNOT_RETRY');
  });

  await test('3.3 Retry Manipulation: Cannot retry a case in MANUAL_REVIEW (400 CANNOT_RETRY)', async () => {
    // Create a new case in MANUAL_REVIEW
    const caseRes = await db.query<any>(
      `INSERT INTO verification_cases (
        auth_user_id, participant_id, verification_type, provider_name,
        provider_reference, status, input_identifier_masked, review_status, is_simulated
      ) VALUES ($1, $2, 'AADHAAR_OFFLINE', 'MOCK', 'SIM-AADHAAR', 'MANUAL_REVIEW', 'XXXX-XXXX-9012', 'REVIEW_PENDING', TRUE)
      ON CONFLICT (auth_user_id, verification_type) DO UPDATE SET status = 'MANUAL_REVIEW'
      RETURNING id;`,
      [borrower.userId, borrower.participantId]
    );

    const res = await postRetry(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/retry', 'POST', {
        token: borrower.sessionToken,
        body: { caseId: caseRes.rows[0].id },
      })
    );
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.strictEqual(body.code, 'CANNOT_RETRY');
  });

  // ---------------------------------------------------------------------------
  // 4. Sensitive Data Leakage & Cryptographic Envelope Protection
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Sensitive Data Leakage & Cryptography Audit ---');

  await test('4.1 Zero plaintext PAN, bank account, or Aadhaar in verification_cases table', async () => {
    const rows = await db.query<any>(`SELECT * FROM verification_cases WHERE auth_user_id = $1;`, [borrower.userId]);
    for (const r of rows.rows) {
      // Must have masked identifier
      assert.ok(r.input_identifier_masked.includes('****') || r.input_identifier_masked.includes('XXXX') || r.input_identifier_masked.endsWith('.PDF'));
      // Raw PAN or full bank account must never appear in unencrypted columns
      assert.strictEqual(r.input_identifier_masked.includes('ABCDE1234F'), false);
      assert.strictEqual(r.input_identifier_masked.includes('50100234567890'), false);
    }
  });

  await test('4.2 Sensitive coordinates are protected with authentic AES-256-GCM envelope and blind index', async () => {
    const panRow = await db.query<any>(
      `SELECT encrypted_data, blind_index FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN'`,
      [borrower.userId]
    );
    assert.ok(panRow.rows[0].encrypted_data.ciphertextHex, 'Must have AES-256-GCM ciphertext');
    assert.ok(panRow.rows[0].encrypted_data.ivHex, 'Must have 12-byte IV');
    assert.ok(panRow.rows[0].encrypted_data.authTagHex, 'Must have 16-byte authentication tag');
    assert.ok(panRow.rows[0].blind_index, 'Must have HMAC-SHA256 blind index');

    // Decrypt and confirm authenticity
    const plaintext = SecurityCrypto.decrypt(panRow.rows[0].encrypted_data);
    assert.strictEqual(plaintext, 'ABCDE1234F');
  });

  // ---------------------------------------------------------------------------
  // 5. Document Upload Security (Magic Bytes, MIME Spoofing & Path Traversal)
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Document Upload Security & Anti-Spoofing ---');

  await test('5.1 Rejects path traversal filename in DocumentVaultService', async () => {
    const validPdfBuffer = Buffer.from('%PDF-1.4\n%synthetic pdf content\n%%EOF');
    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(validPdfBuffer, 'application/pdf', '../../../etc/passwd.pdf');
      },
      /Path Traversal Rejected/,
      'Must reject path traversal in filename'
    );
  });

  await test('5.2 Rejects malicious script / HTML payloads disguised as PDF (MIME spoofing)', async () => {
    const maliciousBuffer = Buffer.from('<script>alert("xss")</script>');
    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(maliciousBuffer, 'application/pdf', 'statement.pdf');
      },
      /Malicious File Content|MIME Spoofing Detected/,
      'Must reject script payload disguised as PDF'
    );
  });

  await test('5.3 Rejects PDF without authentic %PDF- magic bytes', async () => {
    const fakePdfBuffer = Buffer.from('NOT A REAL PDF FILE HEADER DATA');
    assert.throws(
      () => {
        DocumentVaultService.validateFileSignature(fakePdfBuffer, 'application/pdf', 'fake.pdf');
      },
      /MIME Spoofing Detected: File declared as application\/pdf does not have valid PDF magic bytes/,
      'Must reject invalid PDF magic bytes'
    );
  });

  await test('5.4 Accepts valid PDF with authentic %PDF- magic bytes and cleans path', async () => {
    const authenticPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    assert.doesNotThrow(() => {
      DocumentVaultService.validateFileSignature(authenticPdf, 'application/pdf', 'valid_bank_statement.pdf');
    });
  });

  await test('5.5 SandboxDocumentProvider rejects path traversal filenames', async () => {
    const provider = new SandboxDocumentProvider();
    const res = await provider.verifyDocument({
      authUserId: borrower.userId,
      documentType: 'PASSPORT',
      fileName: '../../secret_key.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 1024,
      fileHashSha256: crypto.createHash('sha256').update('dummy').digest('hex'),
      storageVaultPath: '/vault/test',
    });
    assert.strictEqual(res.status, 'FAILED');
    assert.strictEqual(res.rawResponse?.errorCode, 'PATH_TRAVERSAL_DETECTED');
  });

  // ---------------------------------------------------------------------------
  // 6. Consent Lifecycle (Grant, Withdrawal & Statutory Gates)
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Consent Lifecycle (Grant, Withdrawal & Statutory Gates) ---');

  await test('6.1 Voluntary consent (AADHAAR_OFFLINE_VERIFICATION) can be withdrawn via DELETE endpoint', async () => {
    // 1. Grant consent
    await postConsent(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/consent', 'POST', {
        token: borrower.sessionToken,
        body: { purposeCode: 'AADHAAR_OFFLINE_VERIFICATION', affirmative: true },
      })
    );

    // Verify active
    const isActiveBefore = await ConsentManagementService.isConsentActive(borrower.participantId, 'AADHAAR_OFFLINE_VERIFICATION', db);
    assert.strictEqual(isActiveBefore, true);

    // 2. Withdraw consent via DELETE
    const delRes = await deleteConsent(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/consent', 'DELETE', {
        token: borrower.sessionToken,
        body: { purposeCode: 'AADHAAR_OFFLINE_VERIFICATION' },
      })
    );
    const delBody = await delRes.json();
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(delBody.success, true);

    // Verify inactive after withdrawal
    const isActiveAfter = await ConsentManagementService.isConsentActive(borrower.participantId, 'AADHAAR_OFFLINE_VERIFICATION', db);
    assert.strictEqual(isActiveAfter, false);
  });

  await test('6.2 Statutory legal obligation (CKYC_PROCESSING) cannot be unilaterally withdrawn (400)', async () => {
    const delRes = await deleteConsent(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/consent', 'DELETE', {
        token: borrower.sessionToken,
        body: { purposeCode: 'CKYC_PROCESSING' },
      })
    );
    const delBody = await delRes.json();
    assert.strictEqual(delRes.status, 400);
    assert.strictEqual(delBody.code, 'STATUTORY_OBLIGATION_NON_WITHDRAWABLE');
    assert.ok(delBody.error.includes('Processing Required by Law'));
  });

  // ---------------------------------------------------------------------------
  // 7. Concurrency & Idempotency Testing
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Concurrency & Idempotency Testing ---');

  await test('7.1 Concurrent PAN verification requests maintain idempotent single case record', async () => {
    const userConc = await createTestUser(`conc.p181.${Date.now()}@test.bankscart.local`, 'BORROWER', 'Ananya Patel');

    await postConsent(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/consent', 'POST', {
        token: userConc.sessionToken,
        body: { purposeCode: 'PAN_VERIFICATION', affirmative: true },
      })
    );

    // Fire 5 concurrent verification requests
    const promises = Array.from({ length: 5 }).map(() =>
      postPan(
        createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verification/pan', 'POST', {
          token: userConc.sessionToken,
          body: { pan: 'ABCDE1234F', declaredName: 'Ananya Patel' },
        })
      )
    );

    const results = await Promise.all(promises);
    for (const r of results) {
      assert.strictEqual(r.status, 200);
    }

    // Must have exactly ONE row in verification_cases
    const caseCount = await db.query<any>(
      `SELECT count(*)::int as cnt FROM verification_cases WHERE auth_user_id = $1 AND verification_type = 'PAN'`,
      [userConc.userId]
    );
    assert.strictEqual(caseCount.rows[0].cnt, 1);
  });

  // ---------------------------------------------------------------------------
  // 8. Financial Isolation & Zero Mutation Invariant
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Financial Isolation & Zero Mutation Invariant ---');

  await test('8.1 Invariant: Entire verification test run produced ZERO financial ledger or escrow mutations', async () => {
    const journalsCount = await db.query<any>(
      `SELECT count(*)::int as cnt FROM journal_entries WHERE description ILIKE '%verification%' OR description ILIKE '%penny%'`
    );
    assert.strictEqual(journalsCount.rows[0].cnt, 0, 'Zero verification journal entries allowed');

    const escrowInstructions = await db.query<any>(
      `SELECT count(*)::int as cnt FROM escrow_instructions WHERE failure_reason ILIKE '%penny%' OR id ILIKE '%penny%'`
    );
    assert.strictEqual(escrowInstructions.rows[0].cnt, 0, 'Zero escrow penny-drop records allowed');
  });

  console.log('\n=============================================================================');
  console.log(`Phase 18.1 Test Suite Complete: ${passed} passed, ${failed} failed.`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase18_1IndependentSecurityAuditTests()
    .then((res) => {
      if (res.failed > 0) {
        console.error(`Failed ${res.failed} tests.`);
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Unhandled test suite failure:', err);
      process.exit(1);
    });
}
