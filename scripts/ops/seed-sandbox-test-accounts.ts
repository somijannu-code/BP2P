// =============================================================================
// Sandbox test accounts for every role (owner-run).
//   npx tsx scripts/ops/seed-sandbox-test-accounts.ts --confirm-sandbox [--password=<shared password>]
//   --password sets ONE shared password for every account (it must still meet the password policy:
//   12+ characters with upper-case, lower-case and a digit, e.g. Test12345678). Staff keep two-factor sign-in.
// Creates (or, on re-run, resets) one login per role on the database in .env.local:
//   staff  — ADMIN, OPERATIONS, OPERATIONS_MAKER, OPERATIONS_CHECKER, COMPLIANCE, AUDITOR, GRO,
//            KYC_OFFICER, UNDERWRITER, FINANCE_OPERATOR, COLLECTIONS (password + authenticator code)
//   customers — a borrower and a lender that are fully onboarded (KYC and bank verified, through the
//            real onboarding APIs with the sandbox KYC provider), plus a fresh borrower and lender
//            for trying onboarding yourself.
// Passwords are generated freshly on every run and written ONLY to SANDBOX_TEST_ACCOUNTS.local.md
// (git-ignored, owner-only permissions). They are never printed. Refuses to run unless the
// environment is sandbox, not production, with every LIVE_* flag off.
// Synthetic identities only (@sandbox.bankscart.test is a reserved, undeliverable domain).
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const TEST_DOMAIN = 'sandbox.bankscart.test';
export const STAFF_ROLES = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'COMPLIANCE', 'AUDITOR', 'GRO',
  'KYC_OFFICER', 'UNDERWRITER', 'FINANCE_OPERATOR', 'COLLECTIONS'] as const;
export const CUSTOMERS = [
  { key: 'borrower', role: 'BORROWER', ready: true },
  { key: 'lender', role: 'LENDER', ready: true },
  { key: 'borrower.new', role: 'BORROWER', ready: false },
  { key: 'lender.new', role: 'LENDER', ready: false },
] as const;

/** Synthetic display name for a seeded staff account, e.g. OPERATIONS_MAKER → "Sandbox Operations Maker". */
export function sandboxStaffName(role: string): string {
  const words: Record<string, string> = { GRO: 'Grievance Officer', KYC: 'KYC' };
  return 'Sandbox ' + role.split('_').map((w) => words[w] || w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
}

export interface SeededAccount { role: string; email: string; password: string; mfaSecret?: string; otpAuthUri?: string; status: string; portal: string }

const PORTAL: Record<string, string> = { BORROWER: '/borrower', LENDER: '/lender' };

/** Meets the password policy (≥12, upper, lower, digit) with ~96 bits of randomness. */
export function strongPassword(): string {
  return `Sbx-${crypto.randomBytes(12).toString('base64url')}-a7Q`;
}

/** Same rule the auth service enforces when accounts are created. */
export function passwordPolicyError(pw: string): string | null {
  if (!pw || pw.length < 12) return 'at least 12 characters';
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9]/.test(pw)) return 'upper-case, lower-case and a digit';
  return null;
}

export function assertSandbox(env: NodeJS.ProcessEnv = process.env) {
  const live = Object.keys(env).filter((k) => /^LIVE_.*_ENABLED$/.test(k) && String(env[k]).trim().toLowerCase() === 'true');
  if (String(env.FINANCIAL_ENVIRONMENT || '').trim() !== 'sandbox') throw new Error('REFUSED: FINANCIAL_ENVIRONMENT must be sandbox.');
  if (String(env.APP_ENV || '').trim() === 'production' || String(env.NODE_ENV || '').trim() === 'production') throw new Error('REFUSED: production environment.');
  if (live.length) throw new Error(`REFUSED: live flags are enabled (${live.join(', ')}).`);
}

