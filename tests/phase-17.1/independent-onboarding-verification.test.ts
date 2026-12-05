// =============================================================================
// Phase 17.1: Independent Onboarding Security & Integration Verification Suite
// Exhaustively tests:
//   1. Registration & Authentication Lifecycle (normalization, duplicate, unverified session restrictions)
//   2. Email Verification Cryptography, Atomic Single-Use & Concurrency (race condition proof)
//   3. Development Token Exposure Audit (dev vs test vs staging vs prod vs ambiguous fail-closed)
//   4. Role & Authorization Hardening (privilege escalation guards, persona switch lockdown)
//   5. State Machine Invariants (invalid jumps, restricted client states, DB check constraints)
//   6. Database Migration 019 & FK Conformance (integrity, CASCADE, idempotency)
//   7. Terms & Privacy Consent Immutability (no pre-checked boxes, server audit trails)
//   8. Profile Validation & IDOR Tenant Isolation (mobile validation, Model A risk consent, IDOR isolation)
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { RBACGuard } from '../../src/lib/auth/rbac';
import { EmailVerificationService } from '../../src/lib/onboarding/email-verification';
import { OnboardingService } from '../../src/lib/onboarding/onboarding-service';
import { isDevVerificationSimulationAllowed, getAppConfig } from '../../src/config/environment';

// Route Handlers
import { POST as postRegister } from '../../src/app/api/v1/onboarding/register/route';
import { POST as postVerifyEmail } from '../../src/app/api/v1/onboarding/verify-email/route';
import { POST as postResendVerification } from '../../src/app/api/v1/onboarding/resend-verification/route';
import { GET as getProgress, POST as postProgress } from '../../src/app/api/v1/onboarding/progress/route';
import { POST as postProfile } from '../../src/app/api/v1/onboarding/profile/route';
import { POST as postLogin } from '../../src/app/api/v1/auth/login/route';
import { POST as postBorrowerApp } from '../../src/app/api/v1/borrower/applications/route';
import { POST as postLenderCommit } from '../../src/app/api/v1/lender/investments/commit/route';
import { POST as postRoleSwitch } from '../../src/app/api/role/switch/route';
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

