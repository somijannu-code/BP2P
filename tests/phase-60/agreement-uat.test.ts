// Phase 60: fully funded listing → formation → agreement → acceptances → pre-disbursement readiness.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase60AgreementUatTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 60: Loan Formation → Agreement → Acceptances → Pre-Disbursement (in-process)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  for (const [mode, opts] of [['ALL_ACCEPT', {}], ['LENDER_REJECTS', { lenderRejects: true }]] as const) {
    console.log(`\n  -- mode ${mode} --`);
    const r = await runPhase60AgreementUat({ label: `regression-${mode}`, ...opts });
    console.log(`  cleanup: ${JSON.stringify(r.cleanup)}`);
    errors.push(...r.steps.filter((s) => s.status === 'FAIL').map((s) => `60 ${mode} ${s.name}: ${JSON.stringify(s.detail).slice(0, 300)}`));
    passed += r.steps.filter((s) => s.status === 'PASS').length;
    if (r.cleanup.participantsDeactivated === 3) passed++;
    else errors.push(`60 ${mode} CLEANUP: ${JSON.stringify(r.cleanup)}`);
  }
  console.log(`\n  Phase 60 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