export async function seedSandboxTestAccounts(db: any, opts: { sharedPassword?: string } = {}): Promise<SeededAccount[]> {
  assertSandbox();
  if (opts.sharedPassword !== undefined) {
    const err = passwordPolicyError(opts.sharedPassword);
    if (err) throw new Error(`WEAK_PASSWORD: the shared password needs ${err} (e.g. Test12345678).`);
  }
  const pick = () => opts.sharedPassword ?? strongPassword();
  const { StagingAuthService } = await import('../../src/lib/auth/staging-auth-service');
  const { TotpMfa } = await import('../../src/lib/auth/totp');
  const kit = await import('../uat/uat-kit');
  const { POST: onboardLender } = await import('../../src/app/api/v1/onboarding/lender/route');
  const { POST: onboardBorrower } = await import('../../src/app/api/v1/onboarding/borrower/route');
  const { POST: verifyBank } = await import('../../src/app/api/v1/onboarding/verification/bank/route');
  const auth = new StagingAuthService(db);
  const out: SeededAccount[] = [];

  // ---- Staff: password + TOTP (privileged accounts always use two-factor sign-in) ------------------
  // Advance auth_users sequence past explicit seed IDs before provisioning accounts without explicit IDs.
  await db.query(`SELECT setval(pg_get_serial_sequence('auth_users', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM auth_users), 1));`);
  const staffIds: Record<string, number> = {};
  for (const role of STAFF_ROLES) {
    const email = `${role.toLowerCase().replace(/_/g, '.')}@${TEST_DOMAIN}`;
    const password = pick();
    const r = await auth.provisionPrivilegedAccount({ email, password, role: role as any, enableMfa: true, allowBootstrap: true });
    staffIds[role] = Number(r.user.id);
    // Display name shown on approvals and the Disbursement Desk (migration 051), e.g. "Sandbox Operations Maker".
    await db.query(`UPDATE auth_users SET display_name = $1 WHERE id = $2;`, [sandboxStaffName(role), staffIds[role]]);
    out.push({ role, email, password, mfaSecret: r.mfaSecret, otpAuthUri: r.mfaSecret ? TotpMfa.buildOtpAuthUri(email, r.mfaSecret, 'Bankscart Sandbox') : undefined, status: 'Active', portal: '/admin' });
  }
  const actor = async (role: 'OPERATIONS_MAKER' | 'OPERATIONS_CHECKER' | 'UNDERWRITER' | 'COMPLIANCE' | 'ADMIN') =>
    ({ participantId: String(staffIds[role]), authUserId: staffIds[role], token: await kit.issueSession(db, staffIds[role], String(staffIds[role]), role) });
  const maker = await actor('OPERATIONS_MAKER');
  const checker = await actor('OPERATIONS_CHECKER');
  const rec: any = { tag: 'seed', step: () => undefined, email: (l: string) => l, staff: [], participants: [], listings: [], compliance: [await actor('COMPLIANCE'), await actor('ADMIN')] };

  // ---- Customers -------------------------------------------------------------------------------
  // Older seed/UAT scripts inserted participants with explicit ids, leaving the id sequence behind the
  // table; new sign-ups then collide ("participants_pkey"). Re-align it first (never moves backwards).
  await db.query(`SELECT setval(pg_get_serial_sequence('participants', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM participants), 1));`);
  for (const c of CUSTOMERS) {
    const email = `${c.key}@${TEST_DOMAIN}`;
    const password = pick();
    let user = (await db.query(`SELECT id, participant_id FROM auth_users WHERE email = $1;`, [email])).rows[0];
    if (user) {
      const t = await auth.requestPasswordRecovery(email);
      if (!t.recoveryToken) throw new Error(`Could not reset the password for ${email}.`);
      await auth.completePasswordRecovery(t.recoveryToken, password);
    } else {
      const r = await auth.registerCustomer({ email, password, role: c.role as any, mobileNumber: kit.mobile(), emailVerified: true });
      user = { id: r.user.id, participant_id: r.user.participant_id };
    }
    const authUserId = Number(user.id);
    const participantId = String(user.participant_id);
    let status = 'Registered — onboarding not started';
    if (c.ready) {
      const kyc = (await db.query(`SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;`, [participantId])).rows[0]?.status;
      if (kyc !== 'KYC_VERIFIED') {
        const token = await kit.issueSession(db, authUserId, participantId, c.role);
        const isLender = c.role === 'LENDER';
        const bankNo = isLender ? '50100012345678' : '50100087654321';
        const ifsc = isLender ? 'HDFC0000123' : 'ICIC0000011';
        const onb = await kit.call(isLender ? onboardLender : onboardBorrower, `/api/v1/onboarding/${isLender ? 'lender' : 'borrower'}`, token, {
          firstName: 'Sandbox', lastName: isLender ? 'Lender' : 'Borrower', dateOfBirth: isLender ? '1988-04-12' : '1993-08-21',
          gender: 'FEMALE', occupationType: 'SALARIED', sourceOfFunds: 'SALARY', annualIncomePaise: '120000000',
          pan: kit.individualPan(), bankAccountNumber: bankNo, bankIfsc: ifsc,
          addressLine1: 'Sandbox Test Address 1', city: 'Pune', state: 'Maharashtra', pincode: '411001', isPoliticallyExposed: false,
          plannedP2pExposurePaise: '50000000', declaredOutsideP2pExposurePaise: '0', hasCaNetWorthCert: false,
          aadhaarConsent: true, livePhotoCaptureRef: `LIVE-SEED-${c.key}`, consentsAccepted: true,
        });
        if (onb.status !== 200) throw new Error(`Onboarding ${email} failed: ${onb.json?.error || onb.status}`);
        if (onb.json?.result?.status !== 'KYC_VERIFIED') await kit.resolveReviewCases(db, rec, participantId, maker, checker, c.key);
        const name = onb.json?.result?.identityVerification?.identity?.fullLegalName || `Sandbox ${isLender ? 'Lender' : 'Borrower'}`;
        await kit.call(verifyBank, '/api/v1/onboarding/verification/bank', token, { accountNumber: bankNo, ifscCode: ifsc, declaredName: name });
        if (!isLender) {
          await db.query(
            `INSERT INTO borrower_profiles (participant_id, employment_type, declared_monthly_income_paise, residential_status, calculated_foir_bps, bureau_score)
             VALUES ($1, 'SALARIED', 10000000, 'OWNED', 3000, 750)
             ON CONFLICT (participant_id) DO UPDATE SET calculated_foir_bps = 3000, bureau_score = 750,
               declared_monthly_income_paise = COALESCE(borrower_profiles.declared_monthly_income_paise, 10000000);`,
            [participantId]);
        }
      }
      // Phase 90: the test borrower's income is checked by the seeded underwriter and checker, like any other borrower's.
      // Runs on a re-run too, so an account seeded before migration 077 gets a real check once it is applied.
      let incomeNote = '';
      if (c.role === 'BORROWER') {
        const { loadIncomeState } = await import('../../src/lib/income/income-state');
        const income = await loadIncomeState(db, participantId);
        if (!income?.verified) {
          const borrower = { participantId, authUserId, token: await kit.issueSession(db, authUserId, participantId, 'BORROWER') };
          const checked = income?.schemaReady ? await kit.checkIncomeViaApi(borrower, await actor('UNDERWRITER'), checker, '10000000') : { ok: false, error: 'apply migration 077, then run this again' };
          incomeNote = checked.ok ? ', income checked' : `, income not checked (${checked.error})`;
        }
      }
      const after = (await db.query(`SELECT status FROM customer_onboarding_applications WHERE participant_id = $1;`, [participantId])).rows[0]?.status;
      status = after === 'KYC_VERIFIED' ? `KYC and bank verified${incomeNote} — ready to use` : `Onboarding status: ${after || 'unknown'}`;
    }
    out.push({ role: c.role, email, password, status, portal: PORTAL[c.role] });
  }
  return out;
}

