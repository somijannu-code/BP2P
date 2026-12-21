// Phase 78: lender-side fixes from the 21 Dec live sweep.
// Home summary, limits and analytics read the same loan book as /api/v1/lender/portfolio; exposure for the RBI caps
// counts open commitments in full and paid-out loans at the lender's outstanding principal (closed loans at nothing);
// interest certificate and every lender page keep paise; agreements say "Review and sign" only when the lender
// still has to sign; plain words instead of technical labels.
import * as fs from 'fs';
import * as path from 'path';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { GET as getPortfolio } from '../../src/app/api/v1/lender/portfolio/route';
import { GET as getDashboard } from '../../src/app/api/v1/lender/dashboard/route';
import { GET as getAgreements } from '../../src/app/api/v1/agreements/route';
import { GET as getCertificate } from '../../src/app/api/v1/lender/interest-certificate/route';
import { currentFinancialYear, todayIndia } from '../../src/lib/lender/portfolio-service';
import { LenderExposureService } from '../../src/lib/lender-commitment/exposure-service';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '../../');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

export async function runPhase78LenderTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 78: lender home, limits, analytics, certificate, agreements, plain labels');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`78L ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Source guards -------------------------------------------------------------------------------
  const lenderFiles = [...walk(path.join(ROOT, 'src/app/lender')), ...walk(path.join(ROOT, 'src/components/lender'))];
  const rounding = lenderFiles.filter((f) => /formatRupees/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  check('78L.1 no lender page or component uses formatRupees (it rounds paise away)', rounding.length === 0, rounding);

  const technical = lenderFiles.filter((f) => /CSRF Defense Token|Authenticated Role|IDENTITY_SERVICE_SANDBOX|Simulated Sandbox|NIST SP 800|AES-256-GCM Encrypted|New Session ID/
    .test(fs.readFileSync(f, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n'))).map((f) => path.relative(ROOT, f));
  check('78L.2 no technical labels shown to lenders (CSRF token, role, provider codes, cipher names, session ids)', technical.length === 0, technical);

  const money = read('src/components/ui/Money.tsx');
  check('78L.3 Money never rounds paise away: any paise show two decimals', /% 100 !== 0/.test(money) && /twoDp/.test(money));

  const agr = read('src/app/lender/agreements/page.tsx');
  check('78L.4 agreements: "Review and sign" only while the lender still has to sign; paid-out loans are shown as such',
    /needsMySignature \? tp\('Review and sign'\) : tp\('View agreement'\)/.test(agr) && /isPaidOut = \['DISBURSED', 'CLOSED'\]/.test(agr) && /!a\.my_accepted/.test(agr)
      && /tp\('1 month'\)/.test(agr));
  const agrRoute = read('src/app/api/v1/agreements/route.ts');
  check('78L.5 my_accepted counts only an ACCEPTED signature on the current agreement version',
    /acceptance_status = 'ACCEPTED'/.test(agrRoute) && /version_number = a\.current_version_number/.test(agrRoute));

  const dash = read('src/app/api/v1/lender/dashboard/route.ts');
  check('78L.6 lender dashboard holdings come from the lender loan book (same source as the portfolio)',
    /listLenderLoans\(db, ctx\.lenderId\)/.test(dash) && /activeInvestmentsCount: book\.active\.length/.test(dash) && !/'ABCDE\*\*\*\*F'/.test(dash));

  const analytics = read('src/app/lender/analytics/page.tsx');
  check('78L.7 analytics: "committed, not yet paid out" is commitments less money paid out, never negative',
    /notYetPaidOut = confirmedCommitments > disbursedPrincipal \? confirmedCommitments - disbursedPrincipal : 0n/.test(analytics) && !/Repaid \(Sim\)|paise-exact|Months Term/.test(analytics));

  const prof = read('src/app/api/v1/lender/profile/route.ts');
  check('78L.8 profile bank account falls back to the masked account on the passed bank check', /BANK_ACCOUNT\?\.status === 'VERIFIED' \? verificationPillars\.BANK_ACCOUNT\.maskedRef/.test(prof));

  const exp = read('src/lib/lender-commitment/exposure-service.ts');
  check('78L.9 exposure: one shared rule for aggregate and per-borrower caps (open = full, paid out = outstanding, closed = 0)',
    (exp.match(/\$\{COMMITMENT_EXPOSURE_SQL\}/g) || []).length >= 4 && (exp.match(/\$\{COMMITMENT_DISBURSED_JOIN_SQL\}/g) || []).length >= 3
      && /status IN \('PENDING_CONFIRMATION', 'COMMITTED'\)/.test(exp));

  // ---- Live flow on the test database --------------------------------------------------------------
  let liveRan = false;
  await runPhase60AgreementUat({
    label: 'phase78-lender', tagPrefix: 'p78l',
    onReady: async (ctx) => {
      liveRan = true;
      const { db, rec, borrower, lenders, maker, checker, agreementId, commitmentIds } = ctx;
      const lenderA = lenders[0];
      const lid = BigInt(lenderA.participantId);
      const uid = BigInt(lenderA.authUserId);
      const listingId = BigInt((await db.query(`SELECT marketplace_listing_id FROM p2p_loan_agreements WHERE id = $1;`, [agreementId])).rows[0].marketplace_listing_id);
      const commitA = BigInt((await db.query(`SELECT commitment_amount_paise FROM lender_commitments WHERE id = $1;`, [String(commitmentIds[0])])).rows[0].commitment_amount_paise);

      // Before payout: the open commitment counts in full on both caps.
      const pre = await LenderExposureService.calculateLenderExposure(lid, uid, 0n, undefined, db);
      const preB = await LenderExposureService.calculateSingleBorrowerExposure(lid, listingId, 0n, undefined, db);
      check('78L.10 before payout: open commitment counts in full toward the aggregate and per-borrower caps',
        pre.onPlatformActiveCommitmentsPaise >= commitA && preB.existingCommitmentsToBorrowerPaise === commitA,
        { pre: pre.onPlatformActiveCommitmentsPaise, preB: preB.existingCommitmentsToBorrowerPaise, commitA });

      const agBefore = await call(getAgreements, '/api/v1/agreements', lenderA.token);
      const mineBefore = (agBefore.json?.agreements || agBefore.json?.data || []).find((a: any) => String(a.id) === String(agreementId));
      check('78L.11 agreements API tells the lender they have already signed (my_accepted) once both parties accepted',
        agBefore.status === 200 && !!mineBefore && mineBefore.my_accepted === true, { status: agBefore.status, mine: mineBefore && { status: mineBefore.status, my: mineBefore.my_accepted } });

      // Pay in, pay out, one EMI, distribute.
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 78 test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      const first = (await db.query(`SELECT i.id FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
                                      WHERE s.agreement_id = $1 ORDER BY i.installment_number LIMIT 1;`, [agreementId])).rows[0];
      await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(first.id), idempotencyKey: `uat-${rec.tag}-p0` });
      for (const c of (await db.query(`SELECT id FROM p2p_borrower_collections WHERE agreement_id = $1;`, [agreementId])).rows) {
        await call(distribute, `/api/v1/operations/collections/${c.id}/distribute`, checker.token, {}, { id: String(c.id) });
      }

      const p = await call(getPortfolio, '/api/v1/lender/portfolio', lenderA.token);
      const d = await call(getDashboard, '/api/v1/lender/dashboard', lenderA.token);
      const t = p.json?.totals || {};
      const m = d.json?.data?.metrics || {};
      check('78L.12 home summary equals the portfolio: active and closed loan counts, money paid out, still owed, principal and interest received',
        p.status === 200 && d.status === 200 && m.activeInvestmentsCount === (p.json.active || []).length && m.closedLoansCount === (p.json.closed || []).length
          && m.disbursedPrincipalPaise === t.principalLentPaise && m.outstandingPrincipalPaise === t.outstandingPrincipalPaise
          && m.totalPrincipalRecoveredPaise === t.principalReceivedPaise && m.totalInterestEarnedPaise === t.interestReceivedPaise
          && BigInt(m.outstandingPrincipalPaise) > 0n,
        { m: { a: m.activeInvestmentsCount, c: m.closedLoansCount, d: m.disbursedPrincipalPaise, o: m.outstandingPrincipalPaise, pr: m.totalPrincipalRecoveredPaise, i: m.totalInterestEarnedPaise }, t });

      // After payout: the loan counts at outstanding principal, not as an open commitment.
      const loanA = (p.json?.active || []).find((l: any) => String(l.agreementId) === String(agreementId));
      const post = await LenderExposureService.calculateLenderExposure(lid, uid, 0n, undefined, db);
      const postB = await LenderExposureService.calculateSingleBorrowerExposure(lid, listingId, 0n, undefined, db);
      const outstandingA = BigInt(loanA?.outstandingPrincipalPaise ?? -1);
      check('78L.13 after payout and one EMI: the loan counts at the lender\'s outstanding principal on both caps, below the original commitment',
        !!loanA && postB.existingCommitmentsToBorrowerPaise === outstandingA && outstandingA < commitA
          && post.onPlatformActiveInvestmentsPaise >= outstandingA && post.onPlatformActiveCommitmentsPaise === pre.onPlatformActiveCommitmentsPaise - commitA,
        { outstandingA, postB: postB.existingCommitmentsToBorrowerPaise, post: { inv: post.onPlatformActiveInvestmentsPaise, com: post.onPlatformActiveCommitmentsPaise }, pre: pre.onPlatformActiveCommitmentsPaise });

      const lim = d.json?.data?.limits || {};
      check('78L.14 limits widget uses the same exposure as the commitment-time check',
        lim.totalUtilizedPaise === post.totalCurrentP2pExposurePaise.toString(), { lim, exp: post.totalCurrentP2pExposurePaise });

      const agAfter = await call(getAgreements, '/api/v1/agreements', lenderA.token);
      const mineAfter = (agAfter.json?.agreements || agAfter.json?.data || []).find((a: any) => String(a.id) === String(agreementId));
      check('78L.15 paid-out agreement is DISBURSED and already signed by the lender (no "Review and sign")',
        !!mineAfter && mineAfter.status === 'DISBURSED' && mineAfter.my_accepted === true, mineAfter && { s: mineAfter.status, my: mineAfter.my_accepted });

      const cert = await call(getCertificate, `/api/v1/lender/interest-certificate?fy=${currentFinancialYear(todayIndia())}`, lenderA.token);
      const line = (cert.json?.certificate?.loans || []).find((l: any) => String(l.loan) === String(mineAfter?.agreement_number));
      check('78L.16 interest certificate keeps paise: certificate interest equals the portfolio interest received, to the paisa',
        cert.status === 200 && !!line && line.interestPaise === loanA?.interestReceivedPaise && line.principalPaise === loanA?.principalReceivedPaise,
        { status: cert.status, line, loanA: loanA && { i: loanA.interestReceivedPaise, p: loanA.principalReceivedPaise } });

      const other = await call(getDashboard, '/api/v1/lender/dashboard', borrower.token);
      check('78L.17 lender dashboard refuses a borrower session', other.status === 401 || other.status === 403, other.status);
    },
  });

  check('78L.18 the live sandbox loan flow ran (all live checks executed)', liveRan);

  console.log(`\nPhase 78 lender: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}

if (require.main === module) {
  runPhase78LenderTests().then((r) => { process.exit(r.failed ? 1 : 0); }).catch((e) => { console.error(e); process.exit(1); });
}
