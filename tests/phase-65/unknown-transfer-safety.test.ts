// Phase 65I: safety around disbursement transfers whose bank status is UNKNOWN.
//  - cannot be cancelled while money may have left;
//  - the T+1 sweep never refunds lenders while such a transfer is unresolved (no double payout);
//  - after reconciliation confirms the transfer, re-execution settles with the BANK's value date and
//    the T+1 check uses that date (not the day the operator re-runs it).
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as cancelDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/cancel/route';
import { POST as sandboxStatement } from '../../src/app/api/v1/operations/reconciliation/sandbox-statement/route';
import { POST as runRecon } from '../../src/app/api/v1/operations/reconciliation/runs/route';
import { GET as getRun } from '../../src/app/api/v1/operations/reconciliation/runs/[id]/route';
import { POST as propose } from '../../src/app/api/v1/operations/reconciliation/items/[id]/propose/route';
import { POST as approve } from '../../src/app/api/v1/operations/reconciliation/items/[id]/approve/route';
import { LenderPayinService, addDays } from '../../src/lib/funding/payin-service';
import { istBusinessDate, addCalendarMonths } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const day = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

export async function runPhase65UnknownTransferSafetyTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65I: Unknown-status disbursement transfer safety');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65I ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65i-unknown', tagPrefix: 'p65i',
    onReady: async (ctx) => {
      const { db, rec, maker, checker, agreementId } = ctx;
      const today = istBusinessDate();
      const yesterday = addDays(today, -1);
      const twoDaysAgo = addDays(today, -2);
      const { fundingCallId, payinIds } = await fundAgreementViaApi(ctx);
      // Sandbox trigger: the borrower's (verified) bank IFSC makes the sandbox escrow answer UNKNOWN.
      const borrowerId = (await db.query('SELECT borrower_id FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0].borrower_id;
      await db.query(`UPDATE verification_cases SET normalized_result = jsonb_set(normalized_result, '{ifscCode}', '"UNKN0000000"')
                       WHERE participant_id = $1 AND verification_type = 'BANK_ACCOUNT' AND status = 'VERIFIED';`, [borrowerId]);

      const base = '/api/v1/operations/disbursements';
      const req = await call(requestDisbursement, base, maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-unk` });
      const id = String(req.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `${base}/${id}/approve`, checker.token, { notes: 'approval before unknown transfer' }, { id });
      const exe = await call(executeDisbursement, `${base}/${id}/execute`, checker.token, {}, { id });
      const d1 = (await db.query('SELECT status, escrow_request_uuid, disbursement_uuid FROM p2p_disbursements WHERE id = $1;', [id])).rows[0];
      const t = (await db.query('SELECT id, status FROM escrow_transfer_requests WHERE request_uuid = $1;', [d1?.escrow_request_uuid])).rows[0];
      check('65I.1 bank answers UNKNOWN: 502 with a clear "status unknown — reconcile" code; disbursement stays APPROVED', exe.status === 502 && exe.json?.code === 'DISBURSEMENT_TRANSFER_STATUS_UNKNOWN' && d1?.status === 'APPROVED' && t?.status === 'UNKNOWN',
        { status: exe.status, disbursement: d1?.status, transfer: t?.status });

      const cancel = await call(cancelDisbursement, `${base}/${id}/cancel`, checker.token, { reason: 'trying to cancel an in-flight payout' }, { id });
      check('65I.2 cannot cancel while the transfer may have reached the borrower (409 TRANSFER_IN_FLIGHT)', cancel.status === 409 && cancel.json?.code === 'TRANSFER_IN_FLIGHT',
        { status: cancel.status, code: cancel.json?.code });

      // Time passes: lenders paid two days ago (T), so T+1 was yesterday; the bank in fact paid out yesterday.
      await db.query(`UPDATE p2p_lender_payins SET received_on = $2, must_clear_by = $3 WHERE id = ANY($1::bigint[]);`, [payinIds, twoDaysAgo, yesterday]);
      await db.query(`UPDATE escrow_transfer_requests SET created_at = created_at - INTERVAL '1 day' WHERE id = $1;`, [t.id]);
      const sweep = await LenderPayinService.sweep({ asOf: today });
      const afterSweep = (await db.query('SELECT status FROM p2p_lender_payins WHERE id = ANY($1::bigint[]);', [payinIds])).rows;
      const fc = (await db.query('SELECT status FROM p2p_funding_calls WHERE id = $1;', [fundingCallId])).rows[0];
      check('65I.3 T+1 sweep holds the refund (no double payout) and flags it', sweep.blockedByTransferInFlight >= 1 && afterSweep.every((x: any) => x.status === 'RECEIVED') && fc?.status === 'FUNDED',
        { sweep, payins: afterSweep.map((x: any) => x.status), call: fc?.status });

      // Reconcile yesterday: the bank statement shows the payout → checker settles the transfer as SUCCESS.
      const R = '/api/v1/operations/reconciliation';
      await call(sandboxStatement, `${R}/sandbox-statement`, maker.token, { escrowAccountId: '1', statementDate: yesterday });
      const run = await call(runRecon, `${R}/runs`, maker.token, { escrowAccountId: '1', businessDate: yesterday });
      const got = await call(getRun, `${R}/runs/${run.json?.run?.id}`, maker.token, undefined, { id: String(run.json?.run?.id) });
      const item = (got.json?.items || []).find((x: any) => x.app_ref_type === 'TRANSFER' && String(x.app_ref_id) === String(t.id));
      await call(propose, `${R}/items/${item?.id}/propose`, maker.token, { action: 'MARK_TRANSFER_SUCCESS', notes: 'Debit with this UTR on yesterday statement' }, { id: String(item?.id) });
      const ap = await call(approve, `${R}/items/${item?.id}/approve`, checker.token, { notes: 'verified on statement' }, { id: String(item?.id) });
      check('65I.4 reconciliation confirms the payout from the bank statement', item?.kind === 'UNKNOWN_STATUS_IN_BANK' && ap.status === 200, { item: item?.kind, approve: ap.status });

      const exe2 = await call(executeDisbursement, `${base}/${id}/execute`, checker.token, {}, { id });
      const d2 = (await db.query('SELECT status, value_date FROM p2p_disbursements WHERE id = $1;', [id])).rows[0];
      const inst = (await db.query(`SELECT i.due_date FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
                                     WHERE s.agreement_id = $1 ORDER BY i.installment_number LIMIT 1;`, [agreementId])).rows[0];
      const payins = (await db.query('SELECT status FROM p2p_lender_payins WHERE id = ANY($1::bigint[]);', [payinIds])).rows;
      check('65I.5 re-execution settles with the bank value date (yesterday), passes T+1 on that date, schedule anchored to it',
        exe2.status === 200 && d2?.status === 'SETTLED' && day(d2?.value_date) === yesterday && day(inst?.due_date) === addCalendarMonths(yesterday, 1)
          && payins.every((x: any) => x.status === 'ALLOCATED'),
        { status: exe2.status, code: exe2.json?.code, disbursement: d2?.status, valueDate: day(d2?.value_date), firstDue: day(inst?.due_date), payins: payins.map((x: any) => x.status) });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65I ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65I unknown-transfer suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
