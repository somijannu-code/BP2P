// Phase 70: end of loan — early payoff quote stays unpayable (policy), loan closure maker-checker,
// no-dues certificate for the borrower, and the legacy settlement/close routes no longer invent text.
import * as fs from 'fs';
import * as path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { GET as payoffQuote } from '../../src/app/api/v1/borrower/repayments/payoff/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { GET as listClosures, POST as requestClosure } from '../../src/app/api/v1/operations/loan-closures/route';
import { POST as decideClosure } from '../../src/app/api/v1/operations/loan-closures/[agreementId]/decision/route';
import { GET as borrowerNoc } from '../../src/app/api/v1/borrower/repayments/noc/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase70EndOfLoanTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 70: End of loan (payoff quote, closure, no-dues certificate)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`70E ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Source guards -----------------------------------------------------------------------------
  const settle = read('src/app/api/v1/servicing/loans/[id]/settlement/route.ts');
  check('70E.1 settlement route no longer substitutes canned waiver reasons or decision notes',
    !/Discretionary early settlement/.test(settle) && /tooShort\('the reason for your decision'\)/.test(settle));
  const close = read('src/app/api/v1/servicing/loans/[id]/close/route.ts');
  check('70E.2 legacy close route attributes closure to the signed-in user only (no closedByUserId from the body)',
    !/closedByUserId/.test(close) && /resolveActorUserId\(auth\)/.test(close));
  const payoffUi = read('src/components/borrower/BorrowerPayoffPanel.tsx');
  check('70E.3 payoff panel shows the quote but never posts a payoff (policy not approved)',
    /\/api\/v1\/borrower\/repayments\/payoff\?agreementId=/.test(payoffUi) && !/payoff\/pay/.test(payoffUi) && /disabled/.test(payoffUi));

  // ---- Live flow on the test database ---------------------------------------------------------------
  const r = await runPhase60AgreementUat({
    label: 'phase70-end-of-loan', tagPrefix: 'p70e',
    onReady: async (ctx) => {
      const { db, rec, borrower, maker, checker, agreementId } = ctx;
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'end of loan test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });

      const q = await call(payoffQuote, `/api/v1/borrower/repayments/payoff?agreementId=${agreementId}`, borrower.token);
      check('70E.4 borrower gets a real payoff quote that is marked not payable', q.status === 200 && q.json?.quote?.payable === false
        && BigInt(q.json?.quote?.components?.futurePrincipalPaise || '0') > 0n, { status: q.status, quote: q.json?.quote?.payable });

      const C = '/api/v1/operations/loan-closures';
      const early = await call(requestClosure, C, maker.token, { agreementId: String(agreementId), notes: 'Trying to close before repayment.' });
      check('70E.5 closure refused while EMIs are unpaid (409 LOAN_NOT_CLOSABLE)', early.status === 409 && early.json?.code === 'LOAN_NOT_CLOSABLE', { status: early.status, code: early.json?.code });

      // Pay every instalment and pass each payment on to lenders.
      const inst = (await db.query(`SELECT i.id FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
                                     WHERE s.agreement_id = $1 ORDER BY i.installment_number;`, [agreementId])).rows;
      let paidAll = true;
      for (const [n, i] of inst.entries()) {
        const p = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(i.id), idempotencyKey: `uat-${rec.tag}-p${n}` });
        if (p.status !== 201) paidAll = false;
      }
      const undistributedList = (await db.query(`SELECT id FROM p2p_borrower_collections WHERE agreement_id = $1 AND status <> 'DISTRIBUTED';`, [agreementId])).rows;
      const listedBefore = await call(listClosures, C, maker.token);
      const rowBefore = (listedBefore.json?.loans || []).find((l: any) => l.agreementId === String(agreementId));
      check('70E.6 all EMIs paid; until payments reach lenders the loan is listed as not closable with a plain reason',
        paidAll && undistributedList.length > 0 && rowBefore?.eligible === false && rowBefore.blockers.some((b: string) => /passed on to lenders/.test(b)),
        { paidAll, undistributed: undistributedList.length, row: rowBefore });
      for (const c of undistributedList) {
        await call(distribute, `/api/v1/operations/collections/${c.id}/distribute`, checker.token, {}, { id: String(c.id) });
      }

      const shortNote = await call(requestClosure, C, maker.token, { agreementId: String(agreementId), notes: 'ok' });
      const byChecker = await call(requestClosure, C, checker.token, { agreementId: String(agreementId), notes: 'Checker trying to be the maker.' });
      const req = await call(requestClosure, C, maker.token, { agreementId: String(agreementId), notes: 'All EMIs paid and passed on to lenders.' });
      const again = await call(requestClosure, C, maker.token, { agreementId: String(agreementId), notes: 'Asking a second time for closure.' });
      check('70E.7 maker requests closure with own note; short note 400; checker role cannot act as maker (403); duplicate request 409',
        shortNote.status === 400 && byChecker.status === 403 && req.status === 201 && req.json?.closure?.status === 'PENDING_CHECKER' && again.status === 409,
        { short: shortNote.status, byChecker: byChecker.status, req: [req.status, req.json?.error], again: again.status });

      const D = `${C}/${agreementId}/decision`;
      const makerDecides = await call(decideClosure, D, maker.token, { decision: 'APPROVE', notes: 'Maker trying to approve own request.' }, { agreementId: String(agreementId) });
      const shortDecision = await call(decideClosure, D, checker.token, { decision: 'APPROVE', notes: 'yes' }, { agreementId: String(agreementId) });
      const approve = await call(decideClosure, D, checker.token, { decision: 'APPROVE', notes: 'Checked schedule and payouts; close it.' }, { agreementId: String(agreementId) });
      const sched = (await db.query(`SELECT status FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [agreementId])).rows[0];
      check('70E.8 maker cannot decide (403); short note 400; a different checker closes the loan, schedule COMPLETED, NOC number issued',
        makerDecides.status === 403 && shortDecision.status === 400 && approve.status === 200 && approve.json?.closure?.status === 'CLOSED'
          && /^NOC-/.test(String(approve.json?.closure?.nocNumber)) && sched?.status === 'COMPLETED',
        { makerDecides: makerDecides.status, short: shortDecision.status, approve: [approve.status, approve.json?.error], sched: sched?.status });

      const mine = await call(borrowerNoc, '/api/v1/borrower/repayments/noc', borrower.token);
      const other = await createParticipantUser(db, rec, 'BORROWER', 'OTHER_BORROWER');
      const theirs = await call(borrowerNoc, '/api/v1/borrower/repayments/noc', other.token);
      const staff = await call(borrowerNoc, '/api/v1/borrower/repayments/noc', maker.token);
      const cert = (mine.json?.certificates || []).find((c: any) => c.agreementId === String(agreementId));
      check('70E.9 borrower sees own no-dues certificate; another borrower sees none; staff cannot use the borrower endpoint',
        mine.status === 200 && cert?.nocNumber === approve.json?.closure?.nocNumber && theirs.status === 200
          && !(theirs.json?.certificates || []).some((c: any) => c.agreementId === String(agreementId)) && staff.status === 403,
        { mine: mine.status, cert: cert?.nocNumber, theirs: theirs.json?.certificates?.length, staff: staff.status });
    },
  });
  check('70E.10 the live flow ran (all live checks executed)', passed >= 9, { outcome: r.outcome, passed });

  return { passed, failed: errors.length, errors };
}
