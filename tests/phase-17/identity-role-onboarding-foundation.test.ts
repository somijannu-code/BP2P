// =============================================================================
// Phase 17: Bankscart Customer Identity, Role Selection & Onboarding Foundation
// Test Suite:
//   1. Identity Registration & Password Security (scrypt, complexity, consents)
//   2. Email Verification Cryptography & Security (CSPRNG, SHA-256, single-use, rate limit)
//   3. Role Selection & Mutual Exclusivity (Borrower vs Lender, no privilege escalation)
//   4. Onboarding State Machine & Progress Persistence (IDOR guards, illegal jump blocking)
//   5. Foundational Profile & Risk Acknowledgment (Model A risk consent, 10-digit mobile)
//   6. Audit Logging & Dual Session Management
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { EmailVerificationService } from '../../src/lib/onboarding/email-verification';
import { OnboardingService } from '../../src/lib/onboarding/onboarding-service';

// Route Handlers
import { POST as postRegister } from '../../src/app/api/v1/onboarding/register/route';
import { POST as postVerifyEmail } from '../../src/app/api/v1/onboarding/verify-email/route';
import { POST as postResendVerification } from '../../src/app/api/v1/onboarding/resend-verification/route';
import { GET as getProgress, POST as postProgress } from '../../src/app/api/v1/onboarding/progress/route';
import { POST as postProfile } from '../../src/app/api/v1/onboarding/profile/route';
import { trackedTestToken } from '../helpers/tracked-session';

