// =============================================================================
// Phase 15: Security Blocker Verification & Remediation Test Suite
// Independently tests and verifies:
//   - SEC-01: Borrower Onboarding Identity Spoofing (BOLA/IDOR)
//   - SEC-02: Lender Onboarding Identity Spoofing (BOLA/IDOR)
//   - SEC-03: Consent Management Identity Spoofing (BOLA/IDOR)
//   - SEC-04: Settlement Waiver & Execution Authorization (Financial Integrity)
//   - SEC-05: Repayment Loan Ownership Check (Tenant Isolation)
//   - SEC-06: Development Persona Switch Security (Fail-Closed & No Admin Escalation)
//   - SEC-08: Cross-Subdomain CSRF (Strict Whitelist Origin Validation)
//   - SEC-09: Client-Controlled Audit Actor in Repayments (Authoritative Server Actor)
//   - SEC-10: CA UDIN Format Validation vs Verification Truthfulness
//   - SEC-11: Session Token Redaction (Current and Future Bankscart Identifiers)
//   - SEC-12: TOTP Issuer Configuration
// =============================================================================

import assert from 'assert';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { SessionManager } from '../../src/lib/auth/session';
import { EnvironmentSecurityValidator } from '../../src/lib/security/env-validator';
import { TotpMfa } from '../../src/lib/auth/totp';

// Import Route Handlers
import { POST as postBorrowerOnboarding } from '../../src/app/api/v1/onboarding/borrower/route';
import { POST as postLenderOnboarding } from '../../src/app/api/v1/onboarding/lender/route';
import { POST as postConsents } from '../../src/app/api/v1/onboarding/consents/route';
import { POST as postSettlement } from '../../src/app/api/v1/servicing/loans/[id]/settlement/route';
import { POST as postRepayments } from '../../src/app/api/v1/servicing/loans/[id]/repayments/route';
import { POST as postRoleSwitch } from '../../src/app/api/role/switch/route';
import { middleware } from '../../src/middleware';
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

