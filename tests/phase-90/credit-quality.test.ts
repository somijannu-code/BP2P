// Phase 90 — the credit-quality page: every table adds up to the published loan figures. Real loan journey on PGlite.
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase61ServicingUat } from '../../scripts/uat/phase61-servicing-flow';
import { UatRecorder, call, createStaff, disableUatData, newTag } from '../../scripts/uat/uat-kit';
import { creditQuality } from '../../src/lib/reporting/credit-quality';
import { loadPerformanceFacts, snapshot } from '../../src/lib/reporting/portfolio-performance';
import { GET } from '../../src/app/api/v1/admin/credit-quality/route';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import type { SuiteResult } from './income-checks.test';

export async function runPhase90CreditQualityTests(): Promise<SuiteResult> {
  console.log('\n=== Phase 90: credit quality ===\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`90 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const rec = new UatRecorder(newTag('p90c'));
  try {
    const uat = await runPhase61ServicingUat({ label: 'phase90-credit-quality' });
    check('90C.1 a loan was paid out through the real journey, with the borrower\u2019s income checked by two people', uat.outcome === 'PASS', uat.steps.filter((s) => s.status === 'FAIL').map((s) => s.name));
    const today = istBusinessDate();
    const { loans } = await loadPerformanceFacts(db);
    for (const [when, day] of [['today', today], ['in five months, with nothing more repaid', new Date(Date.parse(`${today}T00:00:00Z`) + 150 * 86400000).toISOString().slice(0, 10)]] as const) {
      const r = await creditQuality(db, { today: day });
      const book = snapshot(loans, [], day);
      const total = (f: (x: any) => string) => Object.values(r.groups).map((rows) => rows.reduce((t, x) => t + BigInt(f(x)), 0n).toString());
      const late = book.dpdBuckets.filter((b) => b.bucket !== '0').map((b) => `${b.loans}:${b.outstandingPaise}`).join();
      check(`90C.2 ${when}: paid out, still owed and each late band equal the published snapshot, in every table`,
        r.reconciled && r.total.loans === book.loansDisbursed && total((x) => x.paidOutPaise).every((v) => v === String(book.disbursedPaise)) && total((x) => x.outstandingPaise).every((v) => v === String(book.outstandingPaise)) &&
        r.total.overdue.map((b) => `${b.loans}:${b.outstandingPaise}`).join() === late && (day === today || r.total.overdue.some((b) => b.loans > 0)), { total: r.total, late });
    }
    const finance = await createStaff(db, rec, 'FINANCE_OPERATOR');
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const ok = await call(GET, '/api/v1/admin/credit-quality', finance.token);
    const refused = [(await call(GET, '/api/v1/admin/credit-quality', maker.token)).status, (await call(GET, '/api/v1/admin/credit-quality', null)).status];
    check('90C.3 staff with the reports permission can read it, others cannot, and it names no borrower', ok.status === 200 && refused.join() === '403,401' && !/participant|full_name|pan/i.test(JSON.stringify(ok.json.report).replace(/personal|expansion/gi, '')), { s: ok.status, refused });
    const empty = await creditQuality({ query: async (q: string) => ({ rows: /to_regclass/.test(q) ? [{ wo: true, rec: true, co: true }] : [] }) } as any, { today });
    check('90C.4 with no loans paid out every figure is zero and it still adds up', empty.reconciled && empty.total.loans === 0 && empty.groups.grade.length === 0, empty);
  } catch (e: any) {
    check('90C.x the suite ran to the end', false, e?.stack || e?.message);
  } finally {
    await disableUatData(db, rec).catch(() => undefined);
  }
  return { passed, failed: errors.length, errors };
}
