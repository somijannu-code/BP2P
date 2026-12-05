// =============================================================================
// Phase 59: runs the same Model A commitment UAT flow used against the Neon sandbox,
// here against the embedded test database, so it stays a permanent regression test.
// =============================================================================

import { runPhase59CommitmentUat, disablePhase59UatData } from '../../scripts/uat/phase59-commitment-flow';

export interface SuiteResult {
  passed: number;
  failed: number;
  errors: string[];
}

export async function runPhase59CommitmentUatTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 59: Model A Lender Commitment End-to-End (in-process, embedded DB)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  for (const mode of [{ label: 'regression-straight-through' }, { label: 'regression-officer-review', forceOfficerReview: true }]) {
    console.log(`\n  --- ${mode.label} ---`);
    const result = await runPhase59CommitmentUat(mode);
    const cleanup = await disablePhase59UatData(result);
    console.log(`  cleanup: ${JSON.stringify(cleanup)}`);
    passed += result.steps.filter((s) => s.status === 'PASS').length;
    for (const s of result.steps.filter((x) => x.status === 'FAIL')) errors.push(`59 [${mode.label}] ${s.name}: ${JSON.stringify(s.detail).slice(0, 300)}`);
    if (cleanup.participantsDeactivated === 2) passed++;
    else errors.push(`59 [${mode.label}] CLEANUP: ${JSON.stringify(cleanup)}`);
    if (mode.forceOfficerReview) {
      const reviewed = result.steps.some((s) => s.name.startsWith('CASE_') && s.status === 'PASS');
      if (reviewed) passed++;
      else errors.push(`59 [${mode.label}] officer-review path was not exercised`);
    }
  }
  // Decision route: unauthenticated → 401; non-checker roles are refused (403).
  const { NextRequest } = await import('next/server');
  const { POST: decide } = await import('../../src/app/api/v1/admin/compliance/cases/[id]/decision/route');
  const anon: Response = await decide(
    new NextRequest('http://localhost:3000/api/v1/admin/compliance/cases/x/decision', { method: 'POST', body: '{}' }),
    { params: Promise.resolve({ id: 'x' }) }
  );
  if (anon.status === 401) passed++;
  else errors.push(`59 decision route unauthenticated returned ${anon.status} (expected 401)`);
  const src = (await import('fs')).readFileSync(require('path').resolve(__dirname, '../../src/app/api/v1/admin/compliance/cases/[id]/decision/route.ts'), 'utf8');
  if (!/body\.checkerUserId\)\s*\|\|/.test(src) && src.includes('extractAuthVerified') && src.includes('REASON_REQUIRED')) passed++;
  else errors.push('59 decision route must derive checker from a verified session and require a rejection reason');

  console.log(`\n  Phase 59 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
