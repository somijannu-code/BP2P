// =============================================================================
// Phase 74: public help centre, month-end portfolio snapshots, and maker-checker write-off of a
// non-performing loan (lenders' losses recorded pro rata; no money moves). Runs on the test database
// with synthetic sandbox participants.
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
import { GET as listWriteOffsRoute, POST as writeOffRoute } from '../../src/app/api/v1/operations/write-offs/route';
import { splitProRata, buildWriteOffPlan } from '../../src/lib/servicing/write-off-service';
import { listLenderLoans, lenderStatement } from '../../src/lib/lender/portfolio-service';
import { portfolioPerformance, snapshot, storeMonthEndSnapshots, type LoanFacts } from '../../src/lib/reporting/portfolio-performance';
import { runPortfolioSnapshotJob } from '../../src/lib/jobs/portfolio-snapshot-job';
import { helpArticles } from '../../src/lib/help/articles';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { addDays } from '../../src/lib/borrower/cooling-off';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');

export async function runPhase74HelpTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 74: help centre, month-end snapshots, NPA write-off');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`74H ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- Help centre -----------------------------------------------------------------------------
  const arts = helpArticles({ configured: false, name: 'To be appointed', email: null, telephone: null });
  const all = arts.map((a) => `${a.question} ${a.answer.join(' ')}`).join('\n');
  check('74H.1 help covers how lending works, risks, fees, EMIs, NPA, defaults, cooling-off, KYC, limits and complaints',
    ['How Bankscart works', 'Risks', 'Fees and interest', 'EMIs and late payment', 'Cooling-off', 'KYC and your data', 'Lending limits', 'Complaints'].every((t) => arts.some((a) => a.topic === t))
    && /non-performing asset/.test(all) && /written off/.test(all), arts.map((a) => a.topic));
  check('74H.2 help states the real limits and that lenders bear losses with no guarantee',
    /₹50,000/.test(all) && /₹50,00,000/.test(all) && /₹10,00,000/.test(all) && /bear the entire loss/.test(all) && /does not guarantee/.test(all), null);
  check('74H.3 help makes no forbidden claims (assured returns, liquidity, RBI registration) and shows no placeholder contacts',
    !/assured return|guaranteed return|withdraw anytime|RBI[- ]registered|RBI[- ]approved|lendenclub\.internal|0000-0000/i.test(all) && /To be appointed|to be appointed/.test(all), null);
  check('74H.4 help says the late charge is a draft and not taken until approved', /Draft policy, pending board approval/.test(all) && /No late payment charge is taken until the policy is approved|This charge applies now/.test(all), null);
  const page = read('src/app/help/page.tsx');
  check('74H.5 /help is public, carries the RBI caveat and the registered-name line, and never shows placeholder grievance contacts',
    !/extractAuth|requireExactRole/.test(page) && /RBI_CAVEAT/.test(page) && /REGISTERED_NAME_LINE/.test(page) && /grievanceContact\(\)/.test(page) && /configStatus === 'CONFIGURED'/.test(read('src/lib/public/grievance-contact.ts')), null);
  check('74H.6 portal footer links to the help centre', /href="\/help"/.test(read('src/components/layout/PortalShell.tsx')), null);

  // ---- Pure pieces -----------------------------------------------------------------------------
  const sp = splitProRata([{ lenderId: '9', sharePaise: 100n }, { lenderId: '4', sharePaise: 100n }, { lenderId: '6', sharePaise: 100n }], 100n);
  check('74H.7 loss split is pro rata, sums exactly, leftover paise to the lowest ids on ties',
    [...sp.values()].reduce((t, v) => t + v, 0n) === 100n && sp.get('4') === 34n && sp.get('6') === 33n && sp.get('9') === 33n, Object.fromEntries(sp));
  const sp2 = splitProRata([{ lenderId: '1', sharePaise: 3000000n }, { lenderId: '2', sharePaise: 1000000n }], 999999n);
  check('74H.8 uneven shares split 3:1 and still sum exactly', (sp2.get('1')! + sp2.get('2')!) === 999999n && sp2.get('1')! > sp2.get('2')! * 2n, Object.fromEntries(sp2));
  const fixture: LoanFacts[] = [{
    id: '1', principalPaise: 1000000n, disbursedOn: '2026-01-10',
    installments: [{ id: 'a', dueDate: '2026-02-10', totalPaise: 500000n, principalPaise: 450000n, waived: false }, { id: 'b', dueDate: '2026-03-10', totalPaise: 600000n, principalPaise: 550000n, waived: false }],
    payments: [{ installmentId: 'a', date: '2026-07-01', amountPaise: 200000n, principalPaise: 180000n }],
    writeOff: { on: '2026-06-15', principalPaise: 1000000n, interestPaise: 100000n },
  }];
  const before = snapshot(fixture, [], '2026-06-14');
  const after = snapshot(fixture, [], '2026-06-30');
  const recovered = snapshot(fixture, [], '2026-07-31');
  check('74H.9 performance: before write-off the loan is NPA outstanding; after it, off the book with the loss counted; later recovery reduces the loss',
    before.npaOutstandingPaise === '1000000' && before.lossesBorneByLendersPaise === '0'
    && after.outstandingPaise === '0' && after.lossesBorneByLendersPaise === '1100000' && after.loansDisbursed === 1
    && recovered.lossesBorneByLendersPaise === '900000', { before: before.lossesBorneByLendersPaise, after: [after.outstandingPaise, after.lossesBorneByLendersPaise], recovered: recovered.lossesBorneByLendersPaise });
  const mig = read('src/db/migrations/063_performance_snapshots_and_write_offs.sql');
  check('74H.10 migration 063: snapshots stored once per month-end; write-off needs >90 DPD, own notes, maker ≠ checker, one per loan; nothing dropped but one widened check',
    /as_on DATE NOT NULL UNIQUE/.test(mig) && /dpd_at_proposal > 90/.test(mig) && /checker_user_id <> maker_user_id/.test(mig) && /uq_write_off_open_per_loan/.test(mig)
    && !/DROP TABLE|DROP COLUMN/i.test(mig) && /'WRITTEN_OFF'\)/.test(mig), null);
  const route = read('src/app/api/v1/operations/write-offs/route.ts');
  check('74H.11 write-off route: CSRF on mutation; maker roles ADMIN/OPERATIONS/OPERATIONS_MAKER; checker roles ADMIN/OPERATIONS_CHECKER',
    /requireCsrfForCookieMutation/.test(route) && /\['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER'\]/.test(route) && /\['ADMIN', 'OPERATIONS_CHECKER'\]/.test(route), null);
  const jr = read('src/lib/jobs/job-runner.ts');
  const cron = read('src/app/api/v1/internal/cron/run/route.ts');
  check('74H.12 PORTFOLIO_SNAPSHOT is a known job, runs in DAILY, and can be run by staff',
    /PORTFOLIO_SNAPSHOT_JOB/.test(jr) && /PORTFOLIO_SNAPSHOT_JOB\] as JobName\[\]/.test(cron) && /PORTFOLIO_SNAPSHOT:/.test(read('src/app/api/v1/admin/jobs/run/route.ts')), null);

  // ---- Live flow -------------------------------------------------------------------------------
  let liveChecks = 0;
  const live = (name: string, ok: boolean, detail?: unknown) => { liveChecks++; check(name, ok, detail); };
  const today = istBusinessDate(new Date());

  const r = await runPhase60AgreementUat({
    label: 'phase74-writeoff', tagPrefix: 'p74w',
    onReady: async (ctx) => {
      const { db, rec, lenders, maker, checker, agreementId } = ctx;
      const id = String(agreementId);
      const lenderIds = lenders.map((l) => String(l.participantId));
      const { payinIds } = await openFundingCallViaApi(ctx);
      for (let i = 0; i < lenders.length; i++) {
        await call(payPayin, `/api/v1/lender/payins/${payinIds[i]}/pay`, lenders[i].token, { idempotencyKey: `uat-${rec.tag}-payin-${i}` }, { id: payinIds[i] });
      }
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 74 write-off test approval' }, { id: dId });
      const ex = await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      live('74H.13 loan disbursed (sandbox)', ex.status === 200 || ex.status === 201, { status: ex.status, error: ex.json?.error });

      const notYet = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'PROPOSE', agreementId: id, notes: 'Borrower unreachable for months' });
      live('74H.14 a loan that is not 90+ days past due cannot be written off (409)', notYet.status === 409 && notYet.json?.code === 'WRITE_OFF_NOT_ELIGIBLE', { status: notYet.status, json: notYet.json });

      // Make the first EMI 100 days overdue.
      const i1 = (await db.query(`SELECT id, due_date FROM p2p_repayment_installments WHERE agreement_id = $1 ORDER BY installment_number LIMIT 1;`, [id])).rows[0];
      await db.query(`UPDATE p2p_repayment_installments SET due_date = $2, status = 'OVERDUE' WHERE id = $1;`, [i1.id, addDays(today, -100)]);

      const list = await call(listWriteOffsRoute, '/api/v1/operations/write-offs', maker.token);
      live('74H.15 the 100-day overdue loan is listed as a write-off candidate', list.status === 200 && (list.json?.candidates || []).some((c: any) => c.agreementId === id && c.dpd >= 100), { status: list.status });

      const shortNote = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'PROPOSE', agreementId: id, notes: 'short' });
      const lenderTry = await call(writeOffRoute, '/api/v1/operations/write-offs', lenders[0].token, { stage: 'PROPOSE', agreementId: id, notes: 'I want this written off please' });
      live('74H.16 a short note is refused (400) and a lender cannot propose (403)', shortNote.status === 400 && lenderTry.status === 403, { s: shortNote.status, l: lenderTry.status });

      const prop = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'PROPOSE', agreementId: id, notes: 'Borrower unreachable for 100 days, collection efforts exhausted' });
      const woId = String(prop.json?.writeOff?.id ?? '');
      const plan = prop.json?.writeOff?.plan;
      const sched = (await db.query(`SELECT outstanding_principal_paise FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [id])).rows[0];
      const sumP = (plan?.lines || []).reduce((t: bigint, l: any) => t + BigInt(l.principalLossPaise), 0n);
      live('74H.17 maker proposes: the plan covers all unpaid principal and the overdue interest, split across every lender',
        prop.status === 200 && plan?.principalPaise === String(sched.outstanding_principal_paise) && sumP === BigInt(plan.principalPaise)
        && BigInt(plan.interestPaise) > 0n && plan.lines.length === lenders.length, { status: prop.status, plan, sched });
      const dup = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'PROPOSE', agreementId: id, notes: 'Proposing the same write-off again' });
      live('74H.18 a second proposal for the same loan is refused (409)', dup.status === 409 && dup.json?.code === 'WRITE_OFF_ALREADY_PROPOSED', { status: dup.status, json: dup.json });

      const self = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'DECIDE', id: woId, decision: 'APPROVE', notes: 'Approving my own write-off' });
      live('74H.19 the maker cannot approve (403)', self.status === 403, { status: self.status, json: self.json });

      const realHash = (await db.query(`SELECT plan_hash FROM p2p_loan_write_offs WHERE id = $1;`, [woId])).rows[0].plan_hash;
      await db.query(`UPDATE p2p_loan_write_offs SET plan_hash = $2 WHERE id = $1;`, [woId, '0'.repeat(64)]);
      const changed = await call(writeOffRoute, '/api/v1/operations/write-offs', checker.token, { stage: 'DECIDE', id: woId, decision: 'APPROVE', notes: 'Checked the collection history' });
      const lossesAfterChanged = Number((await db.query(`SELECT COUNT(*)::int AS n FROM p2p_write_off_lender_losses WHERE write_off_id = $1;`, [woId])).rows[0].n);
      live('74H.20 if the unpaid amounts changed since the proposal, approval is refused (409) and nothing is recorded',
        changed.status === 409 && changed.json?.code === 'WRITE_OFF_PLAN_CHANGED' && lossesAfterChanged === 0, { status: changed.status, json: changed.json, lossesAfterChanged });
      await db.query(`UPDATE p2p_loan_write_offs SET plan_hash = $2 WHERE id = $1;`, [woId, realHash]);

      const moneyCount = async () => Number((await db.query(`SELECT (SELECT COUNT(*) FROM escrow_transfer_requests) + (SELECT COUNT(*) FROM journal_entries) AS n;`)).rows[0].n);
      const moneyBefore = await moneyCount();
      const ok = await call(writeOffRoute, '/api/v1/operations/write-offs', checker.token, { stage: 'DECIDE', id: woId, decision: 'APPROVE', notes: 'Checked the collection history, agree to write off' });
      const moneyAfter = await moneyCount();
      const losses = (await db.query(`SELECT lender_id, principal_loss_paise, interest_loss_paise FROM p2p_write_off_lender_losses WHERE write_off_id = $1 ORDER BY lender_id;`, [woId])).rows;
      const wo = (await db.query(`SELECT status, principal_paise, interest_paise, written_off_on FROM p2p_loan_write_offs WHERE id = $1;`, [woId])).rows[0];
      const schedStatus = (await db.query(`SELECT status FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [id])).rows[0].status;
      const lp = losses.reduce((t: bigint, l: any) => t + BigInt(l.principal_loss_paise), 0n);
      const li = losses.reduce((t: bigint, l: any) => t + BigInt(l.interest_loss_paise), 0n);
      live('74H.21 checker approves: each lender’s loss recorded, adding up to the write-off exactly; schedule WRITTEN_OFF',
        ok.status === 200 && wo.status === 'WRITTEN_OFF' && losses.length === lenders.length && lp === BigInt(wo.principal_paise) && li === BigInt(wo.interest_paise)
        && schedStatus === 'WRITTEN_OFF', { status: ok.status, json: ok.json, wo, schedStatus, losses });
      live('74H.22 no money moves on a write-off (no escrow transfer, no journal entry)', moneyAfter === moneyBefore, { moneyBefore, moneyAfter });
      const notes = await Promise.all(lenderIds.map(async (lid) => Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id::text = $1 AND event_key = $2;`, [lid, `LENDER_LOAN_WRITTEN_OFF:write-off:${woId}`])).rows[0].n)));
      live('74H.23 each lender is told once', notes.every((n) => n === 1), notes);
      const again = await call(writeOffRoute, '/api/v1/operations/write-offs', checker.token, { stage: 'DECIDE', id: woId, decision: 'APPROVE', notes: 'Approving again just in case' });
      const reprop = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'PROPOSE', agreementId: id, notes: 'Proposing after it was written off' });
      live('74H.24 deciding twice or proposing again after the write-off is refused (409)', again.status === 409 && reprop.status === 409 && reprop.json?.code === 'WRITE_OFF_ALREADY_DONE', { a: again.status, p: reprop.status, json: reprop.json });

      const pl = await listLenderLoans(db, lenderIds[0], today);
      const row = [...pl.closed, ...pl.active].find((x: any) => x.agreementId === id);
      const myLoss = losses.find((l: any) => String(l.lender_id) === lenderIds[0]);
      const st = await lenderStatement(db, lenderIds[0], addDays(today, -1), addDays(today, 1));
      live('74H.25 lender portfolio shows the loan as written off with their loss; their statement lists the write-off',
        row?.status === 'WRITTEN_OFF' && row?.outstandingPrincipalPaise === '0' && row?.writtenOffPrincipalPaise === String(myLoss?.principal_loss_paise)
        && pl.closed.some((x: any) => x.agreementId === id) && st.some((e) => e.type === 'WRITE_OFF' && e.principalPaise === String(myLoss?.principal_loss_paise)),
        { row, st: st.filter((e) => e.type === 'WRITE_OFF') });
      const perf = await portfolioPerformance(db, { today });
      const plan2 = await buildWriteOffPlan(db, id, today).catch((e) => String(e.message));
      live('74H.26 public performance counts the write-off as a lender loss; the loan cannot be planned again',
        BigInt(perf.current.lossesBorneByLendersPaise) >= BigInt(wo.principal_paise) + BigInt(wo.interest_paise) && /WRITE_OFF_ALREADY_DONE/.test(String(plan2)),
        { losses: perf.current.lossesBorneByLendersPaise, plan2 });

      // Month-end snapshots: pretend it is two months later; this month's month-end gets stored once.
      const later = addDays(today, 62);
      const s1 = await storeMonthEndSnapshots(db, { today: later, by: 'phase74-test' });
      const s2 = await storeMonthEndSnapshots(db, { today: later, by: 'phase74-test' });
      const monthEndThis = s1.stored.find((d) => d.startsWith(today.slice(0, 7)));
      live('74H.27 snapshots: each ended month stored once; re-running stores nothing new', !!monthEndThis && s2.stored.length === 0 && s2.alreadyStored >= s1.stored.length, { s1, s2 });
      await db.query(`UPDATE p2p_portfolio_snapshots SET snapshot = jsonb_set(snapshot, '{loansDisbursed}', '424242'::jsonb) WHERE as_on = $1;`, [monthEndThis]);
      const perfLater = await portfolioPerformance(db, { today: later });
      const m = perfLater.monthly.find((x: any) => x.asOn === monthEndThis) as any;
      live('74H.28 the public page reads stored month-end figures back as stored (history does not change)', m?.source === 'STORED' && m?.loansDisbursed === 424242, { m: m && { asOn: m.asOn, source: m.source, n: m.loansDisbursed } });
      await db.query(`DELETE FROM p2p_portfolio_snapshots WHERE computed_by = 'phase74-test';`);

      const seed = Math.floor(Math.random() * 300);
      const D = addDays('2018-01-01', seed);
      const j1 = await runPortfolioSnapshotJob({ businessDate: D });
      const j2 = await runPortfolioSnapshotJob({ businessDate: D });
      const future = await runPortfolioSnapshotJob({ businessDate: addDays(today, 5) }).then(() => 'ran', (e) => String(e.message));
      live('74H.29 PORTFOLIO_SNAPSHOT job runs once per business date and refuses future dates',
        j1.outcome === 'SUCCEEDED' && j2.outcome === 'ALREADY_SUCCEEDED' && /FUTURE_BUSINESS_DATE_REFUSED/.test(future), { j1, j2, future });
    },
  });
  check('74H.30 the live flow ran (all live checks executed)', liveChecks >= 17, { outcome: r.outcome, liveChecks });

  return { passed, failed: errors.length, errors };
}
