// Phase 79: staff screens.
// Paise kept on every staff page, system codes shown as plain labels, staff menu and overview tiles follow the
// exact rule each page's API enforces (no API loosened), servicing queues show empty states, the Reports screen
// reads the same loan book as the public portfolio-performance page, and closed loans read "Closed" for lenders.
import * as fs from 'fs';
import * as path from 'path';
import { ADMIN_PAGE_ACCESS, canOpenAdminPage } from '../../src/lib/admin/page-access';
import { ADMIN_ROLE_DEFINITIONS } from '../../src/lib/admin/admin-rbac';
import { staffAnalytics } from '../../src/lib/reporting/staff-analytics';
import { loadPerformanceFacts, snapshot } from '../../src/lib/reporting/portfolio-performance';
import { PostgresConnectionManager } from '../../src/db/client';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '../../');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}
const OPS_ROLES = ['OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'ADMIN'];

/** The rule a GET handler enforces, read from its source: an admin permission or an exact role list. */
function apiRule(api: string): { permission?: string; roles?: string[] } | null {
  const file = path.join(ROOT, 'src/app', api, 'route.ts');
  if (!fs.existsSync(file)) return null;
  const src = fs.readFileSync(file, 'utf8');
  const get = src.slice(src.indexOf('export async function GET'));
  const body = get.slice(0, Math.max(get.indexOf('\nexport async function', 10), 0) || undefined);
  const perm = /AdminRbacService\.authorize\(req, '([A-Z_]+)'\)/.exec(body);
  if (perm) return { permission: perm[1] };
  const exact = /requireExactRole\(auth, \[([^\]]+)\]\)/.exec(body);
  if (exact) return { roles: exact[1].split(',').map((r) => r.trim().replace(/'/g, '')).filter((r) => r && r !== 'SYSTEM') };
  if (/\.isOperations\b/.test(body)) return { roles: [...OPS_ROLES] };
  return null;
}

export async function runPhase79StaffTests(): Promise<SuiteResult> {
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, cond: boolean, detail?: unknown) => {
    if (cond) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`79S ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  console.log('\n=== Phase 79: staff screens ===');

  // ---- 1. Paise and dates ----------------------------------------------------------------------
  const staffFiles = [...walk(path.join(ROOT, 'src/app/admin')), ...walk(path.join(ROOT, 'src/components/admin'))];
  const rounding = staffFiles.filter((f) => /formatRupees/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  check('79S.1 no staff page or component uses formatRupees (which rounds paise away)', rounding.length === 0, rounding);

  // ---- 2. Plain labels with the code kept for audit ----------------------------------------------
  const comps = read('src/components/admin/AdminComponents.tsx');
  check('79S.2 StaffCode shows a plain label with the system code underneath', /export function StaffCode[\s\S]{0,500}font-mono[\s\S]{0,80}\{c\}/.test(comps));
  check('79S.3 readiness blockers and audit-log actions are shown as plain labels',
    /plainCodesInText/.test(read('src/app/admin/disbursement-readiness/page.tsx')) && /adminLabel\(l\.action_type\)/.test(read('src/app/admin/audit-logs/page.tsx')));

  // ---- 3. Menu and tiles follow the API rule ------------------------------------------------------
  const mismatches: string[] = [];
  for (const [href, rule] of Object.entries(ADMIN_PAGE_ACCESS)) {
    const api = apiRule(rule.api);
    if (!api) { mismatches.push(`${href}: cannot read rule of ${rule.api}`); continue; }
    if (api.permission && rule.permission !== api.permission) mismatches.push(`${href}: table ${rule.permission ?? rule.roles} vs API ${api.permission}`);
    if (api.roles && JSON.stringify([...(rule.roles || [])].sort()) !== JSON.stringify([...api.roles].sort())) mismatches.push(`${href}: table ${rule.roles ?? rule.permission} vs API roles ${api.roles}`);
  }
  check('79S.4 every staff page entry mirrors the exact rule its main API enforces', mismatches.length === 0, mismatches);

  const shell = read('src/components/admin/AdminAppShell.tsx');
  const navHrefs = [...shell.matchAll(/href: '(\/admin[^']*)'/g)].map((m) => m[1]);
  const missing = navHrefs.filter((h) => !ADMIN_PAGE_ACCESS[h]);
  check('79S.5 every staff menu item has an access rule, and the menu filters by it', navHrefs.length >= 20 && missing.length === 0 && /canOpenAdminPage\(String\(i\.href\), staffCtx\)/.test(shell), { navHrefs: navHrefs.length, missing });

  const wrongOffers: string[] = [];
  for (const [role, def] of Object.entries(ADMIN_ROLE_DEFINITIONS)) {
    const viewer = { role, permissions: [...((def as any).permissions || [])] };
    for (const [href, rule] of Object.entries(ADMIN_PAGE_ACCESS)) {
      const apiAllows = rule.roles ? rule.roles.includes(role) : viewer.permissions.includes(rule.permission!);
      if (canOpenAdminPage(href, viewer) !== apiAllows) wrongOffers.push(`${role} ${href}`);
    }
  }
  check('79S.6 for every staff role, the menu offers exactly the pages its API admits', wrongOffers.length === 0, wrongOffers);
  const overview = read('src/app/admin/page.tsx');
  check('79S.7 overview tiles link only to pages the role can open',
    /linkIf\("\/admin\/delinquency"\)/.test(overview) && !/href="\/admin\/(?!audit-logs")/.test(overview)
    && /canOpenAdminPage\('\/admin\/audit-logs', viewer\) &&/.test(overview));
  check('79S.8 overdue page is offered only to the roles its API admits (COLLECTIONS, COMPLIANCE, AUDITOR are refused by the API)',
    !canOpenAdminPage('/admin/delinquency', { role: 'COLLECTIONS', permissions: ['VIEW_DELINQUENCY_COLLECTIONS'] })
    && canOpenAdminPage('/admin/delinquency', { role: 'OPERATIONS_MAKER', permissions: [] }));
  check('79S.9 Reports API keeps its permission check', /AdminRbacService\.authorize\(req, 'VIEW_REPORTS_ANALYTICS'\)/.test(read('src/app/api/v1/admin/analytics/route.ts')));

  // ---- 4. Empty states -----------------------------------------------------------------------------
  const cooling = read('src/components/admin/CoolingOffExitPanel.tsx');
  const writeOff = read('src/components/admin/WriteOffPanel.tsx');
  check('79S.10 cooling-off and write-off queues show an empty state instead of disappearing',
    !/rows\.length === 0\) return null/.test(cooling) && /No cooling-off requests right now/.test(cooling)
    && !/writeOffs\.length === 0\) return null/.test(writeOff) && /No loans are more than 90 days past due/.test(writeOff));

  // ---- 5. Reports figures = public loan book ---------------------------------------------------------
  try {
    const db: any = await PostgresConnectionManager.getClient();
    const today = '2026-12-21';
    const report = await staffAnalytics(db, { today });
    const facts = await loadPerformanceFacts(db);
    const book = snapshot(facts.loans, facts.collections, today, facts.payins);
    check('79S.11 Reports loan-book figures equal the portfolio-performance snapshot', JSON.stringify(report.book) === JSON.stringify(book));
    check('79S.12 Reports covers paid out, outstanding, on-time, DPD buckets, NPA, lender losses and this month\'s collections',
      ['disbursedPaise', 'outstandingPaise', 'onTimeRepaymentPct', 'dpdBuckets', 'npaPct', 'lossesBorneByLendersPaise'].every((k) => k in (report.book as any))
      && report.collectionsThisMonth.from === '2026-12-01' && typeof report.collectionsThisMonth.receivedPaise === 'string');
  } catch (e: any) {
    check('79S.11 Reports loan-book figures equal the portfolio-performance snapshot', false, e?.message);
  }

  // ---- 6. Closed loans on the lender agreements page -------------------------------------------------
  const agRoute = read('src/app/api/v1/agreements/route.ts');
  const agPage = read('src/app/lender/agreements/page.tsx');
  check('79S.13 lender agreements mark a loan Closed once its closure is approved',
    /FROM p2p_loan_closures c\s+WHERE c\.agreement_id = a\.id AND c\.status = 'CLOSED'\) AS is_closed/.test(agRoute) && /a\.is_closed \? tp\('Closed'\)/.test(agPage));

  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  runPhase79StaffTests().then((r) => { console.log(`\n${r.passed} passed, ${r.failed} failed`); process.exit(r.failed ? 1 : 0); });
}
