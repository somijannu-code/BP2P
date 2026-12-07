// Phase 65D: lender pay-in to the Lenders' Escrow Account — live lock, T+1 refund sweep, masking.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { openFundingCallViaApi } from '../../scripts/uat/funding-flow';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { runLenderPayinSweepJob, LENDER_PAYIN_SWEEP_JOB } from '../../src/lib/jobs/lender-payin-sweep-job';
import { LenderPayinService, addDays } from '../../src/lib/funding/payin-service';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { maskAccountNumber } from '../../src/lib/escrow/mask';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65LenderPayinTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65D: Lender pay-in, T+1 refund sweep, escrow account masking');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65D ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  check('65D.1 masking helper keeps only the last four digits',
    maskAccountNumber('50100012345678') === 'XXXX-XXXX-5678' && maskAccountNumber('XXXX-XXXX-5678') === 'XXXX-XXXX-5678');

  const r = await runPhase60AgreementUat({
    label: 'phase65d-payin', tagPrefix: 'p65d',
    onReady: async (ctx) => {
      const { db, rec, lenders, maker, agreementId } = ctx;
      const today = istBusinessDate();
      const { fundingCallId, payinIds } = await openFundingCallViaApi(ctx);
      const payPath = (id: string) => `/api/v1/lender/payins/${id}/pay`;

      // Live lock: in production a lender pay-in is refused and nothing changes.
      const saved = process.env.FINANCIAL_ENVIRONMENT;
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      let live: any;
      try { live = await call(payPayin, payPath(payinIds[1]), lenders[1].token, {}, { id: payinIds[1] }); }
      finally { if (saved === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = saved; }
      const afterLive = (await db.query('SELECT status FROM p2p_lender_payins WHERE id = $1;', [payinIds[1]])).rows[0];
      check('65D.2 production: lender pay-in blocked (423), pay-in still awaiting funds', live?.status === 423 && afterLive?.status === 'AWAITING_FUNDS', { status: live?.status, code: live?.json?.code, payin: afterLive?.status });

      // Lender 1 pays; lender 2 does not. Partly funded → no disbursement.
      const p1 = await call(payPayin, payPath(payinIds[0]), lenders[0].token, {}, { id: payinIds[0] });
      const disb = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-partial` });
      check('65D.3 partly funded loan cannot be disbursed', p1.status === 201 && disb.status === 409 && disb.json?.code === 'FUNDING_NOT_RECEIVED', { pay: p1.status, disb: disb.status, code: disb.json?.code });

      // Simulate the passage of time: lender 1's money arrived yesterday (T), so today is T+1;
      // the pay-by date was yesterday. Only RECEIVED/OPEN rows (not terminal) are back-dated.
      const yesterday = addDays(today, -1);
      await db.query(`UPDATE p2p_lender_payins SET received_on = $2, must_clear_by = $3 WHERE id = $1;`, [payinIds[0], yesterday, today]);
      await db.query(`UPDATE p2p_funding_calls SET pay_by_date = $2 WHERE id = $1;`, [fundingCallId, yesterday]);

      const job = await runLenderPayinSweepJob({ businessDate: today, host: 'phase65d-test' });
      const payins = (await db.query('SELECT id, status, refunded_on, refund_escrow_request_uuid, amount_paise FROM p2p_lender_payins WHERE funding_call_id = $1 ORDER BY id;', [fundingCallId])).rows;
      const fc = (await db.query('SELECT status FROM p2p_funding_calls WHERE id = $1;', [fundingCallId])).rows[0];
      const p1Row = payins.find((x: any) => String(x.id) === payinIds[0]);
      const p2Row = payins.find((x: any) => String(x.id) === payinIds[1]);
      const refundedOn = p1Row?.refunded_on instanceof Date ? p1Row.refunded_on.toISOString().slice(0, 10) : String(p1Row?.refunded_on || '').slice(0, 10);
      check('65D.4 T+1 sweep: call expired, unpaid pay-in expired, received pay-in refunded on time',
        job.outcome === 'SUCCEEDED' && fc?.status === 'EXPIRED' && p2Row?.status === 'EXPIRED' && p1Row?.status === 'REFUNDED' && refundedOn === today
          && (job as any).summary?.refunded === 1 && (job as any).summary?.t1Breaches === 0,
        { job, call: fc?.status, p1: p1Row?.status, p2: p2Row?.status, refundedOn });

      const esc = (await db.query('SELECT transfer_type, beneficiary_account, amount_paise, status FROM escrow_transfer_requests WHERE request_uuid = $1;', [p1Row?.refund_escrow_request_uuid])).rows[0];
      check('65D.5 refund goes to the lender (masked own account) from the Lenders\' escrow, exact amount',
        esc?.transfer_type === 'LENDER_CAPITAL_REFUND' && esc?.status === 'SUCCESS' && /^X/.test(String(esc?.beneficiary_account)) && String(esc?.amount_paise) === String(p1Row?.amount_paise),
        { type: esc?.transfer_type, status: esc?.status, masked: /^X/.test(String(esc?.beneficiary_account)) });

      const refGl = (await db.query(`SELECT e.environment, l.account_code, l.direction, l.amount_paise FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id
                                       WHERE e.idempotency_key = $1 ORDER BY l.id;`, [`payin-ref-${(await db.query('SELECT payin_uuid FROM p2p_lender_payins WHERE id = $1;', [payinIds[0]])).rows[0].payin_uuid}`])).rows;
      check('65D.5b refund is posted to the ledger: Dr 2001 / Cr 1001 for the refunded amount',
        refGl.length === 2 && refGl.some((l: any) => l.account_code === '2001' && l.direction === 'DEBIT' && String(l.amount_paise) === String(p1Row?.amount_paise))
          && refGl.some((l: any) => l.account_code === '1001' && l.direction === 'CREDIT') && refGl[0].environment === 'SANDBOX', { refGl });

      const again = await runLenderPayinSweepJob({ businessDate: today, host: 'phase65d-test' });
      const direct = await LenderPayinService.sweep({ asOf: today });
      const refunds = (await db.query(`SELECT COUNT(*)::int AS n FROM escrow_transfer_requests WHERE idempotency_key LIKE 'payin-refund-%' AND request_uuid = $1;`, [p1Row?.refund_escrow_request_uuid])).rows[0].n;
      check('65D.6 sweep is idempotent: one run per day, no double refund', again.outcome === 'ALREADY_SUCCEEDED' && direct.refunded === 0 && refunds === 1, { again: again.outcome, direct, refunds });

      const late = await call(payPayin, payPath(payinIds[1]), lenders[1].token, {}, { id: payinIds[1] });
      let mutable = true;
      try { await db.query(`UPDATE p2p_lender_payins SET amount_paise = 1 WHERE id = $1;`, [payinIds[0]]); } catch { mutable = false; }
      check('65D.7 expired pay-in cannot be paid; refunded pay-in is immutable', late.status === 409 && !mutable, { late: late.status, code: late.json?.code });

      let plaintextRejected = false;
      try {
        await db.query(`INSERT INTO escrow_transfer_requests (request_uuid, transfer_type, source_escrow_account_id, beneficiary_name, beneficiary_account, beneficiary_ifsc, amount_paise, status, idempotency_key, environment)
                        VALUES (gen_random_uuid()::text, 'LENDER_CAPITAL_REFUND', 1, 'X', '50100012345678', 'HDFC0000123', 100, 'CREATED', $1, 'sandbox');`, [`p65d-plain-${Date.now()}`]);
      } catch { plaintextRejected = true; }
      check('65D.8 database refuses a full (unmasked) account number in escrow transfer records', plaintextRejected);

      const futureRefused = await LenderPayinService.sweep({ asOf: addDays(today, 1) }).then(() => false, (e) => String(e.message).startsWith('FUTURE_BUSINESS_DATE_REFUSED'));
      const jobRow = (await db.query('SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;', [LENDER_PAYIN_SWEEP_JOB, today])).rows[0];
      check('65D.9 sweep refuses future dates; run recorded in scheduled_job_runs', futureRefused && jobRow?.status === 'SUCCEEDED', { futureRefused, run: jobRow?.status });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65D ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65D pay-in suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
