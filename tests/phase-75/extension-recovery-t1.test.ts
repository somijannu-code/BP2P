// =============================================================================
// Phase 75: listing funding-deadline extension (maker-checker), recovery after a write-off, and the
// T+1 figure for lender pay-ins on the public performance page. Synthetic sandbox data only.
// =============================================================================
import * as fs from 'fs';
import * as path from 'path';
import crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { openFundingCallViaApi } from '../../scripts/uat/funding-flow';
import { POST as payPayin } from '../../src/app/api/v1/lender/payins/[id]/pay/route';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { POST as writeOffRoute } from '../../src/app/api/v1/operations/write-offs/route';
import { POST as payRepayment } from '../../src/app/api/v1/borrower/repayments/pay/route';
import { POST as distribute } from '../../src/app/api/v1/operations/collections/[id]/distribute/route';
import { listLenderLoans, lenderStatement } from '../../src/lib/lender/portfolio-service';
import { portfolioPerformance, snapshot, type PayinFacts } from '../../src/lib/reporting/portfolio-performance';
import { decideDeadlineExtension, listDeadlineExtensions, proposeDeadlineExtension } from '../../src/lib/marketplace/deadline-extension';
import { LISTING_DEADLINE_EXTENSION_MAX_DAYS } from '../../src/lib/pricing/servicing-policy';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { addDays } from '../../src/lib/borrower/cooling-off';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const read = (rel: string) => fs.readFileSync(path.join(__dirname, '../../', rel), 'utf8');
const errCode = async (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => String(e?.message || e).split(':')[0]);

