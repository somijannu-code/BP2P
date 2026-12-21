// Phase 62: registration account-takeover fix, no fabricated customer data, KYC badge from the
// KYC record, persona switch retired, prototype (P2PContext / SQLite) removed from the app.
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { StagingAuthService } from '../../src/lib/auth/staging-auth-service';
import { POST as register } from '../../src/app/api/v1/onboarding/register/route';
import { POST as retiredRegister } from '../../src/app/api/v1/auth/register/route';
import { POST as roleSwitch } from '../../src/app/api/role/switch/route';
import { GET as borrowerProfile } from '../../src/app/api/v1/borrower/profile/route';
import { UatRecorder, newTag, call, createParticipantUser, createStaff, onboardBorrowerViaApi, disableUatData } from '../../scripts/uat/uat-kit';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const PASSWORD = 'Str0ng!Passw0rd#2026';

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

export async function runPhase62Tests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 62: Registration Takeover Fix, No Fabricated Data, Prototype Retirement');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`62 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const db = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p62'));
  try {
    // ---- 1. Account takeover via participantId is impossible -----------------------------------------
    const victim = await createParticipantUser(db, rec, 'BORROWER', 'VICTIM');
    const attackerEmail = rec.email('attacker');
    const r = await call(register, '/api/v1/onboarding/register', null, { email: attackerEmail, password: PASSWORD, role: 'BORROWER', participantId: victim.participantId, termsAccepted: true, privacyAccepted: true });
    const bound = (await db.query('SELECT COUNT(*)::int AS n FROM auth_users WHERE participant_id = $1;', [victim.participantId])).rows[0].n;
    check('62.1 public registration ignores a supplied participantId (no login bound to the victim)',
      r.status === 201 && String(r.json?.user?.participantId) !== victim.participantId && bound === 1,
      { status: r.status, newParticipant: r.json?.user?.participantId, victim: victim.participantId, loginsOnVictim: bound });
    if (r.json?.user?.participantId) rec.participants.push(String(r.json.user.participantId));

    let svcErr = '';
    try {
      await new StagingAuthService(db).registerCustomer({ email: rec.email('attacker2'), password: PASSWORD, role: 'BORROWER', participantId: Number(victim.participantId) });
    } catch (e: any) { svcErr = e.message; }
    check('62.2 service refuses to bind a login to an already-linked customer (PARTICIPANT_ALREADY_LINKED)', svcErr.startsWith('PARTICIPANT_ALREADY_LINKED'), svcErr);

    let dbErr = '';
    try {
      await db.query(`INSERT INTO auth_users (email, password_hash, password_salt, role, participant_id, status, email_verified) VALUES ($1, 'x', 'x', 'BORROWER', $2, 'DISABLED', FALSE);`, [rec.email('direct'), victim.participantId]);
    } catch (e: any) { dbErr = String(e.message); }
    check('62.3 database enforces one login per customer record (migration 041)', /uq_auth_users_participant|unique/i.test(dbErr), dbErr);

    // ---- 2. New registrations carry no fabricated data ----------------------------------------------------------
    const np = String(r.json?.user?.participantId ?? '');
    const part = (await db.query('SELECT status FROM participants WHERE id = $1;', [np])).rows[0];
    const bp = (await db.query('SELECT COUNT(*)::int AS n FROM borrower_profiles WHERE participant_id = $1;', [np])).rows[0].n;
    const au = (await db.query('SELECT email_verified FROM auth_users WHERE email = $1;', [attackerEmail])).rows[0];
    check('62.4 new borrower: participant PENDING_VERIFICATION, no invented credit profile, email unverified',
      part?.status === 'PENDING_VERIFICATION' && bp === 0 && au?.email_verified === false, { participant: part, borrowerProfiles: bp, auth: au });

    const lr = await call(register, '/api/v1/onboarding/register', null, { email: rec.email('newlender'), password: PASSWORD, role: 'LENDER', termsAccepted: true, privacyAccepted: true });
    const lp = String(lr.json?.user?.participantId ?? '');
    if (lp) rec.participants.push(lp);
    const lprof = (await db.query('SELECT unallocated_escrow_float_paise FROM lender_profiles WHERE participant_id = $1;', [lp])).rows[0];
    check('62.5 new lender starts with zero escrow balance (no fabricated funds)', lr.status === 201 && BigInt(lprof?.unallocated_escrow_float_paise ?? -1) === 0n, { status: lr.status, lprof });

    // ---- 3. KYC badge follows the regulated KYC record, not participants.status --------------------------------
    const pendingUser = await createParticipantUser(db, rec, 'BORROWER', 'PENDINGKYC');
    await db.query(`UPDATE participants SET status = 'ACTIVE' WHERE id = $1;`, [pendingUser.participantId]);
    const pp = await call(borrowerProfile, '/api/v1/borrower/profile', pendingUser.token);
    check('62.6 ACTIVE participant without a KYC record shows PENDING (not VERIFIED)', pp.status === 200 && pp.json?.profile?.kycStatus === 'PENDING', { status: pp.status, kyc: pp.json?.profile?.kycStatus, error: pp.json?.error });

    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const verified = await onboardBorrowerViaApi(db, rec, 'KYCDONE', maker, checker);
    const vp = await call(borrowerProfile, '/api/v1/borrower/profile', verified.token);
    check('62.7 borrower with a KYC_VERIFIED record shows VERIFIED', vp.status === 200 && vp.json?.profile?.kycStatus === 'VERIFIED', { status: vp.status, kyc: vp.json?.profile?.kycStatus });

    // ---- 4. Persona switch retired in every environment ------------------------------------------------------
    const saved = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV, FLAG: process.env.ENABLE_DEV_PERSONA_SWITCH };
    (process.env as any).NODE_ENV = 'development';
    process.env.APP_ENV = 'development';
    process.env.ENABLE_DEV_PERSONA_SWITCH = 'true';
    const sw = await roleSwitch(new NextRequest('http://localhost:3000/api/role/switch', { method: 'POST', body: JSON.stringify({ role: 'ADMIN' }), headers: { 'content-type': 'application/json' } }) as any);
    (process.env as any).NODE_ENV = saved.NODE_ENV;
    for (const [k, v] of [['APP_ENV', saved.APP_ENV], ['ENABLE_DEV_PERSONA_SWITCH', saved.FLAG]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
    const swJson = await sw.json();
    check('62.8 persona switch refuses even with the dev flag in development', sw.status === 403 && swJson.code === 'PERSONA_SWITCH_DISABLED', { status: sw.status, code: swJson.code });
  } catch (e: any) {
    check('62.x unexpected error', false, String(e?.message || e));
  } finally {
    await disableUatData(db, rec);
    await db.query(`UPDATE auth_users SET status = 'DISABLED' WHERE email LIKE $1;`, [`%.${rec.tag}@uat.bankscart.test`]);
  }

  // ---- 5. Prototype retired from the application ------------------------------------------------------------
  const srcFiles = walk(path.join(ROOT, 'src'));
  const offenders = srcFiles.filter((f) => /P2PContext|useP2P|fetch\(\s*['"]\/api\/(state|pin|escrow\/(deposit|withdraw)|marketplace\/fund|borrower\/apply|simulate\/monthly-cycle|kyc\/verify)['"]/.test(fs.readFileSync(f, 'utf8')))
    .map((f) => path.relative(ROOT, f));
  check('62.9 no application code uses the prototype context or calls decommissioned prototype routes', offenders.length === 0, offenders);
  check('62.10 prototype modules removed (P2PContext, SQLite lib/db.ts)', !fs.existsSync(path.join(ROOT, 'src/context/P2PContext.tsx')) && !fs.existsSync(path.join(ROOT, 'src/lib/db.ts')));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check('62.11 SQLite native driver removed from dependencies', !pkg.dependencies?.['better-sqlite3'] && !pkg.devDependencies?.['@types/better-sqlite3']);
  const header = fs.readFileSync(path.join(ROOT, 'src/components/layout/Header.tsx'), 'utf8');
  check('62.12 public header has no prototype PIN lock, wallet or statement controls', !/PIN 1234|lockSession|wallet\.balance|openStatement/.test(header));
  const shell = fs.readFileSync(path.join(ROOT, 'src/components/borrower/BorrowerAppShell.tsx'), 'utf8');
  const portalShell = fs.readFileSync(path.join(ROOT, 'src/components/layout/PortalShell.tsx'), 'utf8');
  check('62.13 borrower portal offers sign-out via the real logout API', /signOutAndRedirect/.test(shell) && /onSignOut/.test(shell) && (/Sign out/.test(portalShell) || (/shell\.signOut/.test(portalShell) && /'shell\.signOut': 'Sign out'/.test(fs.readFileSync(path.join(process.cwd(), 'src/lib/i18n/en.ts'), 'utf8')))));
  const layout = fs.readFileSync(path.join(ROOT, 'src/app/layout.tsx'), 'utf8');
  check('62.14 root layout no longer wraps the app in the prototype provider', !/P2PProvider/.test(layout));
  const reg = fs.readFileSync(path.join(ROOT, 'src/app/api/v1/onboarding/register/route.ts'), 'utf8');
  const retired = await retiredRegister();
  check('62.15 the only public registration route never reads participantId; the legacy route is retired (410)', !/body\.participantId/.test(reg) && retired.status === 410);

  const settings = fs.readFileSync(path.join(ROOT, 'src/app/borrower/settings/page.tsx'), 'utf8');
  check('62.16 borrower settings never claims preferences were saved without server confirmation (Phase 65K: saved via the preferences API)', !/saved successfully/.test(settings) && /NotificationPreferencesPanel/.test(settings));
  const elig = fs.readFileSync(path.join(ROOT, 'src/app/borrower/eligibility/page.tsx'), 'utf8');
  check('62.17 eligibility self-check is labelled indicative, not an approval likelihood', !/High Approval Likelihood/.test(elig) && /not a credit decision/.test(elig));

  console.log(`\n  Phase 62 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
