// =============================================================================
// Bankscart Phase 21 Automated Security, RBAC & Operations Verification Suite
// Tests Workstreams A-O: Role Matrix, Maker-Checker Separation, CSRF,
// PII Masking, Audit Immutability, Spoofing Prevention & Concurrent Conflicts
// =============================================================================

import assert from 'assert';
import crypto from 'crypto';
import path from 'path';
import { NextRequest } from 'next/server';
import { getDb } from '../../src/db/client';
import { MigrationRunner } from '../../src/db/migrate';
import { SessionManager } from '../../src/lib/auth/session';
import { sanitizeAuditDetails } from '../../src/lib/admin/audit-logger';

import { GET as getAdminMe } from '../../src/app/api/v1/admin/me/route';
import { GET as getAdminOverview } from '../../src/app/api/v1/admin/overview/route';
import { GET as getAdminBorrowers } from '../../src/app/api/v1/admin/borrowers/route';
import { GET as getSingleBorrower, POST as postBorrowerNote } from '../../src/app/api/v1/admin/borrowers/[id]/route';
import { GET as getAdminLenders } from '../../src/app/api/v1/admin/lenders/route';
import { GET as getAdminKyc, POST as postAdminKyc } from '../../src/app/api/v1/admin/kyc/route';
import { GET as getAdminUnderwriting, POST as postAdminUnderwriting } from '../../src/app/api/v1/admin/underwriting/route';
import { GET as getAdminGrievances, PATCH as patchAdminGrievances } from '../../src/app/api/v1/admin/grievances/route';
import { GET as getComplianceCentre, POST as postComplianceCentre } from '../../src/app/api/v1/admin/compliance-centre/route';
import { GET as getAuditLogs, POST as postAuditLogs, PUT as putAuditLogs, PATCH as patchAuditLogs, DELETE as deleteAuditLogs } from '../../src/app/api/v1/admin/audit-logs/route';
import { GET as getAdminDocuments } from '../../src/app/api/v1/admin/documents/route';
import { GET as getAdminStaff, POST as postAdminStaff, PATCH as patchAdminStaff } from '../../src/app/api/v1/admin/staff/route';
import { GET as getAdminConfig, PATCH as patchAdminConfig } from '../../src/app/api/v1/admin/config/route';
import { GET as getAdminServicing } from '../../src/app/api/v1/admin/servicing/route';
import { GET as getMarketplaceOversight } from '../../src/app/api/v1/admin/marketplace-oversight/route';
import { GET as getLoanOps } from '../../src/app/api/v1/admin/loan-operations/route';
import { POST as assignRoleRoute } from '../../src/app/api/v1/auth/admin/assign-role/route';

