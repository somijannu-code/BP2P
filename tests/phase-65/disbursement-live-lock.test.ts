// Phase 65C: disbursement and schedule refuse to run "live" — production environment blocks execution
// (FinancialExecutionGate + no live escrow adapter) and refuses pre-disbursement schedules.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { RepaymentScheduleService } from '../../src/lib/servicing/schedule-service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65DisbursementLockTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65C: Disbursement live lock + schedule-at-disbursement rule');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65C ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65c-lock', tagPrefix: 'p65c',
    onReady: async (ctx) => {
      const { db, rec, maker, checker, agreementId } = ctx;
      await fundAgreementViaApi(ctx);
      const dPath = '/api/v1/operations/disbursements';
      const req = await call(requestDisbursement, dPath, maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-lock` });
      const id = String(req.json?.disbursement?.id ?? '');
      const appr = await call(approveDisbursement, `${dPath}/${id}/approve`, checker.token, { notes: 'checker approval for live-lock test' }, { id });
      check('65C.1 request and approval work in sandbox', req.status === 201 && appr.status === 200, { req: req.status, appr: appr.status });

      const saved = process.env.FINANCIAL_ENVIRONMENT;
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      let exe: any;
      let schedErr = '';
      try {
        exe = await call(executeDisbursement, `${dPath}/${id}/execute`, checker.token, {}, { id });
        try { await RepaymentScheduleService.generateRepaymentSchedule(BigInt(agreementId), BigInt(checker.authUserId), 'OPERATIONS_CHECKER'); } catch (e: any) { schedErr = e.message; }
      } finally {
        if (saved === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = saved;
      }
      const after = (await db.query('SELECT status, utr_number FROM p2p_disbursements WHERE id = $1;', [id])).rows[0];
      const ag = (await db.query('SELECT status FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0];
      const esc = (await db.query(`SELECT COUNT(*)::int AS n FROM escrow_transfer_requests WHERE idempotency_key LIKE 'disb-%' AND created_at > CURRENT_TIMESTAMP - INTERVAL '1 minute' AND beneficiary_name = $1;`, [`BORROWER-${(await db.query('SELECT borrower_id FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0].borrower_id}`])).rows[0].n;
      check('65C.2 production environment: execution is blocked (423) and no money movement is attempted',
        exe?.status === 423 && after?.status === 'APPROVED' && !after?.utr_number && ag?.status === 'PRE_DISBURSEMENT_READY' && esc === 0,
        { status: exe?.status, code: exe?.json?.code, disbursement: after?.status, agreement: ag?.status, escrowRows: esc });
      check('65C.3 production environment: no repayment schedule before disbursement', schedErr.startsWith('SCHEDULE_REQUIRES_DISBURSEMENT'), schedErr);
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65C ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65C lock suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
