// Phase 88 — the quarterly return to the RBI Regional Office (NBFC-P2P Directions 2025, para 75).
// Pure checks on a hand-worked fixture, then the real loan journey (Phase 61 UAT) on PGlite. Synthetic data only.
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase61ServicingUat } from '../../scripts/uat/phase61-servicing-flow';
import { UatRecorder, call, createStaff, newTag, disableUatData } from '../../scripts/uat/uat-kit';
import { snapshot, type LoanFacts } from '../../src/lib/reporting/portfolio-performance';
import { quarterBounds, quarterEndOf, principalOutstandingOn, loanStatement, buildQuarterlyReturn } from '../../src/lib/reporting/rbi-quarterly-return';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { LedgerService } from '../../src/lib/financial/ledger';
import { GET as getQuarterly } from '../../src/app/api/v1/admin/regulatory-returns/quarterly/route';
import { ADMIN_PAGE_ACCESS } from '../../src/lib/admin/page-access';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

/** The operational records each escrow obligation account should match (as the escrow ledger controls use them). */
async function opsSums(db: any) {
  const r = (await db.query(
    `SELECT (SELECT COALESCE(SUM(fee_paise), 0) FROM p2p_disbursements WHERE status = 'SETTLED')::text AS fees,
            (SELECT COALESCE(SUM(amount_paise), 0) FROM p2p_lender_payins WHERE status = 'RECEIVED')::text AS held,
            (SELECT COALESCE(SUM(amount_paise), 0) FROM p2p_collection_payouts WHERE status <> 'PAID')::text AS unpaid;`)).rows[0];
  return { fees: BigInt(r.fees), held: BigInt(r.held), unpaid: BigInt(r.unpaid) };
}

const inst = (id: string, dueDate: string, principal: number, total: number, waived = false) =>
  ({ id, dueDate, principalPaise: BigInt(principal), totalPaise: BigInt(total), waived });
const pay = (installmentId: string, date: string, amount: number, principal: number) =>
  ({ installmentId, date, amountPaise: BigInt(amount), principalPaise: BigInt(principal) });

/** Six loans worked out by hand for the quarter 1 Oct – 31 Dec 2026. */
function fixture(): LoanFacts[] {
  return [
    // L1: half repaid before the quarter, the rest inside it → closed in the quarter.
    { id: 'L1', principalPaise: 100000n, disbursedOn: '2026-08-01', installments: [inst('a1', '2026-09-01', 50000, 51000), inst('a2', '2026-10-15', 50000, 50500)],
      payments: [pay('a1', '2026-09-01', 51000, 50000), pay('a2', '2026-10-15', 50500, 50000)] },
    // L2: paid out in the quarter, one EMI paid → half outstanding at the end.
    { id: 'L2', principalPaise: 200000n, disbursedOn: '2026-11-10', installments: [inst('b1', '2026-12-10', 100000, 102000), inst('b2', '2027-01-10', 100000, 101000)],
      payments: [pay('b1', '2026-12-10', 102000, 100000)] },
    // L3: nothing paid, written off in the quarter → off the book, not "closed".
    { id: 'L3', principalPaise: 300000n, disbursedOn: '2026-07-05', installments: [inst('c1', '2026-08-05', 300000, 310000)], payments: [],
      writeOff: { on: '2026-11-30', principalPaise: 300000n, interestPaise: 5000n } },
    // L4: paid out and left in the cooling-off period, both in the quarter → closed (by exit).
    { id: 'L4', principalPaise: 50000n, disbursedOn: '2026-12-20', installments: [inst('d1', '2027-01-20', 50000, 50600)], payments: [],
      coolingOffExit: { on: '2026-12-22', principalPaise: 50000n } },
    // L5: paid out after the quarter → not in it.
    { id: 'L5', principalPaise: 80000n, disbursedOn: '2027-01-05', installments: [inst('e1', '2027-02-05', 80000, 81000)], payments: [] },
    // L6: fully repaid before the quarter → not in it.
    { id: 'L6', principalPaise: 40000n, disbursedOn: '2026-05-01', installments: [inst('f1', '2026-06-01', 40000, 40400)], payments: [pay('f1', '2026-06-01', 40400, 40000)] },
  ];
}

