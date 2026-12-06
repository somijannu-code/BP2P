// Phase 65F: Disbursement Desk read model + access; readiness page no longer pre-fills maker/checker notes.
import fs from 'fs';
import path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { openFundingCallViaApi } from '../../scripts/uat/funding-flow';
import { GET as desk } from '../../src/app/api/v1/operations/disbursement-desk/route';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65DisbursementDeskTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65F: Disbursement Desk');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65F ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const page = fs.readFileSync(path.resolve(__dirname, '../../src/app/admin/disbursement-readiness/page.tsx'), 'utf8');
  check('65F.1 readiness page has no pre-filled maker/checker notes and sends valid outcomes + snapshot hash',
    !/Funding completeness & participant KYC verified|Independent Checker approved formation readiness|APPROVE_FORMATION'|APPROVE_READY_FOR_AGREEMENT/.test(page)
      && /RECOMMEND_FORMATION/.test(page) && /expectedSnapshotHash/.test(page));

  const r = await runPhase60AgreementUat({
    label: 'phase65f-desk', tagPrefix: 'p65f',
    onReady: async (ctx) => {
      const { rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const deskPath = '/api/v1/operations/disbursement-desk';
      const rowOf = async () => {
        const res = await call(desk, deskPath, maker.token);
        return { status: res.status, body: res.json, row: (res.json?.rows || []).find((x: any) => x.agreementId === String(agreementId)) };
      };

      const anon = await call(desk, deskPath, null);
      const byBorrower = await call(desk, deskPath, borrower.token);
      const byLender = await call(desk, deskPath, lenders[0].token);
      const byChecker = await call(desk, deskPath, checker.token);
      check('65F.2 desk: operations only (anonymous 401, customers 403, checker sees role)',
        anon.status === 401 && byBorrower.status === 403 && byLender.status === 403 && byChecker.status === 200 && byChecker.json?.viewerRole === 'OPERATIONS_CHECKER',
        { anon: anon.status, borrower: byBorrower.status, lender: byLender.status, checker: byChecker.status });

      const s0 = await rowOf();
      const { payinIds } = await openFundingCallViaApi(ctx);
      const s1 = await rowOf();
      for (let i = 0; i < lenders.length; i++) await call(payPayin, `/api/v1/lender/payins/${payinIds[i]}/pay`, lenders[i].token, {}, { id: payinIds[i] });
      const s2 = await rowOf();
      const req = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-desk` });
      const id = String(req.json?.disbursement?.id ?? '');
      const s3 = await rowOf();
      await call(approveDisbursement, `/api/v1/operations/disbursements/${id}/approve`, checker.token, { notes: 'desk test checker approval' }, { id });
      const s4 = await rowOf();
      await call(executeDisbursement, `/api/v1/operations/disbursements/${id}/execute`, checker.token, {}, { id });
      const s5 = await rowOf();
      const stages = [s0, s1, s2, s3, s4, s5].map((s) => s.row?.stage);
      check('65F.3 desk shows the correct next step at every stage',
        stages.join(',') === 'OPEN_FUNDING_CALL,AWAITING_LENDER_PAYMENTS,REQUEST_DISBURSEMENT,AWAITING_CHECKER_APPROVAL,READY_TO_EXECUTE,DISBURSED', { stages });
      check('65F.4 desk shows funding progress, T+1 deadline and settlement details',
        s1.row?.fundingCall?.paid === 0 && s1.row?.fundingCall?.total === 2 && s2.row?.fundingCall?.paid === 2 && !!s2.row?.fundingCall?.mustClearBy
          && s5.row?.disbursement?.status === 'SETTLED' && !!s5.row?.disbursement?.valueDate && !!s5.row?.disbursement?.utr,
        { s1: s1.row?.fundingCall, s2: s2.row?.fundingCall, s5: s5.row?.disbursement });

      const text = JSON.stringify(s5.body);
      check('65F.5 desk exposes no full account numbers or PAN', !/50100087654321|50100012345678/.test(text) && !/[A-Z]{5}[0-9]{4}[A-Z]/.test(text) && /XXXX/.test(text));
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65F ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65F desk suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
