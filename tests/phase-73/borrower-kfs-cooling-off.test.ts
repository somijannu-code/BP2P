// Phase 73: borrower Key Fact Statement before signing, cooling-off exit (maker-checker, own notes),
// and statement of account with interest paid per financial year. Own loans only.
import * as fs from 'fs';
import * as path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call, createParticipantUser } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { GET as getKfs } from '../../src/app/api/v1/agreements/[id]/kfs/route';
import { GET as getStatement } from '../../src/app/api/v1/borrower/loans/[id]/statement/route';
import { GET as getQuote, POST as postExit } from '../../src/app/api/v1/borrower/loans/[id]/cooling-off/route';
import { GET as listExits, POST as reviewExit } from '../../src/app/api/v1/operations/cooling-off-exits/route';
import { computeAprBps, kfsTermsHash, KFS_VERSION } from '../../src/lib/borrower/kfs';
import { coolingOffQuote, proportionateCostPaise, recordCoolingOffPayment, addDays } from '../../src/lib/borrower/cooling-off';
import { financialYearOf, splitPayment, statementCsv } from '../../src/lib/borrower/statement';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase73BorrowerTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 73: KFS before signing, cooling-off exit, statement of account');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`73B ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Pure logic ---------------------------------------------------------------------------------
  // ₹1,00,000 at 12% for 12 months: EMI ₹8,884.88. With no fee the IRR equals the rate.
  const apr0 = computeAprBps(10_000_000n, 888_488n, 12);
  const apr2 = computeAprBps(10_000_000n - 236_000n, 888_488n, 12);
  check('73B.1 APR: no fee ≈ interest rate; a 2.36% fee raises it', Math.abs(apr0 - 1200) <= 1 && apr2 > 1600 && apr2 < 1700, { apr0, apr2 });
  check('73B.2 cooling-off cost = principal × APR × days / 365, no cost on day 0',
    proportionateCostPaise(10_000_000n, 1200, 3) === 9_863n && proportionateCostPaise(10_000_000n, 1200, 0) === 0n,
    String(proportionateCostPaise(10_000_000n, 1200, 3)));
  check('73B.3 financial year runs April–March', financialYearOf('2027-01-18') === '2026-27' && financialYearOf('2027-04-01') === '2027-28' && financialYearOf('2027-03-31') === '2026-27');
  const sp = splitPayment(358_208n, 40_000n, 358_208n);
  check('73B.4 a full EMI splits into its scheduled interest and principal', sp.interestPaise === 40_000n && sp.principalPaise === 318_208n);
  const base = { version: KFS_VERSION, agreementId: '1', agreementNumber: 'X', agreementVersionNumber: 1, borrowerId: '2', principalPaise: '100', processingFeePaise: '0',
    netDisbursedPaise: '100', interestRateBps: 1200, aprBps: 1200, tenureMonths: 12, numberOfInstalments: 12, monthlyEmiPaise: '9', totalInterestPaise: '8',
    totalCostOfCreditPaise: '8', totalRepaymentPaise: '108', participatingLenders: 1, coolingOffDays: 3 };
  check('73B.5 KFS hash changes when a term changes', kfsTermsHash(base) !== kfsTermsHash({ ...base, interestRateBps: 1300 }) && /^[0-9a-f]{64}$/.test(kfsTermsHash(base)));
  const csv = statementCsv({
    loan: { id: '1', agreementNumber: '=HYPERLINK("x")', principalPaise: '100', interestRateBps: 1200, tenureMonths: 1, emiPaise: '101', processingFeePaise: '0', disbursedOn: '2027-01-01', netDisbursedPaise: '100' },
    entries: [], installments: [], totals: { paidPaise: '0', outstandingPaise: '0' }, byFinancialYear: [], generatedOn: '2027-01-02',
  } as any);
  check('73B.6 statement CSV neutralises spreadsheet formulas', csv.includes(`"'=HYPERLINK(""x"")"`) && !/,=HYPERLINK/.test(csv), csv.split('\r\n')[1]);

  // ---- Source guards ------------------------------------------------------------------------------
  const accept = read('src/app/api/v1/agreements/[id]/accept/route.ts');
  check('73B.7 borrower signing requires a KFS acknowledgement for the exact terms', /KFS_ACKNOWLEDGEMENT_REQUIRED/.test(accept) && /recordKfsAcknowledgement\(/.test(accept));
  const page = read('src/app/borrower/agreements/page.tsx');
  check('73B.8 signing dialog shows the KFS and keeps "Affirm & Sign" disabled until it is ticked',
    /<KeyFactStatement /.test(page) && /I have read the Key Fact Statement/.test(page) && /disabled=\{!signConsentChecked \|\| !kfsRead \|\| !kfs/.test(page) && /kfsHash: kfs\.hash/.test(page));
  const kfsSrc = read('src/lib/borrower/kfs.ts');
  check('73B.9 KFS never shows placeholder grievance contacts as real', /'To be appointed'/.test(kfsSrc) && /configStatus === 'CONFIGURED'/.test(kfsSrc));
  const coSrc = read('src/lib/borrower/cooling-off.ts');
  check('73B.10 cooling-off is its own path (no prepayment gate) and sandbox-only for recording payment',
    !/payoff|prepayment-policy|PREPAYMENT_POLICY/i.test(coSrc.replace(/^\/\/.*$/gm, '')) && /SANDBOX_ONLY/.test(coSrc));
  const mig = read('src/db/migrations/060_kfs_and_cooling_off.sql');
  check('73B.11 migration 060 is additive with window, total, one-active and maker≠checker constraints',
    !/DROP |ALTER TABLE/.test(mig) && /chk_cooling_off_window/.test(mig) && /total_payable_paise = principal_paise \+ proportionate_cost_paise/.test(mig)
      && /uq_cooling_off_exit_active/.test(mig) && /chk_cooling_off_checker_differs/.test(mig));

  // ---- Live flow on the test database ---------------------------------------------------------------
  let liveChecks = 0;
  const live = (name: string, ok: boolean, detail?: unknown) => { liveChecks++; check(name, ok, detail); };
  const r = await runPhase60AgreementUat({
    label: 'phase73-borrower', tagPrefix: 'p73b',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const ack = (await db.query(`SELECT kfs_version, kfs_hash FROM p2p_kfs_acknowledgements WHERE agreement_id = $1;`, [agreementId])).rows;
      live('73B.12 the borrower\'s KFS acknowledgement was recorded with version and hash', ack.length === 1 && ack[0].kfs_version === KFS_VERSION && /^[0-9a-f]{64}$/.test(ack[0].kfs_hash), ack);

      const id = String(agreementId);
      const kBorrower = await call(getKfs, `/api/v1/agreements/${id}/kfs`, borrower.token, undefined, { id });
      const kLender = await call(getKfs, `/api/v1/agreements/${id}/kfs`, lenders[0].token, undefined, { id });
      const kStaff = await call(getKfs, `/api/v1/agreements/${id}/kfs`, checker.token, undefined, { id });
      live('73B.13 KFS: borrower and staff can read it; a lender cannot', kBorrower.status === 200 && kStaff.status === 200 && kLender.status === 404
        && kBorrower.json?.kfs?.hash === ack[0]?.kfs_hash, { b: kBorrower.status, l: kLender.status, s: kStaff.status });

      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 73 test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });

      const other = await createParticipantUser(db, rec, 'BORROWER', 'OTHER_BORROWER');
      const stJson = await call(getStatement, `/api/v1/borrower/loans/${id}/statement`, borrower.token, undefined, { id });
      const stOther = await call(getStatement, `/api/v1/borrower/loans/${id}/statement`, other.token, undefined, { id });
      const stLender = await call(getStatement, `/api/v1/borrower/loans/${id}/statement`, lenders[0].token, undefined, { id });
      live('73B.14 statement: own loan only (another borrower 404, lender 403)',
        stJson.status === 200 && stJson.json?.statement?.installments?.length > 0 && stOther.status === 404 && stLender.status === 403,
        { own: stJson.status, other: stOther.status, lender: stLender.status });
      const { NextRequest } = await import('next/server');
      const csvRes: Response = await getStatement(new NextRequest(`http://localhost:3000/api/v1/borrower/loans/${id}/statement?format=csv`, {
        headers: { authorization: `Bearer ${borrower.token}` } }), { params: Promise.resolve({ id }) });
      const csvText = await csvRes.text();
      live('73B.15 statement downloads as CSV with the EMI schedule', csvRes.status === 200 && /text\/csv/.test(csvRes.headers.get('content-type') || '')
        && /attachment/.test(csvRes.headers.get('content-disposition') || '') && /Due date/.test(csvText) && /Loan amount \(principal\)/.test(csvText), csvRes.status);

      const q = await call(getQuote, `/api/v1/borrower/loans/${id}/cooling-off`, borrower.token, undefined, { id });
      const quote = q.json?.quote;
      live('73B.16 cooling-off quote on disbursement day: eligible, total = principal + proportionate APR',
        q.status === 200 && quote?.eligible === true && BigInt(quote.totalPayablePaise) === BigInt(quote.principalPaise) + BigInt(quote.proportionateCostPaise), quote);
      const late = await coolingOffQuote(String(borrower.participantId), id, { today: addDays(quote?.disbursedOn || '2027-01-01', 4), db });
      live('73B.17 after the cooling-off window the exit is refused', late?.eligible === false && late.reasons.some((x: string) => /cooling-off period/.test(x)), late?.reasons);
      const otherQ = await call(getQuote, `/api/v1/borrower/loans/${id}/cooling-off`, other.token, undefined, { id });
      live('73B.18 another borrower cannot see or request this exit', otherQ.status === 404, otherQ.status);

      const ask = await call(postExit, `/api/v1/borrower/loans/${id}/cooling-off`, borrower.token, { reason: 'Found cheaper credit' }, { id });
      const askAgain = await call(postExit, `/api/v1/borrower/loans/${id}/cooling-off`, borrower.token, {}, { id });
      live('73B.19 borrower asks once (201); asking again is refused (409)', ask.status === 201 && ask.json?.request?.status === 'REQUESTED' && askAgain.status === 409,
        { ask: [ask.status, ask.json?.error], again: askAgain.status });
      const exitId = String(ask.json?.request?.id ?? '');
      const list = await call(listExits, '/api/v1/operations/cooling-off-exits', maker.token);
      const borrowerList = await call(listExits, '/api/v1/operations/cooling-off-exits', borrower.token);
      live('73B.20 staff see the request; borrowers cannot use the staff list', list.status === 200 && (list.json?.requests || []).some((x: any) => x.id === exitId) && borrowerList.status === 403);

      const O = '/api/v1/operations/cooling-off-exits';
      const short = await call(reviewExit, O, maker.token, { id: exitId, stage: 'MAKER', decision: 'RECOMMEND', notes: 'ok' });
      const byChecker = await call(reviewExit, O, checker.token, { id: exitId, stage: 'MAKER', decision: 'RECOMMEND', notes: 'Checker acting as the maker here.' });
      const rec1 = await call(reviewExit, O, maker.token, { id: exitId, stage: 'MAKER', decision: 'RECOMMEND', notes: 'Within 3 days of disbursement; amount checked.' });
      live('73B.21 maker needs own note (400), checker cannot act as maker (403), maker recommends', short.status === 400 && byChecker.status === 403 && rec1.status === 200 && rec1.json?.request?.status === 'RECOMMENDED',
        { short: short.status, byChecker: byChecker.status, rec: [rec1.status, rec1.json?.error] });
      const self = await call(reviewExit, O, maker.token, { id: exitId, stage: 'CHECKER', decision: 'APPROVE', notes: 'Maker approving own recommendation.' });
      const appr = await call(reviewExit, O, checker.token, { id: exitId, stage: 'CHECKER', decision: 'APPROVE', notes: 'Second check done; borrower may repay.' });
      live('73B.22 maker cannot approve (403); a different checker approves → awaiting borrower payment', self.status === 403 && appr.status === 200 && appr.json?.request?.status === 'AWAITING_BORROWER_PAYMENT',
        { self: self.status, appr: [appr.status, appr.json?.error] });
      const payByChecker = await call(reviewExit, O, checker.token, { id: exitId, stage: 'PAYMENT', reference: 'SBXUTR123456', notes: 'Recording the sandbox repayment.' });
      const paid = await recordCoolingOffPayment({ id: exitId, userId: maker.authUserId, reference: 'SBXUTR123456', notes: 'Sandbox repayment received in full.' }, db);
      live('73B.23 recording the payment needs an operations/finance role; recorded as sandbox', payByChecker.status === 403 && paid?.status === 'PAYMENT_RECORDED' && paid?.mode === 'SANDBOX',
        { byChecker: payByChecker.status, paid: paid?.status });
    },
  });
  check('73B.24 the live flow ran (all live checks executed)', liveChecks >= 12, { outcome: r.outcome, liveChecks });

  return { passed, failed: errors.length, errors };
}