export async function runPhase15SecurityTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=============================================================================');
  console.log('RUNNING PHASE 15 SECURITY BLOCKER VERIFICATION & REMEDIATION TESTS');
  console.log('=============================================================================');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const db = await PostgresConnectionManager.getClient();

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  ✓ ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ✗ ${name}: ${err.message}`);
      failed++;
      errors.push(`${name}: ${err.message}`);
    }
  }

  // Generate verified session tokens
  const borrower101Token = await trackedTestToken('101', 'BORROWER');
  const borrower102Token = await trackedTestToken('102', 'BORROWER');
  const lender201Token = await trackedTestToken('201', 'LENDER');
  const lender202Token = await trackedTestToken('202', 'LENDER');
  const adminToken = await trackedTestToken('1', 'ADMIN');
  const opsToken = await trackedTestToken('501', 'OPERATIONS');

  // Seed baseline test records in PostgreSQL if needed
  await db.query(`
    INSERT INTO participants (id, participant_type, status, email, mobile_number)
    VALUES
      (101, 'BORROWER', 'ACTIVE', 'borrower101@bankscart.test', '+919876543101'),
      (102, 'BORROWER', 'ACTIVE', 'borrower102@bankscart.test', '+919876543102'),
      (201, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender201@bankscart.test', '+919876543201'),
      (202, 'INDIVIDUAL_LENDER', 'ACTIVE', 'lender202@bankscart.test', '+919876543202')
    ON CONFLICT (id) DO UPDATE SET status = 'ACTIVE';
  `);

  // Seed borrower profiles for 101 and 102
  await db.query(`
    INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score)
    VALUES
      (101, 'SALARIED', 6000000, 'RENTED', 750),
      (102, 'SALARIED', 6000000, 'RENTED', 750)
    ON CONFLICT (participant_id) DO NOTHING;
  `);

  // Ensure test loans exist for settlement and repayment tests
  await db.query(`
    INSERT INTO loan_applications (id, borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status)
    VALUES
      (9001, 101, 'PERSONAL_P2P', 10000000, 12, 'Settlement Test 101', 'APPROVED'),
      (9002, 102, 'PERSONAL_P2P', 10000000, 12, 'Settlement Test 102', 'APPROVED')
    ON CONFLICT (id) DO NOTHING;
  `);

  await db.query(`
    INSERT INTO loans (
      id, application_id, borrower_id, principal_amount_paise, interest_rate_bps,
      apr_bps, tenure_months, monthly_emi_paise, status
    ) VALUES
      (9001, 9001, 101, 10000000, 1200, 1400, 12, 888488, 'ACTIVE'),
      (9002, 9002, 102, 10000000, 1200, 1400, 12, 888488, 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET borrower_id = EXCLUDED.borrower_id, status = 'ACTIVE';
  `);

  await db.query(`
    INSERT INTO loan_servicing_accounts (
      id, loan_id, account_number, current_principal_outstanding_paise, current_interest_outstanding_paise,
      current_dpd, dpd_bucket, status
    ) VALUES
      (9001, 9001, 'LDC-SRV-9001', 10000000, 192115, 0, 'CURRENT', 'ACTIVE'),
      (9002, 9002, 'LDC-SRV-9002', 10000000, 100000, 0, 'CURRENT', 'ACTIVE')
    ON CONFLICT (id) DO UPDATE SET loan_id = EXCLUDED.loan_id, current_principal_outstanding_paise = 10000000, status = 'ACTIVE';
  `);

  await db.query(`
    INSERT INTO repayment_schedules (
      loan_id, installment_number, due_date, principal_due_paise,
      interest_due_paise, total_installment_paise, status
    ) VALUES
      (9001, 1, CURRENT_DATE + INTERVAL '30 days', 788488, 100000, 888488, 'PENDING'),
      (9001, 2, CURRENT_DATE + INTERVAL '60 days', 796373, 92115, 888488, 'PENDING'),
      (9002, 1, CURRENT_DATE + INTERVAL '30 days', 788488, 100000, 888488, 'PENDING')
    ON CONFLICT DO NOTHING;
  `);

  // Seed loan agreements needed for settlement
  await db.query(`
    INSERT INTO loan_agreement_templates (id, template_code, name, version, is_active, template_body)
    VALUES ('TPL_STANDARD_P2P_V1', 'TPL_STD_P2P', 'Standard Agreement', 1, TRUE, 'Body')
    ON CONFLICT (id) DO NOTHING;
  `);
  await db.query(`
    INSERT INTO loan_agreements (
      agreement_uuid, loan_id, borrower_id, template_id, document_version, status, document_hash, contract_data_json
    ) VALUES
      ('AGR-TEST-9001', 9001, 101, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_9001', '{}'),
      ('AGR-TEST-9002', 9002, 102, 'TPL_STANDARD_P2P_V1', 1, 'FULLY_SIGNED', 'mock_hash_9002', '{}')
    ON CONFLICT DO NOTHING;
  `);

  // ===========================================================================
  // 1. SEC-01: Borrower Onboarding Identity Spoofing
  // ===========================================================================
  await test('SEC-01: Unauthenticated borrower onboarding attempt is rejected (401)', async () => {
    const req = createMockRequest('/api/v1/onboarding/borrower', 'POST', {
      body: {
        participantId: 101,
        firstName: 'Malicious',
        lastName: 'Actor',
        dateOfBirth: '1990-01-01',
        pan: 'ABCDE1234F',
        bankAccountNumber: '1234567890',
        bankIfsc: 'ICIC0000011',
      },
    });

    const res = await postBorrowerOnboarding(req);
    assert.strictEqual(res.status, 401, 'Must reject anonymous borrower onboarding with 401');
  });

  await test('SEC-01: Borrower A cannot submit onboarding with Borrower B participant ID (BOLA/IDOR 403)', async () => {
    const req = createMockRequest('/api/v1/onboarding/borrower', 'POST', {
      token: borrower101Token, // Authenticated as Borrower 101
      body: {
        participantId: 102, // Attacking Borrower 102
        firstName: 'Tampered',
        lastName: 'Profile',
        dateOfBirth: '1992-05-15',
        pan: 'ABCDE9999F',
        bankAccountNumber: '9999999999',
        bankIfsc: 'HDFC0000060',
      },
    });

    const res = await postBorrowerOnboarding(req);
    assert.strictEqual(res.status, 403, 'Must reject IDOR spoofing with 403 Forbidden');
    const json = await res.json();
    assert.strictEqual(json.code, 'BOLA_IDOR_VIOLATION');
  });

  await test('SEC-01: Legitimate Borrower A onboarding succeeds and derives identity from session', async () => {
    const req = createMockRequest('/api/v1/onboarding/borrower', 'POST', {
      token: borrower101Token,
      body: {
        consentsAccepted: true, // Phase 58.6: explicit DPDP consent (onboarding refuses without it)
        firstName: 'Rahul',
        lastName: 'Sharma',
        dateOfBirth: '1992-04-18',
        gender: 'MALE',
        occupationType: 'SALARIED',
        sourceOfFunds: 'SALARY',
        annualIncomePaise: '75000000',
        pan: 'ABCDE1234F',
        bankAccountNumber: '10987654321',
        bankIfsc: 'ICIC0000011',
        addressLine1: 'B-402, Green Meadows',
        city: 'Pune',
        state: 'Maharashtra',
        pincode: '411001',
      },
    });

    const res = await postBorrowerOnboarding(req);
    assert.strictEqual(res.status, 200, 'Legitimate borrower onboarding must succeed');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.result.participantId, 101, 'Result must match authenticated session identity');
  });

  // ===========================================================================
  // 2. SEC-02: Lender Onboarding Identity Spoofing
  // ===========================================================================
  await test('SEC-02: Unauthenticated lender onboarding attempt is rejected (401)', async () => {
    const req = createMockRequest('/api/v1/onboarding/lender', 'POST', {
      body: {
        participantId: 201,
        firstName: 'Anonymous',
        lastName: 'Lender',
        dateOfBirth: '1985-01-01',
        pan: 'ABCDE5678F',
        bankAccountNumber: '98765432109',
        bankIfsc: 'HDFC0000060',
      },
    });

    const res = await postLenderOnboarding(req);
    assert.strictEqual(res.status, 401, 'Must reject anonymous lender onboarding with 401');
  });

  await test('SEC-02: Lender A cannot submit onboarding for Lender B participant ID (BOLA/IDOR 403)', async () => {
    const req = createMockRequest('/api/v1/onboarding/lender', 'POST', {
      token: lender201Token, // Authenticated as Lender 201
      body: {
        participantId: 202, // Attacking Lender 202
        firstName: 'Tampered',
        lastName: 'Investor',
        dateOfBirth: '1988-11-23',
        pan: 'ABCDE5678F',
        bankAccountNumber: '98765432109',
        bankIfsc: 'HDFC0000060',
        plannedP2pExposurePaise: '50000000',
      },
    });

    const res = await postLenderOnboarding(req);
    assert.strictEqual(res.status, 403, 'Must reject IDOR spoofing with 403 Forbidden');
    const json = await res.json();
    assert.strictEqual(json.code, 'BOLA_IDOR_VIOLATION');
  });

  await test('SEC-02: Legitimate Lender A onboarding succeeds and derives identity from session', async () => {
    const req = createMockRequest('/api/v1/onboarding/lender', 'POST', {
      token: lender201Token,
      body: {
        consentsAccepted: true, // Phase 58.6: explicit DPDP consent (onboarding refuses without it)
        firstName: 'Priya',
        lastName: 'Patel',
        dateOfBirth: '1988-11-23',
        occupationType: 'BUSINESS',
        isPoliticallyExposed: false,
        sourceOfFunds: 'BUSINESS_PROFITS',
        pan: 'ABCDE5678F',
        bankAccountNumber: '98765432109',
        bankIfsc: 'HDFC0000060',
        plannedP2pExposurePaise: '50000000', // ₹5 Lakhs
        declaredOutsideP2pExposurePaise: '20000000',
        hasCaNetWorthCert: false,
      },
    });

    const res = await postLenderOnboarding(req);
    assert.strictEqual(res.status, 200, 'Legitimate lender onboarding must succeed');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(json.result.participantId, 201, 'Result must match authenticated session identity');
  });

  // ===========================================================================
  // 3. SEC-03: Consent Management Identity Spoofing
  // ===========================================================================
  await test('SEC-03: Anonymous user cannot grant or withdraw consent (401)', async () => {
    const req = createMockRequest('/api/v1/onboarding/consents', 'POST', {
      body: {
        participantId: 101,
        purposeCode: 'BORROWER_IDENTITY_DISCLOSURE',
        action: 'GRANT',
      },
    });

    const res = await postConsents(req);
    assert.strictEqual(res.status, 401, 'Anonymous consent action must return 401');
  });

  await test('SEC-03: User A cannot withdraw or grant consent for User B (BOLA/IDOR 403)', async () => {
    const req = createMockRequest('/api/v1/onboarding/consents', 'POST', {
      token: borrower101Token, // Authenticated as 101
      body: {
        participantId: 102, // Attacking User 102
        purposeCode: 'BORROWER_IDENTITY_DISCLOSURE',
        action: 'WITHDRAW',
      },
    });

    const res = await postConsents(req);
    assert.strictEqual(res.status, 403, 'Cross-user consent modification must return 403');
    const json = await res.json();
    assert.strictEqual(json.code, 'BOLA_IDOR_VIOLATION');
  });

  await test('SEC-03: User A can grant and withdraw consent for their own identity', async () => {
    const grantReq = createMockRequest('/api/v1/onboarding/consents', 'POST', {
      token: borrower101Token,
      body: {
        purposeCode: 'BORROWER_IDENTITY_DISCLOSURE',
        action: 'GRANT',
        affirmative: true, // F65-33: explicit affirmative flag; server records its own consent text
      },
    });

    const grantRes = await postConsents(grantReq);
    assert.strictEqual(grantRes.status, 200, 'Legitimate consent grant must succeed');

    const withdrawReq = createMockRequest('/api/v1/onboarding/consents', 'POST', {
      token: borrower101Token,
      body: {
        purposeCode: 'BORROWER_IDENTITY_DISCLOSURE',
        action: 'WITHDRAW',
      },
    });

    const withdrawRes = await postConsents(withdrawReq);
    assert.strictEqual(withdrawRes.status, 200, 'Legitimate consent withdrawal must succeed');
  });

  // ===========================================================================
  // 4. SEC-04: Settlement Waiver & Execution Authorization
  // ===========================================================================
  await test('SEC-04: Anonymous user cannot generate a settlement quote (401)', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9001/settlement', 'POST', {
      body: { action: 'GENERATE_QUOTE' },
    });
    const res = await postSettlement(req, { params: Promise.resolve({ id: '9001' }) });
    assert.strictEqual(res.status, 401, 'Anonymous quote request must return 401');
  });

  await test('SEC-04: Borrower cannot generate quote for another borrower loan (BOLA/IDOR 403)', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9002/settlement', 'POST', {
      token: borrower101Token, // Borrower 101 trying to access Loan 9002 (owned by 102)
      body: { action: 'GENERATE_QUOTE' },
    });
    const res = await postSettlement(req, { params: Promise.resolve({ id: '9002' }) });
    assert.strictEqual(res.status, 403, 'Cross-borrower settlement quote must return 403');
  });

  await test('SEC-04: Borrower cannot specify self-granted waiver in settlement quote (403 UNAUTHORIZED_WAIVER)', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9001/settlement', 'POST', {
      token: borrower101Token, // Borrower 101 on Loan 9001
      body: {
        action: 'GENERATE_QUOTE',
        waiverPaise: 5000000, // Attempting to grant ₹50,000 waiver
      },
    });
    const res = await postSettlement(req, { params: Promise.resolve({ id: '9001' }) });
    assert.strictEqual(res.status, 403, 'Self-specified waiver must be rejected with 403');
    const json = await res.json();
    assert.strictEqual(json.code, 'UNAUTHORIZED_WAIVER');
  });

  await test('SEC-04: Borrower can generate standard payoff quote with zero waiver', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9001/settlement', 'POST', {
      token: borrower101Token,
      body: {
        action: 'GENERATE_QUOTE',
      },
    });
    const res = await postSettlement(req, { params: Promise.resolve({ id: '9001' }) });
    assert.strictEqual(res.status, 200, 'Legitimate standard payoff quote must succeed');
    const json = await res.json();
    assert.strictEqual(json.success, true);
    assert.strictEqual(BigInt(json.data.prepayment_waiver_paise), 0n, 'Waiver must be strictly 0 for borrower quotes');
  });

  await test('SEC-04: Operations Maker/Admin can generate authorized quote with waiver', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9001/settlement', 'POST', {
      token: opsToken,
      body: {
        action: 'GENERATE_QUOTE',
        waiverPaise: 10000, // ₹100 authorized concession
        waiverReason: 'Hardship concession approved by operations', // Phase 70: staff write their own reason
      },
    });
    const res = await postSettlement(req, { params: Promise.resolve({ id: '9001' }) });
    assert.strictEqual(res.status, 200, 'Operations quote with waiver must succeed');
    const json = await res.json();
    assert.strictEqual(BigInt(json.data.prepayment_waiver_paise), 10000n);
  });

  await test('SEC-04: Borrower cannot execute settlement on another borrower loan (BOLA/IDOR 403)', async () => {
    // Generate valid quote for Loan 9002
    const opsReq = createMockRequest('/api/v1/servicing/loans/9002/settlement', 'POST', {
      token: opsToken,
      body: { action: 'GENERATE_QUOTE' },
    });
    const opsRes = await postSettlement(opsReq, { params: Promise.resolve({ id: '9002' }) });
    const opsJson = await opsRes.json();
    const quoteUuid = opsJson.data.quote_uuid;
    const totalPaise = opsJson.data.total_settlement_paise;

    // Borrower 101 attempts to execute settlement on Loan 9002 (owned by 102)
    const attackReq = createMockRequest('/api/v1/servicing/loans/9002/settlement', 'POST', {
      token: borrower101Token,
      body: {
        action: 'EXECUTE_SETTLEMENT',
        quoteUuid,
        paymentAmountPaise: totalPaise,
      },
    });
    const attackRes = await postSettlement(attackReq, { params: Promise.resolve({ id: '9002' }) });
    assert.strictEqual(attackRes.status, 403, 'Cross-user settlement execution must return 403');
  });

  // ===========================================================================
  // 5. SEC-05 & SEC-09: Repayments Loan Ownership & Actor Impersonation
  // ===========================================================================
  await test('SEC-05: Borrower A cannot submit repayment against Borrower B loan (Tenant Isolation 403)', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9002/repayments', 'POST', {
      token: borrower101Token, // Borrower 101 on Loan 9002 (owned by 102)
      body: {
        amountPaise: 500000,
      },
    });
    const res = await postRepayments(req, { params: Promise.resolve({ id: '9002' }) });
    assert.strictEqual(res.status, 403, 'Cross-borrower repayment must return 403');
  });

  await test('SEC-09: Client cannot spoof allocatedBy / actorId in repayment audit trail', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9001/repayments', 'POST', {
      token: borrower101Token,
      body: {
        amountPaise: 100000, // ₹1,000 partial payment
        actorId: 'SPOOFED_ICICI_TRUSTEE_OFFICER', // Attacking actor field
      },
    });

    const res = await postRepayments(req, { params: Promise.resolve({ id: '9001' }) });
    assert.strictEqual(res.status, 200, 'Authorized repayment must succeed');

    // Verify in database that allocated_by is derived from session and NOT spoofed string
    const auditRes = await db.query(
      `SELECT details->>'allocatedBy' AS allocated_by, actor_role
       FROM audit_events
       WHERE target_entity_type = 'LOAN' AND target_entity_id = '9001' AND action_type = 'REPAYMENT_ALLOCATED'
       ORDER BY id DESC LIMIT 1;`
    );
    assert(auditRes.rows.length > 0, 'Repayment audit event must be recorded');
    const recordedActor = auditRes.rows[0].allocated_by;
    assert.notStrictEqual(
      recordedActor,
      'SPOOFED_ICICI_TRUSTEE_OFFICER',
      'Audit record must NOT accept client spoofed actor string'
    );
    assert.strictEqual(
      recordedActor,
      'USER_BORROWER_101',
      'Audit record must be authoritatively derived from server session'
    );
  });

  // ===========================================================================
  // 6. SEC-06: Development Persona Switch Security
  // ===========================================================================
  await test('SEC-06: Persona switch endpoint rejects privileged ADMIN escalation (403)', async () => {
    // In dev mode with flag on, check whether ADMIN escalation is blocked
    const originalNodeEnv = process.env.NODE_ENV;
    const originalAppEnv = process.env.APP_ENV;
    const originalFlag = process.env.ENABLE_DEV_PERSONA_SWITCH;

    (process.env as any).NODE_ENV = 'development';
    delete process.env.APP_ENV;
    process.env.ENABLE_DEV_PERSONA_SWITCH = 'true';

    try {
      const req = createMockRequest('/api/role/switch', 'POST', {
        body: { role: 'ADMIN' },
      });
      const res = await postRoleSwitch(req);
      assert.strictEqual(res.status, 403, 'Privileged role escalation via persona switch must return 403');
      const json = await res.json();
      assert(json.code === 'PRIVILEGED_ROLE_SWITCH_BLOCKED' || json.code === 'PERSONA_SWITCH_DISABLED');
    } finally {
      (process.env as any).NODE_ENV = originalNodeEnv;
      process.env.APP_ENV = originalAppEnv;
      process.env.ENABLE_DEV_PERSONA_SWITCH = originalFlag;
    }
  });

  await test('SEC-06: Persona switch is completely disabled in staging & production environments (403)', async () => {
    const testEnvs = [
      { APP_ENV: 'staging', NODE_ENV: 'production' },
      { APP_ENV: 'production', NODE_ENV: 'production' },
      { APP_ENV: 'staging', NODE_ENV: 'development', ENABLE_DEV_PERSONA_SWITCH: 'true' },
    ];

    for (const envConf of testEnvs) {
      const origNode = process.env.NODE_ENV;
      const origApp = process.env.APP_ENV;
      const origFlag = process.env.ENABLE_DEV_PERSONA_SWITCH;

      (process.env as any).NODE_ENV = envConf.NODE_ENV;
      process.env.APP_ENV = envConf.APP_ENV;
      if (envConf.ENABLE_DEV_PERSONA_SWITCH) {
        process.env.ENABLE_DEV_PERSONA_SWITCH = envConf.ENABLE_DEV_PERSONA_SWITCH;
      } else {
        delete process.env.ENABLE_DEV_PERSONA_SWITCH;
      }

      try {
        const req = createMockRequest('/api/role/switch', 'POST', {
          body: { role: 'BORROWER' },
        });
        const res = await postRoleSwitch(req);
        assert.strictEqual(
          res.status,
          403,
          `Persona switch must fail closed with 403 in ${JSON.stringify(envConf)}`
        );
      } finally {
        (process.env as any).NODE_ENV = origNode;
        process.env.APP_ENV = origApp;
        process.env.ENABLE_DEV_PERSONA_SWITCH = origFlag;
      }
    }
  });

  // ===========================================================================
  // 7. SEC-08: Cross-Subdomain CSRF Validation
  // ===========================================================================
  await test('SEC-08: Middleware rejects untrusted cross-origin cookie mutations (403 CSRF_ORIGIN_MISMATCH)', async () => {
    const req = createMockRequest('/api/v1/servicing/loans/9001/repayments', 'POST', {
      cookies: {
        ldc_session: borrower101Token,
        ldc_csrf: 'valid_csrf_token_123',
      },
      headers: {
        origin: 'https://evil-phishing-site.com',
        host: 'app.bankscart.com',
        'sec-fetch-site': 'cross-site',
        'x-csrf-token': 'valid_csrf_token_123',
      },
      body: { amountPaise: 1000 },
    });

    const res = middleware(req);
    assert.strictEqual(res.status, 403, 'Untrusted cross-origin must be rejected');
  });

  await test('SEC-08: Middleware allows trusted cross-subdomain origin from CORS_ALLOWED_ORIGINS', async () => {
    const origCors = process.env.CORS_ALLOWED_ORIGINS;
    process.env.CORS_ALLOWED_ORIGINS = 'https://www.bankscart.com,https://app.bankscart.com';

    try {
      const req = createMockRequest('/api/v1/marketplace/listings', 'POST', {
        cookies: {
          ldc_session: borrower101Token,
          ldc_csrf: 'valid_csrf_token_123',
        },
        headers: {
          origin: 'https://www.bankscart.com',
          host: 'app.bankscart.com',
          'sec-fetch-site': 'same-site',
          'x-csrf-token': 'valid_csrf_token_123',
        },
        body: { test: true },
      });

      const res = middleware(req);
      assert.notStrictEqual(
        res.status,
        403,
        'Configured allowed origin (www.bankscart.com) must not be rejected by CSRF origin mismatch'
      );
    } finally {
      process.env.CORS_ALLOWED_ORIGINS = origCors;
    }
  });

  // ===========================================================================
  // 8. SEC-10: CA UDIN Format Validation vs Verification Evidence
  // ===========================================================================
  await test('SEC-10: Malformed UDIN is rejected at format validation layer', async () => {
    const req = createMockRequest('/api/v1/onboarding/lender', 'POST', {
      token: lender201Token,
      body: {
        consentsAccepted: true, // Phase 58.6: explicit DPDP consent (onboarding refuses without it)
        firstName: 'Priya',
        lastName: 'Patel',
        dateOfBirth: '1988-11-23',
        occupationType: 'SALARIED',
        isPoliticallyExposed: false,
        sourceOfFunds: 'SALARY',
        pan: 'ABCDE5678F',
        bankAccountNumber: '98765432109',
        bankIfsc: 'HDFC0000060',
        plannedP2pExposurePaise: '200000000', // ₹20 Lakhs (> ₹10L threshold)
        hasCaNetWorthCert: true,
        caCertificate: {
          caMembershipNumber: '123456',
          caUdin: 'INVALID_SHORT_UDIN', // Not 18 chars
          certifiedNetWorthPaise: '500000000',
          issueDate: '2026-01-01',
        },
      },
    });

    const res = await postLenderOnboarding(req);
    assert.strictEqual(res.status, 400, 'Malformed UDIN must fail validation');
    const json = await res.json();
    assert(json.error.includes('INVALID_UDIN'));
  });

  await test('SEC-10: Valid UDIN records format validation without falsely claiming authoritative ICAI verification', async () => {
    const req = createMockRequest('/api/v1/onboarding/lender', 'POST', {
      token: lender201Token,
      body: {
        consentsAccepted: true, // Phase 58.6: explicit DPDP consent (onboarding refuses without it)
        firstName: 'Priya',
        lastName: 'Patel',
        dateOfBirth: '1988-11-23',
        occupationType: 'SALARIED',
        isPoliticallyExposed: false,
        sourceOfFunds: 'SALARY',
        pan: 'ABCDE5678F',
        bankAccountNumber: '98765432109',
        bankIfsc: 'HDFC0000060',
        plannedP2pExposurePaise: '150000000', // ₹15 Lakhs
        hasCaNetWorthCert: true,
        caCertificate: {
          caMembershipNumber: '123456',
          caUdin: '24123456ABCDEF1234', // Valid 18-char ICAI format
          certifiedNetWorthPaise: '500000000',
          issueDate: '2026-01-01',
        },
      },
    });

    const res = await postLenderOnboarding(req);
    assert.strictEqual(res.status, 200, 'Valid UDIN onboarding must succeed');

    const profileRes = await db.query(
      `SELECT ca_cert_verified_at, exposure_verification_evidence FROM lender_profiles WHERE participant_id = 201;`
    );
    assert(profileRes.rows.length > 0, 'Lender profile must exist');
    const row = profileRes.rows[0];
    assert.strictEqual(
      row.ca_cert_verified_at,
      null,
      'ca_cert_verified_at must remain NULL until authoritative maker-checker verification'
    );
    const evidence =
      typeof row.exposure_verification_evidence === 'string'
        ? JSON.parse(row.exposure_verification_evidence)
        : row.exposure_verification_evidence || {};
    assert.strictEqual(evidence.udinFormatValidated, true);
    assert.strictEqual(evidence.icaiAuthoritativeVerification, 'PENDING_MAKER_CHECKER_VERIFICATION');
  });

  // ===========================================================================
  // 9. SEC-11: Session Token Redaction
  // ===========================================================================
  await test('SEC-11: Redaction covers current and future Bankscart session tokens and cookies', async () => {
    const rawString =
      'Request with ldc_session=e9a7e6c4b2d1f0a8 and bankscart_session=xyz987654321 and ldc_csrf=abc12345 and bankscart_csrf=csrf998877';
    const sanitized = EnvironmentSecurityValidator.sanitizeForLog(rawString);

    assert(!sanitized.includes('e9a7e6c4b2d1f0a8'), 'ldc_session value must be redacted');
    assert(!sanitized.includes('xyz987654321'), 'bankscart_session value must be redacted');
    assert(!sanitized.includes('abc12345'), 'ldc_csrf value must be redacted');
    assert(!sanitized.includes('csrf998877'), 'bankscart_csrf value must be redacted');
    assert(sanitized.includes('bankscart_session=[REDACTED]'));
    assert(sanitized.includes('bankscart_csrf=[REDACTED]'));
  });

  await test('SEC-11: Object sanitization redacts session and token keys', async () => {
    const rawObj = {
      user: 'test_user',
      bankscart_session: 'secret_token_value',
      sessionToken: 'jwt_payload_secret',
      csrf_token: 'secret_csrf',
      regular_field: 'normal_data',
    };
    const sanitized = EnvironmentSecurityValidator.sanitizeForLog(rawObj);

    assert.strictEqual(sanitized.bankscart_session, '[REDACTED]');
    assert.strictEqual(sanitized.sessionToken, '[REDACTED]');
    assert.strictEqual(sanitized.csrf_token, '[REDACTED]');
    assert.strictEqual(sanitized.regular_field, 'normal_data');
  });

  // ===========================================================================
  // 10. SEC-12: TOTP Issuer Configuration
  // ===========================================================================
  await test('SEC-12: TOTP auth URI respects TOTP_ISSUER environment override without breaking RFC 6238 math', async () => {
    const secret = TotpMfa.generateSecret();
    const defaultUri = TotpMfa.buildOtpAuthUri('test@bankscart.com', secret);
    assert(defaultUri.includes('issuer=Bankscart-Sandbox'));

    const origIssuer = process.env.TOTP_ISSUER;
    process.env.TOTP_ISSUER = 'Bankscart';

    try {
      const configuredUri = TotpMfa.buildOtpAuthUri('test@bankscart.com', secret);
      assert(configuredUri.includes('issuer=Bankscart'));

      // Verify HMAC computation remains RFC 6238 compliant regardless of issuer string
      const code = TotpMfa.generateCode(secret);
      assert(TotpMfa.verifyCode(secret, code), 'TOTP code verification must succeed');
    } finally {
      process.env.TOTP_ISSUER = origIssuer;
    }
  });

  console.log('\n=============================================================================');
  console.log(`PHASE 15 SECURITY TEST RESULTS: ${passed} Passed, ${failed} Failed`);
  console.log('=============================================================================\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase15SecurityTests()
    .then((res) => {
      if (res.failed > 0) {
        process.exit(1);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal test error:', err);
      process.exit(1);
    });
}
