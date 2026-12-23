// =============================================================================
// Phase 61: Post-agreement servicing in sandbox — repayment schedule generation, access
// control, simulated EMI payments with pro-rata lender attribution, idempotent replay,
// checker-only reversal, dashboards and delinquency (DPD) evaluation.
// No real money moves: payments are SIMULATED events; collections/escrow/disbursement are locked.
// =============================================================================

import { runPhase60AgreementUat, ReadyAgreementContext, Phase60Result } from './phase60-agreement-flow';
import { call, createParticipantUser } from './uat-kit';
import { fundAgreementViaApi } from './funding-flow';
import { POST as generateSchedule } from '../../src/app/api/v1/servicing/schedules/generate/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { istBusinessDate, addCalendarMonths } from '../../src/lib/servicing/date-utils';
import { GET as getSchedule } from '../../src/app/api/v1/servicing/schedules/[id]/route';
import { POST as simulatePayment } from '../../src/app/api/v1/servicing/payments/simulate/route';
import { POST as reversePayment } from '../../src/app/api/v1/servicing/payments/[id]/reverse/route';
import { POST as evaluateDelinquency } from '../../src/app/api/v1/servicing/delinquency/evaluate/route';
import { GET as lenderDashboard } from '../../src/app/api/v1/servicing/lender/dashboard/route';
import { GET as borrowerDashboard } from '../../src/app/api/v1/servicing/borrower/dashboard/route';

const todayIst = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);

