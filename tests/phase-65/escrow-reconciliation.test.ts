// Phase 65H: escrow reconciliation — statement import, matching, maker-checker resolution of exceptions,
// settlement of UNKNOWN transfers only from bank evidence.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as importStatement } from '../../src/app/api/v1/operations/reconciliation/statements/route';
import { POST as sandboxStatement } from '../../src/app/api/v1/operations/reconciliation/sandbox-statement/route';
import { POST as runRecon } from '../../src/app/api/v1/operations/reconciliation/runs/route';
import { GET as getRun } from '../../src/app/api/v1/operations/reconciliation/runs/[id]/route';
import { POST as propose } from '../../src/app/api/v1/operations/reconciliation/items/[id]/propose/route';
import { POST as approve } from '../../src/app/api/v1/operations/reconciliation/items/[id]/approve/route';
import { POST as reject } from '../../src/app/api/v1/operations/reconciliation/items/[id]/reject/route';
import { SandboxEscrowProvider } from '../../src/lib/escrow/sandbox-provider';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65EscrowReconciliationTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65H: Escrow reconciliation');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65H ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65h-recon', tagPrefix: 'p65h',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const today = istBusinessDate();
      const acct = '1';
      const R = '/api/v1/operations/reconciliation';
      const { payinIds } = await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-rc` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'recon test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      const disb = (await db.query('SELECT disbursement_uuid FROM p2p_disbursements WHERE id = $1;', [dId])).rows[0];
      const disbTransfer = (await db.query(`SELECT id FROM escrow_transfer_requests WHERE idempotency_key = $1;`, [`disb-${disb?.disbursement_uuid}`])).rows[0];

      // Two transfers whose bank status is UNKNOWN (sandbox IFSC trigger): one the bank processed, one it did not.
      const esc = new SandboxEscrowProvider();
      const mk = (n: number, amt: bigint) => esc.initiateTransfer({ transferType: 'FEE_SWEEP', sourceAccountId: 1n, beneficiaryName: 'PLATFORM-OPS', beneficiaryAccount: 'XXXX-XXXX-0001', beneficiaryIfsc: 'UNKN0000000', amountPaise: amt, idempotencyKey: `p65h-unk${n}-${rec.tag}` });
      const u1 = await mk(1, 12345n);
      const u2 = await mk(2, 6789n);
      const u1Id = String((await db.query('SELECT id FROM escrow_transfer_requests WHERE request_uuid = $1;', [u1.requestUuid])).rows[0].id);
      const u2Id = String((await db.query('SELECT id FROM escrow_transfer_requests WHERE request_uuid = $1;', [u2.requestUuid])).rows[0].id);
      check('65H.1 setup: two transfers with bank status UNKNOWN', u1.status === 'UNKNOWN' && u2.status === 'UNKNOWN', { u1: u1.status, u2: u2.status });

      const byBorrower = await call(runRecon, `${R}/runs`, borrower.token, { escrowAccountId: acct, businessDate: today });
      const byLender = await call(sandboxStatement, `${R}/sandbox-statement`, lenders[0].token, { escrowAccountId: acct, statementDate: today });
      check('65H.2 customers cannot import statements or run reconciliation', byBorrower.status === 403 && byLender.status === 403, { borrower: byBorrower.status, lender: byLender.status });

      const st = await call(sandboxStatement, `${R}/sandbox-statement`, maker.token, { escrowAccountId: acct, statementDate: today, omitRefs: [u2.utrNumber] });
      const st2 = await call(sandboxStatement, `${R}/sandbox-statement`, maker.token, { escrowAccountId: acct, statementDate: today, omitRefs: [u2.utrNumber] });
      check('65H.3 sandbox statement imported; re-import skips duplicates', st.status === 201 && st.json?.linesInserted > 0 && st2.status === 201 && st2.json?.linesInserted === 0 && st2.json?.linesDuplicate === st.json?.linesReceived,
        { first: st.json, second: st2.json });

      const run = await call(runRecon, `${R}/runs`, checker.token, { escrowAccountId: acct, businessDate: today });
      const runId = String(run.json?.run?.id ?? '');
      const got = await call(getRun, `${R}/runs/${runId}`, checker.token, undefined, { id: runId });
      const items: any[] = got.json?.items || [];
      const payinRefs = (await db.query('SELECT receipt_utr FROM p2p_lender_payins WHERE id = ANY($1::bigint[]);', [payinIds])).rows.map((x: any) => x.receipt_utr);
      const ours = items.filter((x) => payinRefs.includes(x.bank_reference) || (x.app_ref_type === 'TRANSFER' && String(x.app_ref_id) === String(disbTransfer?.id)));
      check('65H.4 lender pay-ins (credits) and the disbursement (debit) are matched to the statement',
        run.status === 201 && ours.length === 3 && ours.every((x) => x.kind === 'MATCHED' && x.resolution_status === 'NOT_REQUIRED')
          && ours.filter((x) => x.direction === 'CREDIT').length === 2, { status: run.status, ours: ours.map((x) => [x.kind, x.direction]) });
      const i1 = items.find((x) => x.app_ref_type === 'TRANSFER' && String(x.app_ref_id) === u1Id);
      const i2 = items.find((x) => x.app_ref_type === 'TRANSFER' && String(x.app_ref_id) === u2Id);
      check('65H.5 UNKNOWN transfer seen by the bank → UNKNOWN_STATUS_IN_BANK; one not seen → MISSING_IN_BANK',
        i1?.kind === 'UNKNOWN_STATUS_IN_BANK' && !!i1?.statement_line_id && i2?.kind === 'MISSING_IN_BANK' && i1?.resolution_status === 'OPEN', { i1: i1?.kind, i2: i2?.kind });

      const P = (id: string) => `${R}/items/${id}/propose`;
      const A = (id: string) => `${R}/items/${id}/approve`;
      const accept = await call(propose, P(i1.id), maker.token, { action: 'ACCEPT_WITH_EXPLANATION', notes: 'trying to just accept it' }, { id: String(i1.id) });
      const lenderProp = await call(propose, P(i1.id), lenders[0].token, { action: 'MARK_TRANSFER_SUCCESS', notes: 'lender trying to settle' }, { id: String(i1.id) });
      const pr1 = await call(propose, P(i1.id), maker.token, { action: 'MARK_TRANSFER_SUCCESS', notes: 'Bank statement shows the debit with this UTR' }, { id: String(i1.id) });
      const makerApprove = await call(approve, A(i1.id), maker.token, { notes: 'self approval' }, { id: String(i1.id) });
      const shortNotes = await call(approve, A(i1.id), checker.token, { notes: 'ok' }, { id: String(i1.id) });
      check('65H.6 unknown transfer must be settled from evidence; maker proposes, cannot approve; notes required',
        accept.status === 409 && lenderProp.status === 403 && pr1.status === 200 && pr1.json?.item?.resolution_status === 'PROPOSED' && makerApprove.status === 403 && shortNotes.status === 400,
        { accept: accept.status, lender: lenderProp.status, propose: pr1.status, makerApprove: makerApprove.status, short: shortNotes.status });
      const ap1 = await call(approve, A(i1.id), checker.token, { notes: 'Verified debit on statement' }, { id: String(i1.id) });
      const t1 = (await db.query('SELECT status, status_resolved_by_recon_item_id FROM escrow_transfer_requests WHERE id = $1;', [u1Id])).rows[0];
      const again = await call(approve, A(i1.id), checker.token, { notes: 'approve twice' }, { id: String(i1.id) });
      let mutable = true;
      try { await db.query(`UPDATE escrow_recon_items SET resolved_notes = 'edited' WHERE id = $1;`, [i1.id]); } catch { mutable = false; }
      check('65H.7 checker approval settles the transfer as SUCCESS, linked to the item; resolved item is final',
        ap1.status === 200 && t1?.status === 'SUCCESS' && String(t1?.status_resolved_by_recon_item_id) === String(i1.id) && again.status === 409 && !mutable,
        { approve: ap1.status, transfer: t1, again: again.status });

      const wrong = await call(propose, P(i2.id), maker.token, { action: 'MARK_TRANSFER_SUCCESS', notes: 'no bank evidence for this one' }, { id: String(i2.id) });
      const pr2 = await call(propose, P(i2.id), maker.token, { action: 'MARK_TRANSFER_FAILED', notes: 'Not on the bank statement; bank confirms rejection' }, { id: String(i2.id) });
      const rj = await call(reject, `${R}/items/${i2.id}/reject`, checker.token, { notes: 'attach bank confirmation first' }, { id: String(i2.id) });
      const pr2b = await call(propose, P(i2.id), maker.token, { action: 'MARK_TRANSFER_FAILED', notes: 'Bank confirmation attached: transfer rejected' }, { id: String(i2.id) });
      const ap2 = await call(approve, A(i2.id), checker.token, { notes: 'Bank confirmation verified' }, { id: String(i2.id) });
      const t2 = (await db.query('SELECT status, failure_reason FROM escrow_transfer_requests WHERE id = $1;', [u2Id])).rows[0];
      check('65H.8 transfer absent from the bank: SUCCESS refused; FAILED proposal can be returned, re-proposed and approved',
        wrong.status === 409 && pr2.status === 200 && rj.status === 200 && rj.json?.item?.resolution_status === 'OPEN' && pr2b.status === 200 && ap2.status === 200 && t2?.status === 'FAILED',
        { wrong: wrong.status, propose: pr2.status, reject: rj.status, repropose: pr2b.status, approve: ap2.status, transfer: t2?.status });

      // Bank file with a credit the platform does not know about, and malformed files.
      const lastBal = (await db.query(`SELECT balance_paise FROM escrow_statement_lines WHERE escrow_account_id = 1 ORDER BY value_date DESC, id DESC LIMIT 1;`)).rows[0].balance_paise;
      const stray = `STRAY-${rec.tag}`;
      const good = await call(importStatement, `${R}/statements`, maker.token, { escrowAccountId: acct, statementDate: today, lines: [
        { refNumber: stray, valueDate: today, narration: 'UNIDENTIFIED NEFT CR', debitPaise: '0', creditPaise: '50000', balancePaise: (BigInt(lastBal) + 50000n).toString() },
      ] });
      const broken = await call(importStatement, `${R}/statements`, maker.token, { escrowAccountId: acct, statementDate: today, lines: [
        { refNumber: `${stray}-A`, valueDate: today, narration: 'x', debitPaise: '0', creditPaise: '100', balancePaise: '1000' },
        { refNumber: `${stray}-B`, valueDate: today, narration: 'x', debitPaise: '0', creditPaise: '100', balancePaise: '5000' },
      ] });
      const both = await call(importStatement, `${R}/statements`, maker.token, { escrowAccountId: acct, statementDate: today, lines: [
        { refNumber: `${stray}-C`, valueDate: today, narration: 'x', debitPaise: '100', creditPaise: '100', balancePaise: '1000' },
      ] });
      const run2 = await call(runRecon, `${R}/runs`, maker.token, { escrowAccountId: acct, businessDate: today });
      const got2 = await call(getRun, `${R}/runs/${run2.json?.run?.id}`, maker.token, undefined, { id: String(run2.json?.run?.id) });
      const strayItem = (got2.json?.items || []).find((x: any) => x.bank_reference === stray);
      check('65H.9 unknown bank credit → MISSING_IN_APP; broken running balance and two-sided lines refused; runs numbered',
        good.status === 201 && broken.status === 400 && /BALANCE_BREAK/.test(broken.json?.code || '') && both.status === 400
          && strayItem?.kind === 'MISSING_IN_APP' && strayItem?.direction === 'CREDIT' && Number(run2.json?.run?.run_number) === Number(run.json?.run?.run_number) + 1,
        { good: good.status, broken: [broken.status, broken.json?.code], both: both.status, stray: strayItem?.kind, runs: [run.json?.run?.run_number, run2.json?.run?.run_number] });

      const saved = process.env.FINANCIAL_ENVIRONMENT;
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      let prod: any;
      try { prod = await call(sandboxStatement, `${R}/sandbox-statement`, maker.token, { escrowAccountId: acct, statementDate: today }); }
      finally { if (saved === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = saved; }
      check('65H.10 statement simulator refused in production (423)', prod?.status === 423, { status: prod?.status, code: prod?.json?.code });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65H ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65H reconciliation suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
