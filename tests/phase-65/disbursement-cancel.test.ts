// Phase 65E: disbursement withdraw / reject / cancel — who may do what, reasons, immutability.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as cancelDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/cancel/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65DisbursementCancelTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65E: Disbursement withdraw / reject / cancel');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65E ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65e-cancel', tagPrefix: 'p65e',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const funding = await fundAgreementViaApi(ctx);
      const base = '/api/v1/operations/disbursements';
      const request = async (n: number) => {
        const res = await call(requestDisbursement, base, maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d${n}` });
        return String(res.json?.disbursement?.id ?? '');
      };
      const cancel = (id: string, token: string, reason: string) => call(cancelDisbursement, `${base}/${id}/cancel`, token, { reason }, { id });
      const approve = (id: string) => call(approveDisbursement, `${base}/${id}/approve`, checker.token, { notes: 'checker approval in cancel test' }, { id });

      // 1. REQUESTED: customers refused, short reason refused, requester withdraws.
      const d1 = await request(1);
      const byBorrower = await cancel(d1, borrower.token, 'borrower trying to cancel');
      const byLender = await cancel(d1, lenders[0].token, 'lender trying to cancel');
      const short = await cancel(d1, maker.token, 'too short');
      check('65E.1 customers cannot cancel; reason of ≥ 10 characters required', d1 !== '' && byBorrower.status === 403 && byLender.status === 403 && short.status === 400,
        { d1, borrower: byBorrower.status, lender: byLender.status, short: short.status });
      const w = await cancel(d1, maker.token, 'requested by mistake — wrong date');
      const wAgain = await cancel(d1, maker.token, 'requested by mistake — wrong date');
      const ev1 = (await db.query('SELECT event_type FROM p2p_disbursement_events WHERE disbursement_id = $1 ORDER BY id;', [d1])).rows.map((x: any) => x.event_type);
      check('65E.2 requester withdraws own request; repeat is idempotent; audited as WITHDRAWN',
        w.status === 200 && w.json?.disbursement?.status === 'CANCELLED' && wAgain.status === 200 && wAgain.json?.isExisting === true && ev1.join(',') === 'REQUESTED,WITHDRAWN',
        { status: w.status, again: wAgain.status, events: ev1 });

      // 2. A new request is allowed once the previous one is cancelled; checker rejects it.
      const d2 = await request(2);
      const rej = await cancel(d2, checker.token, 'checker rejects: bank details need re-check');
      const ev2 = (await db.query('SELECT event_type, actor_role FROM p2p_disbursement_events WHERE disbursement_id = $1 ORDER BY id;', [d2])).rows;
      check('65E.3 cancelled request frees the agreement; checker rejection audited as REJECTED',
        d2 !== '' && d2 !== d1 && rej.status === 200 && ev2.map((x: any) => x.event_type).join(',') === 'REQUESTED,REJECTED', { d2, status: rej.status, events: ev2 });

      // 3. APPROVED: maker cannot undo the checker's decision; checker can cancel.
      const d3 = await request(3);
      const a3 = await approve(d3);
      const makerCancel = await cancel(d3, maker.token, 'maker trying to undo an approval');
      const chkCancel = await cancel(d3, checker.token, 'lenders funds were returned under T+1');
      const row3 = (await db.query('SELECT status, cancelled_by_user_id, cancellation_reason, cancelled_at FROM p2p_disbursements WHERE id = $1;', [d3])).rows[0];
      check('65E.4 approved disbursement: maker refused (403), checker cancels with who/when/why recorded',
        a3.status === 200 && makerCancel.status === 403 && chkCancel.status === 200 && row3?.status === 'CANCELLED'
          && String(row3?.cancelled_by_user_id) === String(checker.authUserId) && !!row3?.cancelled_at && /T\+1/.test(String(row3?.cancellation_reason)),
        { approve: a3.status, maker: makerCancel.status, checker: chkCancel.status, row: row3?.status });

      const exeCancelled = await call(executeDisbursement, `${base}/${d3}/execute`, checker.token, {}, { id: d3 });
      const reApprove = await approve(d3);
      let mutable = true;
      try { await db.query(`UPDATE p2p_disbursements SET status = 'APPROVED' WHERE id = $1;`, [d3]); } catch { mutable = false; }
      check('65E.5 cancelled disbursement cannot be executed, re-approved or edited', exeCancelled.status === 409 && reApprove.status === 409 && !mutable,
        { execute: exeCancelled.status, approve: reApprove.status });

      // 4. Funding is untouched by cancellations; the loan can still be disbursed; settled cannot be cancelled.
      const fc = (await db.query('SELECT status FROM p2p_funding_calls WHERE id = $1;', [funding.fundingCallId])).rows[0];
      const noMoney = (await db.query(`SELECT COUNT(*)::int AS n FROM escrow_transfer_requests WHERE idempotency_key IN (SELECT 'disb-' || disbursement_uuid::text FROM p2p_disbursements WHERE id IN ($1, $2, $3));`, [d1, d2, d3])).rows[0].n;
      const d4 = await request(4);
      await approve(d4);
      const exe4 = await call(executeDisbursement, `${base}/${d4}/execute`, checker.token, {}, { id: d4 });
      const settledCancel = await cancel(d4, checker.token, 'trying to cancel after settlement');
      check('65E.6 cancellations move no money and keep the funding; loan still disburses; settled cannot be cancelled',
        fc?.status === 'FUNDED' && noMoney === 0 && exe4.status === 200 && exe4.json?.disbursement?.status === 'SETTLED' && settledCancel.status === 409,
        { call: fc?.status, transfers: noMoney, execute: exe4.status, settledCancel: settledCancel.status });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65E ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65E cancel suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
