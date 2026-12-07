// Phase 65J: borrower repayment into the Borrowers' Escrow, pro-rata payout to lenders, GL, reconciliation.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { GET as myCollections } from '../../src/app/api/v1/borrower/repayments/collections/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { POST as reversePayment } from '../../src/app/api/v1/servicing/payments/[id]/reverse/route';
import { GET as trialBalance } from '../../src/app/api/v1/operations/ledger/trial-balance/route';
import { POST as sandboxStatement } from '../../src/app/api/v1/operations/reconciliation/sandbox-statement/route';
import { POST as runRecon } from '../../src/app/api/v1/operations/reconciliation/runs/route';
import { GET as getRun } from '../../src/app/api/v1/operations/reconciliation/runs/[id]/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const day = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

export async function runPhase65BorrowerCollectionsTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65J: Borrower repayments into escrow and payout to lenders');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65J ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65j-collections', tagPrefix: 'p65j',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const today = istBusinessDate();
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-coll` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'collections test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      const inst = (await db.query(`SELECT i.* FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
                                     WHERE s.agreement_id = $1 ORDER BY i.installment_number;`, [agreementId])).rows;
      const P = '/api/v1/borrower/repayments/pay';
      const key = `uat-${rec.tag}-emi1`;

      const byLender = await call(payRepayment, P, lenders[0].token, { installmentId: String(inst[0].id), idempotencyKey: key });
      const outsider = await createParticipantUser(db, rec, 'BORROWER', 'OUTSIDER');
      const byOutsider = await call(payRepayment, P, outsider.token, { installmentId: String(inst[0].id), idempotencyKey: `${key}-x` });
      check('65J.1 only the loan\'s own borrower can pay (lender 403, other borrower 404)', byLender.status === 403 && byOutsider.status === 404, { lender: byLender.status, outsider: byOutsider.status });

      const saved = process.env.FINANCIAL_ENVIRONMENT;
      process.env.FINANCIAL_ENVIRONMENT = 'production';
      let live: any;
      try { live = await call(payRepayment, P, borrower.token, { installmentId: String(inst[0].id), idempotencyKey: `${key}-live` }); }
      finally { if (saved === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = saved; }
      const liveRows = (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_borrower_collections WHERE idempotency_key = $1;`, [`${key}-live`])).rows[0].n;
      check('65J.2 production: repayment collection blocked (423), nothing recorded', live?.status === 423 && liveRows === 0, { status: live?.status, code: live?.json?.code });

      const pay = await call(payRepayment, P, borrower.token, { installmentId: String(inst[0].id), idempotencyKey: key });
      const replay = await call(payRepayment, P, borrower.token, { installmentId: String(inst[0].id), idempotencyKey: key });
      const again = await call(payRepayment, P, borrower.token, { installmentId: String(inst[0].id), idempotencyKey: `${key}-2` });
      const coll = pay.json?.collection;
      const instAfter = (await db.query('SELECT status, outstanding_total_paise FROM p2p_repayment_installments WHERE id = $1;', [inst[0].id])).rows[0];
      check('65J.3 borrower pays EMI 1: received in Borrowers\' Escrow from own masked account; instalment PAID; replay idempotent; second payment refused',
        pay.status === 201 && coll?.status === 'RECEIVED' && String(coll?.amount_paise) === String(inst[0].total_installment_paise) && /^X/.test(String(coll?.source_account_masked))
          && day(coll?.received_on) === today && day(coll?.must_clear_by) > today && instAfter?.status === 'PAID' && replay.status === 200 && replay.json?.isExisting === true
          && again.status === 409 && again.json?.code === 'NOTHING_DUE',
        { pay: pay.status, err: pay.json?.error, status: coll?.status, inst: instAfter, replay: replay.status, again: [again.status, again.json?.code] });

      const shares = (await db.query(`SELECT lender_id, total_attributed_paise FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1;`, [coll?.payment_event_id])).rows;
      const je = (await db.query(`SELECT e.id FROM journal_entries e WHERE e.idempotency_key = $1;`, [`coll-rcv-${coll?.collection_uuid}`])).rows;
      const jl = je.length ? (await db.query(`SELECT account_code, direction, amount_paise FROM journal_lines WHERE entry_id = $1;`, [je[0].id])).rows : [];
      const sumShares = shares.reduce((a: bigint, s: any) => a + BigInt(s.total_attributed_paise), 0n);
      check('65J.4 split across both lenders to the paisa; GL Dr 1002 = EMI, Cr 2010 per lender',
        shares.length === 2 && sumShares === BigInt(coll.amount_paise) && je.length === 1
          && jl.some((l: any) => l.account_code === '1002' && l.direction === 'DEBIT' && String(l.amount_paise) === String(coll.amount_paise))
          && jl.filter((l: any) => l.account_code === '2010' && l.direction === 'CREDIT').length === 2,
        { shares: shares.length, sum: sumShares.toString(), lines: jl });

      const rev = await call(reversePayment, `/api/v1/servicing/payments/${coll?.payment_event_id}/reverse`, checker.token,
        { reason: 'attempt to erase a bank-received repayment', idempotencyKey: `${key}-rev` }, { id: String(coll?.payment_event_id) });
      check('65J.5 a repayment received at the bank cannot be reversed as a "simulated" payment', rev.status >= 400 && /COLLECTION_PAYMENT_NOT_REVERSIBLE/.test(JSON.stringify(rev.json)), { status: rev.status, body: rev.json });

      const D = `/api/v1/operations/collections/${coll?.id}/distribute`;
      const byMaker = await call(distribute, D, maker.token, {}, { id: String(coll?.id) });
      const dist = await call(distribute, D, checker.token, {}, { id: String(coll?.id) });
      const payouts = (await db.query(`SELECT p.*, a.attribution_uuid FROM p2p_collection_payouts p JOIN p2p_lender_repayment_attributions a ON a.id = p.attribution_id WHERE p.collection_id = $1 ORDER BY p.id;`, [coll?.id])).rows;
      const transfers = (await db.query(`SELECT transfer_type, source_escrow_account_id, beneficiary_account, amount_paise, status FROM escrow_transfer_requests WHERE idempotency_key = ANY($1::text[]);`,
        [payouts.map((p: any) => `coll-pay-${p.attribution_uuid}`)])).rows;
      const collAfter = (await db.query('SELECT status, distributed_on FROM p2p_borrower_collections WHERE id = $1;', [coll?.id])).rows[0];
      const payGl = (await db.query(`SELECT COUNT(*)::int AS n FROM journal_entries WHERE idempotency_key = ANY($1::text[]);`, [payouts.map((p: any) => `coll-pay-${p.attribution_uuid}`)])).rows[0].n;
      check('65J.6 checker pays each lender\'s share from the Borrowers\' Escrow to their own masked account; GL posted; collection DISTRIBUTED',
        byMaker.status === 403 && dist.status === 200 && payouts.length === 2 && payouts.every((p: any) => p.status === 'PAID')
          && transfers.length === 2 && transfers.every((t: any) => t.transfer_type === 'LENDER_REPAYMENT_PAYOUT' && String(t.source_escrow_account_id) === '2' && /^X/.test(t.beneficiary_account) && t.status === 'SUCCESS')
          && payGl === 2 && collAfter?.status === 'DISTRIBUTED' && day(collAfter?.distributed_on) === today,
        { maker: byMaker.status, dist: dist.status, payouts: payouts.map((p: any) => p.status), transfers: transfers.length, gl: payGl, coll: collAfter?.status });

      const dist2 = await call(distribute, D, checker.token, {}, { id: String(coll?.id) });
      const transfers2 = (await db.query(`SELECT COUNT(*)::int AS n FROM escrow_transfer_requests WHERE idempotency_key = ANY($1::text[]);`, [payouts.map((p: any) => `coll-pay-${p.attribution_uuid}`)])).rows[0].n;
      const mine = await call(myCollections, '/api/v1/borrower/repayments/collections', borrower.token);
      check('65J.7 distribution is idempotent (no second payout); borrower sees own repayment as distributed',
        dist2.status === 200 && transfers2 === 2 && (mine.json?.collections || []).some((x: any) => String(x.id) === String(coll?.id) && x.status === 'DISTRIBUTED'),
        { dist2: dist2.status, transfers2, mine: mine.status });

      const tb = await call(trialBalance, '/api/v1/operations/ledger/trial-balance', checker.token);
      check('65J.8 ledger controls pass, including Borrowers\' Escrow = amounts owed to lenders', tb.status === 200 && tb.json?.allControlsPassed === true, { controls: tb.json?.controls });

      const R = '/api/v1/operations/reconciliation';
      await call(sandboxStatement, `${R}/sandbox-statement`, maker.token, { escrowAccountId: '2', statementDate: today });
      const run = await call(runRecon, `${R}/runs`, maker.token, { escrowAccountId: '2', businessDate: today });
      const got = await call(getRun, `${R}/runs/${run.json?.run?.id}`, maker.token, undefined, { id: String(run.json?.run?.id) });
      const items: any[] = got.json?.items || [];
      const credit = items.find((x) => x.app_ref_type === 'COLLECTION' && String(x.app_ref_id) === String(coll?.id));
      const debits = items.filter((x) => x.app_ref_type === 'TRANSFER' && x.direction === 'DEBIT' && transfers.length && x.kind === 'MATCHED');
      check('65J.9 Borrowers\' Escrow reconciles: repayment credit and lender payouts matched to the bank statement',
        run.status === 201 && credit?.kind === 'MATCHED' && debits.length >= 2, { run: run.status, credit: credit?.kind, matchedDebits: debits.length });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65J ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65J collections suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
