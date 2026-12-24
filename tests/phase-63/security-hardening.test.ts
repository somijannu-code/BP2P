// Phase 63: server-tracked sessions everywhere, exact roles on admin decision routes,
// nonce-based CSP, dependency hygiene.
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { RBACGuard } from '../../src/lib/auth/rbac';
import { SessionManager } from '../../src/lib/auth/session';
import { buildContentSecurityPolicy, generateCspNonce } from '../../src/lib/security/csp';
import { middleware } from '../../src/middleware';
import { POST as signup } from '../../src/app/api/v1/onboarding/register/route';
import { POST as logout } from '../../src/app/api/v1/auth/logout/route';
import { POST as taskDecision } from '../../src/app/api/v1/admin/tasks/[id]/route';
import { POST as listingAction } from '../../src/app/api/v1/admin/marketplace/[id]/route';
import { UatRecorder, newTag, call, createStaff, disableUatData } from '../../scripts/uat/uat-kit';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.resolve(__dirname, '../..');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const ghost0 = () => SessionManager.createSessionToken('9998', 'BORROWER' as any, 600, { sessionId: 'e'.repeat(48) } as any);
const bearer = (token: string) => new NextRequest('http://localhost:3000/api/v1/x', { headers: { authorization: `Bearer ${token}` } });

async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(vars)) saved[k] = process.env[k];
  try {
    for (const [k, v] of Object.entries(vars)) { if (v === undefined) delete process.env[k]; else (process.env as any)[k] = v; }
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else (process.env as any)[k] = v; }
  }
}

