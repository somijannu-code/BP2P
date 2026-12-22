// =============================================================================
// Phase 57.3: Session-Aware Routing, Sign-In Page & Open-Redirect Protection
// - Role → portal mapping (no cross-portal escalation via ?next=)
// - ?next= allow-list rejects absolute, protocol-relative, encoded and traversal paths
// - Middleware redirects signed-out portal page requests to /login (APIs untouched)
// - /login posts to the audited login API and supports the TOTP MFA step
// =============================================================================

import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import {
  portalForRole,
  isSafeNextPath,
  isProtectedPagePath,
  resolvePostLoginRedirect,
} from '../../src/lib/auth/portal-routing';
import { middleware } from '../../src/middleware';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

const ROOT = path.resolve(__dirname, '../..');

export async function runPhase57PortalRoutingAndLoginTests(): Promise<SuiteResult> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const assert = (cond: boolean, label: string) => {
    if (cond) {
      passed++;
      console.log(`  [PASS] ${label}`);
    } else {
      failed++;
      errors.push(label);
      console.error(`  [FAIL] ${label}`);
    }
  };

  console.log('\n=============================================================================');
  console.log(' Phase 57.3: Session-Aware Routing, Sign-In & Open-Redirect Protection');
  console.log('=============================================================================\n');

  // --- Role → portal mapping ---------------------------------------------------
  assert(portalForRole('LENDER') === '/lender', '57.3 LENDER → /lender');
  assert(portalForRole('BORROWER') === '/borrower', '57.3 BORROWER → /borrower');
  for (const staff of [
    'ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'KYC_OFFICER', 'UNDERWRITER',
    'FINANCE_OPERATOR', 'COLLECTIONS', 'COMPLIANCE', 'GRO', 'AUDITOR',
  ]) {
    assert(portalForRole(staff) === '/admin', `57.3 staff role ${staff} → /admin`);
  }
  for (const none of ['ANONYMOUS', 'SYSTEM', '', null, undefined, 'SUPERUSER']) {
    assert(portalForRole(none as any) === null, `57.3 role ${JSON.stringify(none)} has no interactive portal`);
  }

  // --- ?next= allow-list ----------------------------------------------------------
  for (const ok of ['/lender', '/lender/marketplace', '/borrower/applications/abc-123', '/admin/kyc?page=2', '/agreements/9f1c']) {
    assert(isSafeNextPath(ok), `57.3 safe next accepted: ${ok}`);
  }
  for (const bad of [
    'https://evil.example.com',
    '//evil.example.com',
    '/\\evil.example.com',
    '/lender/../admin',
    '/%2f%2fevil.example.com',
    '/lender%2F..%2Fadmin',
    'javascript:alert(1)',
    '/login',
    '/',
    '/lenderfoo',
    '/lender?next=//evil.example.com',
    '',
    `/lender/${'a'.repeat(600)}`,
    123,
    null,
  ]) {
    assert(!isSafeNextPath(bad as any), `57.3 unsafe next rejected: ${String(bad).slice(0, 40)}`);
  }

  // --- No cross-portal escalation ----------------------------------------------
  assert(resolvePostLoginRedirect('BORROWER', '/admin/staff') === '/borrower', '57.3 borrower cannot be redirected into /admin');
  assert(resolvePostLoginRedirect('LENDER', '/borrower') === '/lender', '57.3 lender cannot be redirected into /borrower');
  assert(resolvePostLoginRedirect('LENDER', '/lender/marketplace') === '/lender/marketplace', '57.3 lender returns to requested lender page');
  assert(resolvePostLoginRedirect('KYC_OFFICER', '/admin/kyc') === '/admin/kyc', '57.3 staff returns to requested admin page');
  assert(resolvePostLoginRedirect('BORROWER', '/agreements/abc') === '/agreements/abc', '57.3 shared agreement page allowed after sign-in');
  assert(resolvePostLoginRedirect('LENDER', 'https://evil.example.com') === '/lender', '57.3 unsafe next falls back to own portal');
  assert(resolvePostLoginRedirect('SYSTEM', '/admin') === null, '57.3 non-interactive role gets no redirect');

  // --- Protected page detection ----------------------------------------------------
  assert(isProtectedPagePath('/lender') && isProtectedPagePath('/admin/kyc'), '57.3 portal pages are protected');
  assert(!isProtectedPagePath('/') && !isProtectedPagePath('/login') && !isProtectedPagePath('/lenders'), '57.3 public pages and look-alike prefixes are not protected');

  // --- Middleware guard ---------------------------------------------------------------
  const run = (url: string, init: { method?: string; cookie?: string } = {}) =>
    middleware(
      new NextRequest(url, {
        method: init.method || 'GET',
        headers: init.cookie ? { cookie: init.cookie } : {},
      })
    );

  const r1 = run('http://localhost:3000/lender/marketplace');
  const loc1 = r1.headers.get('location') || '';
  assert(r1.status === 307, '57.3 signed-out GET /lender/marketplace is redirected (307)');
  assert(
    loc1 === 'http://localhost:3000/login?next=%2Flender%2Fmarketplace',
    `57.3 redirect goes to /login with encoded next (got ${loc1})`
  );
  assert(r1.headers.get('cache-control') === 'no-store', '57.3 redirect is not cacheable');

  const r2 = run('http://localhost:3000/admin', { cookie: 'bankscart_session=opaque-token' });
  assert(!r2.headers.get('location') && r2.status === 200, '57.3 request with session cookie passes through to server-side verification');

  const r3 = run('http://localhost:3000/borrower', { cookie: 'ldc_session=opaque-token' });
  assert(!r3.headers.get('location'), '57.3 legacy session cookie name is honoured');

  const r4 = run('http://localhost:3000/api/v1/lender/dashboard');
  assert(!r4.headers.get('location'), '57.3 API routes are never redirected (they return 401 themselves)');

  const r5 = run('http://localhost:3000/login');
  assert(!r5.headers.get('location'), '57.3 /login itself is not redirected');

  const r6 = run('http://localhost:3000/');
  assert(!r6.headers.get('location'), '57.3 public home page is not redirected');

  const r7 = run('http://localhost:3000/lender?next=//evil.example.com');
  const loc7 = r7.headers.get('location') || '';
  assert(r7.status === 307 && loc7 === 'http://localhost:3000/login', `57.3 unsafe query is dropped from next (got ${loc7})`);

  const r8 = run('http://localhost:3000/lenders');
  assert(!r8.headers.get('location'), '57.3 look-alike path /lenders is not treated as a portal');

  // --- Sign-in page & home page static checks ----------------------------------------
  const login = fs.readFileSync(path.join(ROOT, 'src/app/login/page.tsx'), 'utf8');
  assert(login.includes("'/api/v1/auth/login'"), '57.3 /login posts to the audited login API');
  assert(login.includes('MFA_REQUIRED') && login.includes('totpCode'), '57.3 /login implements the TOTP MFA step');
  assert(login.includes('resolvePostLoginRedirect'), '57.3 /login uses the open-redirect-safe resolver');
  assert(login.includes('Email or password is incorrect.'), '57.3 /login uses a generic credential error (no account enumeration)');

  // The client page moved to HomePage; src/app/page.tsx only adds the language provider.
  const home = fs.readFileSync(path.join(ROOT, 'src/components/public/HomePage.tsx'), 'utf8');
  // Phase 62: the home page renders only the public shell; no role-specific dashboards remain.
  // Public-site refresh: the public AppShell no longer takes a role at all (no persona switcher).
  const shellSrc = fs.readFileSync(path.join(ROOT, 'src/components/layout/AppShell.tsx'), 'utf8');
  assert(
    home.includes('<AppShell') && !/effectiveRole/.test(home) && !/effectiveRole|onSelectRole/.test(shellSrc) && !/useP2P/.test(home),
    '57.3 anonymous home page always renders the public experience'
  );
  assert(home.includes('/api/v1/auth/session') && home.includes('resolvePostLoginRedirect'), '57.3 signed-in users are routed to their portal from /');
  assert(!/switchUserRole\(urlRole/.test(home), '57.3 ?role= URL parameter no longer switches an anonymous persona');

  console.log(`\n  Phase 57.3 suite: ${passed} passed, ${failed} failed`);
  return { passed, failed, errors };
}
