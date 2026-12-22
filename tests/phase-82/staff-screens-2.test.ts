// Phase 82 (K1) — staff screens for API-only routes: repayment reconciliation, overdue loan cases
// (notes + evidence), application review tasks, integrations, and "sign out everywhere" on the
// staff page. Static checks only: page gates and button gates must equal the routes' own rules,
// every fetch must hit a route that exists, writes must carry the CSRF header.
import fs from 'fs';
import path from 'path';
import { ADMIN_PAGE_ACCESS, canOpenAdminPage } from '../../src/lib/admin/page-access';

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const API = 'src/app/api/v1';

const PAGES = {
  '/admin/servicing-reconciliation': 'src/app/admin/servicing-reconciliation/page.tsx',
  '/admin/servicing-cases': 'src/app/admin/servicing-cases/page.tsx',
  '/admin/tasks': 'src/app/admin/tasks/page.tsx',
  '/admin/integrations': 'src/app/admin/integrations/page.tsx',
} as const;

/** Roles in the requireExactRole call inside the named handler (SYSTEM dropped: not a staff login). */
function routeRoles(file: string, method: 'GET' | 'POST'): string[] {
  const src = read(file);
  const start = src.search(new RegExp(`export (async )?function ${method}\\b`));
  if (start < 0) throw new Error(`${file}: no ${method} handler`);
  const rest = src.slice(start);
  const next = rest.slice(1).search(/export (async )?function (GET|POST|PUT|PATCH|DELETE)\b/);
  const body = next < 0 ? rest : rest.slice(0, next + 1);
  const m = body.match(/requireExactRole\(\s*auth\s*,\s*\[([^\]]*)\]/);
  if (!m) throw new Error(`${file} ${method}: no requireExactRole`);
  return [...m[1].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]).filter((r) => r !== 'SYSTEM').sort();
}

/** Roles in a `const NAME = [...] as const` in a page. */
function constRoles(file: string, name: string): string[] {
  const m = read(file).match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`));
  if (!m) throw new Error(`${file}: ${name} missing`);
  return [...m[1].matchAll(/'([A-Z_]+)'/g)].map((x) => x[1]).sort();
}

const same = (a: readonly string[], b: readonly string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

/** True when an /api/v1/... URL (with ${...} segments) matches a route.ts on disk. */
function routeExists(url: string): boolean {
  const clean = url.split('?')[0].replace(/^\/api\/v1\//, '');
  const segs = clean.split('/').filter(Boolean);
  const walk = (dir: string, i: number): boolean => {
    if (i === segs.length) return fs.existsSync(path.join(dir, 'route.ts'));
    const seg = segs[i];
    if (!seg.includes('${') && fs.existsSync(path.join(dir, seg))) return walk(path.join(dir, seg), i + 1);
    if (!fs.existsSync(dir)) return false;
    return fs.readdirSync(dir).some((d) => /^\[.+\]$/.test(d) && walk(path.join(dir, d), i + 1));
  };
  return walk(path.join(ROOT, API), 0);
}

function fetchedUrls(file: string): string[] {
  const src = read(file);
  return [...src.matchAll(/(?:staffGet|staffPost|fetch)\(\s*[`'"](\/api\/v1\/[^`'"]+)[`'"]/g)].map((m) => m[1]);
}

