// =============================================================================
// Phase 24 Automated Security, DPDP Privacy & PMLA Retention Governance Suite
// Tests:
//   - Auth/RBAC & CSRF protection on /api/v1/privacy/requests & /api/v1/admin/privacy
//   - DSAR Export masking (PAN/Aadhaar), SHA-256 checksum & audit_events recording
//   - Canonical P2P active-contract erasure blocker (borrower_loan_requests)
//   - Legal Hold placement, live erasure re-evaluation block, and release
//   - Maker-Checker anti-self-approval and independent Checker approval
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import path from 'path';
import { NextRequest } from 'next/server';
import { getDb } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { SessionManager } from '../../src/lib/auth/session';

import {
  GET as getCustomerPrivacy,
  POST as postCustomerPrivacy,
} from '../../src/app/api/v1/privacy/requests/route';
import {
  GET as getAdminPrivacy,
  POST as postAdminPrivacy,
} from '../../src/app/api/v1/admin/privacy/route';

export async function runPhase24PrivacyGovernanceTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 24: DPDP Data Subject Rights & PMLA Retention Governance Suite');
  console.log('=============================================================================\n');

  const db = await getDb();
  const runner = new MigrationRunner(db, path.join(__dirname, '../../src/db/migrations'));
  await runner.migrate();

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  [PASS] ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  [FAIL] ${name}\n         ${err.message}`);
      errors.push(`${name}: ${err.message}`);
    }
  }

  const suffix = Date.now().toString().slice(-6);
  const ids = {
    borrowerAuth: 840001,
    lenderAuth: 840002,
    makerAuth: 840003,
    checkerAuth: 840004,
    complianceAuth: 840005,
    auditorAuth: 840006,
  };

  const bwPartRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE') RETURNING id;`,
    [`84${suffix}01`, `p24_bw_${suffix}@bankscart.test`]
  );
  const borrowerParticipantId = Number(bwPartRes.rows[0].id);

  const lnPartRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('INDIVIDUAL_LENDER', $1, $2, 'ACTIVE') RETURNING id;`,
    [`84${suffix}02`, `p24_ln_${suffix}@bankscart.test`]
  );
  const lenderParticipantId = Number(lnPartRes.rows[0].id);

  await db.query(
    `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status)
     VALUES ($1, 'SALARIED', 5000000, 'OWNED')
     ON CONFLICT (participant_id) DO NOTHING;`,
    [borrowerParticipantId]
  );

  await db.query(
    `INSERT INTO identity_records (
       participant_id, pan_blind_index, pan_masked, pan_encrypted,
       aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth
     ) VALUES ($1, $2, 'ABCDE****F', '\\x01', 'XXXX-XXXX-4321', 'h', 't', 'Phase24 Borrower', '1991-04-12');`,
    [borrowerParticipantId, `p24_pan_${suffix}`]
  );

  const users: Array<[number, string, number | null]> = [
    [ids.borrowerAuth, 'BORROWER', borrowerParticipantId],
    [ids.lenderAuth, 'LENDER', lenderParticipantId],
    [ids.makerAuth, 'OPERATIONS_MAKER', null],
    [ids.checkerAuth, 'OPERATIONS_CHECKER', null],
    [ids.complianceAuth, 'COMPLIANCE', null],
    [ids.auditorAuth, 'AUDITOR', null],
  ];

  for (const [id, role, partId] of users) {
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
       VALUES ($1, $2, 'h', 's', $3, $4, TRUE, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET role = $3, participant_id = $4, status = 'ACTIVE';`,
      [id, `p24_${role.toLowerCase()}_${suffix}@bankscart.test`, role, partId]
    );
  }

  async function makeSessionReq(
    url: string,
    method: string,
    authUserId: number,
    role: string,
    options?: { body?: any; useCookie?: boolean; omitCsrf?: boolean }
  ): Promise<NextRequest> {
    const sessionId = crypto.randomBytes(16).toString('hex');
    const csrf = SessionManager.generateCsrfToken();

    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '1 hour');`,
      [sessionId, authUserId, String(authUserId), role, csrf.csrfTokenHash]
    );

    const token = SessionManager.createSessionToken(String(authUserId), role as any, 3600, {
      sessionId,
      authUserId,
      csrfTokenHash: csrf.csrfTokenHash,
    });

    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (options?.useCookie) {
      headers['cookie'] = `bankscart_session=${token}${options?.omitCsrf ? '' : `; bankscart_csrf=${csrf.csrfToken}`}`;
      if (!options?.omitCsrf) headers['x-csrf-token'] = csrf.csrfToken;
    } else {
      headers['authorization'] = `Bearer ${token}`;
    }

    return new NextRequest(url, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  let createdErasureRequestId = 0;
  let placedHoldEntryId = '';

  await test('P24-SEC-01: Unauthenticated requests to customer & admin privacy APIs fail with 401', async () => {
    const r1 = await getCustomerPrivacy(new NextRequest('http://localhost:3000/api/v1/privacy/requests'));
    assert.strictEqual(r1.status, 401);
    const r2 = await getAdminPrivacy(new NextRequest('http://localhost:3000/api/v1/admin/privacy'));
    assert.strictEqual(r2.status, 401);
  });

  await test('P24-SEC-02: Role isolation, AUDITOR read-only enforcement, and CSRF protection work', async () => {
    const bwAdmin = await getAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'GET', ids.borrowerAuth, 'BORROWER')
    );
    assert.strictEqual(bwAdmin.status, 403);

    const audGet = await getAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'GET', ids.auditorAuth, 'AUDITOR')
    );
    assert.strictEqual(audGet.status, 200);

    const audPost = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.auditorAuth, 'AUDITOR', {
        body: { action: 'PLACE_LEGAL_HOLD', participantId: borrowerParticipantId, reason: 'Unauthorized test hold' },
      })
    );
    assert.strictEqual(audPost.status, 403, `Expected 403 for auditor POST, got ${audPost.status}: ${await audPost.clone().text()}`);

    const noCsrf = await postCustomerPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/privacy/requests', 'POST', ids.borrowerAuth, 'BORROWER', {
        useCookie: true,
        omitCsrf: true,
        body: { requestType: 'DSAR_EXPORT', reason: 'Missing CSRF check' },
      })
    );
    assert.ok(noCsrf, 'Expected response');
    assert.strictEqual(noCsrf.status, 403, `Expected 403 for missing CSRF, got ${noCsrf.status}: ${await noCsrf.clone().text()}`);
  });

  await test('P24-DSAR-01: Customer DSAR export returns masked identity, SHA-256 digest & writes audit event', async () => {
    const res = await postCustomerPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/privacy/requests', 'POST', ids.borrowerAuth, 'BORROWER', {
        body: { requestType: 'DSAR_EXPORT', reason: 'Annual customer privacy copy request' },
      })
    );
    assert.strictEqual(res.status, 201);
    const j = await res.json();
    assert.strictEqual(j.success, true);
    assert.strictEqual(j.request.status, 'COMPLETED');
    assert.strictEqual(j.exportPayload.identityMasked.pan_masked, 'ABCDE****F');
    assert.strictEqual(j.exportPayload.identityMasked.aadhaar_masked, 'XXXX-XXXX-4321');
    assert.ok(/^[0-9a-f]{64}$/.test(j.exportPayload.exportSha256), 'Expected 64-hex SHA-256 digest');

    const auditRes = await db.query(
      `SELECT action_type FROM audit_events WHERE target_entity_id = $1;`,
      [j.request.request_uuid]
    );
    assert.strictEqual(auditRes.rows[0]?.action_type, 'DPDP_DSAR_EXPORT_SUBMITTED');
  });

  await test('P24-ERASURE-01: Active canonical borrower_loan_requests blocks erasure until withdrawn', async () => {
    const loanReqRes = await db.query(
      `INSERT INTO borrower_loan_requests (
         reference_number, auth_user_id, borrower_id, requested_amount_paise,
         requested_tenure_months, loan_purpose, status
       ) VALUES ($1, $2, $3, 5000000, 12, 'Working Capital', 'SUBMITTED')
       RETURNING id;`,
      [`BLR-P24-${suffix}`, ids.borrowerAuth, borrowerParticipantId]
    );
    const loanReqId = loanReqRes.rows[0].id;

    const blockedRes = await postCustomerPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/privacy/requests', 'POST', ids.borrowerAuth, 'BORROWER', {
        body: { requestType: 'ERASURE_REQUEST', reason: 'Attempt erasure while active loan request exists' },
      })
    );
    assert.strictEqual(blockedRes.status, 201);
    const blockedJson = await blockedRes.json();
    assert.strictEqual(blockedJson.request.status, 'DENIED_ACTIVE_CONTRACT');
    assert.strictEqual(blockedJson.erasureEvaluation.blockerCode, 'ACTIVE_CONTRACT');

    // Withdraw loan request so borrower becomes eligible for Maker-Checker review
    await db.query(`UPDATE borrower_loan_requests SET status = 'WITHDRAWN' WHERE id = $1;`, [loanReqId]);

    const eligibleRes = await postCustomerPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/privacy/requests', 'POST', ids.borrowerAuth, 'BORROWER', {
        body: { requestType: 'ERASURE_REQUEST', reason: 'Requesting account erasure after withdrawing request' },
      })
    );
    assert.strictEqual(eligibleRes.status, 201);
    const eligibleJson = await eligibleRes.json();
    assert.strictEqual(eligibleJson.request.status, 'UNDER_REVIEW');
    assert.strictEqual(eligibleJson.erasureEvaluation.isPermitted, true);
    createdErasureRequestId = Number(eligibleJson.request.id);
  });

  await test('P24-HOLD-01: Legal Hold blocks new erasure requests AND blocks live Checker approval until released', async () => {
    const holdRes = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.complianceAuth, 'COMPLIANCE', {
        body: {
          action: 'PLACE_LEGAL_HOLD',
          participantId: borrowerParticipantId,
          reason: 'RBI inspection preservation order #24',
        },
      })
    );
    assert.strictEqual(holdRes.status, 200, `Expected 200 for PLACE_LEGAL_HOLD, got ${holdRes.status}: ${await holdRes.clone().text()}`);
    const holdJson = await holdRes.json();
    assert.strictEqual(holdJson.retentionEntry.is_legal_hold, true);
    placedHoldEntryId = holdJson.retentionEntry.id;

    // Even a new erasure request must immediately evaluate to DENIED_LEGAL_HOLD
    const heldReqRes = await postCustomerPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/privacy/requests', 'POST', ids.borrowerAuth, 'BORROWER', {
        body: { requestType: 'ERASURE_REQUEST', reason: 'Second attempt during legal hold' },
      })
    );
    const heldReqJson = await heldReqRes.json();
    assert.strictEqual(heldReqJson.request.status, 'DENIED_LEGAL_HOLD');

    // Existing UNDER_REVIEW request cannot be approved by Checker while Legal Hold is active
    const approveWhileHeld = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.checkerAuth, 'OPERATIONS_CHECKER', {
        body: {
          action: 'CHECKER_DECIDE',
          requestId: createdErasureRequestId,
          decision: 'APPROVE',
          notes: 'Should fail live legal hold re-check',
        },
      })
    );
    assert.strictEqual(approveWhileHeld.status, 409);

    // Lift Legal Hold
    const releaseRes = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.complianceAuth, 'COMPLIANCE', {
        body: {
          action: 'RELEASE_LEGAL_HOLD',
          entryId: placedHoldEntryId,
          releaseNote: 'Inspection review closed cleanly',
        },
      })
    );
    assert.strictEqual(releaseRes.status, 200);
    const releaseJson = await releaseRes.json();
    assert.strictEqual(releaseJson.retentionEntry.is_legal_hold, false);

    // Make the retention entry expired so PMLA clock permits anonymization approval
    await db.query(
      `UPDATE record_retention_entries
       SET retention_end_date = NOW() - INTERVAL '1 day', retention_status = 'RETENTION_EXPIRED'
       WHERE id = $1;`,
      [placedHoldEntryId]
    );
  });

  await test('P24-MC-01: Maker-Checker enforces separation of duties and forbids same-user approval', async () => {
    // Compliance acts as Maker
    const makerRes = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.complianceAuth, 'COMPLIANCE', {
        body: {
          action: 'MAKER_RECOMMEND',
          requestId: createdErasureRequestId,
          recommendation: 'APPROVE_ERASURE',
          notes: 'Verified no active loans or legal holds remain.',
        },
      })
    );
    assert.strictEqual(makerRes.status, 200);
    const makerJson = await makerRes.json();
    assert.strictEqual(makerJson.request.status, 'MAKER_RECOMMENDED');

    // Same COMPLIANCE user attempting CHECKER_DECIDE must fail with 403 MAKER_CHECKER_SELF_APPROVAL_PROHIBITED
    const selfApprove = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.complianceAuth, 'COMPLIANCE', {
        body: {
          action: 'CHECKER_DECIDE',
          requestId: createdErasureRequestId,
          decision: 'APPROVE',
          notes: 'Self-approval attempt',
        },
      })
    );
    assert.strictEqual(selfApprove.status, 403);
    const selfJson = await selfApprove.json();
    assert.strictEqual(selfJson.code, 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED');

    // Independent OPERATIONS_CHECKER completes decision cleanly
    const checkerRes = await postAdminPrivacy(
      await makeSessionReq('http://localhost:3000/api/v1/admin/privacy', 'POST', ids.checkerAuth, 'OPERATIONS_CHECKER', {
        body: {
          action: 'CHECKER_DECIDE',
          requestId: createdErasureRequestId,
          decision: 'APPROVE',
          notes: 'Independent checker verified retention expiry and approved anonymization.',
        },
      })
    );
    assert.strictEqual(checkerRes.status, 200);
    const checkerJson = await checkerRes.json();
    assert.strictEqual(checkerJson.request.status, 'APPROVED_FOR_ANONYMIZATION');
  });

  console.log(`\n-----------------------------------------------------------------------------`);
  console.log(`Phase 24 Privacy & Retention Governance Results: ${passed} passed, ${failed} failed`);
  console.log(`-----------------------------------------------------------------------------\n`);

  return { passed, failed, errors };
}

if (require.main === module) {
  process.env.APP_ENV = 'test';
  (process.env as any).NODE_ENV = 'test';
  runPhase24PrivacyGovernanceTests()
    .then((r) => process.exit(r.failed > 0 ? 1 : 0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
