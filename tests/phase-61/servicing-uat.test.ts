// Phase 61: servicing (schedule → simulated EMI → lender attribution → reversal → DPD) + route-auth helpers.
import { runPhase61ServicingUat } from '../../scripts/uat/phase61-servicing-flow';
import { authErrorResponse, requireExactRole, resolveActorUserId } from '../../src/lib/auth/route-auth';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase61ServicingUatTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 61: Post-Agreement Servicing (in-process) + Route Authorization Helpers');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`61 ${name}: ${JSON.stringify(detail ?? '')}`); console.log(`  ✗ ${name}`); }
  };

  // --- Unit: route-auth helpers ---
  const base: any = { isAuthenticated: true, role: 'OPERATIONS_MAKER', authUserId: 7, userId: '7' };
  let threw = '';
  try { requireExactRole(base, ['OPERATIONS_CHECKER', 'ADMIN']); } catch (e: any) { threw = e.message; }
  check('requireExactRole refuses a maker on a checker-only list (no operations shortcut)', threw.startsWith('Unauthorized:'), threw);
  threw = '';
  try { requireExactRole({ ...base, role: 'OPERATIONS_CHECKER' }, ['OPERATIONS_CHECKER']); } catch (e: any) { threw = e.message; }
  check('requireExactRole admits a listed role', threw === '', threw);
  threw = '';
  try { requireExactRole({ isAuthenticated: false, role: 'ANONYMOUS' } as any, ['ADMIN']); } catch (e: any) { threw = e.message; }
  check('requireExactRole refuses anonymous with Authentication Required', threw.startsWith('Authentication Required'), threw);
  threw = '';
  try { resolveActorUserId({ ...base, authUserId: undefined, userId: undefined }); } catch (e: any) { threw = e.message; }
  check('resolveActorUserId never defaults to a user id', threw.startsWith('Authentication Required'), threw);
  check('resolveActorUserId returns the session user', resolveActorUserId(base) === 7);
  const r401 = authErrorResponse(new Error('Authentication Required: x'));
  const r403 = authErrorResponse(new Error("Unauthorized: Role 'BORROWER' is not permitted"));
  const rSvc = authErrorResponse(new Error('UNAUTHORIZED_ACTOR_ROLE: checker required'));
  const rMc = authErrorResponse(new Error('MAKER_CHECKER_VIOLATION: own case'));
  const rNone = authErrorResponse(new Error('INSTALLMENT_ALREADY_PAID: done'));
  check('authErrorResponse maps auth failures to 401/403 and leaves business errors alone',
    r401?.status === 401 && r403?.status === 403 && rSvc?.status === 403 && rMc?.status === 403 && rNone === null,
    { r401: r401?.status, r403: r403?.status, rSvc: rSvc?.status, rMc: rMc?.status, rNone });

  // --- End-to-end servicing flow ---
  const r = await runPhase61ServicingUat({ label: 'regression' });
  console.log(`  cleanup: ${JSON.stringify(r.cleanup)}`);
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`61 ${s.name}: ${JSON.stringify(s.detail).slice(0, 300)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  check('cleanup disabled all synthetic records', r.cleanup.participantsDeactivated === 4 && r.cleanup.schedulesCancelled === 1, r.cleanup);
  check('servicing steps executed', r.steps.some((s) => s.name === 'DELINQUENCY_DPD_COMPUTED'), r.steps.map((s) => s.name).slice(-5));

  console.log(`\n  Phase 61 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