async function servicing(ctx: ReadyAgreementContext) {
  const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
  const genPath = '/api/v1/servicing/schedules/generate';

  // ---- Schedule generation: operations only --------------------------------------------------------
  const byBorrower = await call(generateSchedule, genPath, borrower.token, { agreementId });
  rec.step('SCHEDULE_GENERATION_REFUSED_FOR_BORROWER', byBorrower.status === 403, { status: byBorrower.status, code: byBorrower.json?.code });
  const byLender = await call(generateSchedule, genPath, lenders[0].token, { agreementId });
  rec.step('SCHEDULE_GENERATION_REFUSED_FOR_LENDER', byLender.status === 403, { status: byLender.status, code: byLender.json?.code });

  const early = await call(generateSchedule, genPath, maker.token, { agreementId });
  rec.step('SCHEDULE_REFUSED_BEFORE_DISBURSEMENT', early.status === 409 && early.json?.code === 'SCHEDULE_REQUIRES_DISBURSEMENT', { status: early.status, code: early.json?.code });

  // ---- Disbursement (Phase 65C): maker → independent checker → simulated escrow transfer ----------------------
  const dPath = '/api/v1/operations/disbursements';
  const idem = `uat-${rec.tag}-disb`;
  const byBorrowerDisb = await call(requestDisbursement, dPath, borrower.token, { agreementId, idempotencyKey: idem });
  rec.step('DISBURSEMENT_REQUEST_REFUSED_FOR_BORROWER', byBorrowerDisb.status === 403, { status: byBorrowerDisb.status });
  const unfunded = await call(requestDisbursement, dPath, maker.token, { agreementId, idempotencyKey: `${idem}-unfunded` });
  rec.step('DISBURSEMENT_REFUSED_BEFORE_LENDERS_PAY', unfunded.status === 409 && unfunded.json?.code === 'FUNDING_NOT_RECEIVED', { status: unfunded.status, code: unfunded.json?.code });
  // Phase 65D: each lender pays their own commitment into the Lenders' Escrow Account first.
  const funding = await fundAgreementViaApi(ctx);
  const dReq = await call(requestDisbursement, dPath, maker.token, { agreementId, idempotencyKey: idem, notes: `UAT ${rec.tag}: all parties accepted` });
  const disbId = String(dReq.json?.disbursement?.id ?? '');
  const dReplay = await call(requestDisbursement, dPath, maker.token, { agreementId, idempotencyKey: idem });
  rec.step('DISBURSEMENT_REQUESTED_IDEMPOTENT', dReq.status === 201 && dReq.json?.disbursement?.status === 'REQUESTED' && dReplay.status === 200 && String(dReplay.json?.disbursement?.id) === disbId,
    { status: dReq.status, replay: dReplay.status, error: dReq.json?.error });
  if (!disbId) throw new Error(`Disbursement request failed: ${dReq.json?.error || dReq.status}`);
  const second = await call(requestDisbursement, dPath, maker.token, { agreementId, idempotencyKey: `${idem}-2` });
  rec.step('SECOND_ACTIVE_DISBURSEMENT_REFUSED', second.status === 409, { status: second.status, code: second.json?.code });

  const aPath = `${dPath}/${disbId}/approve`;
  const makerApprove = await call(approveDisbursement, aPath, maker.token, { notes: 'maker self-approval attempt' }, { id: disbId });
  const noNotes = await call(approveDisbursement, aPath, checker.token, { notes: '' }, { id: disbId });
  const makerExecEarly = await call(executeDisbursement, `${dPath}/${disbId}/execute`, maker.token, {}, { id: disbId });
  const execBeforeApproval = await call(executeDisbursement, `${dPath}/${disbId}/execute`, checker.token, {}, { id: disbId });
  rec.step('DISBURSEMENT_CONTROLS_ENFORCED', makerApprove.status === 403 && noNotes.status === 400 && makerExecEarly.status === 403 && execBeforeApproval.status === 409,
    { makerApprove: makerApprove.status, noNotes: noNotes.status, makerExec: makerExecEarly.status, execBeforeApproval: execBeforeApproval.status });
  const appr = await call(approveDisbursement, aPath, checker.token, { notes: `UAT ${rec.tag}: checker verified readiness and bank` }, { id: disbId });
  rec.step('DISBURSEMENT_APPROVED_BY_CHECKER', appr.status === 200 && appr.json?.disbursement?.status === 'APPROVED', { status: appr.status, error: appr.json?.error });

  const exe = await call(executeDisbursement, `${dPath}/${disbId}/execute`, checker.token, {}, { id: disbId });
  const disb = (await db.query('SELECT * FROM p2p_disbursements WHERE id = $1;', [disbId])).rows[0];
  const agAfter = (await db.query('SELECT status, principal_amount_paise, origination_fee_paise FROM p2p_loan_agreements WHERE id = $1;', [agreementId])).rows[0];
  const valueDate = disb?.value_date instanceof Date ? disb.value_date.toISOString().slice(0, 10) : String(disb?.value_date || '').slice(0, 10);
  rec.step('DISBURSEMENT_SETTLED_AGREEMENT_DISBURSED', exe.status === 200 && disb?.status === 'SETTLED' && agAfter?.status === 'DISBURSED' && valueDate === istBusinessDate() && !!disb?.simulation_marker,
    { status: exe.status, disbursement: disb?.status, agreement: agAfter?.status, valueDate, error: exe.json?.error });
  const debits = (await db.query('SELECT amount_paise, funding_status FROM p2p_disbursement_lender_debits WHERE disbursement_id = $1;', [disbId])).rows;
  const debitSum = debits.reduce((a: bigint, r: any) => a + BigInt(r.amount_paise), 0n);
  rec.step('DISBURSEMENT_AMOUNTS_EXACT', BigInt(disb.net_amount_paise) === BigInt(agAfter.principal_amount_paise) - BigInt(agAfter.origination_fee_paise || 0)
    && debitSum === BigInt(agAfter.principal_amount_paise) && debits.length === 2 && debits.every((r: any) => r.funding_status === 'FUNDED'),
    { net: String(disb.net_amount_paise), principal: String(agAfter.principal_amount_paise), fee: String(agAfter.origination_fee_paise), debitSum: debitSum.toString(), debits: debits.length });
  const esc = (await db.query('SELECT beneficiary_account, amount_paise, status FROM escrow_transfer_requests WHERE idempotency_key = $1;', [`disb-${disb.disbursement_uuid}`])).rows[0];
  rec.step('ESCROW_TRANSFER_USES_MASKED_ACCOUNT_ONLY', esc?.status === 'SUCCESS' && /X{2,}|\*{2,}/.test(String(esc?.beneficiary_account)) && String(esc?.amount_paise) === String(disb.net_amount_paise),
    { status: esc?.status, maskedLooksMasked: /X{2,}|\*{2,}/.test(String(esc?.beneficiary_account)) });
  const exeReplay = await call(executeDisbursement, `${dPath}/${disbId}/execute`, checker.token, {}, { id: disbId });
  const events = (await db.query('SELECT event_type FROM p2p_disbursement_events WHERE disbursement_id = $1 ORDER BY id;', [disbId])).rows.map((r: any) => r.event_type);
  rec.step('DISBURSEMENT_EXECUTE_IDEMPOTENT_AND_AUDITED', exeReplay.status === 200 && exeReplay.json?.isExisting === true && events.join(',') === 'REQUESTED,APPROVED,SETTLED', { replay: exeReplay.status, events });
  let mutationBlocked = false;
  try { await db.query(`UPDATE p2p_disbursements SET net_amount_paise = 1, principal_paise = 1, fee_paise = 0 WHERE id = $1;`, [disbId]); } catch { mutationBlocked = true; }
  rec.step('SETTLED_DISBURSEMENT_IMMUTABLE', mutationBlocked);
  const payins = (await db.query('SELECT status, allocated_disbursement_id FROM p2p_lender_payins WHERE funding_call_id = $1;', [funding.fundingCallId])).rows;
  const fc = (await db.query('SELECT status, consumed_by_disbursement_id FROM p2p_funding_calls WHERE id = $1;', [funding.fundingCallId])).rows[0];
  rec.step('PAYINS_ALLOCATED_FUNDING_CALL_CONSUMED', payins.length === 2 && payins.every((r: any) => r.status === 'ALLOCATED' && String(r.allocated_disbursement_id) === disbId)
    && fc?.status === 'CONSUMED' && String(fc?.consumed_by_disbursement_id) === disbId, { payins: payins.map((r: any) => r.status), call: fc?.status });

  const gen = await call(generateSchedule, genPath, maker.token, { agreementId });
  const sched = (await db.query('SELECT * FROM p2p_repayment_schedules WHERE agreement_id = $1;', [agreementId])).rows[0];
  rec.step('SCHEDULE_CREATED_AT_DISBURSEMENT', gen.status === 200 && gen.json?.data?.isExisting === true && !!sched, { status: gen.status, totalInstallments: sched?.total_installments, error: gen.json?.error });
  if (!sched) throw new Error('No schedule generated');

  const inst = (await db.query('SELECT * FROM p2p_repayment_installments WHERE schedule_id = $1 ORDER BY installment_number;', [sched.id])).rows;
  const sumP = inst.reduce((a: bigint, r: any) => a + BigInt(r.scheduled_principal_paise), 0n);
  const sumI = inst.reduce((a: bigint, r: any) => a + BigInt(r.scheduled_interest_paise), 0n);
  const sumT = inst.reduce((a: bigint, r: any) => a + BigInt(r.total_installment_paise), 0n);
  const balanced =
    inst.length === 12 &&
    sumP === BigInt(sched.total_principal_paise) && sumP === 2000000n &&
    sumI === BigInt(sched.total_interest_paise) &&
    sumT === BigInt(sched.total_repayable_paise) &&
    BigInt(inst[inst.length - 1].closing_principal_paise) === 0n &&
    inst.every((r: any) => BigInt(r.scheduled_principal_paise) + BigInt(r.scheduled_interest_paise) === BigInt(r.total_installment_paise));
  rec.step('SCHEDULE_ARITHMETIC_EXACT_IN_PAISE', balanced, {
    installments: inst.length, principal: sumP.toString(), interest: sumI.toString(), repayable: sumT.toString(),
    firstDue: inst[0]?.due_date, lastClosing: inst[inst.length - 1]?.closing_principal_paise,
  });

  const firstDue = inst[0]?.due_date instanceof Date ? inst[0].due_date.toISOString().slice(0, 10) : String(inst[0]?.due_date || '').slice(0, 10);
  const lastDue = inst[inst.length - 1]?.due_date instanceof Date ? inst[inst.length - 1].due_date.toISOString().slice(0, 10) : String(inst[inst.length - 1]?.due_date || '').slice(0, 10);
  rec.step('SCHEDULE_ANCHORED_TO_VALUE_DATE', firstDue === addCalendarMonths(valueDate, 1) && lastDue === addCalendarMonths(valueDate, inst.length), { valueDate, firstDue, lastDue });

  const replay = await call(generateSchedule, genPath, maker.token, { agreementId });
  const count = (await db.query('SELECT COUNT(*)::int AS n FROM p2p_repayment_schedules WHERE agreement_id = $1;', [agreementId])).rows[0].n;
  rec.step('SCHEDULE_GENERATION_IDEMPOTENT', replay.status === 200 && count === 1, { status: replay.status, schedules: count });

  // ---- Who may view the schedule (BOLA). NB: this route is keyed by AGREEMENT id. ----------------------------
  const schedPath = `/api/v1/servicing/schedules/${agreementId}`;
  const vb = await call(getSchedule, schedPath, borrower.token, undefined, { id: agreementId });
  const vl = await call(getSchedule, schedPath, lenders[1].token, undefined, { id: agreementId });
  rec.step('SCHEDULE_VISIBLE_TO_BORROWER_AND_PARTICIPATING_LENDER', vb.status === 200 && vl.status === 200, { borrower: vb.status, lender: vl.status });
  const outsider = await createParticipantUser(db, rec, 'BORROWER', 'OUTSIDER');
  const vo = await call(getSchedule, schedPath, outsider.token, undefined, { id: agreementId });
  rec.step('SCHEDULE_HIDDEN_FROM_UNRELATED_CUSTOMER', vo.status === 403, { status: vo.status, code: vo.json?.code });
  const anon = await call(getSchedule, schedPath, null, undefined, { id: agreementId });
  rec.step('SCHEDULE_HIDDEN_FROM_ANONYMOUS', anon.status === 401, { status: anon.status });

  // ---- Payments: only operations may record; customers cannot self-credit ---------------------------------
  const payPath = '/api/v1/servicing/payments/simulate';
  const i1 = inst[0];
  const i2 = inst[1];
  const today = todayIst();
  const pay1 = {
    agreementId, installmentId: String(i1.id), amountPaise: String(i1.total_installment_paise), paymentDate: today,
    paymentReference: `SBX-${rec.tag}-EMI1`, idempotencyKey: `uat-${rec.tag}-emi1`, notes: 'UAT synthetic EMI 1',
  };
  const selfCredit = await call(simulatePayment, payPath, borrower.token, pay1);
  rec.step('BORROWER_CANNOT_RECORD_OWN_PAYMENT', selfCredit.status === 403, { status: selfCredit.status, code: selfCredit.json?.code });

  const p1 = await call(simulatePayment, payPath, maker.token, pay1);
  const ev1 = (await db.query(`SELECT * FROM p2p_simulated_payment_events WHERE idempotency_key = $1;`, [pay1.idempotencyKey])).rows;
  const i1After = (await db.query('SELECT status, outstanding_total_paise FROM p2p_repayment_installments WHERE id = $1;', [i1.id])).rows[0];
  rec.step('EMI_1_RECORDED_INSTALLMENT_PAID', p1.status === 201 && ev1.length === 1 && i1After?.status === 'PAID' && BigInt(i1After.outstanding_total_paise) === 0n, {
    status: p1.status, installment: i1After, simulationMarker: ev1[0]?.simulation_marker, error: p1.json?.error,
  });

  const attr = ev1[0] ? (await db.query(
    `SELECT lender_id, share_bps, principal_share_paise, interest_share_paise, total_attributed_paise FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1 ORDER BY lender_id;`,
    [ev1[0].id]
  )).rows : [];
  const attrSum = attr.reduce((a: bigint, r: any) => a + BigInt(r.total_attributed_paise), 0n);
  const shareSum = attr.reduce((a: number, r: any) => a + Number(r.share_bps), 0);
  rec.step('EMI_1_SPLIT_PRO_RATA_TO_LENDERS_EXACT', attr.length === 2 && shareSum === 10000 && attrSum === BigInt(i1.total_installment_paise)
    && attr.every((r: any) => BigInt(r.principal_share_paise) + BigInt(r.interest_share_paise) === BigInt(r.total_attributed_paise)), {
    lenders: attr.length, shareBps: attr.map((r: any) => r.share_bps), attributed: attrSum.toString(), emi: String(i1.total_installment_paise),
  });

  const p1Replay = await call(simulatePayment, payPath, maker.token, pay1);
  const ev1Count = (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_simulated_payment_events WHERE agreement_id = $1;`, [agreementId])).rows[0].n;
  rec.step('PAYMENT_REPLAY_IS_IDEMPOTENT', p1Replay.status === 200 && ev1Count === 1, { status: p1Replay.status, events: ev1Count });

  const dup = await call(simulatePayment, payPath, maker.token, { ...pay1, idempotencyKey: `uat-${rec.tag}-emi1-dup`, paymentReference: `SBX-${rec.tag}-EMI1-DUP` });
  rec.step('PAYMENT_ON_PAID_INSTALLMENT_REFUSED', dup.status >= 400, { status: dup.status, code: dup.json?.code });

  // ---- Partial payment on EMI 2, then reversal (checker only) ---------------------------------------------------
  const half = (BigInt(i2.total_installment_paise) / 2n).toString();
  const p2 = await call(simulatePayment, payPath, maker.token, {
    agreementId, installmentId: String(i2.id), amountPaise: half, paymentDate: today,
    paymentReference: `SBX-${rec.tag}-EMI2P`, idempotencyKey: `uat-${rec.tag}-emi2p`, notes: 'UAT partial EMI 2',
  });
  const i2After = (await db.query('SELECT status, outstanding_total_paise FROM p2p_repayment_installments WHERE id = $1;', [i2.id])).rows[0];
  rec.step('EMI_2_PARTIAL_PAYMENT', p2.status === 201 && i2After?.status === 'PARTIALLY_PAID', { status: p2.status, installment: i2After, error: p2.json?.error });
  const ev2 = (await db.query(`SELECT id FROM p2p_simulated_payment_events WHERE idempotency_key = $1;`, [`uat-${rec.tag}-emi2p`])).rows[0];
  const ev2Id = String(ev2?.id ?? '');

  const revPath = `/api/v1/servicing/payments/${ev2Id}/reverse`;
  const makerRev = await call(reversePayment, revPath, maker.token, { reason: 'Maker attempts reversal (must be refused)' }, { id: ev2Id });
  rec.step('MAKER_CANNOT_REVERSE_PAYMENT', makerRev.status === 403, { status: makerRev.status, code: makerRev.json?.code });
  const chkRev = await call(reversePayment, revPath, checker.token, { reason: `UAT ${rec.tag}: bank return R03 on sandbox reference` }, { id: ev2Id });
  const i2Rev = (await db.query('SELECT status, paid_total_paise FROM p2p_repayment_installments WHERE id = $1;', [i2.id])).rows[0];
  const attrRev = (await db.query(`SELECT attribution_status FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1;`, [ev2Id || 0])).rows;
  rec.step('CHECKER_REVERSAL_RESTORES_INSTALLMENT', (chkRev.status === 200 || chkRev.status === 201) && BigInt(i2Rev?.paid_total_paise ?? -1) === 0n
    && attrRev.length > 0 && attrRev.every((r: any) => r.attribution_status === 'REVERSED'), {
    status: chkRev.status, installment: i2Rev, attributions: attrRev.map((r: any) => r.attribution_status), error: chkRev.json?.error,
  });
  const revAgain = await call(reversePayment, revPath, checker.token, { reason: 'second reversal attempt' }, { id: ev2Id });
  rec.step('DOUBLE_REVERSAL_REFUSED', revAgain.status >= 400 && revAgain.status !== 500, { status: revAgain.status, code: revAgain.json?.code });

  // ---- Dashboards ----------------------------------------------------------------------------------------------
  const ld = await call(lenderDashboard, '/api/v1/servicing/lender/dashboard', lenders[0].token);
  const bd = await call(borrowerDashboard, '/api/v1/servicing/borrower/dashboard', borrower.token);
  rec.step('DASHBOARDS_SERVED', ld.status === 200 && bd.status === 200, { lender: ld.status, borrower: bd.status, lenderErr: ld.json?.error, borrowerErr: bd.json?.error });
  const crossed = await call(borrowerDashboard, '/api/v1/servicing/borrower/dashboard', lenders[0].token);
  rec.step('BORROWER_DASHBOARD_REFUSED_FOR_LENDER', crossed.status === 403, { status: crossed.status });

  // ---- Delinquency: evaluate 35 days after EMI 2 is due → EMI 2 overdue with DPD 35 -------------------------
  // Phase 85: scoped to this agreement, so a future what-if date never touches other sandbox loans on Neon.
  const asOfDate = addDays(String(i2.due_date instanceof Date ? i2.due_date.toISOString().slice(0, 10) : i2.due_date).slice(0, 10), 35);
  const dq = await call(evaluateDelinquency, '/api/v1/servicing/delinquency/evaluate', maker.token, { asOfDate, agreementId });
  const i2Dq = (await db.query('SELECT status, dpd, dpd_bucket FROM p2p_repayment_installments WHERE id = $1;', [i2.id])).rows[0];
  const i1Dq = (await db.query('SELECT status, dpd FROM p2p_repayment_installments WHERE id = $1;', [i1.id])).rows[0];
  rec.step('DELINQUENCY_DPD_COMPUTED', dq.status === 200 && i2Dq?.status === 'OVERDUE' && Number(i2Dq?.dpd) === 35 && i1Dq?.status === 'PAID', {
    status: dq.status, asOfDate, emi2: i2Dq, emi1: i1Dq, error: dq.json?.error,
  });
  const dqByBorrower = await call(evaluateDelinquency, '/api/v1/servicing/delinquency/evaluate', borrower.token, { asOfDate, agreementId });
  rec.step('DELINQUENCY_RUN_REFUSED_FOR_BORROWER', dqByBorrower.status === 403, { status: dqByBorrower.status });

  // ---- Revoked session is refused (servicing routes now check revocation) ---------------------------------
  const sidRow = (await db.query(`SELECT session_id FROM auth_sessions WHERE auth_user_id = $1 AND revoked_at IS NULL ORDER BY issued_at DESC LIMIT 1;`, [maker.authUserId])).rows[0];
  if (sidRow) await db.query(`UPDATE auth_sessions SET revoked_at = CURRENT_TIMESTAMP, revocation_reason = 'UAT revocation check' WHERE session_id = $1;`, [sidRow.session_id]);
  const afterRevoke = await call(evaluateDelinquency, '/api/v1/servicing/delinquency/evaluate', maker.token, { asOfDate, agreementId });
  rec.step('REVOKED_SESSION_REFUSED_BY_SERVICING', !!sidRow && afterRevoke.status === 401, { status: afterRevoke.status, code: afterRevoke.json?.code });

  // ---- Money stays simulated ----------------------------------------------------------------------------------
  const live = ['LIVE_COLLECTIONS_ENABLED', 'LIVE_ESCROW_ENABLED', 'LIVE_DISBURSEMENT_ENABLED'].filter((f) => (process.env[f] || '').toLowerCase() === 'true');
  const markers = (await db.query(`SELECT DISTINCT simulation_marker FROM p2p_simulated_payment_events WHERE agreement_id = $1;`, [agreementId])).rows.map((r: any) => r.simulation_marker);
  rec.step('ALL_PAYMENTS_SIMULATED_NO_LIVE_RAILS', live.length === 0 && markers.length > 0, { liveFlagsOn: live, simulationMarkers: markers });
}

export async function runPhase61ServicingUat(options: { label?: string } = {}): Promise<Phase60Result> {
  return runPhase60AgreementUat({ label: options.label || 'phase61', tagPrefix: 'p61', onReady: servicing });
}
