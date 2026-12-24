// =============================================================================
// Phase 95: App Router error/404/crawler boundaries, strict paise parsing,
// bounded list APIs, PII masking, IST date serialization & COOP header.
// =============================================================================

import * as fs from 'fs';
import * as path from 'path';
import { parsePositivePaise } from '../../src/lib/financial/parse-paise';
import robots from '../../src/app/robots';
import sitemap from '../../src/app/sitemap';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export async function runPhase95BoundariesPaiseHeadersTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 95: Boundaries, strict paise parsing, bounded APIs & COOP header');
  console.log('=============================================================================\n');

  let passed = 0;
  let failed = 0;
  const errors: string[] = [];
  const check = (name: string, fn: () => boolean) => {
    try {
      if (fn()) { passed++; console.log(`  ✓ ${name}`); }
      else { failed++; errors.push(`P95 ${name}`); console.log(`  ✗ ${name}`); }
    } catch (err: any) {
      failed++;
      errors.push(`P95 ${name}: ${err?.message || err}`);
      console.log(`  ✗ ${name}: ${err?.message || err}`);
    }
  };

  check('P95-01 parsePositivePaise accepts positive whole integers and rejects floats/NaN/negatives', () => {
    return (
      parsePositivePaise(100000) === 100000n &&
      parsePositivePaise('2500000') === 2500000n &&
      parsePositivePaise(500n) === 500n &&
      parsePositivePaise(0) === null &&
      parsePositivePaise(-100) === null &&
      parsePositivePaise(100.5) === null &&
      parsePositivePaise('100.5') === null &&
      parsePositivePaise('abc') === null &&
      parsePositivePaise(NaN) === null &&
      parsePositivePaise(Infinity) === null &&
      parsePositivePaise(null) === null &&
      parsePositivePaise(true) === null
    );
  });

  check('P95-02 loan-request & underwriting routes use parsePositivePaise instead of Math.round', () => {
    const files = [
      'src/app/api/v1/loan-requests/route.ts',
      'src/app/api/v1/loan-requests/[id]/route.ts',
      'src/app/api/v1/loan-requests/[id]/resubmit/route.ts',
      'src/app/api/v1/underwriting/applications/route.ts',
    ];
    return files.every((f) => {
      const s = read(f);
      return s.includes('parsePositivePaise(') && !s.includes('Math.round(Number(body.requestedAmountPaise))');
    });
  });

  check('P95-03 compliance/cases and servicing/loans enforce LIMIT 500; compliance/cases masks mobile', () => {
    const comp = read('src/app/api/v1/admin/compliance/cases/route.ts');
    const serv = read('src/app/api/v1/servicing/loans/route.ts');
    return comp.includes('LIMIT 500') && comp.includes('maskIndianMobile(') && serv.includes('LIMIT 500');
  });

  check('P95-04 error.tsx, global-error.tsx, not-found.tsx, robots.ts and sitemap.ts exist and scope crawlers', () => {
    const r = robots();
    const sm = sitemap();
    const rules = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    const disallow = Array.isArray(rules.disallow) ? rules.disallow : [];
    return (
      fs.existsSync(path.join(ROOT, 'src/app/error.tsx')) &&
      fs.existsSync(path.join(ROOT, 'src/app/global-error.tsx')) &&
      fs.existsSync(path.join(ROOT, 'src/app/not-found.tsx')) &&
      disallow.includes('/admin/') &&
      disallow.includes('/borrower/') &&
      disallow.includes('/lender/') &&
      disallow.includes('/api/') &&
      // More public pages since Phase 94: the four first ones must stay listed.
      ['/', '/help', '/portfolio-performance', '/login'].every((p) => sm.some((entry) => new URL(entry.url).pathname === p)) &&
      sm.every((entry) => !entry.url.includes('/admin') && !entry.url.includes('/borrower') && !entry.url.includes('/lender'))
    );
  });

  check('P95-05 DB DATE serializers reuse indiaDate() instead of toISOString().slice(0, 10)', () => {
    return (
      read('src/app/api/v1/admin/bcp-register/http.ts').includes('indiaDate(r.as_of_date)') &&
      read('src/lib/funding/payin-service.ts').includes('indiaDate(v)') &&
      read('src/lib/onboarding/workflow-identity.ts').includes('indiaDate(v)')
    );
  });

  check('P95-06 middleware sets Cross-Origin-Opener-Policy: same-origin and package.json pins Node >=22', () => {
    const mw = read('src/middleware.ts');
    const pkg = JSON.parse(read('package.json'));
    return mw.includes("res.headers.set('Cross-Origin-Opener-Policy', 'same-origin')") && pkg.engines?.node === '>=22';
  });

  console.log(`\nPhase 95 Summary: ${passed} passed, ${failed} failed\n`);
  return { passed, failed, errors };
}
