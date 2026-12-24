// =============================================================================
// Phase 96: MFA single-use recovery codes, migration 074 FK indexes,
// and explicit `dynamic = 'force-dynamic'` on 11 authenticated GET routes.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { MfaRecoveryService } from '../../src/lib/auth/mfa-recovery';
import { POST as postStaffSecurity, GET as getStaffSecurity } from '../../src/app/api/v1/admin/me/security/route';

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

export async function runPhase96MfaRecoveryAndDynamicTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 96: MFA recovery codes, FK indexes (074) & force-dynamic parity');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => boolean | Promise<boolean>) => {
    try {
      const ok = await fn();
      if (ok) { passed++; console.log(`  ✓ ${name}`); }
      else { failed++; errors.push(`P96 ${name}`); console.log(`  ✗ ${name}`); }
    } catch (err: any) {
      failed++;
      errors.push(`P96 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  await check('P96-01 all 11 authenticated GET routes declare dynamic = force-dynamic', () => {
    const routes = [
      'src/app/api/v1/admin/compliance/cases/route.ts',
      'src/app/api/v1/admin/compliance/metrics/route.ts',
      'src/app/api/v1/admin/operations/stats/route.ts',
      'src/app/api/v1/onboarding/consents/route.ts',
      'src/app/api/v1/onboarding/progress/route.ts',
      'src/app/api/v1/onboarding/verification/bank/route.ts',
      'src/app/api/v1/onboarding/verification/overview/route.ts',
      'src/app/api/v1/onboarding/verification/pan/route.ts',
      'src/app/api/v1/servicing/collections/route.ts',
      'src/app/api/v1/servicing/loans/[id]/route.ts',
      'src/app/api/v1/servicing/reconciliation/route.ts',
    ];
    return routes.every((r) => /export const dynamic = 'force-dynamic';/.test(read(r)));
  });

  await check('P96-02 migration 074 defines mfa_recovery_codes and 21 core FK indexes', () => {
    const sql = read('src/db/migrations/074_mfa_recovery_codes_and_fk_indexes.sql');
    const idxCount = (sql.match(/CREATE INDEX IF NOT EXISTS /g) || []).length;
    return sql.includes('CREATE TABLE IF NOT EXISTS mfa_recovery_codes') && idxCount >= 22;
  });

  const db = await PostgresConnectionManager.getClient();
  const auth = new StagingAuthService(db);
  const tag = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const pw = 'StrongPass!96#Test';
  const adminProv = await auth.provisionPrivilegedAccount({
    email: `p96.admin.${tag}@sandbox.test`,
    password: pw,
    role: 'ADMIN',
    enableMfa: true,
    allowBootstrap: true,
  });
  const adminId = Number(adminProv.user.id);
  const adminTok = (await auth.login({
    email: adminProv.user.email,
    password: pw,
    totpCode: TotpMfa.generateCode(adminProv.mfaSecret!),
  })).token || '';

  let generatedCodes: string[] = [];

  await check('P96-03 staff security API generates 10 hashed recovery codes and stores no plaintext', async () => {
    const badPw = await postStaffSecurity(mkReq('/api/v1/admin/me/security', 'POST', adminTok, { action: 'GENERATE_RECOVERY_CODES', currentPassword: 'wrong', code: TotpMfa.generateCode(adminProv.mfaSecret!) }));
    const noCode = await postStaffSecurity(mkReq('/api/v1/admin/me/security', 'POST', adminTok, { action: 'GENERATE_RECOVERY_CODES', currentPassword: pw }));
    const res = await postStaffSecurity(mkReq('/api/v1/admin/me/security', 'POST', adminTok, { action: 'GENERATE_RECOVERY_CODES', currentPassword: pw, code: TotpMfa.generateCode(adminProv.mfaSecret!) }));
    const j = await res.json();
    generatedCodes = j.codes || [];
    const stored = (await db.query<any>(`SELECT code_hash FROM mfa_recovery_codes WHERE auth_user_id = $1;`, [adminId])).rows;
    const noPlaintext = stored.every((r: any) => !generatedCodes.includes(r.code_hash) && String(r.code_hash).length === 64);
    const getRes = await getStaffSecurity(mkReq('/api/v1/admin/me/security', 'GET', adminTok));
    const gj = await getRes.json();
    return badPw.status === 400 && noCode.status === 400 && res.status === 200 && generatedCodes.length === 10 && stored.length === 10 && noPlaintext && gj.recoveryCodesRemaining === 10;
  });

  await check('P96-04 login accepts a single-use recovery code once and rejects reuse', async () => {
    const code = generatedCodes[0];
    const first = await auth.login({ email: adminProv.user.email, password: pw, recoveryCode: code, ipAddress: '10.0.96.1' });
    const reuse = await auth.login({ email: adminProv.user.email, password: pw, recoveryCode: code, ipAddress: '10.0.96.2' });
    const remaining = await MfaRecoveryService.countRemaining(db, adminId);
    const auditHit = (await db.query<any>(
      `SELECT id FROM auth_audit_events WHERE auth_user_id = $1 AND event_type = 'LOGIN_MFA_RECOVERY_CODE_USED';`,
      [adminId]
    )).rows;
    return first.success === true && reuse.success === false && reuse.code === 'INVALID_MFA_CODE' && remaining === 9 && auditHit.length === 1;
  });

  await check('P96-05 regenerating recovery codes invalidates all previous unused codes', async () => {
    const oldCode = generatedCodes[1];
    const fresh = await MfaRecoveryService.generateCodes(db, adminId, 10);
    const oldAttempt = await MfaRecoveryService.consumeCode(db, adminId, oldCode);
    const remaining = await MfaRecoveryService.countRemaining(db, adminId);
    return fresh.length === 10 && !oldAttempt && remaining === 10;
  });

  await check('P96-07 replacing the authenticator, by any route, stops the codes written down for the old one', async () => {
    const [code] = await MfaRecoveryService.generateCodes(db, adminId, 10);
    await db.query(`UPDATE auth_users SET mfa_totp_secret = $2 WHERE id = $1;`, [adminId, TotpMfa.generateSecret()]);
    return (await MfaRecoveryService.countRemaining(db, adminId)) === 0 && !(await MfaRecoveryService.consumeCode(db, adminId, code));
  });

  await check('P96-06 MFA recovery-code UI is wired across customer, staff, and login pages', () => {
    const cust = read('src/components/account/AccountSecurityPanel.tsx');
    const staff = read('src/components/admin/StaffRecoveryCodes.tsx');
    const login = read('src/app/login/page.tsx');
    const hi = read('src/lib/i18n/phrases-hi.ts');
    return (
      cust.includes('GENERATE_RECOVERY_CODES') &&
      cust.includes('recoveryCodesRemaining') &&
      staff.includes('GENERATE_RECOVERY_CODES') &&
      staff.includes('recoveryCodesRemaining') &&
      login.includes('recoveryCode') &&
      login.includes('Use a recovery code instead') &&
      hi.includes("'Use a recovery code instead'")
    );
  });

  console.log(`\nPhase 96 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
