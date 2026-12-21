// =============================================================================
// Phase 74: listing funding window (LISTING_EXPIRY), preferred EMI day (1-10) and the draft
// penal-charges disclosure. Runs on the test database with synthetic sandbox participants; no real
// money moves and nothing is charged.
// =============================================================================
import * as fs from 'fs';
import * as path from 'path';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { GET as getKfs } from '../../src/app/api/v1/agreements/[id]/kfs/route';
import {
  firstEmiDate, emiDueDates, parseEmiDay, fundingDeadline, penalChargesLevied, penalChargeDisclosure,
  hasPhase74Schema, LISTING_FUNDING_WINDOW_DAYS, SERVICING_POLICY_STATUS,
} from '../../src/lib/pricing/servicing-policy';
import { validateContractualMaturity, istBusinessDate } from '../../src/lib/servicing/date-utils';
import { expireDueListings, runListingExpiryJob } from '../../src/lib/jobs/listing-expiry-job';
import { KNOWN_JOBS } from '../../src/lib/jobs/job-runner';
import { kfsTermsHash, KFS_VERSION } from '../../src/lib/borrower/kfs';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase74FundingTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 74: funding window, preferred EMI day, penal charges disclosure');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`74F ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Pure policy ---------------------------------------------------------------------------------
  check('74F.1 first EMI is on the chosen day, at least 15 days after payout',
    firstEmiDate('2026-12-18', 5) === '2027-01-05' && firstEmiDate('2026-12-25', 5) === '2027-02-05' && firstEmiDate('2026-12-01', 10) === '2027-01-10',
    [firstEmiDate('2026-12-18', 5), firstEmiDate('2026-12-25', 5), firstEmiDate('2026-12-01', 10)]);
  const dd = emiDueDates('2027-01-28', 1, 12);
  check('74F.2 EMIs fall monthly on the chosen day (across year end and February)',
    dd.length === 12 && dd[0] === '2027-03-01' && dd[11] === '2028-02-01' && dd.every((d) => d.endsWith('-01')), dd);
  let bad = 0;
  for (const v of [0, 11, 3.5, 'x', -1]) { try { parseEmiDay(v); } catch { bad++; } }
  check('74F.3 EMI day accepts 1-10 only; blank clears it; missing leaves it unchanged',
    bad === 5 && parseEmiDay(7) === 7 && parseEmiDay('3') === 3 && parseEmiDay('') === null && parseEmiDay(null) === null && parseEmiDay(undefined) === undefined, bad);
  const t0 = new Date('2026-12-20T05:00:00Z');
  check('74F.4 funding deadline is the policy window from publication',
    LISTING_FUNDING_WINDOW_DAYS === 14 && fundingDeadline(t0).toISOString() === '2027-01-03T05:00:00.000Z');
  const pen = penalChargeDisclosure();
  check('74F.5 penal charge is a draft: disclosed, not levied, fixed, not interest',
    SERVICING_POLICY_STATUS === 'DRAFT_PENDING_BOARD_APPROVAL' && penalChargesLevied() === false && pen.levied === false
      && /not being collected/.test(pen.notice) && /not added to your interest rate/.test(pen.summary) && pen.perMissedInstalmentPaise === '30000', pen);
  // Maturity: with an EMI day the last EMI may fall after "execution + tenure"; still within 36 months.
  const legs = emiDueDates('2026-12-25', 5, 12).map((d, i) => ({ installmentNumber: i + 1, dueDate: d }));
  let withoutDay = '';
  try { validateContractualMaturity({ executionDate: '2026-12-25', tenureMonths: 12, scheduleLegs: legs }); } catch (e: any) { withoutDay = String(e.message); }
  let withDay: any = null;
  try { withDay = validateContractualMaturity({ executionDate: '2026-12-25', tenureMonths: 12, scheduleLegs: legs, preferredEmiDay: 5 }); } catch (e: any) { withDay = String(e.message); }
  check('74F.6 schedule validation accepts the chosen-day schedule only when an EMI day was chosen',
    /MATURITY_DATE_EXCEEDED/.test(withoutDay) && withDay?.contractualMaturityDate === '2028-01-05', { withoutDay, withDay });
  const base = {
    version: KFS_VERSION, agreementId: '1', agreementNumber: 'A', agreementVersionNumber: 1, borrowerId: '2', principalPaise: '100', processingFeePaise: '2',
    netDisbursedPaise: '98', interestRateBps: 1350, aprBps: 1600, tenureMonths: 12, numberOfInstalments: 12, monthlyEmiPaise: '9', totalInterestPaise: '8',
    totalCostOfCreditPaise: '10', totalRepaymentPaise: '108', participatingLenders: 2, coolingOffDays: 3,
  };
  check('74F.7 KFS hash covers the EMI day and the penal-charge terms',
    kfsTermsHash({ ...base, preferredEmiDay: null, penalCharges: pen }) !== kfsTermsHash({ ...base, preferredEmiDay: 5, penalCharges: pen })
      && kfsTermsHash({ ...base, preferredEmiDay: 5, penalCharges: pen }) !== kfsTermsHash({ ...base, preferredEmiDay: 5, penalCharges: { ...pen, perMissedInstalmentPaise: '50000' } }));

  // ---- Wiring (source guards) ------------------------------------------------------------------------
  const svc = read('src/lib/marketplace/service.ts');
  check('74F.8 publishing uses the policy window, not a hard-coded 30 days',
    /fundingDeadline\(new Date\(\), LISTING_FUNDING_WINDOW_DAYS\)/.test(svc) && !/30 \* 24 \* 60 \* 60 \* 1000\); \/\/ 30-day listing tenure/.test(svc));
  const cron = read('src/app/api/v1/internal/cron/run/route.ts');
  check('74F.9 LISTING_EXPIRY is a known job, runs first in DAILY, staff may run it',
    (KNOWN_JOBS as readonly string[]).includes('LISTING_EXPIRY') && /\[LISTING_EXPIRY_JOB, LENDER_PAYIN_SWEEP_JOB/.test(cron)
      && /LISTING_EXPIRY: \['ADMIN', 'OPERATIONS'\]/.test(read('src/app/api/v1/admin/jobs/run/route.ts')) && /LISTING_EXPIRY/.test(read('src/components/admin/JobRunPanel.tsx')));
  const job = read('src/lib/jobs/listing-expiry-job.ts');
  check('74F.10 expiry never moves money or re-allocates commitments (Model A)',
    !/escrow_transfer|INSERT INTO p2p_lender_payins|auto.?invest|reallocat/i.test(job.replace(/^\/\/.*$/gm, '')) && /FOR UPDATE/.test(job));
  check('74F.11 apply form offers EMI days 1-10; KFS, listing fees and repayments page show the late charge',
    /preferredEmiDay: formData\.emiDay/.test(read('src/app/borrower/apply/page.tsx'))
      && (/Late payment charge/.test(read('src/components/borrower/KeyFactStatement.tsx'))
        || (/kfs\.lateCharge/.test(read('src/components/borrower/KeyFactStatement.tsx')) && /'kfs\.lateCharge': 'Late payment charge'/.test(read('src/lib/i18n/en.ts'))))
      && /borrowerLatePayment/.test(read('src/components/lender/ListingInsightsPanels.tsx'))
      && /LatePaymentChargeNotice/.test(read('src/app/borrower/repayments/page.tsx')));
  check('74F.12 marketplace shows when funding closes', /Funding closes/.test(read('src/app/lender/marketplace/page.tsx')) && /fundingClosesOn/.test(read('src/components/lender/ListingInsightsPanels.tsx')));

  // ---- Database: funding window expiry --------------------------------------------------------------
  const db: any = await PostgresConnectionManager.getClient();
  check('74F.13 migration 062 columns are present', await hasPhase74Schema(db));
  const cons = (await db.query(
    `SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname IN ('chk_blr_preferred_emi_day', 'chk_p2p_sched_preferred_emi_day', 'chk_mkt_funding_window_days');`
  )).rows;
  check('74F.14 the database refuses an EMI day outside 1-10 (and a funding window outside 1-60 days)',
    cons.length === 3 && cons.filter((c: any) => /preferred_emi_day/.test(c.conname)).every((c: any) => /1\b[\s\S]*10\b/.test(c.def)), cons);

  const tag = crypto.randomBytes(4).toString('hex');
  const mk = async (n: number, role: 'BORROWER' | 'LENDER') => {
    const p = await db.query(
      `INSERT INTO participants (id, participant_type, mobile_number, email, status)
       VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), $1, $2, $3, 'ACTIVE') RETURNING id;`,
      [role === 'LENDER' ? 'INDIVIDUAL_LENDER' : 'BORROWER', `8${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p74.${n}.${tag}@sandbox.test`]
    );
    const pid = Number(p.rows[0].id);
    const a = await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
       VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM auth_users), $1, 'h', 's', $2, $3, false, 'ACTIVE') RETURNING id;`,
      [`p74.${n}.${tag}@sandbox.test`, role, pid]
    );
    for (const t of ['participants', 'auth_users']) {
      await db.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT MAX(id) FROM ${t}));`).catch(() => undefined);
    }
    return { pid, uid: Number(a.rows[0].id) };
  };
  const B = await mk(1, 'BORROWER');
  const L1 = await mk(2, 'LENDER');
  const L2 = await mk(3, 'LENDER');
  const listing = async (code: string, expiresSql: string, target: number, funded: number) => Number((await db.query(
    `INSERT INTO marketplace_listings (
       listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry, risk_grade, risk_category, credit_score, score_label,
       target_principal_paise, funded_principal_paise, remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
       min_investment_slice_paise, max_investment_slice_paise, status, expires_at, auth_user_id
     ) VALUES (gen_random_uuid(), $1, 'TIER_1', 'General Services', 'GRADE_A', 'LOW_RISK', 760, 'BANKSCART INTERNAL ASSESSMENT',
       $2, $3, $4, 12, 1350, 1600, 10000, 5000000, 'ACTIVE', ${expiresSql}, $5) RETURNING id;`,
    [`BRW-74-${code}-${tag}`, target, funded, target - funded, B.uid]
  )).rows[0].id);
  const due = await listing('DUE', `CURRENT_TIMESTAMP - INTERVAL '1 hour'`, 2000000, 700000);
  const future = await listing('OPEN', `CURRENT_TIMESTAMP + INTERVAL '5 days'`, 2000000, 700000);
  const full = await listing('FULL', `CURRENT_TIMESTAMP - INTERVAL '1 hour'`, 1000000, 1000000);
  const commit = async (l: number, who: { pid: number; uid: number }, amt: number, status: string) => Number((await db.query(
    `INSERT INTO lender_commitments (auth_user_id, lender_id, marketplace_listing_id, commitment_amount_paise, status, terms_snapshot, exposure_snapshot,
       statutory_declarations_acknowledged, consent_hash)
     VALUES ($1, $2, $3, $4, $5, '{}'::jsonb, '{}'::jsonb, true, $6) RETURNING id;`,
    [who.uid, who.pid, l, amt, status, `p74-${tag}-${l}-${who.pid}`]
  )).rows[0].id);
  const c1 = await commit(due, L1, 500000, 'COMMITTED');
  const c2 = await commit(due, L2, 200000, 'PENDING_CONFIRMATION');
  const cOpen = await commit(future, L1, 700000, 'COMMITTED');

  const s1 = await expireDueListings();
  const st = async (id: number) => (await db.query(`SELECT status, expired_at FROM marketplace_listings WHERE id = $1;`, [id])).rows[0];
  const cst = async (id: number) => (await db.query(`SELECT status FROM lender_commitments WHERE id = $1;`, [id])).rows[0]?.status;
  const dueRow = await st(due);
  check('74F.15 an unfunded listing past its deadline expires and records when',
    dueRow.status === 'EXPIRED' && !!dueRow.expired_at && (await st(future)).status === 'ACTIVE', { dueRow, s1 });
  check('74F.16 its open commitments lapse; other listings are untouched',
    (await cst(c1)) === 'EXPIRED' && (await cst(c2)) === 'EXPIRED' && (await cst(cOpen)) === 'COMMITTED');
  check('74F.17 a fully funded listing past its deadline is skipped (formation goes ahead)',
    (await st(full)).status === 'ACTIVE' && s1.skipped.some((x) => x.listingId === String(full)), s1.skipped);
  const ev = (await db.query(
    `SELECT COUNT(*)::int AS n FROM lender_commitment_lifecycle_events WHERE commitment_id = ANY($1::bigint[]) AND to_status = 'EXPIRED' AND actor_role = 'SYSTEM';`, [[c1, c2]]
  )).rows[0].n;
  const hist = (await db.query(`SELECT COUNT(*)::int AS n FROM listing_state_history WHERE listing_id = $1 AND new_status = 'EXPIRED' AND actor_type = 'SYSTEM_CRON';`, [due])).rows[0].n;
  check('74F.18 every change is audited (commitment events and listing history)', Number(ev) === 2 && Number(hist) === 1, { ev, hist });
  const notes = async (pid: number, like: string) => Number((await db.query(
    `SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE $2;`, [pid, like])).rows[0].n);
  check('74F.19 borrower and each lender are told once',
    (await notes(B.pid, `LISTING_EXPIRED:listing:${due}`)) === 1 && (await notes(L1.pid, `COMMITMENT_LAPSED:commitment:${c1}`)) === 1
      && (await notes(L2.pid, `COMMITMENT_LAPSED:commitment:${c2}`)) === 1);
  const before = Number((await db.query(`SELECT COUNT(*)::int AS n FROM lender_commitment_lifecycle_events WHERE commitment_id = ANY($1::bigint[]);`, [[c1, c2]])).rows[0].n);
  await expireDueListings();
  const after = Number((await db.query(`SELECT COUNT(*)::int AS n FROM lender_commitment_lifecycle_events WHERE commitment_id = ANY($1::bigint[]);`, [[c1, c2]])).rows[0].n);
  check('74F.20 running again changes nothing and sends nothing new',
    before === after && (await notes(B.pid, `LISTING_EXPIRED:%`)) === 1 && (await notes(L1.pid, `COMMITMENT_LAPSED:%`)) === 1, { before, after });
  const j1 = await runListingExpiryJob({ businessDate: '2020-02-03' });
  const j2 = await runListingExpiryJob({ businessDate: '2020-02-03' });
  let future2 = '';
  try { await runListingExpiryJob({ businessDate: '2999-01-01' }); } catch (e: any) { future2 = String(e.message); }
  check('74F.21 the job runs once per business date and refuses future dates',
    j1.outcome === 'SUCCEEDED' && j2.outcome === 'ALREADY_SUCCEEDED' && /FUTURE_BUSINESS_DATE_REFUSED/.test(future2), { j1: j1.outcome, j2: j2.outcome });

  // ---- Live flow: EMI day on a real agreement and its repayment schedule ---------------------------
  let liveChecks = 0;
  const live = (name: string, ok: boolean, detail?: unknown) => { liveChecks++; check(name, ok, detail); };
  const r = await runPhase60AgreementUat({
    label: 'phase74-emi-day', tagPrefix: 'p74e',
    onReady: async (ctx) => {
      const { db: d, rec, borrower, maker, checker, agreementId } = ctx;
      const id = String(agreementId);
      const before = await call(getKfs, `/api/v1/agreements/${id}/kfs`, borrower.token, undefined, { id });
      await d.query(`UPDATE borrower_loan_requests SET preferred_emi_day = 7 WHERE id = (SELECT loan_request_id FROM p2p_loan_agreements WHERE id = $1);`, [id]);
      const kfs = await call(getKfs, `/api/v1/agreements/${id}/kfs`, borrower.token, undefined, { id });
      live('74F.22 the KFS shows the chosen EMI day and the draft late-payment charge, and a changed EMI day changes its hash',
        kfs.status === 200 && kfs.json?.kfs?.preferredEmiDay === 7 && kfs.json?.kfs?.penalCharges?.levied === false
          && before.json?.kfs?.hash && kfs.json?.kfs?.hash !== before.json?.kfs?.hash
          && kfs.json.kfs.warnings.some((w: string) => /day 7 of each month/.test(w)), kfs.json?.kfs);
      await fundAgreementViaApi(ctx);
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId: id, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 74 emi day test approval' }, { id: dId });
      await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      const sched = (await d.query(
        `SELECT s.id, s.preferred_emi_day FROM p2p_repayment_schedules s WHERE s.agreement_id = $1 ORDER BY s.id DESC LIMIT 1;`, [id]
      )).rows[0];
      const inst = sched ? (await d.query(
        `SELECT installment_number, due_date::text AS due FROM p2p_repayment_installments WHERE schedule_id = $1 ORDER BY installment_number;`, [sched.id]
      )).rows : [];
      // The sandbox payout settles today (India date), which is the schedule's value date.
      const payoutDay = istBusinessDate(new Date());
      const gap = inst[0] ? Math.round((Date.parse(`${String(inst[0].due).slice(0, 10)}T00:00:00Z`) - Date.parse(`${payoutDay}T00:00:00Z`)) / 86400000) : -1;
      live('74F.23 after payout every EMI falls on day 7, the first at least 15 days after payout',
        !!sched && Number(sched.preferred_emi_day) === 7 && inst.length > 0 && inst.every((x: any) => String(x.due).slice(8, 10) === '07') && gap >= 15 && gap <= 45,
        { sched, gap, first: inst[0], n: inst.length });
    },
  });
  check('74F.24 the live flow ran (all live checks executed)', liveChecks >= 2, { outcome: r.outcome, liveChecks, steps: r.steps?.filter((s: any) => s.status === 'FAIL').slice(0, 3) });

  console.log(`\nPhase 74 funding window and EMI day: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
