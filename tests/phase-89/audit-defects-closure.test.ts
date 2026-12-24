// =============================================================================
// Phase 89: Regression tests for deep-check defects A1–A4, A7–A10.
// Runs against an isolated in-memory PGlite database with synthetic accounts only.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { OnboardingService } from '../../src/lib/onboarding/onboarding-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { normalizeIndianMobile, maskIndianMobile } from '../../src/lib/validation/indian-mobile';
import { PUT as putBorrowerProfile, GET as getBorrowerProfile } from '../../src/app/api/v1/borrower/profile/route';
import { PUT as putLenderProfile } from '../../src/app/api/v1/lender/profile/route';
import { POST as postDecision } from '../../src/app/api/v1/admin/access-requests/[id]/decision/route';
import { POST as postSetupLink } from '../../src/app/api/v1/admin/staff/setup-links/[id]/route';
import { POST as postStaffSetup } from '../../src/app/api/v1/auth/staff-setup/route';
import { POST as postAdminStaff } from '../../src/app/api/v1/admin/staff/route';
import { GET as getAdminBorrower } from '../../src/app/api/v1/admin/borrowers/[id]/route';
import { GET as getAdminSecurity, POST as postAdminSecurity } from '../../src/app/api/v1/admin/me/security/route';
import { PATCH as patchAdminGrievance } from '../../src/app/api/v1/admin/grievances/route';
import { POST as postComplianceGrievance } from '../../src/app/api/v1/compliance/grievances/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function mkReq(url: string, method: string, token: string, body?: unknown) {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method,
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function runPhase89AuditDefectTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 89: Deep-check defect closures (A1-A4, A7-A10)');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];

  const check = async (name: string, fn: () => boolean | Promise<boolean>) => {
    try {
      const ok = await fn();
      if (ok) {
        passed++;
        console.log(`  ✓ ${name}`);
      } else {
        failed++;
        errors.push(`P89 ${name}`);
        console.log(`  ✗ ${name}`);
      }
    } catch (err: any) {
      failed++;
      errors.push(`P89 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  // --- Static & helper checks -------------------------------------------------------------------
  await check('P89-01 normalizeIndianMobile accepts valid +91/spaced numbers and rejects junk', () => {
    return (
      normalizeIndianMobile('9876543210') === '9876543210' &&
      normalizeIndianMobile('+91 98765-43210') === '9876543210' &&
      normalizeIndianMobile('09876543210') === '9876543210' &&
      normalizeIndianMobile('not-a-number') === null &&
      normalizeIndianMobile('xyz') === null &&
      normalizeIndianMobile('1234567890') === null &&
      maskIndianMobile('9876543210') === 'XXXXXX3210' &&
      maskIndianMobile(null) === 'MISSING'
    );
  });

  await check('P89-02 A1: lender-auth and borrower-auth no longer invent random 98/99 numbers', () => {
    const la = read('src/lib/lender/lender-auth.ts');
    const ba = read('src/lib/borrower/borrower-auth.ts');
    const sa = read('src/lib/auth/staging-auth-service.ts');
    return (
      !/syntheticMobile/.test(la) &&
      !/syntheticMobile/.test(ba) &&
      !/syntheticMobile/.test(sa) &&
      !/Math\.random\(\)\s*\*\s*89999999/.test(la + ba + sa)
    );
  });

  await check('P89-03 A10: marketplace publish service has no invented industry/income defaults', () => {
    const svc = read('src/lib/marketplace/service.ts');
    return (
      !/Technology & IT Services/.test(svc) &&
      !/₹75,000 - ₹1,00,000/.test(svc) &&
      !/TIER_1_METRO/.test(svc)
    );
  });

  await check('P89-04 A1: continuity register notes missing/invalid participant mobile numbers', () => {
    const bcp = read('src/lib/bcp/servicing-register.ts');
    return bcp.includes('contact details are not complete until verified');
  });

  // --- Database-backed route & service checks ---------------------------------------------------
  const db = await PostgresConnectionManager.getClient();

  const authService = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pw = 'StrongPass!89#Test';

  // A1: Sign-up without mobile -> NULL (no fake number)
  const bReg = await authService.registerCustomer({
    email: `p89.borrower.${tag}@sandbox.test`,
    password: pw,
    role: 'BORROWER',
    emailVerified: true,
  });
  const bPartId = bReg.user.participant_id!;
  const bLogin = await authService.login({ email: bReg.user.email, password: pw });
  const bToken = bLogin.token || '';
  if (!bToken) throw new Error(`Borrower login failed: ${JSON.stringify(bLogin)}`);

  const makeStaff = async (role: 'ADMIN' | 'GRO' | 'COMPLIANCE', label: string) => {
    const email = `p89.${label}.${tag}@sandbox.test`;
    const prov = await authService.provisionPrivilegedAccount({ email, password: pw, role, enableMfa: true, allowBootstrap: true });
    const login = await authService.login({ email, password: pw, totpCode: TotpMfa.generateCode(prov.mfaSecret!) });
    const token = login.token || '';
    if (!token) throw new Error(`Staff ${role} login failed: ${JSON.stringify(login)}`);
    return { user: prov.user, token };
  };

  await check('P89-05 A1: borrower sign-up stores NULL mobile instead of invented digits', async () => {
    const r = await db.query<{ mobile_number: string | null }>(
      `SELECT mobile_number FROM participants WHERE id = $1;`,
      [bPartId]
    );
    return r.rows[0]?.mobile_number === null;
  });

  // A1: Onboarding saveBasicProfile syncs real mobile to participants
  await OnboardingService.initializeProgress(bReg.user.id, 'BORROWER', 'BASIC_PROFILE', db);
  await db.query(`UPDATE onboarding_progress SET state = 'PROFILE_INCOMPLETE' WHERE auth_user_id = $1;`, [bReg.user.id]);
  await check('P89-06 A1: onboarding saveBasicProfile syncs validated mobile to participants', async () => {
    const validMob = `9${String(Date.now()).slice(-9)}`;
    await OnboardingService.saveBasicProfile(
      bReg.user.id,
      { fullName: 'Synthetic Borrower', mobileNumber: validMob, preferredCommunication: 'EMAIL', riskAcknowledged: true },
      db
    );
    const r = await db.query<{ mobile_number: string | null }>(
      `SELECT mobile_number FROM participants WHERE id = $1;`,
      [bPartId]
    );
    return r.rows[0]?.mobile_number === validMob;
  });

  // Register lender with verified identity record for A2/A3
  const lReg = await authService.registerCustomer({
    email: `p89.lender.${tag}@sandbox.test`,
    password: pw,
    role: 'LENDER',
    emailVerified: true,
  });
  const lPartId = lReg.user.participant_id!;
  const lLogin = await authService.login({ email: lReg.user.email, password: pw });
  const lToken = lLogin.token || '';
  if (!lToken) throw new Error(`Lender login failed: ${JSON.stringify(lLogin)}`);

  await db.query(
    `INSERT INTO identity_records (participant_id, pan_blind_index, pan_masked, pan_encrypted, aadhaar_masked, aadhaar_xml_hash, uidai_ref_token, full_legal_name, date_of_birth)
     VALUES ($1, $2, 'ABCDE****F', decode('00', 'hex'), 'XXXX-XXXX-1234', 'hash', 'ref', 'Verified Legal Name', '1990-01-01');`,
    [lPartId, `p89-pan-${tag}`]
  );

  // A2: Lender profile ignores fullName
  await check('P89-07 A2: lender profile PUT cannot overwrite verified legal name', async () => {
    const res = await putLenderProfile(
      mkReq('/api/v1/lender/profile', 'PUT', lToken, { fullName: 'Forged Name' })
    );
    const body = await res.clone().text();
    const r = await db.query<{ full_legal_name: string }>(
      `SELECT full_legal_name FROM identity_records WHERE participant_id = $1;`,
      [lPartId]
    );
    if (res.status !== 200 || r.rows[0]?.full_legal_name !== 'Verified Legal Name') {
      throw new Error(`status=${res.status} body=${body} name=${r.rows[0]?.full_legal_name}`);
    }
    return true;
  });

  // A3: Invalid phone rejected on both borrower & lender profiles; valid update audited
  await check('P89-08 A3: malformed mobile numbers rejected with 400 for borrower and lender', async () => {
    const r1 = await putBorrowerProfile(mkReq('/api/v1/borrower/profile', 'PUT', bToken, { phone: 'xyz' }));
    const r2 = await putLenderProfile(mkReq('/api/v1/lender/profile', 'PUT', lToken, { phone: 'not-a-number' }));
    if (r1.status !== 400 || r2.status !== 400) {
      throw new Error(`borrower=${r1.status} (${await r1.text()}) lender=${r2.status} (${await r2.text()})`);
    }
    return true;
  });

  // Phase 89B: a valid but different number is no longer saved here either. It needs the password and a code sent
  // to the new number (tests/phase-89/contact-changes.test.ts covers that flow, its audit event and alerts).
  await check('P89-09 A3: the profile save cannot change the mobile number; it points to the confirmed change instead', async () => {
    const newMob = `8${String(Date.now() + 17).slice(-9)}`;
    const before = (await db.query<{ mobile_number: string | null }>(`SELECT mobile_number FROM participants WHERE id = $1;`, [lPartId])).rows[0]?.mobile_number ?? null;
    const r = await putLenderProfile(mkReq('/api/v1/lender/profile', 'PUT', lToken, { phone: `+91 ${newMob}` }));
    const rb = await putBorrowerProfile(mkReq('/api/v1/borrower/profile', 'PUT', bToken, { phone: newMob }));
    const j = await r.json();
    const after = (await db.query<{ mobile_number: string | null }>(`SELECT mobile_number FROM participants WHERE id = $1;`, [lPartId])).rows[0]?.mobile_number ?? null;
    if (r.status !== 400 || rb.status !== 400 || j.code !== 'USE_CONTACT_CHANGE' || after !== before) {
      throw new Error(`lender=${r.status} borrower=${rb.status} code=${j.code} mobile ${before} -> ${after}`);
    }
    return true;
  });

  // A4: Borrower typed income saved to declared_monthly_income_paise ONLY
  const admin = await makeStaff('ADMIN', 'adm');
  await check('P89-10 A4: borrower typed income is stored as self-declared, never verified', async () => {
    const res = await putBorrowerProfile(
      mkReq('/api/v1/borrower/profile', 'PUT', bToken, {
        employmentType: 'SALARIED',
        employerName: 'Acme Test Pvt Ltd',
        monthlyIncomePaise: 99900000,
        residentialStatus: 'RENTED',
      })
    );
    const row = (await db.query<any>(
      `SELECT verified_monthly_income_paise, declared_monthly_income_paise FROM borrower_profiles WHERE participant_id = $1;`,
      [bPartId]
    )).rows[0];
    const getRes = await getBorrowerProfile(mkReq('/api/v1/borrower/profile', 'GET', bToken));
    const getJson = await getRes.json();
    const admRes = await getAdminBorrower(
      mkReq(`/api/v1/admin/borrowers/${bPartId}`, 'GET', admin.token),
      { params: Promise.resolve({ id: String(bPartId) }) }
    );
    const admJson = await admRes.json();
    return (
      res.status === 200 &&
      row.verified_monthly_income_paise === null &&
      String(row.declared_monthly_income_paise) === '99900000' &&
      getJson?.profile?.employment?.incomeVerificationStatus === 'SELF_DECLARED' &&
      getJson?.profile?.employment?.verifiedMonthlyIncomePaise === null &&
      String(getJson?.profile?.employment?.declaredMonthlyIncomePaise) === '99900000' &&
      admRes.status === 200 &&
      admJson?.borrower?.profile?.verifiedMonthlyIncomePaise === '0' &&
      admJson?.borrower?.profile?.declaredMonthlyIncomePaise === '99900000'
    );
  });

  // A8: Cannot convert existing customer into staff (even via bootstrap!) or duplicate staff via API
  await check('P89-11 A8: provisioning staff with existing customer email returns 409 and preserves customer', async () => {
    const res = await postAdminStaff(
      mkReq('/api/v1/admin/staff', 'POST', admin.token, {
        email: bReg.user.email,
        password: 'AnotherStrong!Password1',
        role: 'KYC_OFFICER',
        enableMfa: true,
      })
    );
    let bootstrapBlocked = false;
    try {
      await authService.provisionPrivilegedAccount({
        email: bReg.user.email,
        password: 'AnotherStrong!Password1',
        role: 'KYC_OFFICER',
        enableMfa: true,
        allowBootstrap: true,
      });
    } catch (e: any) {
      bootstrapBlocked = String(e?.message || '').includes('EMAIL_ALREADY_EXISTS');
    }
    const stillBorrower = (await db.query<{ role: string }>(`SELECT role FROM auth_users WHERE id = $1;`, [bReg.user.id])).rows[0]?.role;
    return res.status === 409 && bootstrapBlocked && stillBorrower === 'BORROWER';
  });

  // A7: New staff can sign in. Phase 92 changed how: the owner's first fix let the administrator type the password and
  // see the authenticator key, so one person could hold two staff logins. Now a second person approves, and only the
  // new staff member ever sees their password and key.
  let newStaffToken = '';
  let newStaffSecret = '';
  let newStaffEmail = `p89.staff.${tag}@sandbox.test`;
  let newStaffPw = 'StaffInitial!89#Pass';
  let rotatedPw = 'StaffRotated!89#Pass2';
  await check('P89-12 A7: a new staff member sets their own password and authenticator from an approved invitation and can sign in; no admin ever receives the key', async () => {
    const savedEnv = process.env.FINANCIAL_ENVIRONMENT;
    process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
    try {
      const withPassword = await postAdminStaff(mkReq('/api/v1/admin/staff', 'POST', admin.token, { email: newStaffEmail, password: newStaffPw, role: 'KYC_OFFICER' }));
      const invite = { email: newStaffEmail, role: 'KYC_OFFICER', displayName: 'Synthetic Officer', reason: 'New KYC officer for the test.' };
      const res = await postAdminStaff(mkReq('/api/v1/admin/staff', 'POST', admin.token, invite));
      const j = await res.json();
      const approver = await makeStaff('COMPLIANCE', 'approver');
      const id = String(j?.request?.id);
      const ap = await postDecision(mkReq(`/api/v1/admin/access-requests/${id}/decision`, 'POST', approver.token, { decision: 'APPROVE', reason: 'Joining confirmed by the team.' }), { params: Promise.resolve({ id }) });
      const linkId = String((await db.query<{ id: string }>(`SELECT id FROM staff_setup_links WHERE change_request_id = $1;`, [id])).rows[0].id);
      const sent = await (await postSetupLink(mkReq(`/api/v1/admin/staff/setup-links/${linkId}`, 'POST', admin.token, { action: 'SEND' }), { params: Promise.resolve({ id: linkId }) })).json();
      const token = new URL(sent.link).hash.replace('#token=', '');
      const open = await (await postStaffSetup(mkReq('/api/v1/auth/staff-setup', 'POST', '', { action: 'OPEN', token }))).json();
      newStaffSecret = open.secret;
      const code = TotpMfa.generateCode(newStaffSecret);
      const done = await postStaffSetup(mkReq('/api/v1/auth/staff-setup', 'POST', '', { action: 'COMPLETE', token, password: newStaffPw, code }));
      const dupRes = await postAdminStaff(mkReq('/api/v1/admin/staff', 'POST', admin.token, invite));
      const adminSaw = JSON.stringify([j, sent]);
      if (withPassword.status !== 400 || res.status !== 202 || ap.status !== 200 || done.status !== 200 || dupRes.status !== 409 || adminSaw.includes(newStaffSecret) || /mfaEnrollment|otpauth/i.test(adminSaw)) {
        throw new Error(`pw=${withPassword.status} res=${res.status} approve=${ap.status} done=${done.status} dup=${dupRes.status}`);
      }
      const loginRes = await authService.login({ email: newStaffEmail, password: newStaffPw, totpCode: code });
      if (!loginRes.success || !loginRes.token) throw new Error(`login failed: ${JSON.stringify(loginRes)}`);
      newStaffToken = loginRes.token;
      return true;
    } finally {
      if (savedEnv === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = savedEnv;
    }
  });

  await check('P89-13 A7: staff self-service security allows password/MFA rotation, blocks disable, denies customers', async () => {
    const custDenied = await getAdminSecurity(mkReq('/api/v1/admin/me/security', 'GET', bToken));
    const disableDenied = await postAdminSecurity(mkReq('/api/v1/admin/me/security', 'POST', newStaffToken, { action: 'TWO_STEP_DISABLE' }));
    const startRes = await postAdminSecurity(mkReq('/api/v1/admin/me/security', 'POST', newStaffToken, { action: 'TWO_STEP_START', currentPassword: newStaffPw, code: TotpMfa.generateCode(newStaffSecret) }));
    const startJson = await startRes.json();
    const pendingSecret = startJson?.secret;
    if (!pendingSecret) return false;
    const confirmCode = TotpMfa.generateCode(pendingSecret);
    const confirmRes = await postAdminSecurity(mkReq('/api/v1/admin/me/security', 'POST', newStaffToken, { action: 'TWO_STEP_CONFIRM', code: confirmCode }));
    const pwRes = await postAdminSecurity(mkReq('/api/v1/admin/me/security', 'POST', newStaffToken, { action: 'CHANGE_PASSWORD', currentPassword: newStaffPw, newPassword: rotatedPw, code: confirmCode }));
    const reLogin = await authService.login({ email: newStaffEmail, password: rotatedPw, totpCode: TotpMfa.generateCode(pendingSecret) });
    return (
      custDenied.status === 403 &&
      disableDenied.status === 403 &&
      startRes.status === 200 &&
      confirmRes.status === 200 &&
      pwRes.status === 200 &&
      Boolean(reLogin.success)
    );
  });

  // A9: Grievance notifications on ACK/RESOLVE and customer in-place REOPEN
  await check('P89-14 A9: customer is notified on grievance acknowledgement/resolution and can reopen in place', async () => {
    const subRes = await postComplianceGrievance(
      mkReq('/api/v1/compliance/grievances', 'POST', bToken, {
        action: 'SUBMIT',
        category: 'OTHER',
        subject: `P89 complaint ${tag}`,
        description: 'Testing complaint notification and in-place reopen flow.',
      })
    );
    const subJson = await subRes.json();
    const ticketId = String(subJson?.ticket?.id || '');
    if (subRes.status !== 200 || !ticketId) return false;

    const gro = await makeStaff('GRO', 'gro');
    const ackRes = await patchAdminGrievance(
      mkReq('/api/v1/admin/grievances', 'PATCH', gro.token, { ticketId, status: 'ACKNOWLEDGED', assignToSelf: true })
    );
    const resRes = await patchAdminGrievance(
      mkReq('/api/v1/admin/grievances', 'PATCH', gro.token, { ticketId, status: 'RESOLVED', resolutionSummary: 'Reviewed carefully and resolved for synthetic test.' })
    );
    const notifs = (await db.query<any>(
      `SELECT title, action_url FROM in_app_notifications WHERE recipient_id = $1 AND category = 'COMPLIANCE';`,
      [bPartId]
    )).rows;

    // Lender cannot reopen borrower's ticket
    const foreignReopen = await postComplianceGrievance(
      mkReq('/api/v1/compliance/grievances', 'POST', lToken, {
        action: 'REOPEN',
        ticketId,
        reason: 'Trying to reopen someone else complaint.',
      })
    );

    // Borrower reopens own resolved ticket in place
    const reopenRes = await postComplianceGrievance(
      mkReq('/api/v1/compliance/grievances', 'POST', bToken, {
        action: 'REOPEN',
        ticketId,
        reason: 'The underlying issue still needs further verification.',
      })
    );
    const countSameSubject = (await db.query<{ c: string }>(
      `SELECT COUNT(*)::text AS c FROM grievance_tickets WHERE participant_id = $1 AND subject = $2;`,
      [bPartId, `P89 complaint ${tag}`]
    )).rows[0]?.c;
    const statusAfter = (await db.query<{ status: string }>(
      `SELECT status FROM grievance_tickets WHERE id = $1;`,
      [ticketId]
    )).rows[0]?.status;

    return (
      ackRes.status === 200 &&
      resRes.status === 200 &&
      notifs.length >= 2 &&
      notifs.every((n: any) => n.action_url === '/borrower/support') &&
      foreignReopen.status === 403 &&
      reopenRes.status === 200 &&
      statusAfter === 'REOPENED' &&
      countSameSubject === '1'
    );
  });

  console.log(`\nPhase 89 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
