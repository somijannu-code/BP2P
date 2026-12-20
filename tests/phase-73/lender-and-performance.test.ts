// Phase 73: lender orders, portfolio, statements and interest certificate; marketplace filters,
// listing insights (bands only, fees up front, own exposure); public portfolio performance.
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { GET as getOrders } from '../../src/app/api/v1/lender/orders/route';
import { GET as getPortfolio } from '../../src/app/api/v1/lender/portfolio/route';
import { GET as getStatements } from '../../src/app/api/v1/lender/statements/route';
import { GET as getCertificate } from '../../src/app/api/v1/lender/interest-certificate/route';
import { GET as getPerformance } from '../../src/app/api/v1/public/portfolio-performance/route';
import { GET as getInsights } from '../../src/app/api/v1/marketplace/listings/[id]/insights/route';
import { snapshot, dpdBucket, monthEnd, LoanFacts } from '../../src/lib/reporting/portfolio-performance';
import { financialYearRange, currentFinancialYear, statementToCsv, daysBetween, todayIndia } from '../../src/lib/lender/portfolio-service';
import { foirBand, obligationsBand, getListingInsights } from '../../src/lib/marketplace/listing-insights';
import { MarketplaceService } from '../../src/lib/marketplace/service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase73LenderTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 73: lender portfolio, statements, marketplace insights, public performance');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`73L ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Pure maths -------------------------------------------------------------------------------
  const inst = (id: string, due: string, total: bigint, pr: bigint, waived = false) => ({ id, dueDate: due, totalPaise: total, principalPaise: pr, waived });
  const loans: LoanFacts[] = [
    { id: 'A', principalPaise: 100_000n, disbursedOn: '2026-01-10', // paid on time, then nothing: 2nd EMI unpaid
      installments: [inst('a1', '2026-02-10', 52_000n, 50_000n), inst('a2', '2026-03-10', 51_000n, 50_000n)],
      payments: [{ installmentId: 'a1', date: '2026-02-10', amountPaise: 52_000n, principalPaise: 50_000n }] },
    { id: 'B', principalPaise: 60_000n, disbursedOn: '2026-02-05', // paid late
      installments: [inst('b1', '2026-03-05', 61_000n, 60_000n)],
      payments: [{ installmentId: 'b1', date: '2026-03-20', amountPaise: 61_000n, principalPaise: 60_000n }] },
    { id: 'C', principalPaise: 40_000n, disbursedOn: '2026-02-20', // one EMI waived (loss)
      installments: [inst('c1', '2026-03-20', 21_000n, 20_000n, true), inst('c2', '2026-04-20', 21_000n, 20_000n)],
      payments: [] },
  ];
  const s = snapshot(loans, [
    { receivedOn: '2026-02-10', mustClearBy: '2026-02-11', distributedOn: '2026-02-11' },
    { receivedOn: '2026-03-20', mustClearBy: '2026-03-21', distributedOn: '2026-03-24' },
  ], '2026-06-30');
  // A: 50,000 outstanding, oldest unpaid 2026-03-10 → 112 days → NPA. B: closed. C: 20,000 lost, 20,000 outstanding,
  // c2 due 2026-04-20 unpaid → 71 days (61-90).
  const b = Object.fromEntries(s.dpdBuckets.map((x) => [x.bucket, x]));
  check('73L.1 snapshot: outstanding excludes repaid and written-off principal; losses counted once',
    s.loansDisbursed === 3 && s.outstandingPaise === '70000' && s.lossesBorneByLendersPaise === '20000', s);
  check('73L.2 snapshot: DPD buckets and NPA % (share of outstanding over 90 days)',
    b['90+'].outstandingPaise === '50000' && b['61-90'].outstandingPaise === '20000' && s.npaOutstandingPaise === '50000' && Math.abs(s.npaPct - 71.42) < 0.01, s.dpdBuckets);
  check('73L.3 snapshot: on-time % counts EMIs paid in full by their due date (1 of 4 due; waived excluded)',
    s.instalmentsDue === 4 && s.onTimeRepaymentPct === 25, { due: s.instalmentsDue, pct: s.onTimeRepaymentPct });
  check('73L.4 snapshot: NPA segregated by disbursal month', s.npaByDisbursalCohort.length === 2
    && s.npaByDisbursalCohort[0].disbursalMonth === '2026-01' && s.npaByDisbursalCohort[0].npaPct === 100 && s.npaByDisbursalCohort[1].npaPct === 0, s.npaByDisbursalCohort);
  check('73L.5 snapshot: T+1 adherence from collection deadlines; earlier as-on date ignores later loans',
    s.escrowT1.repaymentsDue === 2 && s.escrowT1.passedOnWithinT1 === 1 && snapshot(loans, [], '2026-01-31').loansDisbursed === 1, s.escrowT1);
  check('73L.6 empty book shows zeros, not invented figures', (() => { const e = snapshot([], [], '2026-06-30'); return e.loansDisbursed === 0 && e.npaPct === 0 && e.onTimeRepaymentPct === null; })());
  check('73L.7 helpers: buckets, month end, financial year, day counts',
    dpdBucket(0) === '0' && dpdBucket(30) === '1-30' && dpdBucket(90) === '61-90' && dpdBucket(91) === '90+' && monthEnd('2028-02') === '2028-02-29'
    && financialYearRange('2026-27').from === '2026-04-01' && financialYearRange('2026-27').to === '2027-03-31' && currentFinancialYear('2027-03-31') === '2026-27'
    && currentFinancialYear('2027-04-01') === '2027-28' && daysBetween('2026-03-10', '2026-06-30') === 112);
  let badFy = false;
  try { financialYearRange('2026-28'); } catch { badFy = true; }
  check('73L.8 financial year must be consecutive years', badFy);
  const csv = statementToCsv([{ date: '2026-05-01', type: 'REPAYMENT_PAYOUT', reference: '=HYPERLINK("x")', loan: 'BKC-1', moneyOutPaise: '0', moneyInPaise: '123456', principalPaise: '100000', interestPaise: '23456', feePaise: '0', note: 'a "quoted" note' }]);
  check('73L.9 CSV quotes cells, neutralises formula injection and prints rupees with paise',
    /"'=HYPERLINK\(""x""\)"/.test(csv) && /"1234\.56"/.test(csv) && /"234\.56"/.test(csv) && /"a ""quoted"" note"/.test(csv), csv);
  check('73L.10 listing bands: FOIR and existing EMIs shown as ranges only',
    foirBand(2500) === 'Below 30%' && foirBand(4500) === '40% to 50%' && foirBand(null) === null && obligationsBand(0n) === 'No existing EMIs' && obligationsBand(1_500_000n) === '₹10,000 to ₹25,000 a month');

  // ---- Source guards ----------------------------------------------------------------------------
  const routes = ['orders', 'portfolio', 'statements', 'interest-certificate'].map((r) => read(`src/app/api/v1/lender/${r}/route.ts`));
  check('73L.11 lender routes take the lender from the signed-in session (no lender id from body)',
    routes.every((r) => /LenderAuthHelper\.resolveLender\(req\)/.test(r) && /ctx\.lenderId/.test(r) && !/req\.json\(\)/.test(r)));
  const insights = read('src/lib/marketplace/listing-insights.ts');
  check('73L.12 listing insights never read names, PAN, phone, email, address or employer',
    !/full_name|pan_number|\bpan\b|phone|email|address|employer_name|aadhaar/i.test(insights.replace(/^\s*\/\/.*$/gm, '')));
  const newUi = ['src/components/lender/ListingInsightsPanels.tsx', 'src/components/lender/LenderOrdersTable.tsx', 'src/app/lender/investments/page.tsx',
    'src/components/lender/LenderStatementDownload.tsx', 'src/app/portfolio-performance/page.tsx', 'src/lib/marketplace/listing-insights.ts'].map(read).join('\n');
  check('73L.13 no auto-invest, recommendation or assured-return wording in the new screens',
    !/auto[- ]?invest|recommended for you|we suggest|suggested loans|assured return|guaranteed return|guaranteed (income|repayment)/i.test(newUi.replace(/does not (suggest|guarantee)[^.]*\./gi, '')));
  const shell = read('src/components/layout/PortalShell.tsx');
  check('73L.14 portal footer carries the RBI caveat, registered-name line and portfolio performance link',
    /RBI_CAVEAT/.test(shell) && /REGISTERED_NAME_LINE/.test(shell) && /href="\/portfolio-performance"/.test(shell));
  const pub = read('src/app/portfolio-performance/page.tsx');
  check('73L.15 public page shows the sandbox banner, NPA definition and losses borne by lenders',
    /Sandbox figures, not a live lending book/.test(pub) && /npaDefinition/.test(pub) && /Losses borne by lenders/.test(pub));
  const svc = read('src/lib/marketplace/service.ts');
  check('73L.16 marketplace filters: income band (assessed listings only), funding progress range, whitelisted sorts',
    /borrower_income_bracket = \$\$\{params\.length\}/.test(svc) && /minFundingPct/.test(svc) && /funding_pct: fundedPctSql/.test(svc));

  // ---- Live flow on the test database ------------------------------------------------------------
  await runPhase60AgreementUat({
    label: 'phase73-lender', tagPrefix: 'p73l',
    onReady: async (ctx) => {
      const { db, rec, borrower, lenders, maker, checker, agreementId, commitmentIds } = ctx;
      const listingId = String((await db.query(`SELECT marketplace_listing_id FROM p2p_loan_agreements WHERE id = $1;`, [agreementId])).rows[0].marketplace_listing_id);

      // Funding history and fees for a listing, by direct service call (listing may already be closed for discovery).
      const ins = await getListingInsights(db, listingId, { lenderId: BigInt(lenders[0].participantId), authUserId: BigInt(lenders[0].authUserId) });
      const lst = (await db.query(`SELECT status FROM marketplace_listings WHERE id = $1;`, [listingId])).rows[0];
      if (ins) {
        const json = JSON.stringify(ins);
        check('73L.17 insights: lender count and amounts without lender ids; fees shown; own exposure only',
          ins.fundingHistory.lendersCommitted === lenders.length && !json.includes(`"lender_id"`) && !json.includes(String(lenders[1].participantId) + '"')
            && ins.fees.lender.feeBps === 0 && BigInt(ins.fees.borrower.amountPaise) > 0n && BigInt(ins.yourExposure.onThisLoanPaise) > 0n,
          { f: ins.fundingHistory, fees: ins.fees.lender });
      } else {
        const r = await call(getInsights, `/api/v1/marketplace/listings/${listingId}/insights`, lenders[0].token, undefined, { id: listingId });
        check('73L.17 insights are not served for a listing no longer open', r.status === 404, { status: r.status, listing: lst?.status });
      }

      let filtersOk = true;
      let filterErr = '';
      try {
        const all = await MarketplaceService.getOpportunityDiscovery({ sortBy: 'funding_pct', sortOrder: 'DESC', limit: 50 }, db);
        const none = await MarketplaceService.getOpportunityDiscovery({ minFundingPct: 100, maxFundingPct: 100, incomeBracket: 'no-such-band' }, db);
        const scored = await MarketplaceService.getOpportunityDiscovery({ sortBy: 'internal_score', minFundingPct: 0, maxFundingPct: 99.99, incomeBracket: '₹50,000 - ₹75,000' }, db);
        const pcts = all.listings.map((x) => x.fundingPercentage);
        filtersOk = none.total === 0 && pcts.every((v, i) => i === 0 || pcts[i - 1] >= v) && scored.listings.every((x) => x.borrowerIncomeBracket === '₹50,000 - ₹75,000');
      } catch (e: any) { filtersOk = false; filterErr = String(e?.message || e); }
      check('73L.25 marketplace income-band and funding-progress filters run on the database; most-funded sort orders correctly', filtersOk, filterErr);

      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 73 test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      const first = (await db.query(`SELECT i.id FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
                                      WHERE s.agreement_id = $1 ORDER BY i.installment_number LIMIT 1;`, [agreementId])).rows[0];
      const paid = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(first.id), idempotencyKey: `uat-${rec.tag}-p0` });
      for (const c of (await db.query(`SELECT id FROM p2p_borrower_collections WHERE agreement_id = $1;`, [agreementId])).rows) {
        await call(distribute, `/api/v1/operations/collections/${c.id}/distribute`, checker.token, {}, { id: String(c.id) });
      }

      const oA = await call(getOrders, '/api/v1/lender/orders', lenders[0].token);
      const oB = await call(getOrders, '/api/v1/lender/orders', lenders[1].token);
      const mineA = (oA.json?.orders || []).find((o: any) => o.commitmentId === String(commitmentIds[0]));
      check('73L.18 orders: lender sees own commitment as paid out to the borrower with every step dated; not the other lender\'s',
        oA.status === 200 && mineA?.stage === 'DISBURSED' && !!mineA.dates.committedOn && !!mineA.dates.paidInOn && !!mineA.dates.disbursedOn
          && !(oA.json.orders as any[]).some((o) => o.commitmentId === String(commitmentIds[1]))
          && (oB.json?.orders || []).some((o: any) => o.commitmentId === String(commitmentIds[1])),
        { status: oA.status, mine: mineA, paid: paid.status });

      const pA = await call(getPortfolio, '/api/v1/lender/portfolio', lenders[0].token);
      const loanA = (pA.json?.active || []).find((l: any) => l.agreementId === String(agreementId));
      check('73L.19 portfolio: active loan shows principal and interest received after one EMI, ₹0 fees, outstanding below lent, not NPA',
        pA.status === 200 && !!loanA && BigInt(loanA.principalReceivedPaise) > 0n && BigInt(loanA.interestReceivedPaise) > 0n && loanA.feesDeductedPaise === '0'
          && BigInt(loanA.outstandingPrincipalPaise) < BigInt(loanA.principalLentPaise) && loanA.isNpa === false && loanA.dpd === 0,
        { status: pA.status, loanA });

      const today = todayIndia();
      const from = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
      const st = await call(getStatements, `/api/v1/lender/statements?from=${from}&to=${today}`, lenders[0].token);
      const types = new Set((st.json?.entries || []).map((e: any) => e.type));
      check('73L.20 statement has the commitment, pay-in and repayment payout split into principal and interest',
        st.status === 200 && types.has('COMMITMENT') && types.has('PAY_IN') && types.has('REPAYMENT_PAYOUT')
          && (st.json.entries as any[]).filter((e) => e.type === 'REPAYMENT_PAYOUT').every((e) => BigInt(e.principalPaise) + BigInt(e.interestPaise) === BigInt(e.moneyInPaise)),
        { status: st.status, types: [...types] });
      const bad = await call(getStatements, `/api/v1/lender/statements?from=${today}&to=${from}`, lenders[0].token);
      const csvRes = await getStatements(new NextRequest(`http://localhost:3000/api/v1/lender/statements?from=${from}&to=${today}&format=csv`, {
        headers: { authorization: `Bearer ${lenders[0].token}` } }));
      const csvText = await csvRes.text();
      check('73L.21 CSV download is an attachment with a header row; reversed dates rejected (400)',
        csvRes.status === 200 && /text\/csv/.test(String(csvRes.headers.get('content-type'))) && /attachment/.test(String(csvRes.headers.get('content-disposition')))
          && /^"Date","Type"/.test(csvText) && /REPAYMENT_PAYOUT/.test(csvText) && bad.status === 400,
        { status: csvRes.status, bad: bad.status });

      const cert = await call(getCertificate, `/api/v1/lender/interest-certificate?fy=${currentFinancialYear(today)}`, lenders[0].token);
      const badCert = await call(getCertificate, '/api/v1/lender/interest-certificate?fy=2026-29', lenders[0].token);
      const byBorrower = await call(getCertificate, '/api/v1/lender/interest-certificate', borrower.token);
      check('73L.22 interest certificate totals this year\'s interest; bad year 400; borrowers refused',
        cert.status === 200 && BigInt(cert.json?.certificate?.totalInterestPaise || '0') > 0n && cert.json.certificate.loans.length >= 1
          && badCert.status === 400 && byBorrower.status >= 400,
        { status: cert.status, total: cert.json?.certificate?.totalInterestPaise, bad: badCert.status, borrower: byBorrower.status });

      const perf = await call(getPerformance, '/api/v1/public/portfolio-performance', null);
      const pjson = JSON.stringify(perf.json || {});
      check('73L.23 public performance (no sign-in): includes this loan, carries the RBI caveat, exposes no ids or names',
        perf.status === 200 && perf.json.report.current.loansDisbursed >= 1 && /RBI does not accept any responsibility/.test(perf.json.report.rbiCaveat)
          && !pjson.includes(String((await db.query(`SELECT agreement_number FROM p2p_loan_agreements WHERE id = $1;`, [agreementId])).rows[0].agreement_number))
          && !/participant|lenderId|borrowerId|"email"/.test(pjson),
        { status: perf.status, loans: perf.json?.report?.current?.loansDisbursed });
    },
  });
  check('73L.26 the live flow ran (all live checks executed)', passed >= 24, { passed });

  return { passed, failed: errors.length, errors };
}
