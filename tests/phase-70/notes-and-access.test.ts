// Phase 70: reviewers write their own notes (no canned evidence) and staff access matches permissions.
// Source guards plus permission-table checks; no database or network.
import * as fs from 'fs';
import * as path from 'path';
import { AdminRbacService } from '../../src/lib/admin/admin-rbac';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');
const auth = (role: string) => ({ isAuthenticated: true, userId: '1', role } as any);

export async function runPhase70NotesAccessTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 70: reviewer notes and staff access');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); } else { errors.push(`70 ${name}`); console.log(`  ✗ ${name}`); }
  };

  // 1. No canned notes in routes or screens.
  const canned = [
    ['src/app/api/v1/operations/ca-certifications/[id]/maker-review/route.ts', 'Maker reviewed UDIN and certified net worth.'],
    ['src/app/api/v1/operations/ca-certifications/[id]/checker-decision/route.ts', 'Checker verified UDIN authenticity against ICAI records.'],
    ['src/app/api/v1/admin/compliance/cases/route.ts', 'Maker evaluation completed.'],
    ['src/app/api/v1/admin/compliance/cases/[id]/decision/route.ts', 'Checker final evaluation.'],
    ['src/app/api/v1/onboarding/verification/review/route.ts', 'Maker recommendation submitted.'],
    ['src/app/api/v1/onboarding/verification/review/route.ts', 'Checker final decision recorded.'],
    ['src/app/api/v1/loan-requests/[id]/review/route.ts', 'Decision recorded under operations review.'],
    ['src/app/api/v1/admin/tasks/[id]/route.ts', 'Reviewed by operations'],
    ['src/app/api/v1/servicing/collections/route.ts', 'Routine follow-up'],
    ['src/app/admin/grievances/page.tsx', 'Reviewed and resolved with documented audit trail.'],
    ['src/app/admin/lenders/[id]/page.tsx', 'Maker verified UDIN'],
    ['src/app/admin/privacy/page.tsx', 'Maker verified identity and statutory retention prerequisites.'],
    ['src/app/admin/privacy/page.tsx', 'Checker independent verification completed.'],
    ['src/app/admin/privacy/page.tsx', 'Compliance review completed; legal hold lifted.'],
  ];
  check('70.1 no canned reviewer notes remain in routes or staff screens', canned.every(([f, t]) => !read(f).includes(t)));

  const noteRoutes = [
    'src/app/api/v1/operations/ca-certifications/[id]/maker-review/route.ts',
    'src/app/api/v1/operations/ca-certifications/[id]/checker-decision/route.ts',
    'src/app/api/v1/admin/compliance/cases/route.ts',
    'src/app/api/v1/onboarding/verification/review/route.ts',
    'src/app/api/v1/loan-requests/[id]/review/route.ts',
    'src/app/api/v1/admin/tasks/[id]/route.ts',
    'src/app/api/v1/servicing/collections/route.ts',
    'src/app/api/v1/admin/compliance-centre/route.ts',
  ];
  check('70.2 decision routes reject a missing/short note via missingReviewNoteResponse', noteRoutes.every((f) => read(f).includes('missingReviewNoteResponse(')));
  check('70.3 privacy decisions and hold release need 10+ character notes', (read('src/app/api/v1/admin/privacy/route.ts').match(/\.min\(10,/g) || []).length >= 3);
  check('70.4 grievance resolution needs 10+ characters', /resolutionSummary \|\| ''\)\.trim\(\)\.length < 10/.test(read('src/app/api/v1/admin/grievances/route.ts')));

  // 2. CA certificate screen sends the values the routes accept.
  const lender = read('src/app/admin/lenders/[id]/page.tsx');
  check('70.5 CA screen sends RECOMMEND_APPROVE/REJECT and APPROVED/REJECTED with notes', /'RECOMMEND_APPROVE'/.test(lender) && /'APPROVED'/.test(lender) && !/RECOMMEND_APPROVAL/.test(lender) && !/decisionReason/.test(lender));

  // 3. Permissions.
  const ca = read('src/app/api/v1/operations/ca-certifications/[id]/checker-decision/route.ts');
  check('70.6 CA checker uses DECIDE_CA_CERT_CHECKER and refuses OPERATIONS_MAKER', /DECIDE_CA_CERT_CHECKER/.test(ca) && /OPERATIONS_MAKER/.test(ca));
  check('70.7 CA checker permission: COMPLIANCE and OPERATIONS_CHECKER yes, OPERATIONS_MAKER no',
    AdminRbacService.hasPermission(auth('COMPLIANCE'), 'DECIDE_CA_CERT_CHECKER') && AdminRbacService.hasPermission(auth('OPERATIONS_CHECKER'), 'DECIDE_CA_CERT_CHECKER') && !AdminRbacService.hasPermission(auth('OPERATIONS_MAKER'), 'DECIDE_CA_CERT_CHECKER'));
  check('70.8 agreement publish uses PUBLISH_AGREEMENT (maker refused, checker/finance allowed)',
    /hasPermission\(auth, 'PUBLISH_AGREEMENT'\)/.test(read('src/app/api/v1/agreements/[id]/publish/route.ts'))
      && !AdminRbacService.hasPermission(auth('OPERATIONS_MAKER'), 'PUBLISH_AGREEMENT')
      && AdminRbacService.hasPermission(auth('OPERATIONS_CHECKER'), 'PUBLISH_AGREEMENT')
      && AdminRbacService.hasPermission(auth('FINANCE_OPERATOR'), 'PUBLISH_AGREEMENT'));
  check('70.9 overdue & collections figures open to VIEW_DELINQUENCY_COLLECTIONS roles (COLLECTIONS, COMPLIANCE, AUDITOR)',
    /VIEW_DELINQUENCY_COLLECTIONS/.test(read('src/app/api/v1/admin/operations/stats/route.ts'))
      && ['COLLECTIONS', 'COMPLIANCE', 'AUDITOR'].every((r) => AdminRbacService.hasPermission(auth(r), 'VIEW_DELINQUENCY_COLLECTIONS')));
  const financeRead = [
    'src/app/api/v1/operations/disbursement-desk/route.ts',
    'src/app/api/v1/operations/reconciliation/accounts/route.ts',
    'src/app/api/v1/operations/reconciliation/runs/route.ts',
    'src/app/api/v1/operations/reconciliation/runs/[id]/route.ts',
  ];
  const runsPost = read('src/app/api/v1/operations/reconciliation/runs/route.ts').split('export async function GET')[0];
  check('70.10 FINANCE_OPERATOR can read the disbursement desk and reconciliation, but not start a run',
    financeRead.every((f) => read(f).includes("'FINANCE_OPERATOR'")) && !runsPost.includes("'FINANCE_OPERATOR'"));
  check('70.11 collections actions are recorded as the signed-in user (body officerId ignored)', /const actor = String\(auth\.userId\);/.test(read('src/app/api/v1/servicing/collections/route.ts')));

  // 4. Screens hide actions the viewer can't take.
  check('70.12 staff screens gate actions on server permissions', ['src/app/admin/lenders/[id]/page.tsx', 'src/app/admin/grievances/page.tsx', 'src/app/admin/privacy/page.tsx', 'src/app/admin/compliance/page.tsx'].every((f) => read(f).includes('useStaffPermissions()')));

  return { passed, failed: errors.length, errors };
}
