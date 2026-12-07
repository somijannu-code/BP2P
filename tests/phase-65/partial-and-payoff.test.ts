// Phase 65 (workstream C): part-payments through the borrower repayment path; early-payoff quote
// (hash-bound, expiring) and the payoff request, which stays blocked until prepayment/waiver policies exist.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { GET as payoffQuote } from '../../src/app/api/v1/borrower/repayments/payoff/route';
import { POST as payoffPay } from '../../src/app/api/v1/borrower/repayments/payoff/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { GET as trialBalance } from '../../src/app/api/v1/operations/ledger/trial-balance/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase65PartialAndPayoffTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65: Part-payments and early-payoff quote');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65PP ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const withProduction = async <T>(fn: () => Promise<T>): Promise<T> => {
    const saved = process.env.FINANCIAL_ENVIRONMENT;
    process.env.FINANCIAL_ENVIRONMENT = 'production';
    try { return await fn(); } finally { if (saved === undefined) delete process.env.FINANCIAL_ENVIRONMENT; else process.env.FINANCIAL_ENVIRONMENT = saved; }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65-partial-payoff', tagPrefix: 'p65pp',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const today = istBusinessDate();
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-pp` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'partial/payoff test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      const inst = (await db.query(`SELECT i.* FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
                                     WHERE s.agreement_id = $1 ORDER BY i.installment_number;`, [agreementId])).rows;
      const P = '/api/v1/borrower/repayments/pay';
      const i1 = inst[0];
      const total = BigInt(i1.total_installment_paise);
      const part = total / 3n;

      // ---- Part-payment ------------------------------------------------------------------------------
      const bad0 = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-z`, amountPaise: '0' });
      const badDec = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-d`, amountPaise: '12.5' });
      const over = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-o`, amountPaise: (total + 1n).toString() });
      check('PP.1 invalid amounts refused (0, decimal → 400 INVALID_AMOUNT; overpayment → 400 AMOUNT_EXCEEDS_OUTSTANDING)',
        bad0.status === 400 && bad0.json?.code === 'INVALID_AMOUNT' && badDec.status === 400 && over.status === 400 && over.json?.code === 'AMOUNT_EXCEEDS_OUTSTANDING',
        { bad0: [bad0.status, bad0.json?.code], dec: badDec.status, over: [over.status, over.json?.code] });

      const liveP = await withProduction(() => call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-live`, amountPaise: part.toString() }));
      check('PP.2 production: part-payment blocked (423)', liveP.status === 423, { status: liveP.status, code: liveP.json?.code });

      const p1 = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-p1`, amountPaise: part.toString() });
      const c1 = p1.json?.collection;
      const after1 = (await db.query('SELECT status, outstanding_total_paise FROM p2p_repayment_installments WHERE id = $1;', [i1.id])).rows[0];
      const sh1 = (await db.query('SELECT total_attributed_paise FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1;', [c1?.payment_event_id])).rows;
      const sum1 = sh1.reduce((a: bigint, x: any) => a + BigInt(x.total_attributed_paise), 0n);
      const gl1 = (await db.query(`SELECT l.account_code, l.direction, l.amount_paise FROM journal_entries e JOIN journal_lines l ON l.entry_id = e.id WHERE e.idempotency_key = $1;`, [`coll-rcv-${c1?.collection_uuid}`])).rows;
      check('PP.3 part-payment: instalment PARTIALLY_PAID, remainder exact, lender split exact, GL Dr 1002 = amount',
        p1.status === 201 && String(c1?.amount_paise) === part.toString() && after1?.status === 'PARTIALLY_PAID' && BigInt(after1.outstanding_total_paise) === total - part
          && sh1.length === 2 && sum1 === part && gl1.some((l: any) => l.account_code === '1002' && l.direction === 'DEBIT' && BigInt(l.amount_paise) === part),
        { status: p1.status, err: p1.json?.error, inst: after1, shares: sum1.toString(), gl: gl1.length });

      const reused = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-p1`, amountPaise: (part + 1n).toString() });
      const over2 = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-o2`, amountPaise: (total - part + 1n).toString() });
      check('PP.4 same key with a different amount refused; paying more than the remainder refused', reused.status === 409 && over2.status === 400 && over2.json?.code === 'AMOUNT_EXCEEDS_OUTSTANDING',
        { reused: [reused.status, reused.json?.code], over2: [over2.status, over2.json?.code] });

      const p2 = await call(payRepayment, P, borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-p2` });
      const after2 = (await db.query('SELECT status, outstanding_total_paise FROM p2p_repayment_installments WHERE id = $1;', [i1.id])).rows[0];
      check('PP.5 paying the remainder (no amount = everything outstanding) completes the instalment',
        p2.status === 201 && BigInt(p2.json?.collection?.amount_paise ?? -1) === total - part && after2?.status === 'PAID' && BigInt(after2.outstanding_total_paise) === 0n,
        { status: p2.status, amount: p2.json?.collection?.amount_paise, inst: after2 });

      for (const c of [c1, p2.json?.collection]) await call(distribute, `/api/v1/operations/collections/${c?.id}/distribute`, checker.token, {}, { id: String(c?.id) });
      const states = (await db.query(`SELECT status FROM p2p_borrower_collections WHERE id = ANY($1::bigint[]);`, [[c1?.id, p2.json?.collection?.id]])).rows.map((x: any) => x.status);
      const tb = await call(trialBalance, '/api/v1/operations/ledger/trial-balance', checker.token);
      check('PP.6 both part-collections paid out to lenders; every ledger control passes', states.length === 2 && states.every((s: string) => s === 'DISTRIBUTED') && tb.json?.allControlsPassed === true,
        { states, controls: tb.json?.controls });

      // ---- Early payoff quote ------------------------------------------------------------------------
      const Q = `/api/v1/borrower/repayments/payoff?agreementId=${agreementId}`;
      const outsider = await createParticipantUser(db, rec, 'BORROWER', 'OUTSIDER');
      const qAnon = await call(payoffQuote, Q, null);
      const qLender = await call(payoffQuote, Q, lenders[0].token);
      const qOut = await call(payoffQuote, Q, outsider.token);
      check('PP.7 payoff quote: own loan only (anonymous 401, lender 403, other borrower 404)', qAnon.status === 401 && qLender.status === 403 && qOut.status === 404,
        { anon: qAnon.status, lender: qLender.status, outsider: qOut.status });

      const q = await call(payoffQuote, Q, borrower.token);
      const quote = q.json?.quote;
      const rest = inst.slice(1);
      const expectFuturePrincipal = rest.reduce((a: bigint, x: any) => a + BigInt(x.outstanding_principal_paise), 0n);
      check('PP.8 quote = due now + future principal (+ scheduled current-period interest shown); no charge; expires today; not payable with reasons',
        q.status === 200 && quote?.components?.dueNowPaise === '0' && BigInt(quote?.components?.futurePrincipalPaise) === expectFuturePrincipal
          && quote?.components?.currentPeriodScheduledInterestPaise === String(rest[0].outstanding_interest_paise) && quote?.components?.prepaymentChargePaise === '0'
          && quote?.validUntil === `${today}T23:59:59+05:30` && /^[0-9a-f]{64}$/.test(quote?.quoteHash) && quote?.payable === false && quote?.blockers?.length === 2,
        { status: q.status, quote });

      const q2 = await call(payoffQuote, Q, borrower.token);
      await call(payRepayment, P, borrower.token, { installmentId: String(inst[1].id), idempotencyKey: `uat-${rec.tag}-i2part`, amountPaise: '100' });
      const q3 = await call(payoffQuote, Q, borrower.token);
      check('PP.9 quote hash is stable for unchanged terms and changes when the loan changes', q2.json?.quote?.quoteHash === quote?.quoteHash && q3.json?.quote?.quoteHash !== quote?.quoteHash,
        { same: q2.json?.quote?.quoteHash === quote?.quoteHash, changed: q3.json?.quote?.quoteHash !== quote?.quoteHash });

      const PAY = '/api/v1/borrower/repayments/payoff/pay';
      const collsBefore = (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_borrower_collections WHERE agreement_id = $1;`, [agreementId])).rows[0].n;
      const stale = await call(payoffPay, PAY, borrower.token, { agreementId, quoteHash: quote?.quoteHash });
      const blocked = await call(payoffPay, PAY, borrower.token, { agreementId, quoteHash: q3.json?.quote?.quoteHash });
      const livePay = await withProduction(() => call(payoffPay, PAY, borrower.token, { agreementId, quoteHash: q3.json?.quote?.quoteHash }));
      const outPay = await call(payoffPay, PAY, outsider.token, { agreementId, quoteHash: q3.json?.quote?.quoteHash });
      const collsAfter = (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_borrower_collections WHERE agreement_id = $1;`, [agreementId])).rows[0].n;
      check('PP.10 payoff: stale quote 409 QUOTE_STALE; current quote 409 PREPAYMENT_POLICY_NOT_APPROVED; production 423; other borrower 404; no money moved',
        stale.status === 409 && stale.json?.code === 'QUOTE_STALE' && blocked.status === 409 && blocked.json?.code === 'PREPAYMENT_POLICY_NOT_APPROVED'
          && livePay.status === 423 && outPay.status === 404 && collsAfter === collsBefore,
        { stale: [stale.status, stale.json?.code], blocked: [blocked.status, blocked.json?.code], live: livePay.status, outsider: outPay.status, collsBefore, collsAfter });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65PP ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65 part-payment/payoff suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