export function renderCredentialsFile(accounts: SeededAccount[], when = new Date()): string {
  const rows = accounts.map((a) => `| ${a.role} | \`${a.email}\` | \`${a.password}\` | ${a.mfaSecret ? `\`${a.mfaSecret}\`` : '—'} | ${a.portal} | ${a.status} |`);
  const qr = accounts.filter((a) => a.otpAuthUri).map((a) => `- ${a.role}: \`${a.otpAuthUri}\``);
  return [
    '# Bankscart sandbox test accounts (LOCAL ONLY — do not share or commit)',
    '',
    `Generated ${when.toISOString()}. Re-running the seeder replaces every password and authenticator secret below.`,
    'Sign in at `/login`. Sandbox only: no real money, synthetic identities.',
    accounts.length > 1 && accounts.every((a) => a.password === accounts[0].password) ? '**All accounts share one password** (set with --password).' : '',
    '',
    '**Staff** need a 6-digit code: add the "Authenticator secret" to Google Authenticator / Microsoft Authenticator / 1Password',
    '(enter key manually, time-based), or open the otpauth link on a phone.',
    '',
    '| Role | Email | Password | Authenticator secret | Portal | Status |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    '## Authenticator links (staff)',
    ...qr,
    '',
  ].join('\n');
}

async function main() {
  if (!process.argv.includes('--confirm-sandbox')) {
    console.error('Refusing to run without --confirm-sandbox (creates test logins on the database in .env.local).');
    process.exit(2);
  }
  const REPO = path.resolve(__dirname, '../..');
  const envLocal = path.join(REPO, '.env.local');
  if (fs.existsSync(envLocal)) require('dotenv').config({ path: envLocal, quiet: true });
  assertSandbox();
  const { PostgresConnectionManager } = await import('../../src/db/client');
  const db = await PostgresConnectionManager.getClient();
  const sharedPassword = process.argv.find((a) => a.startsWith('--password='))?.slice('--password='.length);
  const accounts = await seedSandboxTestAccounts(db, { sharedPassword });
  const file = path.join(REPO, 'SANDBOX_TEST_ACCOUNTS.local.md');
  fs.writeFileSync(file, renderCredentialsFile(accounts), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  console.log(`Created/updated ${accounts.length} sandbox accounts:`);
  for (const a of accounts) console.log(`  ${a.role.padEnd(18)} ${a.email.padEnd(42)} ${a.status}`);
  console.log(`\nPasswords and authenticator secrets: ${file} (owner-only, git-ignored). Not printed here.`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(String(e?.message || e).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>'));
    process.exit(1);
  });
}
