// Phase 70: the journey after full funding — loan formation, agreement draft, payouts to lenders, daily jobs.
// Source guards plus role/permission checks (no network, no money).
import * as fs from 'fs';
import * as path from 'path';
import { AdminRbacService } from '../../src/lib/admin/admin-rbac';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');
const exists = (rel: string) => fs.existsSync(path.join(__dirname, '../../', rel));

export async function runPhase70JourneyTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 70: journey after funding');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`70 ${name}`); console.log(`  ✗ ${name}`); }
  };

  const page = read('src/app/admin/disbursement-readiness/page.tsx');
  check('70.1 Funded listings without an evaluation are listed and can start loan formation',
    exists('src/app/api/v1/operations/loan-formation/funded-listings/route.ts')
      && /status = 'FULLY_FUNDED'/.test(read('src/app/api/v1/operations/loan-formation/funded-listings/route.ts'))
      && /Start loan formation/.test(page) && /'\/api\/v1\/operations\/loan-formation\/evaluations'/.test(page));
  check('70.2 Each evaluation shows only its next step (maker, checker, create agreement)',
    /if \(!e\.makerUserId\)/.test(page) && /e\.checkerDecision === 'APPROVED'/.test(page) && /Create agreement/.test(page)
      && /'\/api\/v1\/agreements', \{ readinessEvaluationId: e\.id \}/.test(page));
  check('70.3 No canned reviewer notes on the loan-formation screen', !/notes: '[A-Z][^']{5,}'/.test(page));

  const maker = read('src/app/api/v1/operations/loan-formation/evaluations/[id]/maker-review/route.ts');
  const checker = read('src/app/api/v1/operations/loan-formation/evaluations/[id]/checker-decision/route.ts');
  check('70.4 Loan-formation routes require the reviewer\'s own note (10+ characters)',
    /notes\.trim\(\)\.length < 10/.test(maker) && /notes\.trim\(\)\.length < 10/.test(checker));
  check('70.5 Loan-formation routes use the named permissions; makers still cannot decide',
    /hasPermission\(auth, 'MANAGE_LOAN_FORMATION_MAKER'\)/.test(maker)
      && /hasPermission\(auth, 'DECIDE_LOAN_FORMATION_CHECKER'\)/.test(checker)
      && /auth\.role === 'OPERATIONS_MAKER'/.test(checker));
  check('70.6 Permission holders: FINANCE_OPERATOR can be maker, COMPLIANCE can be checker, OPERATIONS_MAKER cannot check',
    AdminRbacService.getPermissionsForRole('FINANCE_OPERATOR').includes('MANAGE_LOAN_FORMATION_MAKER')
      && AdminRbacService.getPermissionsForRole('COMPLIANCE').includes('DECIDE_LOAN_FORMATION_CHECKER')
      && !AdminRbacService.getPermissionsForRole('OPERATIONS_MAKER').includes('DECIDE_LOAN_FORMATION_CHECKER'));
  const svc = read('src/lib/loan-formation/readiness-service.ts');
  check('70.7 Service honours the named permissions and refuses OPERATIONS_MAKER as checker',
    /includes\('MANAGE_LOAN_FORMATION_MAKER'\)/.test(svc) && /params\.checkerRole === 'OPERATIONS_MAKER'/.test(svc));

  const agreements = read('src/app/admin/agreements/page.tsx');
  check('70.8 Publish button only for roles holding PUBLISH_AGREEMENT',
    /includes\('PUBLISH_AGREEMENT'\)/.test(agreements) && /a\.status === 'AGREEMENT_DRAFT' && canPublish/.test(agreements));

  const panel = read('src/components/admin/CollectionsDistributionPanel.tsx');
  check('70.9 Staff can pay out collected repayments to lenders (checker, CSRF)',
    exists('src/app/api/v1/operations/collections/route.ts')
      && /\/api\/v1\/operations\/collections\/\$\{id\}\/distribute/.test(panel) && /getAdminCsrfHeaders\(\)/.test(panel)
      && /'OPERATIONS_CHECKER', 'ADMIN'/.test(panel));
  const jobs = read('src/app/api/v1/admin/jobs/run/route.ts');
  check('70.10 Run-now for daily jobs: Admin/Operations only, sandbox only, audited',
    // Phase 72: jobs run through the shared job runner; money jobs stay Admin/Operations and sandbox-only.
    /LENDER_PAYIN_T1_SWEEP: \['ADMIN', 'OPERATIONS'\]/.test(jobs) && /DAILY_DELINQUENCY: \['ADMIN', 'OPERATIONS'\]/.test(jobs)
      && /FINANCIAL_ENVIRONMENT/.test(jobs) && /recordAdminAuditEvent/.test(jobs)
      && /runLenderPayinSweepJob/.test(read('src/lib/jobs/job-runner.ts')) && /runDailyDelinquencyJob/.test(read('src/lib/jobs/job-runner.ts')));
  const delinquency = read('src/app/admin/delinquency/page.tsx');
  check('70.11 Overdue page shows the payout and job panels', /<CollectionsDistributionPanel \/>/.test(delinquency) && /<JobRunPanel \/>/.test(delinquency));

  const mkt = read('src/lib/marketplace/service.ts');
  check('70.12 Listing service no longer writes canned maker or rejection text',
    !/'Staged for Maker review'/.test(mkt) && !/'Rejected during Operations Checker review'/.test(mkt) && /REJECTION_REASON_REQUIRED/.test(mkt));

  return { passed, failed: errors.length, errors };
}
