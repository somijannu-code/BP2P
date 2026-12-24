// =============================================================================
// Phase 90: Regression tests for A5 (maker-checker income verification) and
// A6 (staff document viewer & OPERATIONS_CHECKER access aligned with RBAC).
// Runs against an isolated in-memory PGlite database with synthetic data only.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { DocumentVault } from '../../src/lib/security/document-vault';
import { setMalwareScannerForTests, NotConfiguredScanner } from '../../src/lib/documents/malware-scanner';
import { KYC_DOCUMENT_STAFF_ROLES, issueKycDocumentLink, downloadKycDocument } from '../../src/lib/documents/kyc-document-store';
import { GET as getIncomeVerif, POST as postIncomeVerif, PATCH as patchIncomeVerif } from '../../src/app/api/v1/admin/borrowers/[id]/income-verification/route';
import { GET as getAdminDocs } from '../../src/app/api/v1/admin/documents/route';
import { GET as getAdminBorrower } from '../../src/app/api/v1/admin/borrowers/[id]/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function mkReq(url: string, method: string, token: string, body?: unknown) {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export async function runPhase90IncomeAndDocViewerTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 90: Income verification (A5) & staff document viewer (A6)');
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
        errors.push(`P90 ${name}`);
        console.log(`  ✗ ${name}`);
      }
    } catch (err: any) {
      failed++;
      errors.push(`P90 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  await check('P90-01 A6: admin documents & borrower detail pages mount OpenKycFileButton', () => {
    const docsPage = read('src/app/admin/documents/page.tsx');
    const bPage = read('src/app/admin/borrowers/[id]/page.tsx');
    return docsPage.includes('<OpenKycFileButton') && bPage.includes('<OpenKycFileButton');
  });

  await check('P90-02 A6: OPERATIONS_CHECKER allowed & OPERATIONS_MAKER excluded from KYC_DOCUMENT_STAFF_ROLES', () => {
    const roles = KYC_DOCUMENT_STAFF_ROLES as readonly string[];
    return roles.includes('OPERATIONS_CHECKER') && roles.includes('UNDERWRITER') && roles.includes('KYC_OFFICER') && !roles.includes('OPERATIONS_MAKER');
  });

  process.env.DOCUMENT_VAULT_TOKEN_SECRET = crypto.randomBytes(48).toString('base64');
  const db = await PostgresConnectionManager.getClient();
  const authService = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pw = 'StrongPass!90#Test';

  const makeStaff = async (role: 'ADMIN' | 'UNDERWRITER' | 'OPERATIONS_CHECKER' | 'OPERATIONS_MAKER', label: string) => {
    const email = `p90.${label}.${tag}@sandbox.test`;
    const prov = await authService.provisionPrivilegedAccount({ email, password: pw, role, enableMfa: true, allowBootstrap: true });
    const login = await authService.login({ email, password: pw, totpCode: TotpMfa.generateCode(prov.mfaSecret!) });
    return { user: prov.user, token: login.token || '' };
  };

  const bReg = await authService.registerCustomer({
    email: `p90.borrower.${tag}@sandbox.test`,
    password: pw,
    role: 'BORROWER',
    emailVerified: true,
  });
  const borrowerId = bReg.user.participant_id!;
  const bLogin = await authService.login({ email: bReg.user.email, password: pw });
  const bToken = bLogin.token || '';

  // Seed borrower profile + financial profile (self-declared)
  await db.query(
    `INSERT INTO borrower_profiles (participant_id, employment_type, declared_monthly_income_paise, verified_monthly_income_paise, residential_status)
     VALUES ($1, 'SALARIED', 7500000, NULL, 'RENTED');`,
    [borrowerId]
  );
  await db.query(
    `INSERT INTO borrower_financial_profiles (auth_user_id, participant_id, employment_type, gross_monthly_income_paise, net_monthly_income_paise, income_verification_status)
     VALUES ($1, $2, 'SALARIED', 8500000, 7500000, 'SELF_DECLARED');`,
    [bReg.user.id, borrowerId]
  );

  // Upload a synthetic payslip PNG
  setMalwareScannerForTests(new NotConfiguredScanner());
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(64)]);
  const doc = await DocumentVault.uploadDocument(
    { participantId: borrowerId, documentType: 'SALARY_SLIP', fileName: 'payslip.png', mimeType: 'image/png', fileBuffer: PNG },
    db
  );

  const admin = await makeStaff('ADMIN', 'adm');
  const underwriter = await makeStaff('UNDERWRITER', 'uw');
  const checker = await makeStaff('OPERATIONS_CHECKER', 'chk');
  const maker = await makeStaff('OPERATIONS_MAKER', 'mkr');

  await check('P90-03 A6: OPERATIONS_CHECKER can issue link & download borrower document; OPERATIONS_MAKER refused', async () => {
    const link = await issueKycDocumentLink(db, String(doc.id), { userId: checker.user.id, role: 'OPERATIONS_CHECKER', participantId: null });
    const token = new URL(link.url, 'http://x').searchParams.get('token') || '';
    const file = await downloadKycDocument(db, String(doc.id), { userId: checker.user.id, role: 'OPERATIONS_CHECKER', participantId: null }, token);
    let makerDenied = false;
    try {
      await issueKycDocumentLink(db, String(doc.id), { userId: maker.user.id, role: 'OPERATIONS_MAKER', participantId: null });
    } catch {
      makerDenied = true;
    }
    const adminDocsRes = await getAdminDocs(mkReq('/api/v1/admin/documents', 'GET', admin.token));
    const adminDocsJson = await adminDocsRes.json();
    const myDoc = (adminDocsJson.documents || []).find((d: any) => String(d.id) === String(doc.id));
    const borrowerDetailRes = await getAdminBorrower(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}`, 'GET', checker.token),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    const borrowerDetailJson = await borrowerDetailRes.json();
    const detailDoc = (borrowerDetailJson.documents || []).find((d: any) => String(d.id) === String(doc.id));
    return (
      file.bytes.equals(PNG) &&
      makerDenied &&
      Boolean(myDoc?.has_stored_file) &&
      Boolean(detailDoc?.has_stored_file)
    );
  });

  await check('P90-04 A5: borrower cannot call income verification API (403)', async () => {
    const res = await postIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'POST', bToken, {
        verifiedMonthlyIncomePaise: '7200000',
        verificationMethod: 'BANK_STATEMENT_VERIFIED',
        note: 'Trying to self verify my income.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    return res.status === 403;
  });

  // Both people must open the documents a review rests on; this is what the Open file button does.
  const openAs = async (who: { user: any }, role: any) => {
    const link = await issueKycDocumentLink(db, String(doc.id), { userId: who.user.id, role, participantId: null });
    await downloadKycDocument(db, String(doc.id), { userId: who.user.id, role, participantId: null }, new URL(link.url, 'http://x').searchParams.get('token') || '');
  };
  const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const evidence = { basis: 'PAYSLIPS', periodFrom: daysAgo(92), periodTo: daysAgo(3), documentIds: [String(doc.id)] };

  let reviewId = '';
  await check('P90-05 A5: underwriter submits income review; duplicate pending returns 409; no documents or unopened documents are refused', async () => {
    const send = (extra: Record<string, unknown>) => postIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'POST', underwriter.token, { verifiedMonthlyIncomePaise: '7200000', note: 'Matches net salary on 3 payslips.', ...evidence, ...extra }),
      { params: Promise.resolve({ id: String(borrowerId) }) });
    const bare = await send({ documentIds: [] });
    const unopened = await send({});
    if (bare.status !== 400 || unopened.status !== 409) return false;
    await openAs(underwriter, 'UNDERWRITER');
    const res = await postIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'POST', underwriter.token, {
        verifiedMonthlyIncomePaise: '7200000', ...evidence,
        note: 'Matches net salary on 3 payslips.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    const j = await res.json();
    reviewId = String(j?.review?.id || '');
    const dup = await postIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'POST', underwriter.token, {
        verifiedMonthlyIncomePaise: '7200000', ...evidence,
        note: 'Duplicate pending review submission.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    return res.status === 201 && Boolean(reviewId) && dup.status === 409;
  });

  await check('P90-06 A5: DB CHECK blocks maker self-approval and API returns 403', async () => {
    let dbBlocked = false;
    try {
      await db.query(
        `UPDATE income_verification_reviews SET checker_auth_user_id = maker_auth_user_id WHERE id = $1;`,
        [reviewId]
      );
    } catch {
      dbBlocked = true;
    }
    const selfRes = await patchIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'PATCH', underwriter.token, {
        reviewId,
        decision: 'APPROVE',
        note: 'Trying to approve my own review.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    return dbBlocked && selfRes.status === 403;
  });

  await check('P90-07 A5: independent checker approves -> income is checked; what the borrower declared is kept', async () => {
    await openAs(checker, 'OPERATIONS_CHECKER');
    const res = await patchIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'PATCH', checker.token, {
        reviewId,
        decision: 'APPROVE',
        note: 'Verified against uploaded payslip and credit trail.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    const bp = (await db.query<any>(`SELECT verified_monthly_income_paise FROM borrower_profiles WHERE participant_id = $1;`, [borrowerId])).rows[0];
    const fp = (await db.query<any>(`SELECT income_verification_status, net_monthly_income_paise FROM borrower_financial_profiles WHERE participant_id = $1;`, [borrowerId])).rows[0];
    const getRes = await getIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'GET', checker.token),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    const getJson = await getRes.json();
    return (
      res.status === 200 &&
      String(bp.verified_monthly_income_paise) === '7200000' &&
      fp.income_verification_status === 'DOCUMENT_VERIFIED' &&
      String(fp.net_monthly_income_paise) === '7500000' &&
      getJson?.income?.incomeVerificationStatus === 'DOCUMENT_VERIFIED' && getJson.income.verifiedMonthlyIncomePaise === '7200000'
    );
  });

  await check('P90-08 A5: rejecting a new review leaves verified income unchanged', async () => {
    const sub = await postIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'POST', underwriter.token, {
        verifiedMonthlyIncomePaise: '9500000', ...evidence,
        note: 'Proposed higher income for second verification.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    const subJson = await sub.json();
    const rev2 = String(subJson?.review?.id || '');
    const rej = await patchIncomeVerif(
      mkReq(`/api/v1/admin/borrowers/${borrowerId}/income-verification`, 'PATCH', checker.token, {
        reviewId: rev2,
        decision: 'REJECT',
        note: 'Supporting evidence does not match higher figure.',
      }),
      { params: Promise.resolve({ id: String(borrowerId) }) }
    );
    const bp = (await db.query<any>(`SELECT verified_monthly_income_paise FROM borrower_profiles WHERE participant_id = $1;`, [borrowerId])).rows[0];
    return sub.status === 201 && rej.status === 200 && String(bp.verified_monthly_income_paise) === '7200000';
  });

  console.log(`\nPhase 90 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