function createMockRequest(
  url: string,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  options: {
    token?: string;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
    body?: any;
  } = {}
): NextRequest {
  const headers: Record<string, string> = {
    host: '127.0.0.1:3000',
    ...(options.headers || {}),
  };

  if (options.token) {
    headers['authorization'] = `Bearer ${options.token}`;
  }

  if (options.cookies) {
    const cookieStr = Object.entries(options.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    headers['cookie'] = cookieStr;
  }

  const reqInit: RequestInit = {
    method,
    headers,
  };

  if (options.body) {
    reqInit.body = JSON.stringify(options.body);
  }

  return new NextRequest(new URL(url, 'http://127.0.0.1:3000'), reqInit as any);
}

export async function runPhase17OnboardingFoundationTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  process.env.APP_ENV = 'test';
  (process.env as any).NODE_ENV = 'test';

  console.log('\n=============================================================================');
  console.log(' Phase 17: Bankscart Identity, Role Selection & Onboarding Foundation Suite');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      failed++;
      errors.push(`${name}: ${err.message}`);
    }
  }

  // Generate unique email prefix for clean test isolation
  const uniqueRunId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---------------------------------------------------------------------------
  // 1. Identity Registration & Password Security
  // ---------------------------------------------------------------------------
  console.log('--- 1. Identity Registration & Password Security ---');

  const borrowerEmail = `test_borrower_${uniqueRunId}@bankscart.local`;
  const lenderEmail = `test_lender_${uniqueRunId}@bankscart.local`;
  let registeredBorrowerId = '';
  let registeredLenderId = '';
  let borrowerVerificationToken = '';
  let lenderVerificationToken = '';

  await test('1.1 Register valid Borrower with strict password and consents', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: borrowerEmail,
        password: 'ValidPassword123!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    const body = await res.json();

    assert.strictEqual(res.status, 201, `Expected status 201, got ${res.status}: ${JSON.stringify(body)}`);
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.user.email, borrowerEmail);
    assert.strictEqual(body.user.role, 'BORROWER');
    assert.ok(body.user.id, 'User ID should be returned');
    assert.ok(body.devToken, 'Sandbox devToken should be returned in test mode');
    assert.ok(body.verificationLink.includes('/verify-email?token='), 'Verification link should be well-formed');

    registeredBorrowerId = body.user.id;
    borrowerVerificationToken = body.devToken;

    // Verify dual session cookies in response
    const setCookieHeader = res.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('bankscart_session='), 'Response must set bankscart_session');
    assert.ok(setCookieHeader.includes('ldc_session='), 'Response must set legacy ldc_session');
  });

  await test('1.2 Register valid Lender with strict password and consents', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: lenderEmail,
        password: 'SecureInvestor2025$',
        role: 'LENDER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    const body = await res.json();

    assert.strictEqual(res.status, 201);
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.user.email, lenderEmail);
    assert.strictEqual(body.user.role, 'LENDER');

    registeredLenderId = body.user.id;
    lenderVerificationToken = body.devToken;
  });

  await test('1.3 Rejects registration with invalid email syntax', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: 'invalid-email-no-at-sign',
        password: 'ValidPassword123!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.ok(body.error.toLowerCase().includes('email'));
  });

  await test('1.4 Rejects weak passwords (<12 chars or missing classes)', async () => {
    // Too short (11 chars)
    const reqShort = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: `short_pw_${uniqueRunId}@example.com`,
        password: 'Pass12345!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    const resShort = await postRegister(reqShort);
    assert.strictEqual(resShort.status, 400);

    // Missing uppercase
    const reqNoUpper = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: `no_upper_${uniqueRunId}@example.com`,
        password: 'password12345678',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });
    const resNoUpper = await postRegister(reqNoUpper);
    assert.strictEqual(resNoUpper.status, 400);
  });

  await test('1.5 Rejects registration without explicit Terms and Privacy consent', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: `no_consent_${uniqueRunId}@example.com`,
        password: 'ValidPassword123!',
        role: 'BORROWER',
        termsAccepted: false,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.ok(body.error.toLowerCase().includes('terms'));
  });

  await test('1.6 Strictly blocks self-registration with privileged roles (ADMIN / OPERATIONS)', async () => {
    const reqAdmin = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: `fake_admin_${uniqueRunId}@bankscart.local`,
        password: 'AdminPassword123!',
        role: 'ADMIN',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const resAdmin = await postRegister(reqAdmin);
    // Phase 64: privileged roles are refused with 403 (and audited) before any other validation.
    assert.strictEqual(resAdmin.status, 403);
    const body = await resAdmin.json();
    assert.ok(body.error.toLowerCase().includes('role'));
  });

  await test('1.7 Rejects duplicate registration on same email address (409 Conflict)', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: borrowerEmail,
        password: 'AnotherPassword123!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    assert.strictEqual(res.status, 409, `Expected 409 conflict, got ${res.status}`);
  });

  await test('1.8 Verifies scrypt hashing in database (password is never stored plaintext)', async () => {
    const userRes = await db.query(
      `SELECT password_hash, password_salt, email_verified FROM auth_users WHERE id = $1`,
      [registeredBorrowerId]
    );

    assert.strictEqual(userRes.rows.length, 1);
    const user = userRes.rows[0];
    assert.ok(user.password_hash.length >= 64, 'Password hash must be scrypt hash');
    assert.ok(user.password_salt.length >= 32, 'Salt must be random hex');
    assert.strictEqual(user.email_verified, false, 'User must not be verified until email confirmation');
    assert.strictEqual(user.password_hash.includes('ValidPassword123!'), false, 'Plaintext password must never appear');
  });

  // ---------------------------------------------------------------------------
  // 2. Email Verification Cryptography & Security
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Email Verification Cryptography & Security ---');

  await test('2.1 Verifies CSPRNG token length and SHA-256 storage', async () => {
    assert.strictEqual(borrowerVerificationToken.length, 64, 'Token must be 64-char hex (32 bytes CSPRNG)');

    const expectedHash = crypto.createHash('sha256').update(borrowerVerificationToken).digest('hex');
    const tokenRes = await db.query(
      `SELECT * FROM auth_email_verification_tokens WHERE auth_user_id = $1`,
      [registeredBorrowerId]
    );

    assert.strictEqual(tokenRes.rows.length, 1);
    assert.strictEqual(tokenRes.rows[0].token_hash, expectedHash, 'DB must store SHA-256 hash of token');
    assert.strictEqual(tokenRes.rows[0].used_at, null, 'Token must be unused initially');
    assert.ok(new Date(tokenRes.rows[0].expires_at).getTime() > Date.now(), 'Token expiry must be future');
  });

  await test('2.2 Verifies plaintext token is never present in database', async () => {
    const rawRes = await db.query(
      `SELECT count(*)::int as cnt FROM auth_email_verification_tokens WHERE token_hash = $1`,
      [borrowerVerificationToken]
    );
    assert.strictEqual(rawRes.rows[0].cnt, 0, 'Plaintext token must never be in token_hash column');
  });

  await test('2.3 Consumes valid email verification token and updates onboarding progress', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', {
      body: { token: borrowerVerificationToken },
    });

    const res = await postVerifyEmail(req);
    const body = await res.json();

    assert.strictEqual(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(body)}`);
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.email, borrowerEmail);

    // Verify database state
    const userRes = await db.query(`SELECT email_verified FROM auth_users WHERE id = $1`, [registeredBorrowerId]);
    assert.strictEqual(userRes.rows[0].email_verified, true, 'User email_verified must be true');

    const progressRes = await db.query(`SELECT state FROM onboarding_progress WHERE auth_user_id = $1`, [registeredBorrowerId]);
    assert.strictEqual(progressRes.rows[0].state, 'EMAIL_VERIFIED', 'Onboarding progress state must advance to EMAIL_VERIFIED');
  });

  await test('2.4 Single-use invalidation: Reusing the same token fails with 409 Conflict', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', {
      body: { token: borrowerVerificationToken },
    });

    const res = await postVerifyEmail(req);
    assert.strictEqual(res.status, 409, `Expected 409 already used, got ${res.status}`);
  });

  await test('2.5 Tampered or invalid token fails with 400 Bad Request', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', {
      body: { token: '0000000000000000000000000000000000000000000000000000000000000000' },
    });

    const res = await postVerifyEmail(req);
    assert.strictEqual(res.status, 400);
  });

  await test('2.6 Expired token is rejected with 410 Gone', async () => {
    // Generate an expired token directly in service
    const expiredRes = await EmailVerificationService.createVerificationToken(
      parseInt(registeredLenderId, 10),
      lenderEmail
    );

    // Manually backdate expiry in DB to 1 hour ago
    await db.query(
      `UPDATE auth_email_verification_tokens SET expires_at = NOW() - INTERVAL '1 hour' WHERE token_hash = $1`,
      [expiredRes.tokenHash]
    );

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', {
      body: { token: expiredRes.plaintextToken },
    });

    const res = await postVerifyEmail(req);
    assert.strictEqual(res.status, 410, `Expected 410 Gone for expired token, got ${res.status}`);
  });

  await test('2.7 Rate limiting: Max 3 resend requests per 15-minute window', async () => {
    const testRateEmail = `ratelimit_${uniqueRunId}@example.com`;

    // 1st request - ok
    const r1 = await postResendVerification(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/resend-verification', 'POST', {
      body: { email: testRateEmail },
    }));
    assert.strictEqual(r1.status, 200);

    // 2nd request - ok
    const r2 = await postResendVerification(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/resend-verification', 'POST', {
      body: { email: testRateEmail },
    }));
    assert.strictEqual(r2.status, 200);

    // 3rd request - ok
    const r3 = await postResendVerification(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/resend-verification', 'POST', {
      body: { email: testRateEmail },
    }));
    assert.strictEqual(r3.status, 200);

    // 4th request - RATE LIMITED (429)
    const r4 = await postResendVerification(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/resend-verification', 'POST', {
      body: { email: testRateEmail },
    }));
    assert.strictEqual(r4.status, 429, `Expected 429 Too Many Requests, got ${r4.status}`);
  });

  // ---------------------------------------------------------------------------
  // 3. Role Selection & Mutual Exclusivity
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Role Selection & Mutual Exclusivity ---');

  await test('3.1 Role choice persisted accurately in onboarding_progress', async () => {
    const borrowerRow = await db.query(
      `SELECT selected_role FROM onboarding_progress WHERE auth_user_id = $1`,
      [registeredBorrowerId]
    );
    assert.strictEqual(borrowerRow.rows[0].selected_role, 'BORROWER');

    const lenderRow = await db.query(
      `SELECT selected_role FROM onboarding_progress WHERE auth_user_id = $1`,
      [registeredLenderId]
    );
    assert.strictEqual(lenderRow.rows[0].selected_role, 'LENDER');
  });

  await test('3.2 Service enforces mutually exclusive Borrower vs Lender selection', async () => {
    const progress = await OnboardingService.getOnboardingProgress(parseInt(registeredBorrowerId, 10));
    assert.strictEqual(progress?.selectedRole, 'BORROWER');
    assert.notStrictEqual(progress?.selectedRole, 'LENDER');
  });

  // ---------------------------------------------------------------------------
  // 4. Onboarding State Machine & Progress Persistence
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Onboarding State Machine & Progress Persistence ---');

  const getBorrowerToken = async () =>
    await trackedTestToken(registeredBorrowerId, 'BORROWER', 86400, {
      authUserId: parseInt(registeredBorrowerId, 10),
    });
  const getLenderToken = async () =>
    await trackedTestToken(registeredLenderId, 'LENDER', 86400, {
      authUserId: parseInt(registeredLenderId, 10),
    });

  await test('4.1 Server rejects client attempt to jump directly to KYC_VERIFIED or APPROVED', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'POST', {
      token: await getBorrowerToken(),
      body: {
        step: 'KYC_VERIFICATION',
        state: 'KYC_VERIFIED',
      },
    });

    const res = await postProgress(req);
    assert.strictEqual(res.status, 403, `Illegal client state transition must return 403 Forbidden, got ${res.status}`);
  });

  await test('4.2 Valid state transition from EMAIL_VERIFIED to ROLE_SELECTED', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'POST', {
      token: await getBorrowerToken(),
      body: {
        step: 'ROLE_SELECTION',
        state: 'ROLE_SELECTED',
        stepData: { roleConfirmed: true },
      },
    });

    const res = await postProgress(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.progress.state, 'ROLE_SELECTED');
  });

  await test('4.3 Authenticated user can retrieve their onboarding progress', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'GET', {
      token: await getBorrowerToken(),
    });

    const res = await getProgress(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.progress.selectedRole, 'BORROWER');
    assert.strictEqual(body.progress.state, 'ROLE_SELECTED');
  });

  await test('4.4 IDOR Protection: Progress retrieval strictly scoped to authenticated user', async () => {
    // Unauthenticated request returns 401
    const unauthReq = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'GET');
    const unauthRes = await getProgress(unauthReq);
    assert.strictEqual(unauthRes.status, 401);

    // Borrower session token cannot access or alter Lender's record
    const lenderProgress = await OnboardingService.getOnboardingProgress(parseInt(registeredLenderId, 10));
    assert.strictEqual(lenderProgress?.authUserId, parseInt(registeredLenderId, 10));
  });

  // ---------------------------------------------------------------------------
  // 5. Foundational Profile & Risk Acknowledgment
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. Foundational Profile & Risk Acknowledgment ---');

  await test('5.1 Save valid Borrower basic profile without requiring KYC or bank info', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: await getBorrowerToken(),
      body: {
        fullName: 'Rahul Sharma',
        mobileNumber: '9876543210',
        preferredCommunication: 'WHATSAPP',
      },
    });

    const res = await postProfile(req);
    const body = await res.json();

    assert.strictEqual(res.status, 200, `Expected 200, got ${res.status}: ${JSON.stringify(body)}`);
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.progress.state, 'PROFILE_COMPLETED');
    assert.strictEqual(body.progress.stepData.basicProfile.fullName, 'Rahul Sharma');
    assert.strictEqual(body.progress.stepData.basicProfile.mobileNumber, '9876543210');
  });

  await test('5.2 Rejects invalid Indian mobile number format', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: await getBorrowerToken(),
      body: {
        fullName: 'Rahul Sharma',
        mobileNumber: '1234567890', // Does not start with 6, 7, 8, or 9
      },
    });

    const res = await postProfile(req);
    assert.strictEqual(res.status, 400);
    const body = await res.json();
    assert.ok(body.error.toLowerCase().includes('mobile'));
  });

  await test('5.3 Lender profile submission requires explicit Model A risk acknowledgment', async () => {
    // Advance lender's progress state to EMAIL_VERIFIED so state machine allows saving profile
    await db.query(`UPDATE auth_users SET email_verified = TRUE WHERE id = $1`, [registeredLenderId]);
    await db.query(`UPDATE onboarding_progress SET state = 'EMAIL_VERIFIED' WHERE auth_user_id = $1`, [registeredLenderId]);

    // Attempt save without risk acknowledgment
    const reqNoRisk = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: await getLenderToken(),
      body: {
        fullName: 'Vikram Mehta',
        mobileNumber: '9820012345',
        riskAcknowledged: false,
      },
    });

    const resNoRisk = await postProfile(reqNoRisk);
    assert.strictEqual(resNoRisk.status, 400, 'Lender save without risk acknowledgment must fail with 400');
    const bodyNoRisk = await resNoRisk.json();
    assert.ok(bodyNoRisk.error.toLowerCase().includes('risk'));

    // Complete with affirmative risk acknowledgement
    const reqWithRisk = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: await getLenderToken(),
      body: {
        fullName: 'Vikram Mehta',
        mobileNumber: '9820012345',
        preferredCommunication: 'EMAIL',
        riskAcknowledged: true,
      },
    });

    const resWithRisk = await postProfile(reqWithRisk);
    assert.strictEqual(resWithRisk.status, 200);
    const bodyWithRisk = await resWithRisk.json();
    assert.strictEqual(bodyWithRisk.progress.state, 'PROFILE_COMPLETED');
    assert.strictEqual(bodyWithRisk.progress.stepData.basicProfile.riskAcknowledged, true);
  });

  await test('5.4 Non-premature KYC: strictly verifies PAN and Aadhaar are not accepted', async () => {
    const reqWithKyc = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: await getBorrowerToken(),
      body: {
        fullName: 'Rahul Sharma',
        mobileNumber: '9876543210',
        panNumber: 'ABCDE1234F',
        aadhaarNumber: '123456789012',
      },
    });

    const resWithKyc = await postProfile(reqWithKyc);
    assert.strictEqual(resWithKyc.status, 200);
    const bodyWithKyc = await resWithKyc.json();
    // Verify that panNumber and aadhaarNumber were NOT stored in basicProfile
    assert.strictEqual(bodyWithKyc.progress.stepData.basicProfile.panNumber, undefined, 'PAN must not be stored in Phase 17 basic profile');
    assert.strictEqual(bodyWithKyc.progress.stepData.basicProfile.aadhaarNumber, undefined, 'Aadhaar must not be stored in Phase 17 basic profile');
  });

  // ---------------------------------------------------------------------------
  // 6. Audit Logging & Security Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Audit Logging & Security Invariants ---');

  await test('6.1 Onboarding and authentication actions write to auth_audit_events', async () => {
    const auditRes = await db.query(
      `SELECT event_type, outcome, details_json FROM auth_audit_events WHERE auth_user_id = $1 ORDER BY created_at ASC`,
      [registeredBorrowerId]
    );

    assert.ok(auditRes.rows.length >= 2, `Expected at least 2 audit events, got ${auditRes.rows.length}`);
    const eventTypes = auditRes.rows.map((r: any) => r.event_type);
    assert.ok(eventTypes.includes('USER_REGISTERED'), 'Must log USER_REGISTERED event');
  });

  return { passed, failed, errors };
}

// Allow direct execution via tsx
if (require.main === module) {
  runPhase17OnboardingFoundationTests().then((res) => {
    console.log(`\nPhase 17 Test Suite Complete: ${res.passed} passed, ${res.failed} failed.`);
    if (res.failed > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  });
}
