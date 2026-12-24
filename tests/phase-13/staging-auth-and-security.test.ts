// =============================================================================
// Phase 13 Workstreams A, D & F: Real Staging Authentication, Session Security,
// CSRF Protection, Persona-Switch Lockdown, & Health/Readiness Verification
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { SessionManager } from '../../src/lib/auth/session';
import { CsrfProtection } from '../../src/lib/auth/csrf';
import { TotpMfa } from '../../src/lib/auth/totp';
import { OidcProviderAdapter } from '../../src/lib/auth/oidc-adapter';
import { EnvironmentSecurityValidator } from '../../src/lib/security/env-validator';
import { SecurityRateLimiter } from '../../src/lib/security/rate-limiter';

import { POST as roleSwitchPOST } from '../../src/app/api/role/switch/route';
import { GET as stateGET } from '../../src/app/api/state/route';
import { GET as healthGET } from '../../src/app/api/health/route';
import { GET as readyGET } from '../../src/app/api/ready/route';
import { POST as registerPOST } from '../../src/app/api/v1/onboarding/register/route';
import { POST as loginPOST } from '../../src/app/api/v1/auth/login/route';
import { POST as logoutPOST } from '../../src/app/api/v1/auth/logout/route';
import { GET as sessionGET, POST as sessionRotatePOST } from '../../src/app/api/v1/auth/session/route';
import { POST as assignRolePOST } from '../../src/app/api/v1/auth/admin/assign-role/route';
import { POST as decisionPOST } from '../../src/app/api/v1/admin/access-requests/[id]/decision/route';
import { GET as adminAnalyticsGET } from '../../src/app/api/v1/admin/analytics/route';
import { GET as adminIntegrationsGET } from '../../src/app/api/v1/admin/integrations/route';
import { GET as servicingLoansGET } from '../../src/app/api/v1/servicing/loans/route';