export async function runPhase75OpsTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 75: funding-deadline extension, recovery after write-off, pay-in T+1');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`75 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();

  // ---- Source guards --------------------------------------------------------------------------
  const route = read('src/app/api/v1/operations/listing-extensions/route.ts');
  check('75.1 extension route: maker roles propose, checker roles decide, CSRF on POST',
    /stage === 'PROPOSE'[\s\S]*requireExactRole\(auth, \['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER'\]\)/.test(route)
    && /stage === 'DECIDE'[\s\S]*requireExactRole\(auth, \['ADMIN', 'OPERATIONS_CHECKER'\]\)/.test(route) && /requireCsrfForCookieMutation/.test(route));
  const panel = read('src/app/admin/marketplace/page.tsx');
  check('75.2 the staff marketplace screen shows the funding-deadline panel', /<ListingDeadlineExtensionPanel \/>/.test(panel));
  check('75.3 draft policy allows at most 14 extra days', LISTING_DEADLINE_EXTENSION_MAX_DAYS === 14);

  // ---- Extension (service level, synthetic listings) ---------------------------------------------
  const tag = crypto.randomBytes(4).toString('hex');
  const mk = async (n: number, role: string, participantType: string | null) => {
    let pid: number | null = null;
    if (participantType) {
      pid = Number((await db.query(
        `INSERT INTO participants (id, participant_type, mobile_number, email, status)
         VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM participants), $1, $2, $3, 'ACTIVE') RETURNING id;`,
        [participantType, `7${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`, `p75.${n}.${tag}@sandbox.test`])).rows[0].id);
    }
    const uid = Number((await db.query(
      `INSERT INTO auth_users (id, email, password_hash, password_salt, role, participant_id, email_verified, status)
       VALUES ((SELECT COALESCE(MAX(id), 0) + 1 FROM auth_users), $1, 'h', 's', $2, $3, true, 'ACTIVE') RETURNING id;`,
      [`p75.${n}.${tag}@sandbox.test`, role, pid])).rows[0].id);
    for (const t of ['participants', 'auth_users']) {
      await db.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT MAX(id) FROM ${t}));`).catch(() => undefined);
    }
    return { pid: pid as number, uid };
  };
  const B = await mk(1, 'BORROWER', 'BORROWER');
  const L1 = await mk(2, 'LENDER', 'INDIVIDUAL_LENDER');
  const M = await mk(3, 'OPERATIONS_MAKER', null);
  const C = await mk(4, 'OPERATIONS_CHECKER', null);
  const listing = async (code: string, expiresSql: string, target: number, funded: number, status = 'ACTIVE') => Number((await db.query(
    `INSERT INTO marketplace_listings (
       listing_uuid, anonymized_borrower_code, borrower_city_tier, borrower_industry, risk_grade, risk_category, credit_score, score_label,
       target_principal_paise, funded_principal_paise, remaining_principal_paise, tenure_months, interest_rate_bps, apr_bps,
       min_investment_slice_paise, max_investment_slice_paise, status, expires_at, auth_user_id
     ) VALUES (gen_random_uuid(), $1, 'TIER_1', 'General Services', 'GRADE_A', 'LOW_RISK', 760, 'BANKSCART INTERNAL ASSESSMENT',
       $2, $3, $4, 12, 1350, 1600, 10000, 5000000, $6, ${expiresSql}, $5) RETURNING id;`,
    [`BRW-75-${code}-${tag}`, target, funded, target - funded, B.uid, status])).rows[0].id);
  const open = await listing('OPEN', `CURRENT_TIMESTAMP + INTERVAL '5 days'`, 2000000, 700000);
  const passedDeadline = await listing('PAST', `CURRENT_TIMESTAMP - INTERVAL '1 hour'`, 2000000, 700000);
  const full = await listing('FULL', `CURRENT_TIMESTAMP + INTERVAL '5 days'`, 1000000, 1000000);
  const cm = Number((await db.query(
    `INSERT INTO lender_commitments (auth_user_id, lender_id, marketplace_listing_id, commitment_amount_paise, status, terms_snapshot, exposure_snapshot,
       statutory_declarations_acknowledged, consent_hash)
     VALUES ($1, $2, $3, 700000, 'COMMITTED', '{}'::jsonb, '{}'::jsonb, true, $4) RETURNING id;`, [L1.uid, L1.pid, open, `p75-${tag}`])).rows[0].id);

  const note = 'Borrower asked for more time; two lenders are still reviewing';
  check('75.4 refused: a short note, 0 or 15 extra days, a listing past its deadline, a fully funded listing',
    (await errCode(proposeDeadlineExtension({ listingId: String(open), extraDays: 7, makerUserId: M.uid, notes: 'short' }))) === 'VALIDATION_ERROR'
    && (await errCode(proposeDeadlineExtension({ listingId: String(open), extraDays: 0, makerUserId: M.uid, notes: note }))) === 'VALIDATION_ERROR'
    && (await errCode(proposeDeadlineExtension({ listingId: String(open), extraDays: 15, makerUserId: M.uid, notes: note }))) === 'VALIDATION_ERROR'
    && (await errCode(proposeDeadlineExtension({ listingId: String(passedDeadline), extraDays: 7, makerUserId: M.uid, notes: note }))) === 'EXTENSION_NOT_ALLOWED'
    && (await errCode(proposeDeadlineExtension({ listingId: String(full), extraDays: 7, makerUserId: M.uid, notes: note }))) === 'EXTENSION_NOT_ALLOWED');
  const before = (await db.query(`SELECT expires_at FROM marketplace_listings WHERE id = $1;`, [open])).rows[0].expires_at;
  const prop = await proposeDeadlineExtension({ listingId: String(open), extraDays: 7, makerUserId: M.uid, notes: note });
  const unchanged = (await db.query(`SELECT expires_at FROM marketplace_listings WHERE id = $1;`, [open])).rows[0].expires_at;
  check('75.5 maker proposes +7 days; the deadline does not move until a checker approves',
    prop.status === 'PENDING_CHECKER' && prop.extraDays === 7 && new Date(unchanged).getTime() === new Date(before).getTime()
    && new Date(prop.newDeadline).getTime() - new Date(before).getTime() === 7 * 86400000, prop);
  check('75.6 a second proposal while one is waiting is refused',
    (await errCode(proposeDeadlineExtension({ listingId: String(open), extraDays: 3, makerUserId: M.uid, notes: note }))) === 'EXTENSION_ALREADY_PROPOSED');
  check('75.7 the maker cannot approve their own proposal',
    (await errCode(decideDeadlineExtension({ id: prop.id, checkerUserId: M.uid, decision: 'APPROVE', notes: 'Approving my own extension' }))) === 'MAKER_CHECKER_VIOLATION');
  const lst = await listDeadlineExtensions();
  check('75.8 staff list shows the open listing (no new proposal allowed) and the pending extension',
    lst.listings.some((l) => l.id === String(open) && !l.canPropose) && !lst.listings.some((l) => l.id === String(full) || l.id === String(passedDeadline))
    && lst.extensions.some((e) => e.id === prop.id && e.status === 'PENDING_CHECKER'));
  const ok = await decideDeadlineExtension({ id: prop.id, checkerUserId: C.uid, checkerRole: 'OPERATIONS_CHECKER', decision: 'APPROVE', notes: 'Checked funding progress, extension is fair' });
  const after = (await db.query(`SELECT expires_at FROM marketplace_listings WHERE id = $1;`, [open])).rows[0].expires_at;
  const hist = (await db.query(`SELECT COUNT(*)::int AS n FROM listing_state_history WHERE listing_id = $1 AND actor_type = 'OPERATIONS' AND reason LIKE 'Funding deadline extended by 7 day(s)%';`, [open])).rows[0].n;
  check('75.9 checker approves: the deadline moves by 7 days and the change is in the listing history',
    ok.status === 'APPROVED' && new Date(after).getTime() - new Date(before).getTime() === 7 * 86400000 && Number(hist) === 1, { ok, hist });
  const notes = async (pid: number, key: string) => Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id = $1 AND event_key = $2;`, [pid, key])).rows[0].n);
  check('75.10 the borrower and the lender with an open commitment are each told once',
    (await notes(B.pid, `LISTING_DEADLINE_EXTENDED:listing-extension:${prop.id}`)) === 1 && (await notes(L1.pid, `LENDER_LISTING_EXTENDED:listing-extension:${prop.id}`)) === 1, { cm });
  check('75.11 only one extension per listing: a new proposal after approval is refused',
    (await errCode(proposeDeadlineExtension({ listingId: String(open), extraDays: 2, makerUserId: M.uid, notes: note }))) === 'EXTENSION_ALREADY_USED');
  const open2 = await listing('O2', `CURRENT_TIMESTAMP + INTERVAL '3 days'`, 2000000, 0);
  const p2 = await proposeDeadlineExtension({ listingId: String(open2), extraDays: 14, makerUserId: M.uid, notes: note });
  await db.query(`UPDATE marketplace_listings SET expires_at = expires_at + INTERVAL '1 hour' WHERE id = $1;`, [open2]);
  const changed = await errCode(decideDeadlineExtension({ id: p2.id, checkerUserId: C.uid, decision: 'APPROVE', notes: 'Checked funding progress, looks fine' }));
  const rej = await decideDeadlineExtension({ id: p2.id, checkerUserId: C.uid, decision: 'REJECT', notes: 'Deadline changed after proposal, rejecting' });
  const p3 = await proposeDeadlineExtension({ listingId: String(open2), extraDays: 5, makerUserId: M.uid, notes: note });
  check('75.12 if the deadline changed after the proposal, approval is refused; after a rejection a new proposal is allowed',
    changed === 'EXTENSION_PLAN_CHANGED' && rej.status === 'REJECTED' && p3.status === 'PENDING_CHECKER', { changed, rej: rej.status });
  const dbRefuses = await db.query(
    `INSERT INTO p2p_listing_deadline_extensions (listing_id, previous_expires_at, extra_days, new_expires_at, policy_version, maker_user_id, maker_notes)
     VALUES ($1, CURRENT_TIMESTAMP, 20, CURRENT_TIMESTAMP + INTERVAL '20 days', 'x', $2, $3);`, [open2, M.uid, note]).then(() => false, () => true);
  check('75.13 the database refuses more than 14 extra days and a second open proposal', dbRefuses);

  // ---- Pay-in T+1 (pure) -------------------------------------------------------------------------
  const pf: PayinFacts[] = [
    { receivedOn: '2026-03-02', mustClearBy: '2026-03-03', movedOutOn: '2026-03-03' },
    { receivedOn: '2026-03-02', mustClearBy: '2026-03-03', movedOutOn: '2026-03-05' },
    { receivedOn: '2026-03-04', mustClearBy: '2026-03-05', movedOutOn: null },
    { receivedOn: '2026-03-30', mustClearBy: '2026-03-31', movedOutOn: null },
  ];
  const s = snapshot([], [], '2026-03-10', pf);
  check('75.14 pay-in T+1: on time, late and still-held pay-ins are counted; not-yet-due ones are left out',
    s.payinT1.payinsDue === 3 && s.payinT1.movedWithinT1 === 1 && s.payinT1.adherencePct === 33.33 && snapshot([], [], '2026-03-10').payinT1.adherencePct === null, s.payinT1);

  // ---- Live flow: write-off, recovery, pay-in T+1 -------------------------------------------------
  let liveChecks = 0;
  const live = (name: string, cond: boolean, detail?: unknown) => { liveChecks++; check(name, cond, detail); };
  const today = istBusinessDate(new Date());
  const r = await runPhase60AgreementUat({
    label: 'phase75-recovery', tagPrefix: 'p75r',
    onReady: async (ctx) => {
      const { rec, borrower, lenders, maker, checker, agreementId } = ctx;
      const id = String(agreementId);
      const lenderIds = lenders.map((l) => String(l.participantId));
      const { payinIds } = await openFundingCallViaApi(ctx);
      for (let i = 0; i < lenders.length; i++) {
        await call(payPayin, `/api/v1/lender/payins/${payinIds[i]}/pay`, lenders[i].token, { idempotencyKey: `uat-${rec.tag}-payin-${i}` }, { id: payinIds[i] });
      }
      const dReq = await call(requestDisbursement, '/api/v1/operations/disbursements', maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-d` });
      const dId = String(dReq.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `/api/v1/operations/disbursements/${dId}/approve`, checker.token, { notes: 'phase 75 recovery test approval' }, { id: dId });
      const ex = await call(executeDisbursement, `/api/v1/operations/disbursements/${dId}/execute`, checker.token, {}, { id: dId });
      live('75.15 loan disbursed (sandbox)', ex.status === 200 || ex.status === 201, { status: ex.status, error: ex.json?.error });

      const perfNext = await portfolioPerformance(db, { today: addDays(today, 1) });
      const mine = (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_lender_payins WHERE agreement_id = $1 AND status = 'ALLOCATED';`, [id])).rows[0].n;
      live('75.16 public page: this loan\'s pay-ins count as moved out of escrow by T+1 once due',
        Number(mine) === lenders.length && perfNext.current.payinT1.payinsDue >= lenders.length && perfNext.current.payinT1.movedWithinT1 >= lenders.length, { mine, t1: perfNext.current.payinT1 });

      const i1 = (await db.query(`SELECT id FROM p2p_repayment_installments WHERE agreement_id = $1 ORDER BY installment_number LIMIT 1;`, [id])).rows[0];
      await db.query(`UPDATE p2p_repayment_installments SET due_date = $2, status = 'OVERDUE' WHERE id = $1;`, [i1.id, addDays(today, -100)]);
      const prop2 = await call(writeOffRoute, '/api/v1/operations/write-offs', maker.token, { stage: 'PROPOSE', agreementId: id, notes: 'Borrower unreachable for 100 days, efforts exhausted' });
      const woId = String(prop2.json?.writeOff?.id ?? '');
      const ap = await call(writeOffRoute, '/api/v1/operations/write-offs', checker.token, { stage: 'DECIDE', id: woId, decision: 'APPROVE', notes: 'Checked the collection history, agree' });
      const wo = (await db.query(`SELECT principal_paise, interest_paise FROM p2p_loan_write_offs WHERE id = $1;`, [woId])).rows[0];
      live('75.17 loan written off (maker-checker)', ap.status === 200 && !!wo, { p: prop2.status, a: ap.status, json: ap.json });
      const perfBefore = await portfolioPerformance(db, { today });
      const loansBefore = await listLenderLoans(db, lenderIds[0], today);
      const rowBefore = [...loansBefore.closed, ...loansBefore.active].find((x: any) => x.agreementId === id);

      // The borrower pays the overdue EMI after the write-off: a recovery.
      const pay = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-rec1` });
      const coll = (await db.query(`SELECT id, amount_paise FROM p2p_borrower_collections WHERE agreement_id = $1 ORDER BY id DESC LIMIT 1;`, [id])).rows[0];
      live('75.18 a borrower payment is accepted on a written-off loan', pay.status === 201 && !!coll, { status: pay.status, json: pay.json });
      const recs = (await db.query(`SELECT lender_id, principal_paise, interest_paise FROM p2p_write_off_recoveries WHERE write_off_id = $1 ORDER BY lender_id;`, [woId])).rows;
      const recTotal = recs.reduce((t: bigint, x: any) => t + BigInt(x.principal_paise) + BigInt(x.interest_paise), 0n);
      live('75.19 the payment is recorded against the write-off, split across every lender, adding up to the amount received',
        recs.length === lenders.length && recTotal === BigInt(coll?.amount_paise || -1), { recs, coll });
      const d = await call(distribute, `/api/v1/operations/collections/${coll.id}/distribute`, checker.token, {}, { id: String(coll.id) });
      const payouts = (await db.query(`SELECT lender_id, amount_paise, status FROM p2p_collection_payouts WHERE collection_id = $1 ORDER BY lender_id;`, [coll.id])).rows;
      const paidSum = payouts.filter((p: any) => p.status === 'PAID').reduce((t: bigint, p: any) => t + BigInt(p.amount_paise), 0n);
      live('75.20 the recovery is paid to the lenders pro rata through the normal payout path',
        d.status === 200 && payouts.length === lenders.length && payouts.every((p: any) => p.status === 'PAID') && paidSum === recTotal, { d: d.status, payouts });
      const perfAfter = await portfolioPerformance(db, { today });
      const lossDrop = BigInt(perfBefore.current.lossesBorneByLendersPaise) - BigInt(perfAfter.current.lossesBorneByLendersPaise);
      live('75.21 published losses borne by lenders fall by exactly what was recovered (same day as the write-off)', lossDrop === recTotal, { before: perfBefore.current.lossesBorneByLendersPaise, after: perfAfter.current.lossesBorneByLendersPaise, recTotal });
      const loans = await listLenderLoans(db, lenderIds[0], today);
      const row = [...loans.closed, ...loans.active].find((x: any) => x.agreementId === id);
      const myRec = recs.find((x: any) => String(x.lender_id) === lenderIds[0]);
      const myRecTotal = BigInt(myRec?.principal_paise || 0) + BigInt(myRec?.interest_paise || 0);
      live('75.22 lender portfolio shows the recovery and a smaller net loss; the loan stays written off',
        row?.status === 'WRITTEN_OFF' && row?.recoveredAfterWriteOffPaise === myRecTotal.toString()
        && BigInt(rowBefore?.netWriteOffLossPaise ?? -1) - BigInt(row?.netWriteOffLossPaise ?? -1) === myRecTotal
        && BigInt(loans.totals.writeOffRecoveredPaise) >= myRecTotal, { rowBefore, row });
      const st = await lenderStatement(db, lenderIds[0], addDays(today, -1), addDays(today, 1));
      live('75.23 lender statement lists the recovery payout as a recovery after write-off',
        st.some((e) => e.type === 'REPAYMENT_PAYOUT' && /Recovered after the loan was written off/.test(e.note) && e.moneyInPaise === myRecTotal.toString()), st.filter((e) => e.type === 'REPAYMENT_PAYOUT'));
      const again = await call(payRepayment, '/api/v1/borrower/repayments/pay', borrower.token, { installmentId: String(i1.id), idempotencyKey: `uat-${rec.tag}-rec1` });
      const recs2 = Number((await db.query(`SELECT COUNT(*)::int AS n FROM p2p_write_off_recoveries WHERE write_off_id = $1;`, [woId])).rows[0].n);
      live('75.24 a repeated payment request (same key) records no second recovery', (again.status === 200 || again.status === 201) && recs2 === recs.length, { s: again.status, recs2 });
    },
  });
  check('75.25 the live flow ran (all live checks executed)', liveChecks === 10, { outcome: r.outcome, liveChecks, steps: r.steps?.filter((x: any) => !x.ok).slice(0, 3) });

  console.log(`\nPhase 75: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}

