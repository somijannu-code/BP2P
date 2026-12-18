// Phase 72: leftover cleanups (no canned revision reason, obviously synthetic sandbox UTRs,
// plain sandbox notices, visible lender agreement action, plain compliance text).
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase72LeftoversTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 72: leftover cleanups');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`72 ${name}`); console.log(`  ✗ ${name}`); }
  };

  const revise = read('src/app/api/v1/agreements/[id]/revise/route.ts');
  check('72.1 revise route requires the staff member\'s own reason (no default)',
    /missingReviewNoteResponse\(reason/.test(revise) && !/Terms revised by operations/.test(revise));
  const consoleUi = read('src/components/agreements/LoanAgreementManagementConsole.tsx');
  check('72.2 revise screen sends the typed reason only and waits for 10+ characters',
    !/Terms revised due to counterparty request/.test(consoleUi) && /reviseReason\.trim\(\)\.length < 10/.test(consoleUi));

  const escrow = read('src/lib/escrow/sandbox-provider.ts');
  check('72.3 sandbox UTRs are obviously synthetic (no real-bank-looking prefix)', /`SBXUTR\$\{/.test(escrow) && !/ICICR/.test(escrow));

  const dash = read('src/lib/servicing/dashboard-service.ts');
  check('72.4 lender dashboard notice is plain and no longer claims payouts never run',
    !/NO LENDER PAYOUT EXECUTED/.test(dash) && /Sandbox: no real money moves/.test(dash));
  const tx = read('src/app/lender/transactions/page.tsx');
  check('72.5 lender transactions show plain labels instead of internal codes', /Repayment received/.test(tx) && /\{label\(t\.type\)\}/.test(tx));

  const ag = read('src/app/lender/agreements/page.tsx');
  check('72.6 lender agreement action column stays visible on narrow screens', /sticky right-0/.test(ag) && /Review and sign/.test(ag));

  const comp = read('src/app/admin/compliance/page.tsx');
  check('72.7 compliance screen shows stored codes as plain words', /plainCodes\(t\.evidence_summary\)/.test(comp));

  // CI: run 47495255554 failed with zero jobs because unquoted `name: Gate 1: ...` was invalid YAML.
  const ci = read('.github/workflows/ci.yml');
  // A `name:` value that is unquoted and itself contains ': ' is not valid YAML.
  const badNames = (yml: string) => yml.split('\n').filter((l) => {
    const m = /^\s*(?:-\s+)?name:\s+(.*)$/.exec(l);
    return !!m && !/^["']/.test(m[1]) && /:\s/.test(m[1]);
  });
  check('72.9 CI step names containing a colon are quoted (the zero-jobs cause)',
    badNames(ci).length === 0 && badNames('      - name: Gate 1: TypeScript Static Type Analysis').length === 1);
  check('72.10 CI runs types, lint, audit, 8 test shards and the build, offline in sandbox',
    /npx tsc --noEmit/.test(ci) && /npm run lint/.test(ci) && /shard: \[1, 2, 3, 4, 5, 6, 7, 8\]/.test(ci)
      && /TEST_SHARD: \$\{\{ matrix\.shard \}\}\/8/.test(ci) && /npm run build/.test(ci)
      && /FINANCIAL_ENVIRONMENT: sandbox/.test(ci) && !/secrets\./.test(ci));

  // Behaviour: a revision without a reason is refused with 400 before any service call.
  try {
    const { POST } = await import('../../src/app/api/v1/agreements/[id]/revise/route');
    const req = new NextRequest('http://127.0.0.1:3000/api/v1/agreements/1/revise', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ interestRateBps: 1500 }),
    });
    const res = await POST(req, { params: Promise.resolve({ id: '1' }) } as any);
    // Unauthenticated callers get 401 first; either way no revision happens without auth + reason.
    check('72.8 revise without auth or reason is refused (401/403/400)', [400, 401, 403].includes(res.status));
  } catch (e: any) {
    check('72.8 revise without auth or reason is refused (401/403/400)', false);
    console.log('   ', String(e?.message || e).slice(0, 160));
  }

  return { passed, failed: errors.length, errors };
}
