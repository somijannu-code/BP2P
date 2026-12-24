// Phase 94 — loan terms and the on-time schedule, compare, calendar files and monthly lender statements, through the
// real routes on the real loan journey (Phase 60 UAT). Synthetic data only.
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { BASE, UatRecorder, call, createParticipantUser, createStaff, disableUatData, newTag } from '../../scripts/uat/uat-kit';
import { Money } from '../../src/lib/financial/money';
import { onTimeSchedule } from '../../src/lib/lender/on-time-schedule';
import { buildCalendar } from '../../src/lib/calendar/ics';
import { lenderStatement, listLenderLoans } from '../../src/lib/lender/portfolio-service';
import { buildMonthlyFigures, makeMonthlyStatement, monthRange, previousMonth } from '../../src/lib/lender/monthly-statement';
import { runLenderStatementsJob, LENDER_STATEMENTS_JOB } from '../../src/lib/jobs/lender-statements-job';
import { KNOWN_JOBS } from '../../src/lib/jobs/job-runner';
import { NotificationPreferenceService } from '../../src/lib/notifications/preferences';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { indiaDate } from '../../src/lib/time/india-date';
import { GET as borrowerCalendar } from '../../src/app/api/v1/borrower/loans/[id]/calendar/route';
import { GET as lenderCalendar } from '../../src/app/api/v1/lender/calendar/route';
import { GET as listStatements } from '../../src/app/api/v1/lender/monthly-statements/route';
import { GET as getStatement } from '../../src/app/api/v1/lender/monthly-statements/[month]/route';
import { GET as borrowerDashboard } from '../../src/app/api/v1/borrower/dashboard/route';
import { LenderCommitmentService } from '../../src/lib/lender-commitment/service';

const ROOT = path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8');

