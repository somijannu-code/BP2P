// Phase 74: polish — Indian date format everywhere, plain status labels, borrower statement after a cooling-off exit,
// faster provider checks, a borrower timeline that follows the loan to payout, and real names on the underwriting queue.
import * as fs from 'fs';
import * as path from 'path';
import { formatIndiaDate, statusLabel } from '../../src/lib/ui/format';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const root = path.join(__dirname, '../../');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) walk(rel, out);
    else if (/\.tsx$/.test(e.name)) out.push(rel);
  }
  return out;
}

export async function runPhase74PolishTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 74: polish (dates, labels, statement after exit, timeline)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`74P ${name}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 160)}` : ''}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Dates -------------------------------------------------------------------------------------
  check('74P.1 calendar dates are shown as stored, whatever the viewer\'s time zone', formatIndiaDate('2027-01-17') === '17 Jan 2027', formatIndiaDate('2027-01-17'));
  check('74P.2 timestamps fall on the Indian calendar day (19:00 UTC = next day in India)',
    formatIndiaDate('2026-12-17T19:00:00Z') === '18 Dec 2026', formatIndiaDate('2026-12-17T19:00:00Z'));
  check('74P.3 empty or invalid input shows nothing, not "Invalid Date"', formatIndiaDate(null) === '' && formatIndiaDate('nope') === '' && formatIndiaDate('') === '');
  const customerPages = [...walk('src/app/borrower'), ...walk('src/app/lender')];
  const rawDates = customerPages.filter((f) => /toLocaleDateString\(\)/.test(read(f)));
  check('74P.4 no customer page uses the browser\'s default date format', rawDates.length === 0, rawDates);
  check('74P.5 loan detail schedule uses the shared India date format',
    /formatIndiaDate\(row\.due_date\)/.test(read('src/app/borrower/loans/[loanId]/page.tsx')));

  // ---- Labels ------------------------------------------------------------------------------------
  check('74P.6 status codes read as plain words',
    statusLabel('PENDING_CHECKER') === 'Waiting for second approval' && statusLabel('GRADE_A') === 'Grade A'
    && statusLabel('TIER_1') === 'Tier 1 city' && statusLabel('SETTLEMENT_PROPOSED') === 'Settlement proposed'
    && statusLabel('SOME_NEW_CODE') === 'Some new code' && statusLabel(null) === '');
  const loanDetail = read('src/app/borrower/loans/[loanId]/page.tsx');
  check('74P.7 loan detail shows instalment status in words, not the raw code', /statusLabel\(row\.status(, lang)?\)/.test(loanDetail) && !/\{row\.status\}/.test(loanDetail));
  const support = read('src/app/borrower/support/page.tsx') + read('src/app/lender/support/page.tsx');
  check('74P.8 support tickets show category and status in words', !/>\s*\{t\.status\}\s*</.test(support) && !/\{t\.category\}\s*•/.test(support));

  // ---- Statement after a cooling-off exit ---------------------------------------------------------
  const st = read('src/lib/borrower/statement.ts');
  check('74P.9 statement shows the cooling-off exit payment as its own line', /p2p_cooling_off_exits/.test(st) && /status = 'SETTLED'/.test(st) && /Cooling-off exit/.test(st));
  check('74P.10 cancelled or waived instalments count as nothing outstanding', /i\.status === 'CANCELLED' \|\| i\.status === 'WAIVED' \? 0n/.test(st));

  // ---- Provider checks run together ----------------------------------------------------------------
  const ps = read('src/lib/infra/provider-status.ts');
  check('74P.11 provider health checks start together, not one after another',
    /const redisHealthP = RedisService\.checkHealth\(\)/.test(ps) && /await redisHealthP/.test(ps) && /Promise\.all\(entries\.map/.test(ps));
  check('74P.12 compliance screen keeps its loading state', /AdminLoadingSkeleton/.test(read('src/app/admin/compliance/page.tsx')));

  // ---- Timeline follows the loan to payout ---------------------------------------------------------
  const lrRoute = read('src/app/api/v1/loan-requests/[id]/route.ts');
  check('74P.13 application API reports the agreement and payout from their own records',
    /p2p_loan_agreement_acceptances/.test(lrRoute) && /p2p_disbursements/.test(lrRoute) && /status = 'SETTLED'/.test(lrRoute) && /journey,/.test(lrRoute));
  check('74P.14 cancelled or superseded agreements are ignored', /NOT IN \('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED'\)/.test(lrRoute));
  const appPage = read('src/app/borrower/applications/[applicationId]/page.tsx');
  check('74P.15 timeline moves on after funding: agreement, signed, paid out',
    /journey\?\.paidOutAt\) return LIFECYCLE_STAGES\.length/.test(appPage) && /journey\?\.agreementSignedAt\) return 6/.test(appPage));
  check('74P.16 timeline shows real dates and funding progress', /formatIndiaDate\(stageDate\)/.test(appPage) && /% funded/.test(appPage));

  // ---- Underwriting queue name ------------------------------------------------------------------------
  const uw = read('src/app/api/v1/admin/underwriting/route.ts');
  check('74P.17 underwriting queue falls back to the customer\'s profile name before "Name not on file"',
    /LEFT JOIN customer_profiles cp/.test(uw) && /concat_ws\(' ', cp\.first_name, cp\.middle_name, cp\.last_name\)/.test(uw));

  return { passed, failed: errors.length, errors };
}
