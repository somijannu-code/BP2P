// Phase 85 — defects found while running the whole loan journey on the live Neon sandbox (22 Dec 2026):
// 1. "Your loan agreement is ready" was never sent: the publish route passed the shared database client,
//    which tells the service a caller-owned transaction is open, so the post-commit notification was skipped.
// 2. A customer verified before the Deepvue journey existed (officer review) was shown "verify your identity"
//    as the next step, and the onboarding forms would gate on it.
// Runs the real agreement flow (UAT kit) on PGlite; synthetic data only.
import * as fs from 'fs';
import * as path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { runPhase61ServicingUat } from '../../scripts/uat/phase61-servicing-flow';
import { UatRecorder, call, createStaff, newTag, disableUatData } from '../../scripts/uat/uat-kit';
import { POST as evaluateDelinquency } from '../../src/app/api/v1/servicing/delinquency/evaluate/route';
import { PostgresConnectionManager } from '../../src/db/client';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { onboardingJourney } from '../../src/lib/onboarding/journey';
import { snapshot } from '../../src/lib/reporting/portfolio-performance';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

export async function runPhase85OperationalFixesTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 85: fixes from the live sandbox journey (agreement-ready alerts, onboarding next step)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`85 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  const route = read('src/app/api/v1/agreements/[id]/publish/route.ts');
  check('85.1 the publish route lets the service run its own transaction (no shared client passed)',
    /publishAgreementForAcceptance\(\s*BigInt\(params\.id\),\s*BigInt\(authUserId\),\s*auth\.role\s*\)/.test(route) && !/PostgresConnectionManager/.test(route));

  let ran = 0;
  const r = await runPhase60AgreementUat({
    label: 'phase85-ops', tagPrefix: 'p85',
    onReady: async (ctx) => {
      ran++;
      const { db, borrower, lenders, agreementId } = ctx;
      const v = (await db.query(`SELECT current_version_number AS v FROM p2p_loan_agreements WHERE id = $1;`, [agreementId])).rows[0]?.v;
      const key = (e: string) => `${e}:agreement:${agreementId}:v${v}`;
      const count = async (pid: string, e: string) =>
        Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id = $1 AND event_key = $2;`, [pid, key(e)])).rows[0].n);
      const b = await count(String(borrower.participantId), 'BORROWER_AGREEMENT_READY');
      const ls = await Promise.all(lenders.map((l) => count(String(l.participantId), 'LENDER_AGREEMENT_READY')));
      check('85.2 publishing the agreement tells the borrower and every lender it is ready to accept (once each)',
        b === 1 && ls.every((n) => n === 1), { borrower: b, lenders: ls, version: v });

      // The UAT borrower was verified by an officer review (the path used before the Deepvue journey).
      const j = await onboardingJourney(db, borrower.participantId, 'BORROWER', { workflowAvailable: true, client: null });
      check('85.3 an officer-verified customer is not sent back to verify identity when the workflow is switched on',
        j.mode === 'WORKFLOW' && j.identity.state === 'NONE' && j.next === 'DONE' && j.steps.every((s) => s.state === 'DONE'),
        { mode: j.mode, identity: j.identity.state, next: j.next, steps: j.steps });
      const jl = await onboardingJourney(db, lenders[0].participantId, 'LENDER', { workflowAvailable: true, client: null });
      check('85.4 the same holds for an officer-verified lender', jl.next === 'DONE' && jl.steps.every((s) => s.state === 'DONE'), { next: jl.next, steps: jl.steps });
    },
  });
  check('85.5 the agreement flow reached the point of payout readiness', ran === 1, { outcome: r.outcome });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`85 UAT ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);

  // ---- 3. Overdue recalculation: future dates only in the sandbox and only for one loan -------------------------
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p85d'));
  try {
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const P = '/api/v1/servicing/delinquency/evaluate';
    const future = (() => { const d = new Date(Date.parse(`${istBusinessDate()}T00:00:00Z`) + 40 * 86400e3); return d.toISOString().slice(0, 10); })();
    const globalFuture = await call(evaluateDelinquency, P, maker.token, { asOfDate: future });
    const badId = await call(evaluateDelinquency, P, maker.token, { asOfDate: istBusinessDate(), agreementId: '12; DROP' });
    const badDate = await call(evaluateDelinquency, P, maker.token, { asOfDate: '23/12/2026' });
    const today = await call(evaluateDelinquency, P, maker.token, {});
    check('85.7 a run over every loan refuses a future date; bad ids and dates are refused; today works',
      globalFuture.status === 400 && globalFuture.json?.code === 'FUTURE_DATE_NOT_ALLOWED' && badId.status === 400 && badDate.status === 400 && today.status === 200,
      { globalFuture: [globalFuture.status, globalFuture.json?.code], badId: badId.status, badDate: badDate.status, today: today.status });
    const saved = process.env.FINANCIAL_ENVIRONMENT;
    process.env.FINANCIAL_ENVIRONMENT = 'live';
    const liveScoped = await call(evaluateDelinquency, P, maker.token, { asOfDate: future, agreementId: '1' });
    if (saved === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = saved;
    check('85.8 outside the sandbox even a single-loan future date is refused', liveScoped.status === 400 && liveScoped.json?.code === 'FUTURE_DATE_NOT_ALLOWED', { status: liveScoped.status, code: liveScoped.json?.code });
  } finally {
    await disableUatData(db, rec);
  }

  // ---- 4. The owner-run servicing journey (Phase 61) still passes and leaves other loans alone -----------------
  const before = new Map<string, string>((await db.query(`SELECT id, status, dpd FROM p2p_repayment_installments;`)).rows.map((r: any) => [String(r.id), `${r.status}/${r.dpd}`]));
  const s61 = await runPhase61ServicingUat({ label: 'phase85-servicing' });
  const after = (await db.query(`SELECT id, status, dpd FROM p2p_repayment_installments WHERE id = ANY($1::bigint[]);`, [[...before.keys()]])).rows;
  const changed = after.filter((r: any) => before.get(String(r.id)) !== `${r.status}/${r.dpd}`).length;
  const failedSteps = s61.steps.filter((x) => x.status === 'FAIL').map((x) => x.name);
  check('85.9 Phase 61 servicing journey passes end to end (payout, schedule, EMIs, reversal, scoped overdue run)', s61.outcome === 'PASS', { failedSteps });
  check('85.10 its future-dated overdue check touched no other loan', changed === 0, { otherInstallments: before.size, changed });

  // ---- 5. Published portfolio figures: a cooling-off exit is repaid, not outstanding ---------------------------
  const active = { id: '1', principalPaise: 4_000_000n, disbursedOn: '2026-12-18',
    installments: [{ id: 'i1', dueDate: '2026-12-20', totalPaise: 358_208n, principalPaise: 313_208n, waived: false }],
    payments: [{ installmentId: 'i1', date: '2026-12-19', amountPaise: 358_208n, principalPaise: 313_208n }] };
  const exited = { id: '3', principalPaise: 1_000_000n, disbursedOn: '2026-12-22', installments: [], payments: [],
    coolingOffExit: { on: '2026-12-22', principalPaise: 1_000_000n } };
  const notYet = { ...exited, id: '4', coolingOffExit: { on: '2026-12-24', principalPaise: 1_000_000n } };
  const s1 = snapshot([active, exited] as any, [], '2026-12-23');
  const s0 = snapshot([active, notYet] as any, [], '2026-12-23');
  check('85.11 a settled cooling-off exit leaves the outstanding book (counted as disbursed, no loss, no DPD)',
    s1.loansDisbursed === 2 && s1.disbursedPaise === '5000000' && s1.outstandingPaise === '3686792' && s1.lossesBorneByLendersPaise === '0'
      && s0.outstandingPaise === '4686792',
    { s1: [s1.loansDisbursed, s1.disbursedPaise, s1.outstandingPaise, (s1 as any).lossesBorneByLendersPaise], s0: s0.outstandingPaise });
  check('85.12 the loan-book facts read the cooling-off payouts to lenders',
    /p2p_cooling_off_lender_payouts/.test(read('src/lib/reporting/portfolio-performance.ts')) && /coolingOffExit/.test(read('src/lib/reporting/portfolio-performance.ts')));

  const journey = read('src/lib/onboarding/journey.ts');
  check('85.6 an unverified workflow customer is still asked to verify identity first',
    /else if \(mode === 'WORKFLOW' && !kycDone && \(id\.state === 'NONE' \|\| id\.state === 'IN_PROGRESS'\)\) next = 'VERIFY_IDENTITY';/.test(journey));

  console.log(`\n  Phase 85 suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