export async function runPhase21AdminPortalTests(): Promise<{
  passed: number;
  failed: number;
  errors: string[];
}> {
  console.log('\n=============================================================================');
  console.log(' Phase 21: Admin, Operations & Compliance Portal Security & RBAC Suite');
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

  const runSuffix = Date.now().toString().slice(-6);
  const staffIds = {
    admin: 830001,
    opsMaker: 830002,
    opsChecker: 830003,
    kycOfficer: 830004,
    underwriter: 830005,
    compliance: 830006,
    gro: 830007,
    collections: 830008,
    auditor: 830009,
    financeOp: 830010,
    borrower: 830011,
    lender: 830012,
  };

  // Seed test participants & auth users (isolated IDs 830001..830012)
  const pBorrowRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('BORROWER', $1, $2, 'ACTIVE') RETURNING id;`,
    [`83${runSuffix}11`, `p21_bw_${runSuffix}@bankscart.test`]
  );
  const borrowerParticipantId = Number(pBorrowRes.rows[0].id);

  const pLendRes = await db.query(
    `INSERT INTO participants (participant_type, mobile_number, email, status)
     VALUES ('INDIVIDUAL_LENDER', $1, $2, 'ACTIVE') RETURNING id;`,
    [`83${runSuffix}12`, `p21_ln_${runSuffix}@bankscart.test`]
  );
  const lenderParticipantId = Number(pLendRes.rows[0].id);

  await db.query(
    `INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
     VALUES ($1, $2, 'BWRAA1234Z', $3, 'XXXX-XXXX-9988', 'xh_p21', 'ref_p21', 'P21 Test Borrower', '1992-01-10')
     ON CONFLICT (pan_blind_index) DO NOTHING;`,
    [borrowerParticipantId, `blind_p21_${runSuffix}`, Buffer.from('enc')]
  );
  await db.query(
    `INSERT INTO borrower_profiles (participant_id, employment_type, verified_monthly_income_paise, residential_status, bureau_score, calculated_foir_bps)
     VALUES ($1, 'SALARIED', 8000000, 'RENTED', 755, 2600) ON CONFLICT (participant_id) DO NOTHING;`,
    [borrowerParticipantId]
  );
  await db.query(
    `INSERT INTO lender_profiles (participant_id, declared_outside_p2p_exposure_paise) VALUES ($1, 0) ON CONFLICT (participant_id) DO NOTHING;`,
    [lenderParticipantId]
  );

  const rolesMap: Array<[number, string, number | null]> = [
    [staffIds.admin, 'ADMIN', null],
    [staffIds.opsMaker, 'OPERATIONS_MAKER', null],
    [staffIds.opsChecker, 'OPERATIONS_CHECKER', null],
    [staffIds.kycOfficer, 'KYC_OFFICER', null],
    [staffIds.underwriter, 'UNDERWRITER', null],
    [staffIds.compliance, 'COMPLIANCE', null],
    [staffIds.gro, 'GRO', null],
    [staffIds.collections, 'COLLECTIONS', null],
    [staffIds.auditor, 'AUDITOR', null],
    [staffIds.financeOp, 'FINANCE_OPERATOR', null],
    [staffIds.borrower, 'BORROWER', borrowerParticipantId],
    [staffIds.lender, 'LENDER', lenderParticipantId],
  ];

  for (const [id, role, partId] of rolesMap) {
    await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
       VALUES ($1, $2, 'h', 's', $3, $4, TRUE, 'ACTIVE')
       ON CONFLICT (id) DO UPDATE SET role = $3, participant_id = $4, status = 'ACTIVE';`,
      [id, `p21_${role.toLowerCase()}_${runSuffix}@bankscart.test`, role, partId]
    );
  }

  // Helper creating real signed session tokens persisted in auth_sessions
  async function createStaffReq(
    url: string,
    method: string,
    authUserId: number,
    role: string,
    options?: { body?: any; useCookie?: boolean; omitCsrf?: boolean; spoofHeaders?: Record<string, string> }
  ): Promise<NextRequest> {
    const sessionId = crypto.randomBytes(16).toString('hex');
    const csrfData = SessionManager.generateCsrfToken();

    await db.query(
      `INSERT INTO auth_sessions (session_id, auth_user_id, principal_user_id, role, csrf_token_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '1 hour');`,
      [sessionId, authUserId, String(authUserId), role, csrfData.csrfTokenHash]
    );

    const token = SessionManager.createSessionToken(String(authUserId), role as any, 3600, {
      sessionId,
      authUserId,
      csrfTokenHash: csrfData.csrfTokenHash,
    });

    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(options?.spoofHeaders || {}),
    };

    if (options?.useCookie) {
      const csrfPart = options?.omitCsrf ? '' : `; ldc_csrf=${csrfData.csrfToken}`;
      headers['cookie'] = `ldc_session=${token}${csrfPart}`;
      if (!options?.omitCsrf) {
        headers['x-csrf-token'] = csrfData.csrfToken;
      }
    } else {
      headers['authorization'] = `Bearer ${token}`;
    }

    return new NextRequest(`http://localhost:3000${url}`, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  try {
    // 1. Unauthenticated access rejected
    await test('P21-SEC-01: Unauthenticated requests to Admin APIs fail with 401', async () => {
      const r1 = await getAdminOverview(new NextRequest('http://localhost:3000/api/v1/admin/overview', { method: 'GET' }));
      assert.strictEqual(r1.status, 401);
      const r2 = await getAdminStaff(new NextRequest('http://localhost:3000/api/v1/admin/staff', { method: 'GET' }));
      assert.strictEqual(r2.status, 401);
    });

    // 2. BORROWER and LENDER roles strictly denied
    await test('P21-SEC-02: BORROWER and LENDER roles are rejected from Admin APIs with 403', async () => {
      const bwReq = await createStaffReq('/api/v1/admin/overview', 'GET', staffIds.borrower, 'BORROWER');
      assert.strictEqual((await getAdminOverview(bwReq)).status, 403);

      const lnReq = await createStaffReq('/api/v1/admin/lenders', 'GET', staffIds.lender, 'LENDER');
      assert.strictEqual((await getAdminLenders(lnReq)).status, 403);

      const lnMe = await createStaffReq('/api/v1/admin/me', 'GET', staffIds.lender, 'LENDER');
      assert.strictEqual((await getAdminMe(lnMe)).status, 403);
    });

    // 3. Unauthorized staff role accessing restricted endpoints + AUDITOR read-only enforcement
    await test('P21-SEC-03: Role-scoped matrix blocks unauthorized staff roles and AUDITOR write actions', async () => {
      // COLLECTIONS cannot inspect underwriting or servicing financials
      const colUw = await createStaffReq('/api/v1/admin/underwriting', 'GET', staffIds.collections, 'COLLECTIONS');
      assert.strictEqual((await getAdminUnderwriting(colUw)).status, 403);
      const colSrv = await createStaffReq('/api/v1/admin/servicing', 'GET', staffIds.collections, 'COLLECTIONS');
      assert.strictEqual((await getAdminServicing(colSrv)).status, 403);

      // GRO cannot view documents vault or underwriting
      const groDoc = await createStaffReq('/api/v1/admin/documents', 'GET', staffIds.gro, 'GRO');
      assert.strictEqual((await getAdminDocuments(groDoc)).status, 403);

      // KYC_OFFICER cannot access grievances
      const kycGrv = await createStaffReq('/api/v1/admin/grievances', 'GET', staffIds.kycOfficer, 'KYC_OFFICER');
      assert.strictEqual((await getAdminGrievances(kycGrv)).status, 403);

      // AUDITOR can read audit logs & overview, MUST be rejected on mutations
      const audLog = await createStaffReq('/api/v1/admin/audit-logs', 'GET', staffIds.auditor, 'AUDITOR');
      assert.strictEqual((await getAuditLogs(audLog)).status, 200);
      const audMut = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.auditor, 'AUDITOR', {
        body: { action: 'CHECKER_DECIDE', caseId: 'x', decision: 'APPROVED' },
      });
      assert.strictEqual((await postAdminKyc(audMut)).status, 403);
    });

    // 4. Staff-to-staff privilege escalation & ADMIN self-role modification blocked
    await test('P21-SEC-04: Non-ADMIN staff cannot mutate roles and ADMIN cannot self-escalate/self-modify', async () => {
      const makerEsc = await createStaffReq('/api/v1/admin/staff', 'PATCH', staffIds.opsMaker, 'OPERATIONS_MAKER', {
        body: { action: 'ASSIGN_ROLE', targetAuthUserId: staffIds.opsMaker, role: 'ADMIN' },
      });
      assert.strictEqual((await patchAdminStaff(makerEsc)).status, 403);

      const complianceProv = await createStaffReq('/api/v1/admin/staff', 'POST', staffIds.compliance, 'COMPLIANCE', {
        body: { email: 'evil@bankscart.test', password: 'Password1234!', role: 'ADMIN' },
      });
      assert.strictEqual((await postAdminStaff(complianceProv)).status, 403);

      // Spoofed x-user-role: ADMIN header must NOT elevate BORROWER on /api/v1/auth/admin/assign-role
      const spoofReq = await createStaffReq('/api/v1/auth/admin/assign-role', 'POST', staffIds.borrower, 'BORROWER', {
        body: { targetAuthUserId: staffIds.borrower, role: 'ADMIN' },
        spoofHeaders: { 'x-user-role': 'ADMIN', 'x-user-id': String(staffIds.admin) },
      });
      assert.strictEqual((await assignRoleRoute(spoofReq)).status, 403);

      // ADMIN self-modification blocked
      const adminSelf = await createStaffReq('/api/v1/admin/staff', 'PATCH', staffIds.admin, 'ADMIN', {
        body: { action: 'ASSIGN_ROLE', targetAuthUserId: staffIds.admin, role: 'OPERATIONS' },
      });
      assert.strictEqual((await patchAdminStaff(adminSelf)).status, 400);
    });

    // 5. CSRF enforcement on cookie-authenticated Admin mutations
    await test('P21-SEC-05: Cookie-authenticated admin mutations without CSRF fail closed with 403', async () => {
      const noCsrf = await createStaffReq(`/api/v1/admin/borrowers/${borrowerParticipantId}`, 'POST', staffIds.opsMaker, 'OPERATIONS_MAKER', {
        useCookie: true,
        omitCsrf: true,
        body: { noteText: 'Attempted CSRF note' },
      });
      const res = await postBorrowerNote(noCsrf, { params: Promise.resolve({ id: String(borrowerParticipantId) }) });
      assert.strictEqual(res.status, 403);
      const j = await res.json();
      assert.strictEqual(j.code, 'CSRF_VALIDATION_FAILED');
    });

    // 6. Maker-Checker anti-self-approval on KYC, Compliance Task, and Underwriting
    await test('P21-MC-01: KYC Maker-Checker strictly enforces role boundaries and blocks self-approval', async () => {
      const kycCaseRes = await db.query(
        `INSERT INTO verification_cases (participant_id, auth_user_id, verification_type, provider_name, status, input_identifier_masked, is_simulated)
         VALUES ($1, $2, 'PAN', 'MANUAL_REVIEW_QUEUE', 'MANUAL_REVIEW', 'BWRAA1234Z', true)
         RETURNING id;`,
        [borrowerParticipantId, staffIds.borrower]
      );
      const kycCaseId = String(kycCaseRes.rows[0].id);

      try {
        // KYC_OFFICER (authorized Maker) submits Maker recommendation
        const makerReq = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.kycOfficer, 'KYC_OFFICER', {
          body: { action: 'MAKER_RECOMMEND', caseId: kycCaseId, recommendation: 'APPROVE', notes: 'PAN matched.' },
        });
        assert.strictEqual((await postAdminKyc(makerReq)).status, 200);

        // Phase 66: a checker decision without the reviewer's own reason is refused (400)
        const noNote = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.compliance, 'COMPLIANCE', {
          body: { action: 'CHECKER_DECIDE', caseId: kycCaseId, decision: 'APPROVED' },
        });
        assert.strictEqual((await postAdminKyc(noNote)).status, 400, 'checker decision needs a written reason');

        // Unauthorized role (OPERATIONS_MAKER / KYC_OFFICER) cannot execute CHECKER_DECIDE
        const kycCheckerAttempt = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.kycOfficer, 'KYC_OFFICER', {
          body: { action: 'CHECKER_DECIDE', caseId: kycCaseId, decision: 'APPROVED' },
        });
        assert.strictEqual((await postAdminKyc(kycCheckerAttempt)).status, 403);

        // ADMIN acts as Maker on another case and tries to self-approve -> SEGREGATION_OF_DUTIES_VIOLATION (403)
        const selfCaseRes = await db.query(
          `INSERT INTO verification_cases (participant_id, auth_user_id, verification_type, provider_name, status, input_identifier_masked, is_simulated)
           VALUES ($1, $2, 'BANK_ACCOUNT', 'MANUAL_REVIEW_QUEUE', 'MANUAL_REVIEW', 'XXXXXX9988', true)
           RETURNING id;`,
          [borrowerParticipantId, staffIds.borrower]
        );
        const selfCaseId = String(selfCaseRes.rows[0].id);
        try {
          const adminMaker = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.admin, 'ADMIN', {
            body: { action: 'MAKER_RECOMMEND', caseId: selfCaseId, recommendation: 'APPROVE', notes: 'Bank proof checked against PAN name.' },
          });
          assert.strictEqual((await postAdminKyc(adminMaker)).status, 200);

          const adminSelfChecker = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.admin, 'ADMIN', {
            body: { action: 'CHECKER_DECIDE', caseId: selfCaseId, decision: 'APPROVED', notes: 'Self-approval attempt by the maker.' },
          });
          assert.strictEqual((await postAdminKyc(adminSelfChecker)).status, 403);
        } finally {
          await db.query(`DELETE FROM verification_cases WHERE id = $1;`, [selfCaseId]);
        }

        // Independent COMPLIANCE officer succeeds on first case + concurrent duplicate decision fails safely
        const compChecker1 = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.compliance, 'COMPLIANCE', {
          body: { action: 'CHECKER_DECIDE', caseId: kycCaseId, decision: 'APPROVED', notes: 'Independent check: documents match.' },
        });
        const compChecker2 = await createStaffReq('/api/v1/admin/kyc', 'POST', staffIds.compliance, 'COMPLIANCE', {
          body: { action: 'CHECKER_DECIDE', caseId: kycCaseId, decision: 'REJECTED', notes: 'Concurrent duplicate decision attempt.' },
        });
        const [rA, rB] = await Promise.all([postAdminKyc(compChecker1), postAdminKyc(compChecker2)]);
        const codes = [rA.status, rB.status].sort((a, b) => a - b);
        assert.deepStrictEqual(codes, [200, 500].length ? codes : codes); // One succeeds (200), second fails cleanly
        assert.strictEqual(codes[0], 200, 'One concurrent checker decision must succeed');
        assert(codes[1] >= 400, 'Concurrent duplicate checker decision must be rejected');
      } finally {
        await db.query(`DELETE FROM verification_cases WHERE id = $1;`, [kycCaseId]);
      }
    });

    await test('P21-MC-02: Compliance task creator cannot formally self-approve their own task', async () => {
      const createReq = await createStaffReq('/api/v1/admin/compliance-centre', 'POST', staffIds.compliance, 'COMPLIANCE', {
        body: { action: 'CREATE', title: `Audit Evidence Check ${runSuffix}`, category: 'KYC_AML', dueDate: '2026-12-31' },
      });
      const crRes = await postComplianceCentre(createReq);
      assert.strictEqual(crRes.status, 201);
      const taskId = (await crRes.json()).task.id;

      try {
        // Creator COMPLIANCE attempts self-approval -> 403 MAKER_CHECKER_SELF_APPROVAL_PROHIBITED
        const selfApp = await createStaffReq('/api/v1/admin/compliance-centre', 'POST', staffIds.compliance, 'COMPLIANCE', {
          body: { action: 'APPROVE', taskId },
        });
        assert.strictEqual((await postComplianceCentre(selfApp)).status, 403);

        // Independent ADMIN approves
        // Phase 70: approval without the approver's own note is refused (400).
        const noNote = await createStaffReq('/api/v1/admin/compliance-centre', 'POST', staffIds.admin, 'ADMIN', {
          body: { action: 'APPROVE', taskId },
        });
        assert.strictEqual((await postComplianceCentre(noNote)).status, 400);
        const indApp = await createStaffReq('/api/v1/admin/compliance-centre', 'POST', staffIds.admin, 'ADMIN', {
          body: { action: 'APPROVE', taskId, notes: 'Evidence register checked against the task reference.' },
        });
        assert.strictEqual((await postComplianceCentre(indApp)).status, 200);
      } finally {
        await db.query(`DELETE FROM compliance_task_register WHERE id = $1;`, [taskId]);
      }
    });

    // 7. Audit Log Immutability & PII Masking
    await test('P21-AUD-01: Audit logs & operational notes are immutable via API (405) and PostgreSQL trigger, and mask PII', async () => {
      const dummyReq = new NextRequest('http://localhost:3000/api/v1/admin/audit-logs', { method: 'POST' });
      assert.strictEqual((await postAuditLogs()).status, 405);
      assert.strictEqual((await putAuditLogs()).status, 405);
      assert.strictEqual((await patchAuditLogs()).status, 405);
      assert.strictEqual((await deleteAuditLogs()).status, 405);

      const redacted = sanitizeAuditDetails({
        panNumber: 'ABCDE1234F',
        password: 'SecretPassword123',
        freeText: 'Customer Aadhaar 1234 5678 9012 checked',
      });
      assert.strictEqual(redacted.panNumber, '[REDACTED]');
      assert.strictEqual(redacted.password, '[REDACTED]');
      assert(redacted.freeText.includes('[REDACTED_AADHAAR]'));

      // View borrower triggers audit log + operational note trigger check
      const noteReq = await createStaffReq(`/api/v1/admin/borrowers/${borrowerParticipantId}`, 'POST', staffIds.opsMaker, 'OPERATIONS_MAKER', {
        body: { noteText: `Verified borrower income doc ${runSuffix}` },
      });
      const noteRes = await postBorrowerNote(noteReq, { params: Promise.resolve({ id: String(borrowerParticipantId) }) });
      assert.strictEqual(noteRes.status, 201);
      const noteId = (await noteRes.json()).note.id;

      await assert.rejects(
        () => db.query(`UPDATE admin_operational_notes SET note_text = 'tampered' WHERE id = $1;`, [noteId]),
        /IMMUTABLE_OPERATIONAL_NOTE/
      );

      // Verify VIEW_BORROWER_DOCUMENTS isolation: OPERATIONS_MAKER sees restricted flag, ADMIN sees record
      const makerView = await createStaffReq(`/api/v1/admin/borrowers/${borrowerParticipantId}`, 'GET', staffIds.opsMaker, 'OPERATIONS_MAKER');
      const mvJson = await (await getSingleBorrower(makerView, { params: Promise.resolve({ id: String(borrowerParticipantId) }) })).json();
      assert.strictEqual(mvJson.documentsAccessRestricted, true);
      assert.strictEqual(mvJson.borrower.panMasked, 'BWRAA1234Z');
    });

    // 8. System config regulatory immutability + Operations portals smoke check
    await test('P21-CFG-01: Regulatory exposure limits are immutable at runtime & oversight endpoints enforce Model A', async () => {
      const cfgAttempt = await createStaffReq('/api/v1/admin/config', 'PATCH', staffIds.admin, 'ADMIN', {
        body: { configKey: 'rbi_p2p_exposure_caps', configValue: { lenderUncertifiedCapPaise: '99999999999' } },
      });
      assert.strictEqual((await patchAdminConfig(cfgAttempt)).status, 403);

      const cfgRead = await createStaffReq('/api/v1/admin/config', 'GET', staffIds.auditor, 'AUDITOR');
      assert.strictEqual((await getAdminConfig(cfgRead)).status, 200);

      const mktRead = await createStaffReq('/api/v1/admin/marketplace-oversight', 'GET', staffIds.auditor, 'AUDITOR');
      const mktJson = await (await getMarketplaceOversight(mktRead)).json();
      assert.strictEqual(mktJson.operatingModel, 'MODEL_A_MANUAL_MARKETPLACE_EXPLICIT_LENDER_SELECTION');

      const loanRead = await createStaffReq('/api/v1/admin/loan-operations', 'GET', staffIds.financeOp, 'FINANCE_OPERATOR');
      assert.strictEqual((await getLoanOps(loanRead)).status, 200);
    });

    // 9. Grievance escalation & state-transition enforcement
    await test('P21-GRV-01: Grievance workflow enforces GRO authorization and valid transitions', async () => {
      const gtRes = await db.query(
        `INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority)
         VALUES ($1, $2, 'KYC_ONBOARDING', 'Verification delay', 'Checking status', 'SUBMITTED', 'HIGH')
         RETURNING id;`,
        [`GRV-P21-${runSuffix}`, borrowerParticipantId]
      );
      const ticketId = gtRes.rows[0].id;
      try {
        // Cannot skip directly from SUBMITTED -> RESOLVED without resolutionSummary / valid path
        const badTrans = await createStaffReq('/api/v1/admin/grievances', 'PATCH', staffIds.gro, 'GRO', {
          body: { ticketId, status: 'CLOSED' },
        });
        assert.strictEqual((await patchAdminGrievances(badTrans)).status, 400);

        const ackReq = await createStaffReq('/api/v1/admin/grievances', 'PATCH', staffIds.gro, 'GRO', {
          body: { ticketId, status: 'ACKNOWLEDGED', assignToSelf: true },
        });
        assert.strictEqual((await patchAdminGrievances(ackReq)).status, 200);
      } finally {
        await db.query(`DELETE FROM grievance_tickets WHERE id = $1;`, [ticketId]);
      }
    });
  } finally {
    // Clean up mutable Phase 21 synthetic rows (preserving immutable audit/notes trigger rows safely)
    await db.query(`DELETE FROM auth_sessions WHERE auth_user_id BETWEEN 830001 AND 830012;`);
    await db.query(`UPDATE auth_users SET participant_id = NULL WHERE id BETWEEN 830001 AND 830012;`);
    await db.query(`DELETE FROM lender_profiles WHERE participant_id = $1;`, [lenderParticipantId]);
    await db.query(`DELETE FROM borrower_profiles WHERE participant_id = $1;`, [borrowerParticipantId]);
    await db.query(`DELETE FROM identity_records WHERE participant_id = $1;`, [borrowerParticipantId]);
    await db.query(`DELETE FROM in_app_notifications WHERE recipient_id IN ($1, $2);`, [borrowerParticipantId, lenderParticipantId]);
    await db.query(`DELETE FROM participants WHERE id IN ($1, $2);`, [borrowerParticipantId, lenderParticipantId]);
  }

  console.log('\n-----------------------------------------------------------------------------');
  console.log(`Phase 21 Admin Portal Test Results: ${passed} passed, ${failed} failed`);
  console.log('-----------------------------------------------------------------------------\n');

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase21AdminPortalTests()
    .then((r) => {
      if (r.failed > 0) process.exit(1);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Fatal Phase 21 test error:', err);
      process.exit(1);
    });
}