export async function runPhase88QuarterlyReturnTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 88: RBI quarterly return (NBFC-P2P Directions 2025 para 75)');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`88 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };

  // ---- 1. Quarters -------------------------------------------------------------------------------------
  const q4 = quarterBounds('2026-12-31');
  const q1 = quarterBounds('2027-03-31');
  let bad = '';
  try { quarterBounds('2026-11-30'); } catch (e) { bad = (e as Error).message; }
  check('88.1 quarters run from their first day to their last, and the return is due 15 days after the quarter ends',
    q4.start === '2026-10-01' && q4.dayBeforeStart === '2026-09-30' && q4.dueDate === '2027-01-15' && q1.start === '2027-01-01' && q1.dueDate === '2027-04-15' &&
    quarterBounds('2026-06-30').dueDate === '2026-07-15' && quarterEndOf('2026-12-23') === '2026-12-31' && quarterEndOf('2027-02-01') === '2027-03-31' && /VALIDATION_ERROR/.test(bad),
    { q4, q1, bad });

  // ---- 2. Loans: the same book as the published portfolio page -------------------------------------------
  const loans = fixture();
  const dates = ['2026-06-30', '2026-09-30', '2026-11-15', '2026-12-21', '2026-12-31', '2027-01-31'];
  const mismatched = dates.filter((d) => String(loans.reduce((t, l) => t + principalOutstandingOn(l, d), 0n)) !== snapshot(loans, [], d).outstandingPaise);
  check('88.2 outstanding principal on any day is exactly what the published portfolio snapshot shows', mismatched.length === 0, mismatched);
  const st = loanStatement(loans, q4, '2026-12-31', { borrowerOf: new Map([['L2', 'B2']]), lendersOf: new Map([['L2', ['X', 'Y']]]) });
  check('88.3 the hand-worked quarter: 2 outstanding at the start, 2 paid out, 1 written off, 2 closed (1 by cooling-off exit), 1 outstanding at the end',
    st.outstandingAtStart.count === 2 && st.outstandingAtStart.principalPaise === '350000' &&
    st.disbursed.count === 2 && st.disbursed.principalPaise === '250000' &&
    st.writtenOff.count === 1 && st.writtenOff.principalPaise === '300000' &&
    st.reducedByRepaymentsPaise === '200000' &&
    st.closed.count === 2 && st.closed.principalPaise === '150000' && st.closed.coolingOffExits === 1 &&
    st.outstandingAtEnd.count === 1 && st.outstandingAtEnd.principalPaise === '100000' &&
    st.lendersWithOutstanding === 2 && st.borrowersWithOutstanding === 1 && st.reconciles, st);
  const mid = loanStatement(loans, q4, '2026-11-15', { borrowerOf: new Map(), lendersOf: new Map() });
  check('88.4 a quarter still running is computed up to the day asked (here 15 Nov: L3 not yet written off, L4 not yet paid out)',
    mid.writtenOff.count === 0 && mid.disbursed.count === 1 && mid.outstandingAtEnd.principalPaise === '500000' && mid.reconciles, mid);

  // ---- 3. The whole return on the real loan journey -------------------------------------------------------
  const db: any = await PostgresConnectionManager.getClient();
  const today = istBusinessDate();
  const qe = quarterEndOf(today);
  // Other suites share this database, so the escrow split is checked on what this journey changes.
  const r0 = await buildQuarterlyReturn(db, qe);
  const opsBefore = await opsSums(db);
  const s61 = await runPhase61ServicingUat({ label: 'phase88-return' });
  check('88.5 the Phase 61 loan journey ran (payout, schedule, EMIs)', s61.outcome === 'PASS', s61.steps.filter((x) => x.status === 'FAIL').map((x) => x.name));
  const r1 = await buildQuarterlyReturn(db, qe);
  check('88.6 this quarter\u2019s return adds up, matches the published portfolio figures, and is marked sandbox and not final',
    r1.checks.loans && r1.checks.matchesPublishedBook && r1.checks.escrow && r1.checks.complaints && r1.environment === 'SANDBOX' && r1.forFiling === false &&
    r1.quarter.end === qe && r1.quarter.asOn === (qe <= today ? qe : today) && r1.loans.disbursed.count >= 1 && r1.loans.lendersWithOutstanding >= 1 && r1.loans.borrowersWithOutstanding >= 1,
    { checks: r1.checks, env: r1.environment, loans: r1.loans });
  const gl = (await db.query(
    `SELECT l.account_code,
            COALESCE(SUM(CASE WHEN l.direction = 'DEBIT' AND e.entry_date BETWEEN $1::date AND $2::date THEN l.amount_paise END), 0)::text AS dr,
            COALESCE(SUM(CASE WHEN l.direction = 'CREDIT' AND e.entry_date BETWEEN $1::date AND $2::date THEN l.amount_paise END), 0)::text AS cr,
            COALESCE(SUM(CASE WHEN l.direction = 'DEBIT' THEN l.amount_paise ELSE -l.amount_paise END) FILTER (WHERE e.entry_date <= $2::date), 0)::text AS bal
       FROM journal_lines l JOIN journal_entries e ON e.id = l.entry_id
      WHERE l.account_code IN ('1001', '1002') AND (e.environment = 'SANDBOX' OR e.environment IS NULL) GROUP BY l.account_code;`,
    [r1.quarter.start, r1.quarter.asOn])).rows;
  const glOf = (c: string) => gl.find((x: any) => x.account_code === c) || { dr: '0', cr: '0', bal: '0' };
  check('88.7 escrow credits, debits and closing balances agree with the general ledger, lenders\u2019 and borrowers\u2019 funds kept apart',
    r1.escrow.lenders.creditsPaise === glOf('1001').dr && r1.escrow.lenders.debitsPaise === glOf('1001').cr && r1.escrow.lenders.closingPaise === glOf('1001').bal &&
    r1.escrow.borrowers.creditsPaise === glOf('1002').dr && r1.escrow.borrowers.closingPaise === glOf('1002').bal && BigInt(r1.escrow.lenders.creditsPaise) > 0n,
    { escrow: r1.escrow, gl });

  const opsAfter = await opsSums(db);
  const dh = (k: keyof typeof r1.escrow.heldFor) => BigInt(r1.escrow.heldFor[k]) - BigInt(r0.escrow.heldFor[k]);
  const h1 = r1.escrow.heldFor;
  check('88.8 each escrow balance is split by what it is held for: the payout fees show as withheld, unlent lender money and repayments owed match the records, nothing new is unexplained',
    dh('lendersUnmatchedPaise') === 0n && dh('borrowersUnmatchedPaise') === 0n &&
    opsAfter.fees - opsBefore.fees > 0n && dh('feesWithheldAtPayoutPaise') === opsAfter.fees - opsBefore.fees &&
    dh('lendersNotYetLentPaise') === opsAfter.held - opsBefore.held && dh('repaymentsOwedToLendersPaise') === opsAfter.unpaid - opsBefore.unpaid &&
    BigInt(r1.escrow.lenders.closingPaise) === BigInt(h1.lendersNotYetLentPaise) + BigInt(h1.feesWithheldAtPayoutPaise) + BigInt(h1.lendersUnmatchedPaise) &&
    BigInt(r1.escrow.borrowers.closingPaise) === BigInt(h1.repaymentsOwedToLendersPaise) + BigInt(h1.borrowersUnmatchedPaise) &&
    r1.checks.escrowMatchesObligations === (h1.lendersUnmatchedPaise === '0' && h1.borrowersUnmatchedPaise === '0'),
    { before: r0.escrow.heldFor, after: h1, opsBefore, opsAfter });

  // Money in escrow that no obligation explains (an old-style posting to the loan receivable), inside a rolled-back transaction.
  const ROLLBACK = new Error('P88_ROLLBACK');
  let probe: any = null;
  try {
    await db.withTransaction(async (tx: any) => {
      await LedgerService.postJournalEntry({
        transactionUuid: crypto.randomUUID(), idempotencyKey: `p88-probe-${crypto.randomUUID()}`, sourceEventType: 'EARLY_SETTLEMENT', sourceEventRef: 'P88_PROBE',
        description: 'Phase 88 test: escrow money with no matching obligation (rolled back)', entryDate: today, environment: 'SANDBOX',
        lines: [{ accountCode: '1002', direction: 'DEBIT', amountPaise: 12300n }, { accountCode: '1010', direction: 'CREDIT', amountPaise: 12300n }],
      }, tx, { inTransaction: true });
      probe = await buildQuarterlyReturn(tx, qe);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) throw e;
  }
  const back = await buildQuarterlyReturn(db, qe);
  check('88.9 escrow money that no obligation explains is shown as unmatched and fails the check, so it is investigated before filing',
    !!probe && BigInt(probe.escrow.heldFor.borrowersUnmatchedPaise) - BigInt(h1.borrowersUnmatchedPaise) === 12300n && probe.checks.escrowMatchesObligations === false &&
    back.escrow.heldFor.borrowersUnmatchedPaise === h1.borrowersUnmatchedPaise && back.escrow.borrowers.closingPaise === r1.escrow.borrowers.closingPaise,
    { probe: probe?.escrow, back: back.escrow.heldFor });

  // Complaints: one from a borrower (resolved today) and one from a lender (still open).
  const agreementId = String((await db.query(`SELECT id FROM p2p_loan_agreements WHERE status = 'DISBURSED' ORDER BY id DESC LIMIT 1;`)).rows[0]?.id || '');
  const parties = (await db.query(
    `SELECT a.borrower_id, (SELECT lender_id FROM p2p_loan_agreement_lender_participations WHERE agreement_id = a.id ORDER BY id LIMIT 1) AS lender_id
       FROM p2p_loan_agreements a WHERE a.id = $1;`, [agreementId])).rows[0] || {};
  const tag = Date.now().toString(36).slice(-6).toUpperCase();
  await db.query(
    `INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority, resolution_summary, resolved_at)
     VALUES ($1, $2, 'REPAYMENT_ALLOCATION', 'P88 test: EMI split', 'Synthetic complaint for the quarterly return test', 'RESOLVED', 'NORMAL', 'Explained the allocation', NOW()),
            ($3, $4, 'ESCROW_DISBURSEMENT', 'P88 test: payout date', 'Synthetic complaint for the quarterly return test', 'SUBMITTED', 'NORMAL', NULL, NULL);`,
    [`P88-B-${tag}`, parties.borrower_id, `P88-L-${tag}`, parties.lender_id]);
  const r2 = await buildQuarterlyReturn(db, qe);
  const d = (k: 'lenders' | 'borrowers', f: 'received' | 'disposed' | 'outstandingAtEnd') => r2.complaints[k][f] - r1.complaints[k][f];
  check('88.10 complaints are counted by who raised them: received, disposed of and still outstanding, and they add up',
    d('borrowers', 'received') === 1 && d('borrowers', 'disposed') === 1 && d('borrowers', 'outstandingAtEnd') === 0 &&
    d('lenders', 'received') === 1 && d('lenders', 'disposed') === 0 && d('lenders', 'outstandingAtEnd') === 1 && r2.checks.complaints,
    { before: r1.complaints, after: r2.complaints });
  check('88.11 the leverage ratio is left to the company accounts, never invented', r2.leverageRatio.computed === false && /owned funds/.test(r2.leverageRatio.note));

  // ---- 4. The API ---------------------------------------------------------------------------------------
  const rec = new UatRecorder(newTag('p88'));
  try {
    const compliance = await createStaff(db, rec, 'COMPLIANCE' as any);
    const finance = await createStaff(db, rec, 'FINANCE_OPERATOR' as any);
    const opsMaker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const P = '/api/v1/admin/regulatory-returns/quarterly';
    const ok = await call(getQuarterly, `${P}?quarterEnd=${qe}`, compliance.token);
    const fin = await call(getQuarterly, P, finance.token);
    const refused = await call(getQuarterly, P, opsMaker.token);
    const notQuarter = await call(getQuarterly, `${P}?quarterEnd=2026-11-30`, compliance.token);
    const future = await call(getQuarterly, `${P}?quarterEnd=${Number(today.slice(0, 4)) + 2}-03-31`, compliance.token);
    check('88.12 compliance and finance can read the return (the running quarter by default); operations cannot; a non-quarter date or a future quarter is refused',
      ok.status === 200 && ok.json?.return?.quarter?.end === qe && fin.status === 200 && fin.json?.return?.quarter?.end === qe && refused.status === 403 &&
      notQuarter.status === 400 && future.status === 400 && /not started/.test(future.json?.error || ''),
      { ok: ok.status, fin: fin.status, refused: refused.status, notQuarter: notQuarter.status, future: [future.status, future.json?.error] });
    const people = (await db.query(`SELECT mobile_number, email FROM participants WHERE id = ANY($1::bigint[]);`, [[String(parties.borrower_id), String(parties.lender_id)]])).rows
      .flatMap((p: any) => [p.mobile_number, p.email]).filter(Boolean);
    const text = JSON.stringify(ok.json);
    check('88.13 the return holds counts and amounts only, no personal details', people.length > 0 && !people.some((x: string) => text.includes(x)));
  } finally {
    await disableUatData(db, rec);
  }

  // ---- 5. Screen and menu ---------------------------------------------------------------------------------
  const shell = read('src/components/admin/AdminAppShell.tsx');
  const access = ADMIN_PAGE_ACCESS['/admin/regulatory-returns'];
  const page = read('src/app/admin/regulatory-returns/page.tsx');
  check('88.14 the staff menu offers the return to the roles its API admits; the screen marks sandbox figures, explains the escrow balances and offers a CSV copy',
    /href: '\/admin\/regulatory-returns'/.test(shell) && JSON.stringify([...(access?.roles || [])].sort()) === JSON.stringify(['ADMIN', 'AUDITOR', 'COMPLIANCE', 'FINANCE_OPERATOR']) &&
    /not for filing/.test(page) && /Download CSV/.test(page) && /para 75/.test(page) && !/formatRupees/.test(page) &&
    /What the closing balances are held for/.test(page) && /Every rupee is accounted for/.test(page) && /heldFor\[part\]/.test(page));

  console.log(`\n  Phase 88 quarterly return suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
