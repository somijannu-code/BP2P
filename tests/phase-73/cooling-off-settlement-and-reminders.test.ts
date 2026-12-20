// =============================================================================
// Phase 73: settling a cooling-off exit (lenders paid back, EMIs cancelled, loan closed with NOC),
// and seeded checks that the daily reminders and overdue alerts reach the right people exactly once.
// Runs on the test database with synthetic sandbox participants; no real money moves.
// =============================================================================
import * as fs from 'fs';
import * as path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { openFundingCallViaApi } from '../../scripts/uat/funding-flow';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as postExit } from '../../src/app/api/v1/borrower/loans/[id]/cooling-off/route';
import { POST as reviewExit } from '../../src/app/api/v1/operations/cooling-off-exits/route';
import { recordCoolingOffPayment, splitCoolingOffPayment } from '../../src/lib/borrower/cooling-off';
import { runCustomerRemindersJob } from '../../src/lib/jobs/customer-reminders-job';
import { LifecycleHooks } from '../../src/lib/notifications/lifecycle-hooks';
import { P2pLoanClosureService } from '../../src/lib/servicing/p2p-closure';
import { listLenderLoans, lenderStatement } from '../../src/lib/lender/portfolio-service';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { addDays } from '../../src/lib/borrower/cooling-off';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase73SettlementTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 73: cooling-off settlement, seeded reminders and overdue alerts');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`73S ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Pure split logic ---------------------------------------------------------------------------
  const s1 = splitCoolingOffPayment([{ lenderId: '7', principalPaise: 100n }, { lenderId: '3', principalPaise: 100n }, { lenderId: '5', principalPaise: 100n }], 100n);
  check('73S.1 split: every lender gets their principal back; cost shares sum to the cost exactly (largest remainder, ties to lower id)',
    s1.reduce((a, l) => a + l.amountPaise, 0n) === 400n && s1.every((l) => l.principalPaise === 100n)
      && s1.find((l) => l.lenderId === '3')!.costPaise === 34n && s1.find((l) => l.lenderId === '5')!.costPaise === 33n && s1.find((l) => l.lenderId === '7')!.costPaise === 33n, s1);
  const s2 = splitCoolingOffPayment([{ lenderId: '1', principalPaise: 3_000_000n }, { lenderId: '2', principalPaise: 1_000_000n }], 9_863n);
  check('73S.2 split is pro rata to principal', s2[0].costPaise + s2[1].costPaise === 9_863n && s2[0].costPaise === 7_397n && s2[1].costPaise === 2_466n, s2);
  check('73S.3 split refuses a loan with no lender principal', (() => { try { splitCoolingOffPayment([], 10n); return false; } catch (e: any) { return /SETTLEMENT_RECONCILIATION_FAILED/.test(e.message); } })());

  // ---- Source guards ------------------------------------------------------------------------------
  const mig = read('src/db/migrations/061_cooling_off_settlement.sql');
  check('73S.4 migration 061: settlement states, maker≠checker, payouts sum rule per row, COOLING_OFF_EXIT closure type',
    /SETTLEMENT_PROPOSED/.test(mig) && /chk_cooling_off_settlement_sod/.test(mig) && /amount_paise = principal_paise \+ cost_paise/.test(mig)
      && /'NORMAL_MATURITY', 'COOLING_OFF_EXIT'/.test(mig) && !/DROP TABLE|DROP COLUMN/.test(mig));
  const svc = read('src/lib/borrower/cooling-off.ts');
  check('73S.5 settlement runs in one transaction, sandbox only, recomputes and reconciles to the paisa before paying',
    /blockLive\('settling a cooling-off exit'\)/.test(svc) && /SETTLEMENT_RECONCILIATION_FAILED/.test(svc) && /new SandboxEscrowProvider\(c\)/.test(svc)
      && /closure_type, maker_user_id/.test(svc) && /LifecycleHooks\.coolingOffSettled/.test(svc));
  const job = read('src/lib/jobs/daily-delinquency-job.ts');
  check('73S.6 the daily overdue job sends the lender alerts', /LifecycleHooks\.delinquencyNotices\(\)/.test(job));

  // ---- Live flow ----------------------------------------------------------------------------------
  let liveChecks = 0;
  const live = (name: string, ok: boolean, detail?: unknown) => { liveChecks++; check(name, ok, detail); };
  const keyCount = async (db: any, recipients: string[], key: string) =>
    Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id::text = ANY($1::text[]) AND event_key = $2;`, [recipients, key])).rows[0].n);
  // Past business dates unique to this run, so the once-per-day job claim is never taken already.
  const seed = Math.floor(Math.random() * 300);
  const D1 = addDays('2019-01-01', seed);
  const D2 = addDays('2019-01-01', seed + 31);

  const r = await runPhase60AgreementUat({
    label: 'phase73-settlement', tagPrefix: 'p73s',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const id = String(agreementId);
      const lenderIds = lenders.map((l) => String(l.participantId));

      // Pay-in reminder: the funding call is due on D1 (seeded), lenders have not paid yet.
      const { fundingCallId, payinIds } = await openFundingCallViaApi(ctx);
      const origPayBy = (await db.query(`SELECT pay_by_date FROM p2p_funding_calls WHERE id = $1;`, [fundingCallId])).rows[0].pay_by_date;
      await db.query(`UPDATE p2p_funding_calls SET pay_by_date = $2 WHERE id = $1;`, [fundingCallId, D1]);
      const j1 = await runCustomerRemindersJob({ businessDate: D1 });
      const j1again = await runCustomerRemindersJob({ businessDate: D1 });
      const payinKeys = await Promise.all(payinIds.map((p, i) => keyCount(db, [lenderIds[i]], `PAYIN_DUE_TODAY:payin:${p}:due-today`)));
      live('73S.7 reminders job: each lender gets one "pay-in due today"; the same day does not run twice',
        j1.outcome === 'SUCCEEDED' && payinKeys.every((n) => n === 1) && j1again.outcome === 'ALREADY_SUCCEEDED', { j1: j1.outcome, again: j1again.outcome, payinKeys });
      await LifecycleHooks.dueReminders(D1);
      const payinKeys2 = await Promise.all(payinIds.map((p, i) => keyCount(db, [lenderIds[i]], `PAYIN_DUE_TODAY:payin:${p}:due-today`)));
      live('73S.8 re-sending the same reminders creates nothing new', payinKeys2.every((n) => n === 1), payinKeys2);
      await db.query(`UPDATE p2p_funding_calls SET pay_by_date = $2 WHERE id = $1;`, [fundingCallId, origPayBy]);
      for (let i = 0; i < lenders.length; i++) {
        await call(payPayin, `/api/v1/lender/payins/${payinIds[i]}/pay`, lenders[i].token, { idempotencyKey: `uat-${rec.tag}-payin-${i}` }, { id: payinIds[i] });
      }
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 73 settlement test approval' }, { id: dId });
      const ex = await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      live('73S.9 loan disbursed (sandbox)', ex.status === 200 || ex.status === 201, { status: ex.status, error: ex.json?.error });

      // EMI reminders: instalment 2 due on D2, instalment 1 due three days later (seeded dates).
      const insts = (await db.query(`SELECT id, installment_number, due_date FROM p2p_repayment_installments WHERE agreement_id = $1 ORDER BY installment_number;`, [id])).rows;
      const i1 = insts[0]; const i2 = insts[1] || insts[0];
      const twoInsts = insts.length >= 2;
      if (twoInsts) {
        await db.query(`UPDATE p2p_repayment_installments SET due_date = $2 WHERE id = $1;`, [i1.id, addDays(D2, 3)]);
        await db.query(`UPDATE p2p_repayment_installments SET due_date = $2 WHERE id = $1;`, [i2.id, D2]);
      } else {
        await db.query(`UPDATE p2p_repayment_installments SET due_date = $2 WHERE id = $1;`, [i1.id, D2]);
      }
      const j2 = await runCustomerRemindersJob({ businessDate: D2 });
      await LifecycleHooks.dueReminders(D2);
      const today = await keyCount(db, [String(borrower.participantId)], `EMI_DUE_TODAY:installment:${i2.id}:due-today`);
      const soon = twoInsts ? await keyCount(db, [String(borrower.participantId)], `EMI_DUE_SOON:installment:${i1.id}:due-soon`) : 1;
      const lenderGotEmi = Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id::text = ANY($1::text[]) AND event_key LIKE 'EMI_DUE%';`, [lenderIds])).rows[0].n);
      live('73S.10 reminders job: borrower gets one "EMI due today" and one "EMI due in 3 days"; lenders get neither; a rerun adds none',
        j2.outcome === 'SUCCEEDED' && today === 1 && soon === 1 && lenderGotEmi === 0, { j2: j2.outcome, today, soon, lenderGotEmi, twoInsts });
      for (const x of insts) await db.query(`UPDATE p2p_repayment_installments SET due_date = $2 WHERE id = $1;`, [x.id, x.due_date]);

      // Overdue alerts: seed an overdue instalment through each stage.
      const setDpd = (dpd: number) => db.query(`UPDATE p2p_repayment_installments SET status = 'OVERDUE', dpd = $2 WHERE id = $1;`, [i1.id, dpd]);
      const stageKey = (stage: string) => `LOAN_OVERDUE:agreement:${id}:dpd-${stage}`;
      await setDpd(10);
      await LifecycleHooks.delinquencyNotices();
      await LifecycleHooks.delinquencyNotices();
      const st1 = await keyCount(db, lenderIds, stageKey('8-30'));
      const toBorrower = await keyCount(db, [String(borrower.participantId)], stageKey('8-30'));
      await setDpd(45);
      await LifecycleHooks.delinquencyNotices();
      const st2 = await keyCount(db, lenderIds, stageKey('31-60'));
      const st1after = await keyCount(db, lenderIds, stageKey('8-30'));
      await setDpd(95);
      await LifecycleHooks.delinquencyNotices();
      await LifecycleHooks.delinquencyNotices();
      const npa = await keyCount(db, lenderIds, `LOAN_NPA:agreement:${id}:npa`);
      live('73S.11 overdue alerts: each lender told once per stage (8–30, then 31–60), once at 90+ (NPA); the borrower gets none',
        st1 === lenders.length && st1after === lenders.length && st2 === lenders.length && npa === lenders.length && toBorrower === 0, { st1, st1after, st2, npa, toBorrower, lenders: lenders.length });
      await db.query(`UPDATE p2p_repayment_installments SET status = 'SCHEDULED', dpd = 0, dpd_bucket = 'NOT_DUE' WHERE id = $1;`, [i1.id]);

      // Cooling-off exit up to the recorded payment.
      const ask = await call(postExit, `/api/v1/borrower/loans/${id}/cooling-off`, borrower.token, { reason: 'Changed my mind' }, { id });
      const exitId = String(ask.json?.request?.id ?? '');
      const O = '/api/v1/operations/cooling-off-exits';
      await call(reviewExit, O, maker.token, { id: exitId, stage: 'MAKER', decision: 'RECOMMEND', notes: 'Within the window; amount checked.' });
      await call(reviewExit, O, checker.token, { id: exitId, stage: 'CHECKER', decision: 'APPROVE', notes: 'Second check done; borrower may repay.' });
      const early = await call(reviewExit, O, maker.token, { id: exitId, stage: 'SETTLE_PROPOSE', notes: 'Trying to settle before the payment.' });
      live('73S.12 settlement cannot be proposed before the borrower\'s payment is recorded (409)', early.status === 409, { status: early.status, error: early.json?.error });
      await recordCoolingOffPayment({ id: exitId, userId: maker.authUserId, reference: 'SBXUTR778899', notes: 'Sandbox exit repayment received.' }, db);

      const shortNote = await call(reviewExit, O, maker.token, { id: exitId, stage: 'SETTLE_PROPOSE', notes: 'ok' });
      const byChecker = await call(reviewExit, O, checker.token, { id: exitId, stage: 'SETTLE_PROPOSE', notes: 'Checker trying to propose.' });
      const prop = await call(reviewExit, O, maker.token, { id: exitId, stage: 'SETTLE_PROPOSE', notes: 'Payment received in full; pay lenders back.' });
      live('73S.13 propose: own note required (400), checker role cannot propose (403), maker proposes',
        shortNote.status === 400 && byChecker.status === 403 && prop.status === 200 && prop.json?.request?.status === 'SETTLEMENT_PROPOSED', { short: shortNote.status, byChecker: byChecker.status, prop: [prop.status, prop.json?.error] });
      const xRow = (await db.query(`SELECT * FROM p2p_cooling_off_exits WHERE id = $1;`, [exitId])).rows[0];
      const plan = (await db.query(`SELECT * FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1 ORDER BY lender_id;`, [exitId])).rows;
      const debits = (await db.query(`SELECT dl.lender_id, SUM(dl.amount_paise) AS p FROM p2p_disbursement_lender_debits dl JOIN p2p_disbursements d ON d.id = dl.disbursement_id
          WHERE d.agreement_id = $1 AND d.status = 'SETTLED' GROUP BY dl.lender_id;`, [id])).rows;
      const sum = plan.reduce((a: bigint, p: any) => a + BigInt(p.amount_paise), 0n);
      live('73S.14 plan: one line per lender, principal = what they disbursed, total = the recorded payment to the paisa',
        plan.length === lenders.length && sum === BigInt(xRow.total_payable_paise)
          && plan.every((p: any) => String(debits.find((d: any) => String(d.lender_id) === String(p.lender_id))?.p) === String(p.principal_paise)), { plan: plan.map((p: any) => [p.lender_id, p.principal_paise, p.cost_paise]), total: xRow.total_payable_paise });

      const self = await call(reviewExit, O, maker.token, { id: exitId, stage: 'SETTLE_DECIDE', decision: 'APPROVE', notes: 'Maker approving own settlement.' });
      live('73S.15 the settlement maker cannot approve it (403)', self.status === 403, { status: self.status, error: self.json?.error });

      // A plan that no longer reconciles is refused and nothing is paid.
      await db.query(`UPDATE p2p_cooling_off_lender_payouts SET cost_paise = cost_paise + 1, amount_paise = amount_paise + 1 WHERE id = $1;`, [plan[0].id]);
      const bad = await call(reviewExit, O, checker.token, { id: exitId, stage: 'SETTLE_DECIDE', decision: 'APPROVE', notes: 'Approving a tampered plan.' });
      const paidAfterBad = Number((await db.query(`SELECT COUNT(*)::int AS n FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1 AND status = 'PAID';`, [exitId])).rows[0].n);
      const schedAfterBad = (await db.query(`SELECT status FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [id])).rows[0]?.status;
      live('73S.16 a plan that does not reconcile is refused (422); nothing paid, loan still open', bad.status === 422 && paidAfterBad === 0 && schedAfterBad === 'ACTIVE',
        { status: bad.status, error: bad.json?.error, paidAfterBad, schedAfterBad });
      const back = await call(reviewExit, O, checker.token, { id: exitId, stage: 'SETTLE_DECIDE', decision: 'REJECT', notes: 'Sending back; plan must be redone.' });
      const prop2 = await call(reviewExit, O, maker.token, { id: exitId, stage: 'SETTLE_PROPOSE', notes: 'Re-proposed from the loan records.' });
      live('73S.17 checker sends it back (payment still recorded); maker proposes again', back.status === 200 && back.json?.request?.status === 'PAYMENT_RECORDED' && prop2.status === 200,
        { back: [back.status, back.json?.request?.status], prop2: prop2.status });

      const ok = await call(reviewExit, O, checker.token, { id: exitId, stage: 'SETTLE_DECIDE', decision: 'APPROVE', notes: 'Checked the plan against the payment.' });
      live('73S.18 a different checker approves: settled with a no-dues certificate number', ok.status === 200 && ok.json?.request?.status === 'SETTLED' && /^NOC-/.test(String(ok.json?.request?.nocNumber)),
        { status: ok.status, body: ok.json });
      const payouts = (await db.query(`SELECT * FROM p2p_cooling_off_lender_payouts WHERE exit_id = $1;`, [exitId])).rows;
      const transfers = Number((await db.query(`SELECT COUNT(*)::int AS n FROM escrow_transfer_requests WHERE idempotency_key LIKE 'cooloff-pay-%' AND idempotency_key = ANY($1::text[]);`,
        [payouts.map((p: any) => `cooloff-pay-${p.payout_uuid}`)])).rows[0].n);
      live('73S.19 every lender paid on the sandbox rail with a UTR; payouts sum to the payment',
        payouts.length === lenders.length && payouts.every((p: any) => p.status === 'PAID' && /^SBXUTR/.test(String(p.utr_number)) && p.mode === 'SANDBOX') && transfers === lenders.length
          && payouts.reduce((a: bigint, p: any) => a + BigInt(p.amount_paise), 0n) === BigInt(xRow.total_payable_paise), { payouts: payouts.map((p: any) => [p.status, p.utr_number]), transfers });
      const gl = (await db.query(
        `SELECT t.idempotency_key, SUM(CASE WHEN l.direction = 'DEBIT' THEN l.amount_paise ELSE 0 END) AS dr, SUM(CASE WHEN l.direction = 'CREDIT' THEN l.amount_paise ELSE 0 END) AS cr
           FROM journal_entries t JOIN journal_lines l ON l.entry_id = t.id
          WHERE t.idempotency_key = $1 OR t.idempotency_key = ANY($2::text[]) GROUP BY t.idempotency_key;`,
        [`cooloff-rcv-${exitId}`, payouts.map((p: any) => `cooloff-pay-${p.payout_uuid}`)]).catch((e: any) => ({ rows: [], error: e.message }))) as any;
      live('73S.20 ledger: the receipt and each payback are posted and balanced', gl.rows.length === lenders.length + 1 && gl.rows.every((g: any) => String(g.dr) === String(g.cr)),
        { rows: gl.rows, error: gl.error });
      const open = Number((await db.query(`SELECT COUNT(*)::int AS n FROM p2p_repayment_installments WHERE agreement_id = $1 AND status NOT IN ('PAID','WAIVED','CANCELLED');`, [id])).rows[0].n);
      const sched = (await db.query(`SELECT status FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [id])).rows[0]?.status;
      const closure = (await db.query(`SELECT * FROM p2p_loan_closures WHERE agreement_id = $1;`, [id])).rows[0];
      const nocs = await P2pLoanClosureService.nocsForBorrower(String(borrower.participantId));
      live('73S.21 remaining EMIs cancelled, schedule completed, loan closed as COOLING_OFF_EXIT; borrower sees the certificate',
        open === 0 && sched === 'COMPLETED' && closure?.status === 'CLOSED' && closure?.closure_type === 'COOLING_OFF_EXIT'
          && String(closure?.maker_user_id) === String(maker.authUserId) && String(closure?.checker_user_id) === String(checker.authUserId)
          && nocs.some((n: any) => n.agreementId === id && n.nocNumber === closure?.noc_number), { open, sched, closure: closure && [closure.status, closure.closure_type], nocs: nocs.length });
      const bNote = await keyCount(db, [String(borrower.participantId)], `BORROWER_COOLING_OFF_CLOSED:cooling-off:${exitId}`);
      const lNotes = await Promise.all(payouts.map((p: any) => keyCount(db, [String(p.lender_id)], `LENDER_COOLING_OFF_REPAID:cooling-off-payout:${p.id}`)));
      live('73S.22 borrower told the loan is closed; each lender told what was paid back', bNote === 1 && lNotes.every((n) => n === 1), { bNote, lNotes });
      const again = await call(reviewExit, O, checker.token, { id: exitId, stage: 'SETTLE_DECIDE', decision: 'APPROVE', notes: 'Approving the same settlement twice.' });
      const payoutsAgain = Number((await db.query(`SELECT COUNT(*)::int AS n FROM escrow_transfer_requests WHERE idempotency_key = ANY($1::text[]);`, [payouts.map((p: any) => `cooloff-pay-${p.payout_uuid}`)])).rows[0].n);
      live('73S.23 settling twice is refused (409) and pays nothing more', again.status === 409 && payoutsAgain === lenders.length, { status: again.status, error: again.json?.error, payoutsAgain });
      const pf = await listLenderLoans(db, lenderIds[0]);
      const mine = pf.closed.find((l: any) => l.agreementId === id);
      const mineP = payouts.find((p: any) => String(p.lender_id) === lenderIds[0]);
      const st = await lenderStatement(db, lenderIds[0], addDays(istBusinessDate(), -365), addDays(istBusinessDate(), 1));
      live('73S.24 lender portfolio shows the loan closed with principal and interest received; statement lists the payback',
        !!mine && mine.status === 'CLOSED' && mine.principalReceivedPaise === String(mineP?.principal_paise) && mine.interestReceivedPaise === String(mineP?.cost_paise)
          && st.some((e) => e.type === 'COOLING_OFF_PAYBACK' && e.moneyInPaise === String(mineP?.amount_paise)), { mine, mineP: mineP && [mineP.principal_paise, mineP.cost_paise] });
    },
  });
  check('73S.25 the live flow ran (all live checks executed)', liveChecks >= 18, { outcome: r.outcome, liveChecks });
  console.log(`\nPhase 73 settlement and reminders: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