function makeReq(
  url: string,
  options?: {
    method?: string;
    body?: any;
    headers?: Record<string, string>;
    cookies?: Record<string, string>;
  }
): NextRequest {
  const headers = new Headers(options?.headers || {});
  if (options?.cookies) {
    const cookieStr = Object.entries(options.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    headers.set('cookie', cookieStr);
  }
  if (options?.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new NextRequest(url, {
    method: options?.method || 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

export async function runPhase13AuthSecurityTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ ${name}`);
    } catch (err: any) {
      failed++;
      errors.push(`${name}: ${err.message}`);
      console.error(`  ✗ ${name}: ${err.message}`);
    }
  }

  console.log('\n--- Running Phase 13 Staging Auth, CSRF & Deployment Security Tests ---');

  const db = await PostgresConnectionManager.getClient();
  const authService = new StagingAuthService(db);
  SecurityRateLimiter.clearAll();
  SessionManager.clearRevocationCacheForTests();

  const suffix = crypto.randomBytes(4).toString('hex');
  const borrowerEmail = `borrower.p13.${suffix}@staging.example.in`;
  const borrowerPass = 'StrongStagingPass#2026!';
  const adminEmail = `admin.p13.${suffix}@staging.example.in`;
  const adminPass = 'AdminVaultPass#2026!';

  let borrowerToken = '';
  let borrowerCsrf = '';
  let borrowerAuthUserId = 0;
  let adminMfaSecret = '';
  let adminToken = '';

  // 1. Valid customer registration & login
  await test('Auth 1: Valid retail borrower registration and login issues signed session + CSRF token', async () => {
    const regRes = await registerPOST(
      makeReq('http://localhost:3000/api/v1/onboarding/register', {
        method: 'POST',
        body: { email: borrowerEmail, password: borrowerPass, role: 'BORROWER', termsAccepted: true, privacyAccepted: true },
      })
    );
    assert.strictEqual(regRes.status, 201, `Expected 201, got ${regRes.status}`);
    const regJson = await regRes.json();
    assert.strictEqual(regJson.success, true);
    assert.strictEqual(regJson.user.role, 'BORROWER');
    borrowerAuthUserId = regJson.user.authUserId;

    const loginRes = await loginPOST(
      makeReq('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        body: { email: borrowerEmail, password: borrowerPass },
      })
    );
    assert.strictEqual(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.strictEqual(loginJson.success, true);
    assert.ok(loginJson.csrfToken, 'CSRF token must be issued');
    borrowerCsrf = loginJson.csrfToken;

    const setCookie = loginRes.headers.get('set-cookie') || '';
    assert.ok(setCookie.includes('ldc_session='), 'HttpOnly ldc_session cookie must be set');
    assert.ok(setCookie.toLowerCase().includes('httponly'), 'Session cookie must be HttpOnly');
    assert.ok(setCookie.toLowerCase().includes('samesite=lax'), 'Session cookie must be SameSite=Lax');

    const match = setCookie.match(/ldc_session=([^;]+)/);
    assert.ok(match && match[1], 'Must extract signed session token from cookie');
    borrowerToken = match[1];
  });

  // 2. Invalid login & brute-force lockout
  await test('Auth 2: Invalid password returns 401 and brute-force lockout engages after 5 failures', async () => {
    const attackerEmail = `bruteforce.${suffix}@staging.example.in`;
    await authService.registerCustomer({
      email: attackerEmail,
      password: 'ValidUserPass#2026!',
      role: 'LENDER',
    });

    for (let i = 0; i < 5; i++) {
      const r = await loginPOST(
        makeReq('http://localhost:3000/api/v1/auth/login', {
          method: 'POST',
          headers: { 'x-forwarded-for': '198.51.100.42' },
          body: { email: attackerEmail, password: 'WrongPassword#999' },
        })
      );
      assert.strictEqual(r.status, 401);
    }

    const lockedRes = await loginPOST(
      makeReq('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.42' },
        body: { email: attackerEmail, password: 'ValidUserPass#2026!' },
      })
    );
    assert.strictEqual(lockedRes.status, 429, '6th attempt must be rate-limited/locked (429)');
  });

  // 3. Expired session rejected
  await test('Auth 3: Expired session token is rejected with 401', async () => {
    const expiredToken = SessionManager.createSessionToken('101', 'BORROWER', -10);
    const check = SessionManager.verifySessionToken(expiredToken);
    assert.strictEqual(check.valid, false);
    assert.ok(check.error?.includes('expired'));

    const res = await sessionGET(
      makeReq('http://localhost:3000/api/v1/auth/session', {
        headers: { authorization: `Bearer ${expiredToken}` },
      })
    );
    assert.strictEqual(res.status, 401);
  });

  // 4. Invalid / forged signature rejected
  await test('Auth 4: Tampered or forged JWT session signature is rejected with 401', async () => {
    const parts = borrowerToken.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ userId: '1', role: 'ADMIN', sessionId: 'forged', iat: 1, exp: 9999999999 })
    ).toString('base64url');
    const tamperedToken = `${parts[0]}.${forgedPayload}.${parts[2]}`;

    const res = await adminAnalyticsGET(
      makeReq('http://localhost:3000/api/v1/admin/analytics', {
        headers: { authorization: `Bearer ${tamperedToken}` },
      })
    );
    assert.strictEqual(res.status, 401);
  });

  // 5. Session rotation & Logout invalidation
  await test('Auth 5: Session rotation mints new sessionId and revokes old session; logout invalidates immediately', async () => {
    const rotRes = await sessionRotatePOST(
      makeReq('http://localhost:3000/api/v1/auth/session', {
        method: 'POST',
        cookies: { ldc_session: borrowerToken, ldc_csrf: borrowerCsrf },
        headers: { 'x-csrf-token': borrowerCsrf, origin: 'http://localhost:3000', host: 'localhost:3000' },
      })
    );
    assert.strictEqual(rotRes.status, 200);
    const rotJson = await rotRes.json();
    assert.notStrictEqual(rotJson.sessionId, rotJson.previousSessionId);

    // Old token must now be rejected
    const oldCheck = await sessionGET(
      makeReq('http://localhost:3000/api/v1/auth/session', {
        headers: { authorization: `Bearer ${borrowerToken}` },
      })
    );
    assert.strictEqual(oldCheck.status, 401, 'Rotated-out session token must be immediately invalidated');

    const newCookie = rotRes.headers.get('set-cookie') || '';
    const newMatch = newCookie.match(/ldc_session=([^;]+)/);
    assert.ok(newMatch && newMatch[1]);
    const rotatedToken = newMatch[1];
    const rotatedCsrf = rotJson.csrfToken;

    // Logout must revoke the rotated token immediately
    const outRes = await logoutPOST(
      makeReq('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        cookies: { ldc_session: rotatedToken, ldc_csrf: rotatedCsrf },
        headers: { 'x-csrf-token': rotatedCsrf, origin: 'http://localhost:3000', host: 'localhost:3000' },
      })
    );
    assert.strictEqual(outRes.status, 200);

    const postLogoutCheck = await sessionGET(
      makeReq('http://localhost:3000/api/v1/auth/session', {
        headers: { authorization: `Bearer ${rotatedToken}` },
      })
    );
    assert.strictEqual(postLogoutCheck.status, 401, 'Logged-out session must fail closed with 401');
  });

  // 6. Password recovery & full session revocation
  await test('Auth 6: Single-use password recovery resets password, revokes prior sessions, and blocks token reuse', async () => {
    const loginBefore = await authService.login({ email: borrowerEmail, password: borrowerPass });
    assert.strictEqual(loginBefore.success, true);

    const reqRec = await authService.requestPasswordRecovery(borrowerEmail);
    assert.strictEqual(reqRec.issued, true);
    assert.ok(reqRec.recoveryToken);

    const newPass = 'RecoveredStagingPass#2027!';
    await authService.completePasswordRecovery(reqRec.recoveryToken!, newPass);

    // Old session revoked
    const oldSessionCheck = await authService.verifySessionInDatabase(loginBefore.token!);
    assert.strictEqual(oldSessionCheck.valid, false);

    // Token reuse blocked
    let reuseBlocked = false;
    try {
      await authService.completePasswordRecovery(reqRec.recoveryToken!, 'AnotherPass#2028!');
    } catch (e: any) {
      reuseBlocked = e.message.includes('EXPIRED_OR_USED_RECOVERY_TOKEN');
    }
    assert.strictEqual(reuseBlocked, true, 'Recovery token reuse must be rejected');

    // Login with new password succeeds
    const loginAfter = await authService.login({ email: borrowerEmail, password: newPass });
    assert.strictEqual(loginAfter.success, true);
    borrowerToken = loginAfter.token!;
    borrowerCsrf = loginAfter.csrfToken!;
  });

  // 7. TOTP MFA flow for privileged account
  await test('Auth 7: Privileged ADMIN account enforces RFC 6238 TOTP MFA', async () => {
    const provisioned = await authService.provisionPrivilegedAccount({
      email: adminEmail,
      password: adminPass,
      role: 'ADMIN',
      enableMfa: true,
      allowBootstrap: true,
    });
    assert.ok(provisioned.mfaSecret, 'Admin must have TOTP secret');
    adminMfaSecret = provisioned.mfaSecret!;

    // Attempt without TOTP -> MFA_REQUIRED
    const noMfaRes = await loginPOST(
      makeReq('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        body: { email: adminEmail, password: adminPass },
      })
    );
    assert.strictEqual(noMfaRes.status, 401);
    const noMfaJson = await noMfaRes.json();
    assert.strictEqual(noMfaJson.code, 'MFA_REQUIRED');

    // Attempt with invalid TOTP -> INVALID_MFA_CODE
    const badMfaRes = await loginPOST(
      makeReq('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        body: { email: adminEmail, password: adminPass, totpCode: '000000' },
      })
    );
    assert.strictEqual(badMfaRes.status, 401);

    // Attempt with valid live TOTP -> 200 OK
    const validCode = TotpMfa.generateCode(adminMfaSecret);
    const okMfaRes = await loginPOST(
      makeReq('http://localhost:3000/api/v1/auth/login', {
        method: 'POST',
        body: { email: adminEmail, password: adminPass, totpCode: validCode },
      })
    );
    assert.strictEqual(okMfaRes.status, 200);
    const setCookie = okMfaRes.headers.get('set-cookie') || '';
    const match = setCookie.match(/ldc_session=([^;]+)/);
    assert.ok(match && match[1]);
    adminToken = match[1];
  });

  // 8. Unauthorized role escalation blocked
  await test('Auth 8: Self-registering privileged roles & non-admin role assignment are rejected (403)', async () => {
    const privReg = await registerPOST(
      makeReq('http://localhost:3000/api/v1/onboarding/register', {
        method: 'POST',
        body: { email: `hacker.${suffix}@example.in`, password: 'HackerPass#2026!', role: 'ADMIN' },
      })
    );
    assert.strictEqual(privReg.status, 403);

    const selfEscalate = await assignRolePOST(
      makeReq('http://localhost:3000/api/v1/auth/admin/assign-role', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${borrowerToken}`,
          'x-user-role': 'ADMIN',
        },
        body: { targetAuthUserId: borrowerAuthUserId, role: 'ADMIN' },
      })
    );
    assert.strictEqual(selfEscalate.status, 403);
  });

  // 9. Privileged role authorization (Admin assigns GRO + newly hardened v1 routes)
  await test('Auth 9: Authenticated ADMIN authorizes role assignment and hardened admin routes reject non-admins', async () => {
    const unauthIntegrations = await adminIntegrationsGET(
      makeReq('http://localhost:3000/api/v1/admin/integrations')
    );
    assert.strictEqual(unauthIntegrations.status, 401);

    const borrowerIntegrations = await adminIntegrationsGET(
      makeReq('http://localhost:3000/api/v1/admin/integrations', {
        headers: { authorization: `Bearer ${borrowerToken}`, 'x-user-role': 'ADMIN' },
      })
    );
    assert.strictEqual(borrowerIntegrations.status, 403);

    const adminIntegrations = await adminIntegrationsGET(
      makeReq('http://localhost:3000/api/v1/admin/integrations', {
        headers: { authorization: `Bearer ${adminToken}` },
      })
    );
    assert.strictEqual(adminIntegrations.status, 200);

    const unauthServicing = await servicingLoansGET(
      makeReq('http://localhost:3000/api/v1/servicing/loans')
    );
    assert.strictEqual(unauthServicing.status, 401);

    // Phase 92: this used to turn a lender's login into a staff login on one administrator's word. A customer can never
    // be given a staff role, and a staff role change needs a second person before anything happens.
    const targetReg = await authService.registerCustomer({
      email: `gro.candidate.${suffix}@staging.example.in`,
      password: 'GroCandidatePass#2026!',
      role: 'LENDER',
    });
    const askRole = (token: string, targetAuthUserId: number, role: string) => assignRolePOST(
      makeReq('http://localhost:3000/api/v1/auth/admin/assign-role', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { targetAuthUserId, role, reason: 'Synthetic role change for the test.' },
      })
    );
    assert.strictEqual((await askRole(adminToken, targetReg.user.id, 'GRO')).status, 404);
    const staffMember = async (label: string, role: 'KYC_OFFICER' | 'COMPLIANCE') => {
      const email = `${label}.${suffix}@staging.example.in`;
      const password = 'StaffCandidate#2026!';
      const made = await authService.provisionPrivilegedAccount({ email, password, role, enableMfa: true, allowBootstrap: true });
      const session = await authService.login({ email, password, totpCode: TotpMfa.generateCode(made.mfaSecret!) });
      return { id: made.user.id, token: session.token! };
    };
    const candidate = await staffMember('role.candidate', 'KYC_OFFICER');
    const approver = await staffMember('role.approver', 'COMPLIANCE');
    const roleOf = async (id: number) => (await db.query<{ role: string }>(`SELECT role FROM auth_users WHERE id = $1;`, [id])).rows[0].role;
    const assignRes = await askRole(adminToken, candidate.id, 'GRO');
    assert.strictEqual(assignRes.status, 202);
    const requestId = String((await assignRes.json()).request.id);
    assert.strictEqual(await roleOf(candidate.id), 'KYC_OFFICER');
    const decide = (token: string) => decisionPOST(
      makeReq(`http://localhost:3000/api/v1/admin/access-requests/${requestId}/decision`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: { decision: 'APPROVE', reason: 'Checked with the team lead.' },
      }),
      { params: Promise.resolve({ id: requestId }) }
    );
    assert.strictEqual((await decide(adminToken)).status, 403);
    assert.strictEqual((await decide(approver.token)).status, 200);
    assert.strictEqual(await roleOf(candidate.id), 'GRO');
    assert.strictEqual(await roleOf(targetReg.user.id), 'LENDER');
  });

  // 10. CSRF Protection on cookie-authenticated mutations
  await test('Auth 10: CSRF protection blocks missing, mismatched, and cross-site cookie mutations', async () => {
    const parsed = SessionManager.verifySessionToken(borrowerToken);
    assert.ok(parsed.valid && parsed.payload);

    // Missing CSRF header
    const missingCheck = CsrfProtection.verifyRequest(
      makeReq('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        cookies: { ldc_session: borrowerToken, ldc_csrf: borrowerCsrf },
      }),
      { authTransport: 'cookie', sessionPayload: parsed.payload }
    );
    assert.strictEqual(missingCheck.valid, false);

    // Cross-site Sec-Fetch-Site blocked
    const crossSiteCheck = CsrfProtection.verifyRequest(
      makeReq('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        cookies: { ldc_session: borrowerToken, ldc_csrf: borrowerCsrf },
        headers: { 'x-csrf-token': borrowerCsrf, 'sec-fetch-site': 'cross-site' },
      }),
      { authTransport: 'cookie', sessionPayload: parsed.payload }
    );
    assert.strictEqual(crossSiteCheck.valid, false);

    // Wrong Origin blocked
    const wrongOriginCheck = CsrfProtection.verifyRequest(
      makeReq('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        cookies: { ldc_session: borrowerToken, ldc_csrf: borrowerCsrf },
        headers: { 'x-csrf-token': borrowerCsrf, origin: 'https://evil.example.com', host: 'localhost:3000' },
      }),
      { authTransport: 'cookie', sessionPayload: parsed.payload }
    );
    assert.strictEqual(wrongOriginCheck.valid, false);

    // Valid bound CSRF succeeds
    const validCheck = CsrfProtection.verifyRequest(
      makeReq('http://localhost:3000/api/v1/auth/logout', {
        method: 'POST',
        cookies: { ldc_session: borrowerToken, ldc_csrf: borrowerCsrf },
        headers: { 'x-csrf-token': borrowerCsrf, origin: 'http://localhost:3000', host: 'localhost:3000' },
      }),
      { authTransport: 'cookie', sessionPayload: parsed.payload }
    );
    assert.strictEqual(validCheck.valid, true);
  });

  // 11. Sandbox persona-switch lockdown in staging & production
  await test('Auth 11: /api/role/switch is blocked (403) and decommissioned /api/state fails closed (410) outside authorized dev flag', async () => {
    const prevAppEnv = process.env.APP_ENV;
    const prevDevFlag = process.env.ENABLE_DEV_PERSONA_SWITCH;
    try {
      process.env.APP_ENV = 'staging';
      process.env.ENABLE_DEV_PERSONA_SWITCH = 'true'; // Even if mistakenly set in staging, must stay disabled!

      assert.strictEqual(SessionManager.isDevPersonaSwitchAllowed(), false);

      const switchRes = await roleSwitchPOST(
        makeReq('http://localhost:3000/api/role/switch', {
          method: 'POST',
          body: { role: 'ADMIN' },
        })
      );
      assert.strictEqual(switchRes.status, 403);
      const swJson = await switchRes.json();
      assert.strictEqual(swJson.code, 'PERSONA_SWITCH_DISABLED');

      // Phase 57.2: /api/state was decommissioned and now fails closed with 410 for every caller
      // (stricter than the original 401). It must still never serve data or issue a cookie.
      const stateRes = await stateGET(makeReq('http://localhost:3000/api/state'));
      assert.strictEqual(stateRes.status, 410);
      const stateJson = await stateRes.json();
      assert.strictEqual(stateJson.success, false);
      assert.strictEqual(stateJson.code, 'LEGACY_PROTOTYPE_ROUTE_DECOMMISSIONED');
      assert.strictEqual(stateRes.headers.get('set-cookie'), null, '/api/state must never auto-issue cookie in staging');
    } finally {
      if (prevAppEnv === undefined) delete process.env.APP_ENV;
      else process.env.APP_ENV = prevAppEnv;
      if (prevDevFlag === undefined) delete process.env.ENABLE_DEV_PERSONA_SWITCH;
      else process.env.ENABLE_DEV_PERSONA_SWITCH = prevDevFlag;
    }
  });

  // 12. Secret rotation & strict staging secret validation
  await test('Auth 12: Secret rotation verifies previous-secret tokens and staging fails closed on missing/weak secrets', async () => {
    const secretOld = crypto.randomBytes(32).toString('hex');
    const secretNew = crypto.randomBytes(32).toString('hex');

    const prevSec = process.env.SESSION_SECRET;
    const prevOld = process.env.SESSION_SECRET_PREVIOUS;
    try {
      process.env.SESSION_SECRET = secretOld;
      delete process.env.SESSION_SECRET_PREVIOUS;
      const oldTok = SessionManager.createSessionToken('201', 'LENDER', 600);

      // Rotate to secretNew while keeping secretOld in SESSION_SECRET_PREVIOUS
      process.env.SESSION_SECRET = secretNew;
      process.env.SESSION_SECRET_PREVIOUS = secretOld;
      const verifiedDuringRollover = SessionManager.verifySessionToken(oldTok);
      assert.strictEqual(verifiedDuringRollover.valid, true, 'Old token must verify during key rotation window');

      // Remove secretOld -> old token rejected
      delete process.env.SESSION_SECRET_PREVIOUS;
      const rejectedAfterRollover = SessionManager.verifySessionToken(oldTok);
      assert.strictEqual(rejectedAfterRollover.valid, false);

      // Missing secret in staging throws fail-closed error
      let threwOnMissing = false;
      try {
        SessionManager.getActiveSecret({ APP_ENV: 'staging', NODE_ENV: 'production' });
      } catch (e: any) {
        threwOnMissing = e.message.includes('FATAL_SESSION_SECRET_MISSING');
      }
      assert.strictEqual(threwOnMissing, true);
    } finally {
      if (prevSec === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSec;
      if (prevOld === undefined) delete process.env.SESSION_SECRET_PREVIOUS;
      else process.env.SESSION_SECRET_PREVIOUS = prevOld;
    }
  });

  // 13. Environment validator staging profile & OIDC adapter honest status
  await test('Auth 13: EnvironmentSecurityValidator enforces staging secrets and OIDC adapter reports NOT_CONFIGURED honestly', async () => {
    const invalidStaging = EnvironmentSecurityValidator.validate({
      NODE_ENV: 'production',
      APP_ENV: 'staging',
      ENABLE_DEV_PERSONA_SWITCH: 'true',
      SESSION_SECRET: 'short',
    });
    assert.strictEqual(invalidStaging.isValid, false);
    assert.ok(invalidStaging.missingRequired.includes('DATABASE_URL'));
    assert.ok(invalidStaging.weakKeys.some((k) => k.includes('ENABLE_DEV_PERSONA_SWITCH')));

    const oidcStatus = OidcProviderAdapter.getStatus({} as NodeJS.ProcessEnv);
    assert.strictEqual(oidcStatus.configured, false);
    assert.strictEqual(oidcStatus.status, 'NOT_CONFIGURED');

    // Verify PKCE URL generation works cleanly when configured
    const authReq = OidcProviderAdapter.buildAuthorizationRequest('https://idp.example.internal/authorize', {
      issuerUrl: 'https://idp.example.internal',
      clientId: 'client_staging_test',
      clientSecret: 'test_secret',
      redirectUri: 'https://staging.example.in/api/v1/auth/oidc/callback',
    });
    assert.ok(authReq.url.includes('code_challenge_method=S256'));
    assert.ok(authReq.codeVerifier.length >= 32);
  });

  // 14. Health & Readiness probes separate liveness, readiness, and financialReadiness without leaking secrets
  await test('Auth 14: /api/health and /api/ready separate liveness/readiness/financialReadiness and leak zero secrets', async () => {
    const healthRes = await healthGET(makeReq('http://localhost:3000/api/health'));
    assert.strictEqual(healthRes.status, 200);
    const hJson = await healthRes.json();
    assert.strictEqual(hJson.probe, 'liveness');
    assert.strictEqual(hJson.status, 'UP');
    assert.ok(hJson.correlationId);

    const readyRes = await readyGET(makeReq('http://localhost:3000/api/ready'));
    assert.strictEqual(readyRes.status, 200);
    const rJson = await readyRes.json();
    assert.strictEqual(rJson.probe, 'readiness');
    assert.strictEqual(rJson.readiness, 'READY');
    assert.strictEqual(rJson.financialReadiness.liveFinancialExecutionAllowed, false);
    assert.strictEqual(rJson.financialReadiness.isCompletelyLocked, true);
    assert.strictEqual(rJson.checks.migrations.status, 'UP');

    const rawText = JSON.stringify(rJson);
    assert.ok(!rawText.includes('postgresql://'), 'Health response must never expose DATABASE_URL');
    assert.ok(!rawText.includes('password'), 'Health response must never expose passwords');
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase13AuthSecurityTests().then((res) => {
    console.log(`\nPhase 13 Auth & Security Summary: ${res.passed} passed, ${res.failed} failed`);
    if (res.failed > 0) {
      console.error(res.errors);
      process.exit(1);
    }
  });
}
