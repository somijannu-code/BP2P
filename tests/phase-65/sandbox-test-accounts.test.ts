// Sandbox test-account seeder: every role can sign in (staff with a TOTP code), customers are ready,
// re-running rotates passwords, and the seeder refuses anything but a sandbox environment.
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { TotpMfa } from '../../src/lib/auth/totp';
import { seedSandboxTestAccounts, assertSandbox, renderCredentialsFile, STAFF_ROLES, CUSTOMERS } from '../../scripts/ops/seed-sandbox-test-accounts';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runSandboxTestAccountTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Sandbox test accounts for every role');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`TA ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  process.env.FINANCIAL_ENVIRONMENT = 'sandbox';
  const db = await PostgresConnectionManager.getClient();
  const auth = new StagingAuthService(db);

  // Reproduce the Neon failure: older scripts inserted participants with explicit ids, so the id
  // sequence lags the table and the next sign-up collides on participants_pkey.
  await db.query(`INSERT INTO participants (id, participant_type, mobile_number, email, status)
                  VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), 'BORROWER', '6000000001', 'seq-lag@fixtures.bankscart.test', 'PENDING_VERIFICATION');`);
  await db.query(`SELECT setval(pg_get_serial_sequence('participants', 'id'), 1);`);
  const accounts = await seedSandboxTestAccounts(db);
  check('TA.0 seeding succeeds even when the participants id sequence lags the table (participants_pkey collision)', accounts.length > 0);
  check('TA.1 one account per staff role and four customers', accounts.length === STAFF_ROLES.length + CUSTOMERS.length && new Set(accounts.map((a) => a.email)).size === accounts.length, accounts.length);

  const staffResults: any[] = [];
  for (const a of accounts.filter((x) => x.mfaSecret)) {
    const noCode = await auth.login({ email: a.email, password: a.password, ipAddress: '10.0.0.1' });
    const ok = await auth.login({ email: a.email, password: a.password, totpCode: TotpMfa.generateCode(a.mfaSecret!), ipAddress: '10.0.0.1' });
    staffResults.push({ role: a.role, needsCode: !noCode.success && (noCode as any).requiresMfa !== false, ok: ok.success, gotRole: ok.user?.role });
  }
  check('TA.2 every staff role signs in only with password + authenticator code, and gets its own role',
    staffResults.length === STAFF_ROLES.length && staffResults.every((r) => r.needsCode && r.ok && r.gotRole === r.role), staffResults.filter((r) => !(r.needsCode && r.ok && r.gotRole === r.role)));

  const named = (await db.query(`SELECT role, display_name FROM auth_users WHERE email LIKE '%@sandbox.bankscart.test' AND role NOT IN ('BORROWER', 'LENDER');`)).rows;
  check('TA.2b every seeded staff account has a "Sandbox …" display name (migration 051)',
    named.length === STAFF_ROLES.length && named.every((r: any) => /^Sandbox [A-Z]/.test(String(r.display_name || ''))), named);

  const cust: any[] = [];
  for (const a of accounts.filter((x) => !x.mfaSecret)) {
    const r = await auth.login({ email: a.email, password: a.password, ipAddress: '10.0.0.2' });
    cust.push({ email: a.email, ok: r.success, role: r.user?.role, status: a.status });
  }
  check('TA.3 customers sign in with their password and get their customer role', cust.length === 4 && cust.every((c) => c.ok && (c.role === 'BORROWER' || c.role === 'LENDER')), cust);
  check('TA.4 the ready borrower and lender are KYC and bank verified', accounts.filter((a) => !a.mfaSecret && !a.email.includes('.new@')).every((a) => /ready to use/.test(a.status)),
    accounts.filter((a) => !a.mfaSecret).map((a) => a.status));

  const again = await seedSandboxTestAccounts(db);
  const b1 = accounts.find((a) => a.email.startsWith('borrower@'))!;
  const b2 = again.find((a) => a.email.startsWith('borrower@'))!;
  const oldPw = await auth.login({ email: b1.email, password: b1.password, ipAddress: '10.0.0.3' });
  const newPw = await auth.login({ email: b2.email, password: b2.password, ipAddress: '10.0.0.3' });
  const users = (await db.query(`SELECT COUNT(*)::int AS n FROM auth_users WHERE email LIKE '%@sandbox.bankscart.test';`)).rows[0].n;
  check('TA.5 re-running rotates passwords (old one stops working) without duplicating accounts', !oldPw.success && newPw.success && b1.password !== b2.password && users === accounts.length,
    { old: oldPw.success, new: newPw.success, users });

  const refuse = (env: Record<string, string>) => { try { assertSandbox({ ...process.env, ...env } as any); return false; } catch { return true; } };
  check('TA.6 refuses production, non-sandbox money settings, or any live flag',
    refuse({ APP_ENV: 'production' }) && refuse({ FINANCIAL_ENVIRONMENT: 'production' }) && refuse({ LIVE_ESCROW_ENABLED: 'true' }));

  let weakRefused = false;
  try { await seedSandboxTestAccounts(db, { sharedPassword: 'Test' }); } catch (e: any) { weakRefused = /WEAK_PASSWORD/.test(String(e?.message)); }
  const shared = await seedSandboxTestAccounts(db, { sharedPassword: 'Test12345678' });
  const sharedLogins: boolean[] = [];
  for (const a of shared) {
    const r = await auth.login({ email: a.email, password: 'Test12345678', totpCode: a.mfaSecret ? TotpMfa.generateCode(a.mfaSecret) : undefined, ipAddress: '10.0.0.4' });
    sharedLogins.push(r.success);
  }
  check('TA.8 --password: one shared password works for every account; a password below the policy ("Test") is refused',
    weakRefused && shared.every((a) => a.password === 'Test12345678') && sharedLogins.every(Boolean) && sharedLogins.length === accounts.length, { weakRefused, sharedLogins });

  const file = renderCredentialsFile(again);
  check('TA.7 credentials file lists every account with sign-in instructions', again.every((a) => file.includes(a.email) && file.includes(a.password)) && /do not share or commit/i.test(file));
  return { passed, failed: errors.length, errors };
}