async function raw(handler: any, url: string, token: string | null, params?: Record<string, string>) {
  const req = new NextRequest(`${BASE}${url}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const res: Response = await handler(req, { params: Promise.resolve(params || {}) });
  const bytes = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get('content-type') || '', cache: res.headers.get('cache-control') || '', text: bytes.toString('utf8'), bytes };
}

export async function runPhase94CustomerToolsTests(): Promise<{ passed: number; failed: number; errors: string[] }> {
  console.log('\n=== Phase 94: loan terms, compare, calendar and monthly statements ===\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { const d = JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 500); errors.push(`${name}: ${d}`); console.log(`  ✗ ${name} ${d}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p94'));

  // ---- 1. The on-time schedule --------------------------------------------------------------------------------
  const s = onTimeSchedule(2500000n, 1400, 12)!;
  check('94T.1 the schedule is the agreement\u2019s own reducing-balance schedule: principal adds back to the amount lent, to the paisa',
    s.rows.length === 12 && s.rows.reduce((t, r) => t + r.principalPaise, 0n) === 2500000n && s.emiPaise === Money.calculateMonthlyEMI(2500000n, 1400, 12)
    && s.totalPaise === 2500000n + s.totalInterestPaise && s.totalInterestPaise > 190000n && s.totalInterestPaise < 200000n, s);
  check('94T.2 missing or out-of-range terms give no figure rather than a guess', [onTimeSchedule(0n, 1400, 12), onTimeSchedule(100n, 0, 12), onTimeSchedule(100n, 1400, 0), onTimeSchedule(100n, 1400, 37), onTimeSchedule(100n, 1400, Number.NaN)].every((x) => x === null));
  const terms = read('src/components/lender/LenderLoanTerms.tsx');
  check('94T.3 the terms say rate, length, how repayment works, fees, tax and that nothing is assured, on the listing and before agreeing',
    ['Interest rate', 'Length', 'How you are repaid', 'Fees to you', 'Tax', 'Not assured'].every((l) => terms.includes(`tp('${l}')`)) && /taxable income/.test(terms) && /not tax advice/.test(terms) && /not assured\./.test(terms)
    && !/expected return|you will earn|projected/i.test(terms)
    && read('src/app/lender/marketplace/[id]/page.tsx').includes('<LenderLoanTerms') && read('src/components/lender/LenderCommitmentWorkflowModal.tsx').includes('<LenderLoanTerms plain'));

  // ---- 2. Compare -----------------------------------------------------------------------------------------------
  const compare = read('src/components/lender/CompareLoans.tsx');
  check('94T.4 comparing shows at most 3 loans and cannot rank, recommend or commit',
    /MAX_COMPARE = 3/.test(compare) && !/\.sort\(|'(Best|Top|Recommended|Highest)|commitments|method: 'POST'/i.test(compare) && /order you ticked them/.test(compare) && !/borrowerName|fullName|phone|email/.test(compare));

  // ---- 3. Calendar format ----------------------------------------------------------------------------------------
  const cal = buildCalendar('Test; list', [{ uid: 'a-1', date: '2026-12-31', title: 'EMI due: ₹1,795.74', details: `One, two; three\\four\n${'ब'.repeat(60)}`, remindDaysBefore: [3, 1, 0] }], new Date('2026-12-23T06:30:00Z'));
  const lines = cal.split('\r\n');
  check('94T.5 the file is a valid all-day calendar: CRLF, 75-byte lines, escaped text, the day after as the end, reminders at 9 am',
    cal.endsWith('END:VCALENDAR\r\n') && !/[^\r]\n/.test(cal) && lines.every((l) => Buffer.byteLength(l) <= 75) && cal.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101')
    && cal.includes('DTSTAMP:20261223T063000Z') && cal.includes('SUMMARY:EMI due: ₹1\\,795.74') && cal.replace(/\r\n /g, '').includes(`One\\, two\\; three\\\\four\\n${'ब'.repeat(60)}`)
    && cal.includes('TRIGGER:-P2DT15H') && cal.includes('TRIGGER:-PT15H') && cal.includes('TRIGGER:PT9H') && cal.includes('X-WR-CALNAME:Test\\; list'), lines);

  // ---- 4. The real journey -----------------------------------------------------------------------------------------
  const uat = await runPhase60AgreementUat({ label: 'phase94-tools', tagPrefix: 'p94', onReady: async (ctx) => {
  try {
    // Fund, pay out, then the borrower pays EMI 1 and it is passed on to the lenders.
    const { borrower, lenders, maker, checker } = ctx;
    await fundAgreementViaApi(ctx);
    const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId: ctx.agreementId, idempotencyKey: `uat-${rec.tag}-d` });
    const dId = String(dReq.json?.disbursement?.id ?? '');
    await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 94 test approval' }, { id: dId });
    await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
    const emi1 = (await db.query(`SELECT id FROM p2p_repayment_installments WHERE agreement_id = $1 ORDER BY installment_number LIMIT 1;`, [ctx.agreementId])).rows[0];
    const pay = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(emi1?.id), idempotencyKey: `uat-${rec.tag}-emi1` });
    const collId = String(pay.json?.collection?.id ?? '');
    const dist = await call(distribute, `/api/v1/operations/collections/${collId}/distribute`, checker.token, {}, { id: collId });
    check('94T.6a the loan was paid out, EMI 1 was paid and passed on to the lenders', pay.status === 201 && dist.status === 200, [dReq.status, pay.status, dist.status, dist.json?.error]);
    const ag = (await db.query(`SELECT id, borrower_id, agreement_number FROM p2p_loan_agreements WHERE id = $1;`, [ctx.agreementId])).rows[0];
    const loanId = String(ag.id);
    const lender = { uid: lenders[0].authUserId, token: lenders[0].token };
    const lenderIds = lenders.map((l: any) => String(l.participantId));
    const other = await createParticipantUser(db, rec, 'LENDER', 'other-lender');
    const otherBorrower = await createParticipantUser(db, rec, 'BORROWER', 'other-borrower');
    const staff = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const today = istBusinessDate(new Date());

    const left = (await db.query(`SELECT installment_number, due_date FROM p2p_repayment_installments WHERE agreement_id = $1 AND status NOT IN ('PAID','WAIVED','CANCELLED') AND outstanding_total_paise > 0 AND due_date >= $2::date ORDER BY 1;`, [loanId, today])).rows;
    const mine = await raw(borrowerCalendar, `/api/v1/borrower/loans/${loanId}/calendar`, borrower.token, { id: loanId });
    const starts = (t: string) => [...t.matchAll(/DTSTART;VALUE=DATE:(\d{8})/g)].map((m) => m[1]);
    const want = left.map((r: any) => String(indiaDate(r.due_date)).replace(/-/g, ''));
    check('94T.7 a borrower gets exactly the EMI dates still to come, with reminders, and only the amount and loan number',
      mine.status === 200 && mine.type.startsWith('text/calendar') && mine.cache === 'no-store' && want.length > 0 && JSON.stringify(starts(mine.text)) === JSON.stringify(want)
      && (mine.text.match(/BEGIN:VALARM/g) || []).length === want.length * 2 && mine.text.includes(ag.agreement_number) && !/@uat|PAN|[A-Z]{5}\d{4}[A-Z]/.test(mine.text), { status: mine.status, want, got: starts(mine.text) });
    const p1 = await raw(borrowerCalendar, `/api/v1/borrower/loans/${loanId}/calendar`, otherBorrower.token, { id: loanId });
    const p2 = await raw(borrowerCalendar, `/api/v1/borrower/loans/${loanId}/calendar`, lender.token, { id: loanId });
    const p3 = await raw(borrowerCalendar, `/api/v1/borrower/loans/${loanId}/calendar`, null, { id: loanId });
    const p4 = await raw(borrowerCalendar, `/api/v1/borrower/loans/x/calendar`, borrower.token, { id: "1' OR 1=1" });
    check('94T.8 another borrower is told the loan is not found; a lender and a signed-out visitor are refused; a bad id is not found', p1.status === 404 && p2.status === 403 && p3.status === 401 && p4.status === 404, [p1.status, p2.status, p3.status, p4.status]);
    const all = await raw(lenderCalendar, '/api/v1/lender/calendar', lender.token);
    const one = await raw(lenderCalendar, `/api/v1/lender/calendar?loan=${loanId}`, lender.token);
    const notMine = await raw(lenderCalendar, `/api/v1/lender/calendar?loan=${loanId}`, other.token);
    const none = await raw(lenderCalendar, '/api/v1/lender/calendar', other.token);
    const asBorrower = await raw(lenderCalendar, '/api/v1/lender/calendar', borrower.token);
    check('94T.9 a lender gets the due dates of their own loans, marked as not guaranteed; nobody else\u2019s',
      all.status === 200 && one.status === 200 && JSON.stringify(starts(one.text)) === JSON.stringify(want) && /not guaranteed/.test(one.text.replace(/\r\n /g, '')) && !one.text.includes('VALARM')
      && notMine.status === 404 && none.status === 409 && asBorrower.status === 403, [all.status, one.status, notMine.status, none.status, asBorrower.status]);

    const home = await call(borrowerDashboard, '/api/v1/borrower/dashboard', borrower.token);
    check('94T.10 the borrower home says a paid-out loan is paid out', home.status === 200 && home.json?.data?.applications?.recent?.[0]?.progress?.step === 'PAID_OUT' && home.json.data.applications.recent[0].progress.stage === 4, home.json?.data?.applications?.recent?.[0]);

    const listing = (await db.query(`SELECT id, interest_rate_bps, tenure_months FROM marketplace_listings WHERE tenure_months > 0 AND interest_rate_bps > 0 ORDER BY id DESC LIMIT 1;`)).rows[0];
    const preview = await LenderCommitmentService.previewLenderCommitment({ lenderId: BigInt(lenderIds[0]), authUserId: BigInt(lender.uid), marketplaceListingId: BigInt(listing.id), proposedAmountPaise: 1000000n });
    const expect = onTimeSchedule(1000000n, Number(listing.interest_rate_bps), Number(listing.tenure_months))!;
    check('94T.11 the figures before committing are the reducing-balance ones, not flat interest on the full amount',
      preview.indicativeTotalInterestPaise === expect.totalInterestPaise && preview.indicativeMonthlyEmiPaise === expect.emiPaise
      && preview.indicativeTotalInterestPaise < (1000000n * BigInt(listing.interest_rate_bps) * BigInt(listing.tenure_months)) / 120000n, { p: preview.indicativeTotalInterestPaise, e: expect.totalInterestPaise });

    // ---- 5. Monthly statements ----------------------------------------------------------------------------------
    const month = today.slice(0, 7);
    const r = monthRange(month);
    const f = (await buildMonthlyFigures(db, lenderIds[0], month, today))!;
    const entries = await lenderStatement(db, lenderIds[0], r.from, r.to);
    const book = await listLenderLoans(db, lenderIds[0], today);
    const paid = entries.filter((e) => e.type === 'REPAYMENT_PAYOUT' || e.type === 'COOLING_OFF_PAYBACK');
    const add = (k: 'principalPaise' | 'interestPaise' | 'moneyInPaise') => paid.reduce((t, e) => t + BigInt(e[k]), 0n).toString();
    check('94T.12 a statement\u2019s figures are the ones on the lender\u2019s own screens, and principal + interest = received',
      f.received.principalPaise === add('principalPaise') && f.received.interestPaise === add('interestPaise') && f.received.totalPaise === add('moneyInPaise') && BigInt(f.received.totalPaise) > 0n
      && BigInt(f.received.principalPaise) + BigInt(f.received.interestPaise) === BigInt(f.received.totalPaise) && f.position.outstandingPaise === book.totals.outstandingPrincipalPaise && f.entries.length === entries.length, f.received);
    const by = 'test';
    const m1 = await makeMonthlyStatement(db, lenderIds[0], month, today, by);
    const m2 = await makeMonthlyStatement(db, lenderIds[0], month, today, by);
    const m3 = await makeMonthlyStatement(db, other.participantId, month, today, by);
    const count = Number((await db.query(`SELECT COUNT(*)::int AS n FROM lender_monthly_statements WHERE lender_id = $1 AND statement_month = $2;`, [lenderIds[0], month])).rows[0].n);
    check('94T.13 one statement per lender and month; a lender with no activity gets none', m1 === 'MADE' && m2 === 'ALREADY_MADE' && m3 === 'NO_ACTIVITY' && count === 1, [m1, m2, m3, count]);
    const list = await call(listStatements, '/api/v1/lender/monthly-statements', lender.token);
    const path1 = `/api/v1/lender/monthly-statements/${month}`;
    const js = await call(getStatement, path1, lender.token, undefined, { month });
    const pdf = await raw(getStatement, `${path1}?format=pdf`, lender.token, { month });
    const csv = await raw(getStatement, `${path1}?format=csv`, lender.token, { month });
    check('94T.14 the lender sees it in the list and downloads it as PDF and CSV',
      list.status === 200 && list.json.ready === true && list.json.statements[0]?.month === month && js.status === 200 && js.json.statement.received.totalPaise === f.received.totalPaise
      && pdf.status === 200 && pdf.bytes.subarray(0, 5).toString() === '%PDF-' && pdf.cache === 'no-store' && csv.status === 200 && csv.text.includes('Repayments received') && csv.text.includes(ag.agreement_number), [list.status, js.status, pdf.status, csv.status]);
    const o1 = await call(getStatement, path1, other.token, undefined, { month });
    const o2 = await call(getStatement, path1, borrower.token, undefined, { month });
    const o3 = await call(listStatements, '/api/v1/lender/monthly-statements', staff.token);
    const o4 = await call(getStatement, '/api/v1/lender/monthly-statements/2026-13', lender.token, undefined, { month: '2026-13' });
    const o5 = await call(listStatements, '/api/v1/lender/monthly-statements', null);
    check('94T.15 another lender, a borrower, staff and a signed-out visitor cannot read it; a bad month is not found', o1.status === 404 && o2.status === 403 && o3.status === 403 && o4.status === 404 && o5.status === 401, [o1.status, o2.status, o3.status, o4.status, o5.status]);

    // The job, for last month: one lender who made a commitment then.
    const first = `${month}-01`;
    const prev = previousMonth(today);
    await db.query(`UPDATE lender_commitments SET committed_at = $2::timestamptz WHERE lender_id = $1;`, [lenderIds[0], `${prev}-15T12:00:00+05:30`]);
    await db.query(`DELETE FROM scheduled_job_runs WHERE job_name = $1;`, [LENDER_STATEMENTS_JOB]);
    const j1: any = await runLenderStatementsJob({ businessDate: first, host: 'test' });
    const j2: any = await runLenderStatementsJob({ businessDate: first, host: 'test' });
    const note = async () => (await db.query(`SELECT title, message, action_url FROM in_app_notifications WHERE recipient_id = $1 AND event_key = $2;`, [lenderIds[0], `MONTHLY_STATEMENT_READY:monthly-statement:${prev}`])).rows;
    const notes = await note();
    check('94T.16 the job makes last month\u2019s statements once, tells the lender, and puts no figures in the message',
      j1.outcome === 'SUCCEEDED' && j1.summary.month === prev && j1.summary.made >= 1 && j1.summary.failed === 0 && j2.outcome === 'ALREADY_SUCCEEDED' && notes.length === 1 && !/₹|\d{3,}\.\d/.test(notes[0].title + notes[0].message)
      && notes[0].action_url === '/lender/transactions', { j1, j2, notes });
    await db.query(`DELETE FROM scheduled_job_runs WHERE job_name = $1;`, [LENDER_STATEMENTS_JOB]);
    const again: any = await runLenderStatementsJob({ businessDate: first, host: 'test' });
    check('94T.17 running it again makes nothing new and sends nothing twice', again.outcome === 'SUCCEEDED' && again.summary.made === 0 && again.summary.alreadyMade >= 1 && (await note()).length === 1, again);
    // Opt-out: the statement is still made, but no message is sent.
    await NotificationPreferenceService.update(lender.uid, 'LENDER', [{ category: 'PERIODIC_SUMMARIES', channel: 'IN_APP', enabled: false }, { category: 'PERIODIC_SUMMARIES', channel: 'EMAIL', enabled: false }], 'API');
    await db.query(`DELETE FROM scheduled_job_runs WHERE job_name = $1;`, [LENDER_STATEMENTS_JOB]);
    await db.query(`DELETE FROM lender_monthly_statements WHERE lender_id = $1 AND statement_month = $2;`, [lenderIds[0], prev]);
    await db.query(`DELETE FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE 'MONTHLY_STATEMENT_READY:%';`, [lenderIds[0]]);
    const quiet: any = await runLenderStatementsJob({ businessDate: first, host: 'test' });
    check('94T.18 a lender who switched monthly summaries off still gets the statement, without a message', quiet.summary.made >= 1 && (await note()).length === 0, quiet);
    const mid: any = await runLenderStatementsJob({ businessDate: `${previousMonth(first)}-20` });
    let future = '';
    try { await runLenderStatementsJob({ businessDate: '2999-01-01' }); } catch (e: any) { future = String(e.message); }
    check('94T.19 on other days it does nothing, and a future date is refused', mid.outcome === 'NOT_DUE' && /FUTURE_BUSINESS_DATE_REFUSED/.test(future));

    // ---- 6. Before migration 081 --------------------------------------------------------------------------------
    await db.query(`ALTER TABLE lender_monthly_statements RENAME TO lender_monthly_statements_off;`);
    try {
      const l0 = await call(listStatements, '/api/v1/lender/monthly-statements', lender.token);
      const g0 = await call(getStatement, path1, lender.token, undefined, { month });
      const jobOff: any = await runLenderStatementsJob({ businessDate: `${month}-01` });
      check('94T.20 before the database update the page says statements are not on yet and the job stands aside', l0.status === 200 && l0.json.ready === false && l0.json.statements.length === 0 && g0.status === 404 && jobOff.outcome === 'NEEDS_DATABASE_UPDATE', [l0, g0.status, jobOff]);
    } finally {
      await db.query(`ALTER TABLE lender_monthly_statements_off RENAME TO lender_monthly_statements;`);
    }
  } catch (e: any) {
    errors.push(`94T unexpected: ${String(e?.stack || e).slice(0, 500)}`);
    console.log(`  ✗ unexpected: ${String(e?.message || e)}`);
  }
  } });
  check('94T.6 the loan journey ran', uat.outcome === 'PASS', uat.steps.filter((x) => x.status === 'FAIL').map((x) => x.name));
  await disableUatData(db, rec).catch(() => undefined);
  // A lender who only made a commitment has no loan yet: the figures must still be storable (no bigint left in them).
  const onlyCommitted: any = { query: async (q: string) => ({ rows: /FROM lender_commitments/.test(q) ? [{ commitment_uuid: 'c', commitment_amount_paise: '500000', committed_at: '2026-12-10', anonymized_borrower_code: 'B-1' }] : [] }) };
  const early = await buildMonthlyFigures(onlyCommitted, '1', '2026-12', '2027-01-01');
  check('94T.22 a lender with a commitment and no loan yet gets a statement with zero figures', !!early && JSON.parse(JSON.stringify(early)).position.outstandingPaise === '0' && early.received.totalPaise === '0' && early.entries.length === 1, early?.position);
  const cron = read('src/app/api/v1/internal/cron/run/route.ts');
  check('94T.21 the job is known, runs with DAILY and can be run by staff', (KNOWN_JOBS as readonly string[]).includes(LENDER_STATEMENTS_JOB) && /LENDER_STATEMENTS_JOB, PORTFOLIO_SNAPSHOT_JOB\] as JobName/.test(cron) && /LENDER_MONTHLY_STATEMENTS:/.test(read('src/app/api/v1/admin/jobs/run/route.ts')) && /LENDER_MONTHLY_STATEMENTS/.test(read('src/components/admin/JobRunPanel.tsx')));

  console.log(`\n  Phase 94 customer tools: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