export async function runPhase63Tests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 63: Security Hardening (sessions, exact roles, CSP, dependencies)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`63 ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const db = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p63'));
  try {
    // ---- 1. Server-tracked sessions are mandatory outside the test environment --------------------------
    const sessionless = SessionManager.createSessionToken('9999', 'BORROWER' as any, 600, { authUserId: 9999 } as any);
    // Development is strict about sessions but keeps the same signing key as the test process, so a
    // refusal here can only come from the session rule (staging/production would also demand
    // SESSION_SECRET and reject every token for that reason alone).
    const strictEnv = { APP_ENV: 'development', NODE_ENV: 'development' };
    const sigOnly = await withEnv(strictEnv, async () => RBACGuard.extractAuth(bearer(sessionless)));
    const a1 = await withEnv(strictEnv, () => RBACGuard.extractAuthVerified(bearer(sessionless)));
    check('63.1 strict mode refuses a correctly signed token that has no server session (cannot be revoked)', sigOnly.isAuthenticated === true && a1.isAuthenticated === false, { signatureValid: sigOnly.isAuthenticated, verified: a1.isAuthenticated });
    const ghost = SessionManager.createSessionToken('9999', 'BORROWER' as any, 600, { sessionId: 'f'.repeat(48) } as any);
    const ghostSig = await withEnv(strictEnv, async () => RBACGuard.extractAuth(bearer(ghost)));
    const a2 = await withEnv(strictEnv, () => RBACGuard.extractAuthVerified(bearer(ghost)));
    check('63.2 strict mode refuses a correctly signed token whose session does not exist server-side', ghostSig.isAuthenticated === true && a2.isAuthenticated === false, { signatureValid: ghostSig.isAuthenticated, verified: a2.isAuthenticated });
    check('63.3 sessionless tokens are refused in every environment, tests included (Phase 64)', ['test', 'development', 'staging', 'production'].every((e) => !RBACGuard.sessionlessTokensAllowed({ APP_ENV: e, NODE_ENV: e } as any)));
    const inTest = await RBACGuard.extractAuthVerified(bearer(ghost0()));
    check('63.3b even under APP_ENV=test a token without a server session is refused', inTest.isAuthenticated === false, inTest.role);

    // ---- 2. Sign-up issues a tracked, revocable session --------------------------------------------------------
    const email = rec.email('signup');
    const su = await signup(new NextRequest('http://localhost:3000/api/v1/onboarding/register', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'Str0ng!Passw0rd#2026', role: 'BORROWER', termsAccepted: true, privacyAccepted: true }),
    }));
    const sj: any = await su.json();
    if (sj?.user?.participantId) rec.participants.push(String(sj.user.participantId));
    const token = su.cookies.get('bankscart_session')?.value || '';
    const parsed: any = token ? SessionManager.verifySessionToken(token) : null;
    const sid = parsed?.payload?.sessionId || parsed?.sessionId;
    const row = sid ? (await db.query('SELECT revoked_at FROM auth_sessions WHERE session_id = $1;', [sid])).rows[0] : undefined;
    check('63.4 sign-up session is recorded server-side (auth_sessions row)', su.status === 201 && !!sid && !!row && !row.revoked_at, { status: su.status, hasToken: !!token, sid: !!sid, row: !!row, err: sj?.error });
    const strictOk = await withEnv(strictEnv, () => RBACGuard.extractAuthVerified(bearer(token)));
    check('63.5 sign-up session is accepted in strict mode', strictOk.isAuthenticated === true, strictOk.role);
    const lo = await call(logout, '/api/v1/auth/logout', token, {});
    const afterLogout = await withEnv(strictEnv, () => RBACGuard.extractAuthVerified(bearer(token)));
    check('63.6 signing out revokes the sign-up session', lo.status === 200 && afterLogout.isAuthenticated === false, { logout: lo.status, after: afterLogout.isAuthenticated });

    // ---- 3. Exact roles on admin decision routes (makers cannot decide) ---------------------------------------
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const tm = await call(taskDecision, '/api/v1/admin/tasks/999999', maker.token, { action: 'APPROVE', notes: 'maker attempt' }, { id: '999999' });
    const tc = await call(taskDecision, '/api/v1/admin/tasks/999999', checker.token, { action: 'APPROVE', notes: 'checker attempt' }, { id: '999999' });
    check('63.7 operations maker cannot resolve underwriting manual reviews (403); checker passes the role gate', tm.status === 403 && tc.status !== 403 && tc.status !== 401, { maker: tm.status, checker: tc.status });
    const lm = await call(listingAction, '/api/v1/admin/marketplace/999999', maker.token, { action: 'PUBLISH' }, { id: '999999' });
    const lc = await call(listingAction, '/api/v1/admin/marketplace/999999', checker.token, { action: 'PUBLISH' }, { id: '999999' });
    check('63.8 the one-person publish route is gone: a maker is refused (403) and a checker is told it is retired (410)', lm.status === 403 && lc.status === 410 && lc.json?.code === 'ENDPOINT_RETIRED', { maker: lm.status, checker: lc.status });
  } catch (e: any) {
    check('63.x unexpected error', false, String(e?.message || e));
  } finally {
    await disableUatData(db, rec);
    await db.query(`UPDATE auth_users SET status = 'DISABLED' WHERE email LIKE $1;`, [`%.${rec.tag}@uat.bankscart.test`]);
  }

  // ---- 4. Route inventory ---------------------------------------------------------------------------------------
  const files = walk(path.join(ROOT, 'src'));
  const sigOnly = files.filter((f) => !f.endsWith(path.join('auth', 'rbac.ts')) && /RBACGuard\.extractAuth\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  check('63.9 no server code outside rbac.ts uses the signature-only extractAuth', sigOnly.length === 0, sigOnly);
  const loose = files.filter((f) => /RBACGuard\.requireRole\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  check('63.10 loose requireRole remains only on the borrower applications route (deliberate on-behalf-of flow)', loose.length === 1 && loose[0].endsWith(path.join('borrower', 'applications', 'route.ts')), loose);

  // ---- 5. Content-Security-Policy -----------------------------------------------------------------------------
  const n1 = generateCspNonce();
  const n2 = generateCspNonce();
  const prod = buildContentSecurityPolicy(n1, { isDevelopment: false });
  const scriptSrc = (prod.match(/script-src ([^;]+)/) || [])[1] || '';
  check('63.11 production CSP: nonce + strict-dynamic, no unsafe-inline / unsafe-eval for scripts', scriptSrc.includes(`'nonce-${n1}'`) && scriptSrc.includes("'strict-dynamic'") && !/unsafe-inline|unsafe-eval/.test(scriptSrc), scriptSrc);
  check('63.12 CSP denies plugins, framing and base-uri hijack', /object-src 'none'/.test(prod) && /frame-ancestors 'none'/.test(prod) && /base-uri 'self'/.test(prod));
  check('63.13 nonces are unique and ≥128-bit', n1 !== n2 && Buffer.from(n1, 'base64').length >= 16);
  const mw = await withEnv({ NODE_ENV: 'production' }, async () => middleware(new NextRequest('http://localhost:3000/login')));
  const header = mw.headers.get('content-security-policy') || '';
  const nonce = (header.match(/'nonce-([^']+)'/) || [])[1];
  check('63.14 middleware sends a per-request nonce CSP and forwards x-nonce to rendering', !!nonce && !/unsafe-eval|'unsafe-inline' 'unsafe-eval'/.test(header.split('style-src')[0]) && (mw.headers.get('x-middleware-request-x-nonce') === nonce), { header: header.slice(0, 120), forwarded: mw.headers.get('x-middleware-request-x-nonce') === nonce });
  const layout = fs.readFileSync(path.join(ROOT, 'src/app/layout.tsx'), 'utf8');
  check('63.15 root layout applies the nonce to its inline script', /headers\(\)\)\.get\('x-nonce'\)/.test(layout) && /nonce=\{nonce\}/.test(layout));

  // ---- 6. Dependency hygiene ------------------------------------------------------------------------------------
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  check('63.16 ESLint 9 flat config with eslint-config-next matching Next 16', /^\^9\./.test(pkg.devDependencies?.eslint || '') && /^\^?16\./.test(pkg.devDependencies?.['eslint-config-next'] || '') && fs.existsSync(path.join(ROOT, 'eslint.config.mjs')) && !fs.existsSync(path.join(ROOT, '.eslintrc.json')), pkg.devDependencies);

  console.log(`\n  Phase 63 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