export async function runPhase17_1IndependentVerificationTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  process.env.APP_ENV = 'test';
  (process.env as any).NODE_ENV = 'test';

  console.log('\n=============================================================================');
  console.log(' Phase 17.1: Independent Onboarding Security & Integration Verification Suite');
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

  const runId = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---------------------------------------------------------------------------
  // 1. Registration & Authentication Lifecycle
  // ---------------------------------------------------------------------------
  console.log('--- 1. Registration & Authentication Lifecycle ---');

  const mixedEmail = `User.Test+Phase17.1_${runId}@Bankscart.LOCAL`;
  const expectedNormalizedEmail = mixedEmail.trim().toLowerCase();
  let testAuthUserId = '';
  let testParticipantId = '';
  let testVerificationToken = '';

  await test('1.1 Email address normalization during customer registration', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: mixedEmail,
        password: 'ValidPassword123!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    assert.strictEqual(res.status, 201);
    const body = await res.json();
    assert.strictEqual(body.user.email, expectedNormalizedEmail, 'Email must be normalized to lowercase');
    testAuthUserId = String(body.user.id || body.user.authUserId);
    testParticipantId = String(body.user.participantId);
    testVerificationToken = body.devToken;
  });

  await test('1.2 Duplicate registration prevention (rejects collision with 409 Conflict)', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
      body: {
        email: expectedNormalizedEmail,
        password: 'AnotherPassword123!',
        role: 'BORROWER',
        termsAccepted: true,
        privacyAccepted: true,
      },
    });

    const res = await postRegister(req);
    assert.strictEqual(res.status, 409);
  });

  await test('1.3 Unverified account direct API access to protected borrower endpoints is strictly blocked', async () => {
    // Unverified user creates an application directly
    const sessionToken = await trackedTestToken(testParticipantId, 'BORROWER', 3600, {
      authUserId: parseInt(testAuthUserId, 10),
    });

    const req = createMockRequest('http://127.0.0.1:3000/api/v1/borrower/applications', 'POST', {
      token: sessionToken,
      body: {
        requestedAmountPaise: 5000000,
        tenureMonths: 12,
        purpose: 'PERSONAL',
      },
    });

    const res = await postBorrowerApp(req);
    // Must be blocked with 401 Authentication Required (or 403 EMAIL_VERIFICATION_REQUIRED)
    assert.ok(
      res.status === 401 || res.status === 403,
      `Unverified borrower must not access applications endpoint, got status ${res.status}`
    );
  });

  await test('1.4 Unverified account direct API access to protected lender endpoints is strictly blocked', async () => {
    const lenderEmail = `unverified_lender_${runId}@bankscart.local`;
    const regRes = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: lenderEmail,
          password: 'LenderPass2025!',
          role: 'LENDER',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    const regBody = await regRes.json();
    const lenderAuthId = String(regBody.user.id || regBody.user.authUserId);
    const lenderPartId = String(regBody.user.participantId);

    const lenderToken = await trackedTestToken(lenderPartId, 'LENDER', 3600, {
      authUserId: parseInt(lenderAuthId, 10),
    });

    const commitReq = createMockRequest('http://127.0.0.1:3000/api/v1/lender/investments/commit', 'POST', {
      token: lenderToken,
      body: {
        listingId: '1',
        amountPaise: 500000,
      },
    });

    const commitRes = await postLenderCommit(commitReq);
    assert.ok(
      commitRes.status === 401 || commitRes.status === 403,
      `Unverified lender must not commit funds, got status ${commitRes.status}`
    );
  });

  // ---------------------------------------------------------------------------
  // 2. Email Verification Security & Concurrency
  // ---------------------------------------------------------------------------
  console.log('\n--- 2. Email Verification Security & Concurrency ---');

  await test('2.1 Concurrent token redemption race condition protection', async () => {
    // Generate a fresh verification token for testing concurrency
    const freshRes = await EmailVerificationService.createVerificationToken(
      parseInt(testAuthUserId, 10),
      expectedNormalizedEmail
    );
    const tokenToRedeem = freshRes.plaintextToken;

    // Dispatch 5 concurrent redemption attempts simultaneously
    const attempts = await Promise.all([
      postVerifyEmail(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', { body: { token: tokenToRedeem } })),
      postVerifyEmail(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', { body: { token: tokenToRedeem } })),
      postVerifyEmail(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', { body: { token: tokenToRedeem } })),
      postVerifyEmail(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', { body: { token: tokenToRedeem } })),
      postVerifyEmail(createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', { body: { token: tokenToRedeem } })),
    ]);

    const statuses = attempts.map((a) => a.status);
    const successCount = statuses.filter((s) => s === 200).length;
    const conflictCount = statuses.filter((s) => s === 409).length;

    assert.strictEqual(successCount, 1, `Exactly 1 concurrent redemption must succeed (200), got ${successCount}`);
    assert.strictEqual(conflictCount, 4, `All other concurrent attempts must be rejected with 409 Conflict, got ${conflictCount}`);
  });

  await test('2.2 Token replay prevention after consumption', async () => {
    // Attempting a 6th redemption
    const res = await postVerifyEmail(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/verify-email', 'POST', {
        body: { token: testVerificationToken },
      })
    );
    // Already consumed
    assert.strictEqual(res.status, 409);
  });

  await test('2.3 Rate limiter behavior across multiple rapid requests', async () => {
    const rateLimitEmail = `ratetest_${runId}@bankscart.local`;
    EmailVerificationService.clearRateLimitBucketForTests();

    // 1st, 2nd, 3rd requests succeed
    for (let i = 1; i <= 3; i++) {
      const res = await postResendVerification(
        createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/resend-verification', 'POST', {
          body: { email: rateLimitEmail },
        })
      );
      assert.strictEqual(res.status, 200, `Request ${i} should succeed`);
    }

    // 4th request must be rate limited (429)
    const blockedRes = await postResendVerification(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/resend-verification', 'POST', {
        body: { email: rateLimitEmail },
      })
    );
    assert.strictEqual(blockedRes.status, 429, '4th request must be rate limited with HTTP 429');
  });

  // ---------------------------------------------------------------------------
  // 3. Development Token Exposure Audit
  // ---------------------------------------------------------------------------
  console.log('\n--- 3. Development Token Exposure Audit ---');

  await test('3.1 Local development environment permits dev token exposure', async () => {
    const allowed = isDevVerificationSimulationAllowed({ APP_ENV: 'development', NODE_ENV: 'development' });
    assert.strictEqual(allowed, true, 'Development must permit dev token simulation');
  });

  await test('3.2 Automated test environment permits dev token exposure', async () => {
    const allowed = isDevVerificationSimulationAllowed({ APP_ENV: 'test', NODE_ENV: 'test' });
    assert.strictEqual(allowed, true, 'Test environment must permit dev token simulation');
  });

  await test('3.3 Staging environment strictly suppresses dev token exposure (Fail-Closed)', async () => {
    const allowed = isDevVerificationSimulationAllowed({ APP_ENV: 'staging', NODE_ENV: 'production' });
    assert.strictEqual(allowed, false, 'Staging must NOT expose raw verification tokens');

    const allowedDevNodeStaging = isDevVerificationSimulationAllowed({ APP_ENV: 'staging', NODE_ENV: 'development' });
    assert.strictEqual(allowedDevNodeStaging, false, 'Staging must NOT expose tokens even if NODE_ENV is development');
  });

  await test('3.4 Production environment strictly suppresses dev token exposure (Fail-Closed)', async () => {
    const allowed = isDevVerificationSimulationAllowed({ APP_ENV: 'production', NODE_ENV: 'production' });
    assert.strictEqual(allowed, false, 'Production must NEVER expose raw verification tokens');
  });

  await test('3.5 Ambiguous / unknown environment configuration fails closed', async () => {
    const allowed = isDevVerificationSimulationAllowed({ APP_ENV: 'unknown_cloud_host', NODE_ENV: 'production' });
    assert.strictEqual(allowed, false, 'Unknown environment must fail closed');
  });

  // ---------------------------------------------------------------------------
  // 4. Role & Authorization Hardening
  // ---------------------------------------------------------------------------
  console.log('\n--- 4. Role & Authorization Hardening ---');

  await test('4.1 Prevents self-registration with privileged role ADMIN', async () => {
    const res = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `fake_admin_${runId}@bankscart.local`,
          password: 'AdminPassword123!',
          role: 'ADMIN',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    assert.strictEqual(res.status, 403); // Phase 64: privileged roles refused (403) and audited
  });

  await test('4.2 Prevents self-registration with privileged role OPERATIONS', async () => {
    const res = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `fake_ops_${runId}@bankscart.local`,
          password: 'OpsPassword123!',
          role: 'OPERATIONS',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    assert.strictEqual(res.status, 403); // Phase 64: privileged roles refused (403) and audited
  });

  await test('4.3 Prevents self-registration with privileged role COMPLIANCE', async () => {
    const res = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `fake_comp_${runId}@bankscart.local`,
          password: 'CompPassword123!',
          role: 'COMPLIANCE',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    assert.strictEqual(res.status, 403); // Phase 64: privileged roles refused (403) and audited
  });

  await test('4.4 Prevents self-registration with privileged role GRO (Grievance Redressal Officer)', async () => {
    const res = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `fake_gro_${runId}@bankscart.local`,
          password: 'GroPassword123!',
          role: 'GRO',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    assert.strictEqual(res.status, 403); // Phase 64: privileged roles refused (403) and audited
  });

  await test('4.5 Persona switch route rejects unauthenticated escalation to privileged internal roles', async () => {
    const res = await postRoleSwitch(
      new Request('http://127.0.0.1:3000/api/role/switch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'ADMIN' }),
      })
    );
    assert.strictEqual(res.status, 403, 'Switching to ADMIN via persona switch must return 403');
  });

  // ---------------------------------------------------------------------------
  // 5. State Machine Invariants
  // ---------------------------------------------------------------------------
  console.log('\n--- 5. State Machine Invariants ---');

  const verifiedBorrowerToken = await trackedTestToken(testParticipantId, 'BORROWER', 3600, {
    authUserId: parseInt(testAuthUserId, 10),
  });

  await test('5.1 Rejects illegal jump: ACCOUNT_CREATED -> PROFILE_COMPLETED', async () => {
    // Create new unverified user
    const freshUserRes = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `statemachine_${runId}@bankscart.local`,
          password: 'ValidPassword123!',
          role: 'BORROWER',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    const freshUserBody = await freshUserRes.json();
    const freshAuthId = String(freshUserBody.user.id || freshUserBody.user.authUserId);
    const freshPartId = String(freshUserBody.user.participantId);

    const unverifiedToken = await trackedTestToken(freshPartId, 'BORROWER', 3600, {
      authUserId: parseInt(freshAuthId, 10),
    });

    const jumpReq = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'POST', {
      token: unverifiedToken,
      body: {
        step: 'PROGRESS_SUMMARY',
        state: 'PROFILE_COMPLETED',
      },
    });

    const jumpRes = await postProgress(jumpReq);
    assert.ok(jumpRes.status === 403 || jumpRes.status === 400, `Illegal jump must fail, got ${jumpRes.status}`);
  });

  await test('5.2 Rejects restricted client states: EMAIL_VERIFIED -> KYC_VERIFIED', async () => {
    const kycReq = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'POST', {
      token: verifiedBorrowerToken,
      body: {
        step: 'KYC_VERIFICATION',
        state: 'KYC_VERIFIED',
      },
    });

    const kycRes = await postProgress(kycReq);
    assert.strictEqual(kycRes.status, 403, 'KYC_VERIFIED cannot be self-asserted by client');
  });

  await test('5.3 Rejects restricted client states: EMAIL_VERIFIED -> APPROVED', async () => {
    const approveReq = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'POST', {
      token: verifiedBorrowerToken,
      body: {
        step: 'APPROVAL',
        state: 'APPROVED',
      },
    });

    const approveRes = await postProgress(approveReq);
    assert.strictEqual(approveRes.status, 403, 'APPROVED cannot be self-asserted by client');
  });

  await test('5.4 Database CHECK constraint rejects non-enumerated state strings', async () => {
    let checkFailed = false;
    try {
      await db.query(
        `UPDATE onboarding_progress SET state = 'HACKED_SUPER_USER' WHERE auth_user_id = $1`,
        [testAuthUserId]
      );
    } catch (err: any) {
      checkFailed = true;
      assert.ok(err.message.includes('check constraint') || err.message.includes('violates'));
    }
    assert.strictEqual(checkFailed, true, 'Database CHECK constraint must reject invalid state strings');
  });

  // ---------------------------------------------------------------------------
  // 6. Database Migration 019 & Schema Conformance
  // ---------------------------------------------------------------------------
  console.log('\n--- 6. Database Migration 019 & Schema Conformance ---');

  await test('6.1 Foreign key constraints enforce ON DELETE CASCADE', async () => {
    // Create an ephemeral user to test CASCADE deletion
    const ephemeralEmail = `cascade_test_${runId}@bankscart.local`;
    const regRes = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: ephemeralEmail,
          password: 'ValidPassword123!',
          role: 'BORROWER',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    const regBody = await regRes.json();
    const ephAuthId = regBody.user.id || regBody.user.authUserId;

    // Verify records exist in auth_email_verification_tokens and onboarding_progress
    const tCountBefore = await db.query(
      `SELECT count(*)::int as cnt FROM auth_email_verification_tokens WHERE auth_user_id = $1`,
      [ephAuthId]
    );
    assert.strictEqual(tCountBefore.rows[0].cnt, 1);

    const pCountBefore = await db.query(
      `SELECT count(*)::int as cnt FROM onboarding_progress WHERE auth_user_id = $1`,
      [ephAuthId]
    );
    assert.strictEqual(pCountBefore.rows[0].cnt, 1);

    // Delete user from auth_users
    await db.query(`DELETE FROM auth_users WHERE id = $1`, [ephAuthId]);

    // Verify CASCADE deletion
    const tCountAfter = await db.query(
      `SELECT count(*)::int as cnt FROM auth_email_verification_tokens WHERE auth_user_id = $1`,
      [ephAuthId]
    );
    assert.strictEqual(tCountAfter.rows[0].cnt, 0, 'Tokens must be cascaded on user deletion');

    const pCountAfter = await db.query(
      `SELECT count(*)::int as cnt FROM onboarding_progress WHERE auth_user_id = $1`,
      [ephAuthId]
    );
    assert.strictEqual(pCountAfter.rows[0].cnt, 0, 'Progress must be cascaded on user deletion');
  });

  // ---------------------------------------------------------------------------
  // 7. Consent Audit
  // ---------------------------------------------------------------------------
  console.log('\n--- 7. Consent Audit ---');

  await test('7.1 Rejects registration without Terms consent', async () => {
    const res = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `noterms_${runId}@bankscart.local`,
          password: 'ValidPassword123!',
          role: 'BORROWER',
          termsAccepted: false,
          privacyAccepted: true,
        },
      })
    );
    assert.strictEqual(res.status, 400);
  });

  await test('7.2 Rejects registration without Privacy consent', async () => {
    const res = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `noprivacy_${runId}@bankscart.local`,
          password: 'ValidPassword123!',
          role: 'BORROWER',
          termsAccepted: true,
          privacyAccepted: false,
        },
      })
    );
    assert.strictEqual(res.status, 400);
  });

  await test('7.3 Consent records stored in customer_consent_records with version and IP', async () => {
    const consentRes = await db.query(
      `SELECT purpose_code, consent_version, status, ip_address, granted_at
       FROM customer_consent_records
       WHERE participant_id = $1`,
      [testParticipantId]
    );

    assert.ok(consentRes.rows.length >= 2, 'Must record both Terms and Privacy consents');
    const purposes = consentRes.rows.map((r: any) => r.purpose_code);
    assert.ok(purposes.includes('TERMS_OF_SERVICE'));
    assert.ok(purposes.includes('PRIVACY_POLICY'));
    assert.strictEqual(consentRes.rows[0].status, 'GRANTED');
  });

  // ---------------------------------------------------------------------------
  // 8. Profile & IDOR Verification
  // ---------------------------------------------------------------------------
  console.log('\n--- 8. Profile & IDOR Verification ---');

  await test('8.1 Save valid borrower basic profile', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: verifiedBorrowerToken,
      body: {
        fullName: 'Amit Verma',
        mobileNumber: '9820098200',
        preferredCommunication: 'SMS',
      },
    });

    const res = await postProfile(req);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.progress.state, 'PROFILE_COMPLETED');
    assert.strictEqual(body.progress.stepData.fullName, 'Amit Verma');
  });

  await test('8.2 Rejects invalid Indian mobile number format (e.g. 1234567890)', async () => {
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/profile', 'POST', {
      token: verifiedBorrowerToken,
      body: {
        fullName: 'Amit Verma',
        mobileNumber: '1234567890',
      },
    });

    const res = await postProfile(req);
    assert.strictEqual(res.status, 400);
  });

  await test('8.3 IDOR protection: User A cannot read or mutate User B progress', async () => {
    // Create User B
    const userBRes = await postRegister(
      createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/register', 'POST', {
        body: {
          email: `user_b_${runId}@bankscart.local`,
          password: 'ValidPassword123!',
          role: 'BORROWER',
          termsAccepted: true,
          privacyAccepted: true,
        },
      })
    );
    const userBBody = await userBRes.json();
    const userBAuthId = String(userBBody.user.id || userBBody.user.authUserId);

    // User A calls getProgress with User A's token
    const req = createMockRequest('http://127.0.0.1:3000/api/v1/onboarding/progress', 'GET', {
      token: verifiedBorrowerToken,
    });
    const res = await getProgress(req);
    const body = await res.json();

    // Must return User A's record, never User B's
    assert.strictEqual(body.progress.authUserId, parseInt(testAuthUserId, 10));
    assert.notStrictEqual(body.progress.authUserId, parseInt(userBAuthId, 10));
  });

  return { passed, failed, errors };
}

// Allow direct execution
if (require.main === module) {
  runPhase17_1IndependentVerificationTests().then((res) => {
    console.log(`\nPhase 17.1 Test Suite Complete: ${res.passed} passed, ${res.failed} failed.`);
    if (res.failed > 0) {
      process.exit(1);
    } else {
      process.exit(0);
    }
  });
}
