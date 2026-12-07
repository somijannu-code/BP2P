// Phase 65G: general-ledger postings for escrow money movements, DB-enforced balance and immutability,
// trial balance + escrow controls.
import { runPhase60AgreementUat } from '../../scripts/uat/phase60-agreement-flow';
import { call } from '../../scripts/uat/uat-kit';
import { fundAgreementViaApi } from '../../scripts/uat/funding-flow';
import { POST as requestDisbursement } from '../../src/app/api/v1/operations/disbursements/route';
import { POST as approveDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/approve/route';
import { POST as executeDisbursement } from '../../src/app/api/v1/operations/disbursements/[id]/execute/route';
import { GET as trialBalance } from '../../src/app/api/v1/operations/ledger/trial-balance/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

const day = (v: any) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').slice(0, 10));

export async function runPhase65EscrowLedgerTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 65G: Escrow ledger postings, integrity and controls');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`65G ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };

  const r = await runPhase60AgreementUat({
    label: 'phase65g-ledger', tagPrefix: 'p65g',
    onReady: async (ctx) => {
      const { db, rec, borrower, maker, checker, agreementId } = ctx;
      const today = istBusinessDate();
      const { payinIds } = await fundAgreementViaApi(ctx);
      const rcv = (await db.query(
        `SELECT e.id, e.environment, e.entry_date, e.total_amount_paise, p.amount_paise, p.lender_id
           FROM p2p_lender_payins p JOIN journal_entries e ON e.idempotency_key = 'payin-rcv-' || p.payin_uuid::text
          WHERE p.id = ANY($1::bigint[]) ORDER BY p.id;`, [payinIds])).rows;
      const rcvLines = rcv.length ? (await db.query(`SELECT entry_id, account_code, direction, amount_paise, participant_id FROM journal_lines WHERE entry_id = ANY($1::bigint[]);`, [rcv.map((x: any) => x.id)])).rows : [];
      check('65G.1 each lender pay-in posts Dr 1001 / Cr 2001 for that lender, sandbox-tagged, Indian business date',
        rcv.length === 2 && rcv.every((x: any) => x.environment === 'SANDBOX' && day(x.entry_date) === today && String(x.total_amount_paise) === String(x.amount_paise))
          && rcvLines.length === 4
          && rcvLines.filter((l: any) => l.account_code === '1001' && l.direction === 'DEBIT').length === 2
          && rcvLines.filter((l: any) => l.account_code === '2001' && l.direction === 'CREDIT').length === 2
          && rcv.every((x: any) => rcvLines.some((l: any) => String(l.entry_id) === String(x.id) && l.account_code === '2001' && String(l.participant_id) === String(x.lender_id))),
        { entries: rcv.length, lines: rcvLines.length });

      const base = '/api/v1/operations/disbursements';
      const req = await call(requestDisbursement, base, maker.token, { agreementId, idempotencyKey: `uat-${rec.tag}-gl` });
      const id = String(req.json?.disbursement?.id ?? '');
      await call(approveDisbursement, `${base}/${id}/approve`, checker.token, { notes: 'ledger test approval' }, { id });
      const exe = await call(executeDisbursement, `${base}/${id}/execute`, checker.token, {}, { id });
      await call(executeDisbursement, `${base}/${id}/execute`, checker.token, {}, { id });
      const d = (await db.query('SELECT * FROM p2p_disbursements WHERE id = $1;', [id])).rows[0];
      const je = (await db.query(`SELECT * FROM journal_entries WHERE idempotency_key = $1;`, [`disb-settle-${d?.disbursement_uuid}`])).rows;
      const jl = je.length ? (await db.query(`SELECT account_code, direction, amount_paise FROM journal_lines WHERE entry_id = $1;`, [je[0].id])).rows : [];
      const sum = (code: string, dir: string) => jl.filter((l: any) => l.account_code === code && l.direction === dir).reduce((a: bigint, l: any) => a + BigInt(l.amount_paise), 0n);
      check('65G.2 settled disbursement posts once: Dr 2001 = principal; Cr 1001 = net; Cr 2003 = fee',
        exe.status === 200 && je.length === 1 && je[0].source_event_type === 'LOAN_DISBURSEMENT_SETTLED'
          && sum('2001', 'DEBIT') === BigInt(d.principal_paise) && sum('1001', 'CREDIT') === BigInt(d.net_amount_paise)
          && sum('2003', 'CREDIT') === BigInt(d.fee_paise) && BigInt(je[0].total_amount_paise) === BigInt(d.principal_paise),
        { status: exe.status, entries: je.length, lines: jl });

      const anyLine = jl.length ? (await db.query(`SELECT id FROM journal_lines WHERE entry_id = $1 LIMIT 1;`, [je[0].id])).rows[0].id : null;
      const blocked = async (sql: string, params: any[]) => { try { await db.query(sql, params); return false; } catch { return true; } };
      check('65G.3 posted journals are immutable (lines cannot change/delete; entries cannot be edited or deleted)',
        await blocked(`UPDATE journal_lines SET amount_paise = 1 WHERE id = $1;`, [anyLine])
          && await blocked(`DELETE FROM journal_lines WHERE id = $1;`, [anyLine])
          && await blocked(`UPDATE journal_entries SET description = 'edited' WHERE id = $1;`, [je[0]?.id])
          && await blocked(`DELETE FROM journal_entries WHERE id = $1;`, [je[0]?.id]));

      let unbalancedRefused = false;
      try {
        const run = async (t: any) => {
          const e = (await t.query(`INSERT INTO journal_entries (transaction_uuid, idempotency_key, source_event_type, source_event_ref, description, total_amount_paise)
                                    VALUES (gen_random_uuid()::text, $1, 'TEST_UNBALANCED', 'x', 'unbalanced test', 100) RETURNING id;`, [`p65g-unbal-${Date.now()}`])).rows[0];
          await t.query(`INSERT INTO journal_lines (entry_id, account_code, direction, amount_paise) VALUES ($1, '1001', 'DEBIT', 100);`, [e.id]);
          await t.query(`INSERT INTO journal_lines (entry_id, account_code, direction, amount_paise) VALUES ($1, '2001', 'CREDIT', 90);`, [e.id]);
        };
        if (db.withTransaction) await db.withTransaction(run);
        else { await db.query('BEGIN;'); try { await run(db); await db.query('COMMIT;'); } catch (e) { await db.query('ROLLBACK;').catch(() => {}); throw e; } }
      } catch (e: any) { unbalancedRefused = /JOURNAL_UNBALANCED/.test(String(e?.message)); }
      const leaked = (await db.query(`SELECT COUNT(*)::int AS n FROM journal_entries WHERE source_event_type = 'TEST_UNBALANCED';`)).rows[0].n;
      check('65G.4 database refuses an unbalanced journal entry at commit (nothing persists)', unbalancedRefused && leaked === 0, { unbalancedRefused, leaked });

      const path = '/api/v1/operations/ledger/trial-balance';
      const byBorrower = await call(trialBalance, path, borrower.token);
      const byMaker = await call(trialBalance, path, maker.token);
      const tb = await call(trialBalance, path, checker.token);
      check('65G.5 trial balance: checker/compliance only (borrower 403, maker 403)', byBorrower.status === 403 && byMaker.status === 403 && tb.status === 200,
        { borrower: byBorrower.status, maker: byMaker.status, checker: tb.status });
      check('65G.6 trial balance balances and every escrow control passes', tb.json?.trialBalance?.isBalanced === true && tb.json?.allControlsPassed === true,
        { controls: tb.json?.controls });
    },
  });
  for (const s of r.steps) if (s.status === 'FAIL') errors.push(`65G ${s.name}: ${JSON.stringify(s.detail).slice(0, 200)}`);
  passed += r.steps.filter((s) => s.status === 'PASS').length;
  console.log(`\n  Phase 65G ledger suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