export async function runPhase82StaffTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = async (name: string, fn: () => unknown | Promise<unknown>) => {
    try {
      const ok = await fn();
      if (ok === false) throw new Error('assertion returned false');
      passed++;
      console.log(`  ✅ ${name}`);
    } catch (e: any) {
      failed++;
      errors.push(`${name}: ${e?.message || e}`);
      console.log(`  ❌ ${name}: ${e?.message || e}`);
    }
  };

  // 1. Page gates equal the main API's exact roles.
  const gates: Array<[string, string, 'GET' | 'POST']> = [
    ['/admin/servicing-reconciliation', `${API}/servicing/reconciliation/cases/route.ts`, 'GET'],
    ['/admin/servicing-cases', `${API}/servicing/operations/dashboard/route.ts`, 'GET'],
    ['/admin/tasks', `${API}/admin/tasks/route.ts`, 'GET'],
    ['/admin/integrations', `${API}/admin/integrations/route.ts`, 'GET'],
  ];
  for (const [href, file, method] of gates) {
    await check(`page gate ${href} equals ${method} roles of its API`, () => {
      const rule = ADMIN_PAGE_ACCESS[href];
      if (!rule?.roles) throw new Error('no roles entry');
      if (rule.api !== file.replace(/^src\/app/, '').replace(/\/route\.ts$/, '')) throw new Error(`api ${rule.api} does not name ${file}`);
      const want = routeRoles(file, method);
      if (!same(rule.roles, want)) throw new Error(`${rule.roles.join(',')} != ${want.join(',')}`);
    });
  }

  // 2. Button gates inside each page equal the role list of the API that button calls.
  const buttons: Array<[string, string, string, 'GET' | 'POST']> = [
    [PAGES['/admin/servicing-reconciliation'], 'RUN_ROLES', `${API}/servicing/reconciliation/run/route.ts`, 'POST'],
    [PAGES['/admin/servicing-reconciliation'], 'BATCH_ROLES', `${API}/servicing/reconciliation/route.ts`, 'GET'],
    [PAGES['/admin/servicing-reconciliation'], 'BATCH_ROLES', `${API}/servicing/reconciliation/route.ts`, 'POST'],
    [PAGES['/admin/servicing-reconciliation'], 'REVIEW_ROLES', `${API}/servicing/reconciliation/cases/[id]/review/route.ts`, 'POST'],
    [PAGES['/admin/servicing-reconciliation'], 'REVIEW_ROLES', `${API}/servicing/reconciliation/chronology-resolve/route.ts`, 'POST'],
    [PAGES['/admin/servicing-reconciliation'], 'VERIFY_ROLES', `${API}/servicing/reconciliation/cases/[id]/verify-evidence/route.ts`, 'POST'],
    [PAGES['/admin/tasks'], 'DECIDE_ROLES', `${API}/admin/tasks/[id]/route.ts`, 'POST'],
    [PAGES['/admin/servicing-cases'], 'NOTE_ROLES', `${API}/servicing/notes/route.ts`, 'POST'],
  ];
  for (const [page, name, file, method] of buttons) {
    await check(`${name} in ${path.basename(path.dirname(page))} equals ${method} ${file.replace(API, '')}`, () => {
      const got = constRoles(page, name);
      const want = routeRoles(file, method);
      if (!same(got, want)) throw new Error(`${got.join(',')} != ${want.join(',')}`);
    });
  }
  await check('evidence list gate uses the two permissions the evidence GET accepts', () => {
    const route = read(`${API}/servicing/evidence/route.ts`);
    const page = read(PAGES['/admin/servicing-cases']);
    return ['VIEW_SERVICING_OVERSIGHT', 'VIEW_DOCUMENT_VAULT'].every((p) => route.includes(`'${p}'`) && page.includes(`'${p}'`));
  });

  // 3. Every fetch hits an existing route.
  const allPages = [...Object.values(PAGES), 'src/app/admin/staff/page.tsx', 'src/components/admin/useStaffRole.ts'];
  for (const page of allPages) {
    await check(`every API called by ${page} exists`, () => {
      const urls = fetchedUrls(page);
      if (urls.length === 0) throw new Error('no API calls found');
      const missing = urls.filter((u) => !routeExists(u));
      if (missing.length) throw new Error(`missing: ${missing.join(', ')}`);
    });
  }

  // 4. Writes carry the CSRF header; no raw POST fetch bypasses staffPost.
  await check('staffPost sends getAdminCsrfHeaders()', () => /staffPost[\s\S]*getAdminCsrfHeaders\(\)/.test(read('src/components/admin/useStaffRole.ts')));
  for (const page of [...Object.values(PAGES), 'src/app/admin/staff/page.tsx']) {
    await check(`${page}: every POST/PATCH fetch has CSRF headers`, () => {
      const src = read(page);
      const raw = [...src.matchAll(/fetch\([^)]*\{[\s\S]*?method:\s*'(POST|PATCH|PUT|DELETE)'[\s\S]*?\}\s*\)/g)];
      return raw.every((m) => m[0].includes('getAdminCsrfHeaders'));
    });
  }

  // 5. Money formatting: paise through formatInrFromPaise, never formatRupees.
  for (const page of [...Object.values(PAGES), 'src/app/admin/staff/page.tsx', 'src/components/admin/StaffNoteAction.tsx']) {
    await check(`${page} does not use formatRupees`, () => !/formatRupees/.test(read(page)));
  }

  // 6. canOpenAdminPage behaves on the new entries.
  await check('ADMIN can open all four new pages', () => Object.keys(PAGES).every((h) => canOpenAdminPage(h, { role: 'ADMIN', permissions: [] })));
  await check('COMPLIANCE opens Integrations only', () =>
    canOpenAdminPage('/admin/integrations', { role: 'COMPLIANCE', permissions: [] }) &&
    !canOpenAdminPage('/admin/tasks', { role: 'COMPLIANCE', permissions: [] }) &&
    !canOpenAdminPage('/admin/servicing-reconciliation', { role: 'COMPLIANCE', permissions: [] }));
  await check('BORROWER, LENDER and KYC_OFFICER open none of them', () =>
    ['BORROWER', 'LENDER', 'KYC_OFFICER'].every((role) => Object.keys(PAGES).every((h) => !canOpenAdminPage(h, { role, permissions: ['VIEW_SERVICING_OVERSIGHT'] }))));

  // 7. Menu entries exist and are gated.
  await check('staff menu lists the four new pages and each has a page-access entry', () => {
    const shell = read('src/components/admin/AdminAppShell.tsx');
    return Object.keys(PAGES).every((h) => shell.includes(`href: '${h}'`) && Boolean(ADMIN_PAGE_ACCESS[h]));
  });

  // 8. Maker-checker notes and the revoke dialog.
  await check('review, evidence, chronology and task decisions go through StaffNoteAction (typed note)', () =>
    /StaffNoteAction/.test(read(PAGES['/admin/servicing-reconciliation'])) &&
    /StaffNoteAction/.test(read(PAGES['/admin/tasks'])) &&
    /MIN_REVIEW_NOTE_LENGTH/.test(read('src/components/admin/StaffNoteAction.tsx')));
  await check('sign out everywhere: ADMIN only, confirm dialog, typed reason sent to /auth/revoke', () => {
    const s = read('src/app/admin/staff/page.tsx');
    return /viewer\?\.role === 'ADMIN'/.test(s) && /\{isAdmin && \(/.test(s) && /<Modal/.test(s) &&
      /'\/api\/v1\/auth\/revoke', \{ targetAuthUserId: revokeTarget\.id, reason:/.test(s) &&
      /revokeReason\.trim\(\)\.length < MIN_REVIEW_NOTE_LENGTH/.test(s) && !/action: 'REVOKE_SESSIONS'/.test(s);
  });
  await check('auth/revoke still refuses non-ADMIN for another user (screen relies on it)', () =>
    /auth\.role !== 'ADMIN' && Number\(body\.targetAuthUserId\) !== auth\.authUserId/.test(read(`${API}/auth/revoke/route.ts`)));
  await check('integrations screen never shows configuration values (no rbiCorNumber, no process.env)', () => {
    const s = read(PAGES['/admin/integrations']);
    return !/rbiCorNumber|process\.env/.test(s);
  });
  await check('integrations screen offers no live-money action (read only)', () => !/staffPost|method: 'POST'/.test(read(PAGES['/admin/integrations'])));
  await check('UNUSED_ROUTES.md records the new screens', () => {
    const d = read('docs/architecture/UNUSED_ROUTES.md');
    return Object.keys(PAGES).every((h) => d.includes(h));
  });

  return { passed, failed, errors };
}

if (require.main === module) {
  runPhase82StaffTests().then((r) => {
    console.log(`Phase 82 staff screens: ${r.passed} passed, ${r.failed} failed`);
    process.exit(r.failed ? 1 : 0);
  });
}
