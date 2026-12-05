// Phase 64: daily delinquency job — IST business date, single claimed run, retries, refusal of future dates.
import { PostgresConnectionManager } from '../../src/db/client';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { runDailyDelinquencyJob, DAILY_DELINQUENCY_JOB } from '../../src/lib/jobs/daily-delinquency-job';

export interface SuiteResult { passed: number; failed: number; errors: string[] }

export async function runPhase64DailyJobTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 64: Daily Delinquency Job');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`64J ${name}: ${JSON.stringify(detail ?? '').slice(0, 300)}`); console.log(`  ✗ ${name}`); }
  };
  try {
    check('64J.1 IST business date: 00:30 IST is already the new day (UTC still the previous day)', istBusinessDate(new Date('2026-12-04T19:00:00Z')) === '2026-12-05');
    check('64J.2 IST business date: 23:59 IST stays the same day; 00:00 IST rolls over',
      istBusinessDate(new Date('2026-12-05T18:29:59Z')) === '2026-12-05' && istBusinessDate(new Date('2026-12-05T18:30:00Z')) === '2026-12-06');

    let futureErr = '';
    try { await runDailyDelinquencyJob({ businessDate: '2999-01-01' }); } catch (e: any) { futureErr = e.message; }
    check('64J.3 a future business date is refused (DPD is never computed ahead of time)', futureErr.startsWith('FUTURE_BUSINESS_DATE_REFUSED'), futureErr);
    let badErr = '';
    try { await runDailyDelinquencyJob({ businessDate: '05-12-2026' }); } catch (e: any) { badErr = e.message; }
    check('64J.4 malformed dates are refused', badErr.startsWith('INVALID_BUSINESS_DATE'), badErr);

    const db = await PostgresConnectionManager.getClient();
    const d1 = '2026-01-10';
    const r1 = await runDailyDelinquencyJob({ businessDate: d1, host: 'test-host-a' });
    const row1 = (await db.query(`SELECT status, attempt, host, result_summary FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [DAILY_DELINQUENCY_JOB, d1])).rows[0];
    check('64J.5 first run succeeds and is recorded with counts only', r1.outcome === 'SUCCEEDED' && row1?.status === 'SUCCEEDED' && Number(row1?.attempt) === 1 && typeof row1?.result_summary?.totalInstallmentsUpdated === 'number', { r1, row1 });

    const r2 = await runDailyDelinquencyJob({ businessDate: d1, host: 'test-host-b' });
    check('64J.6 a second trigger for the same date does not run again (ALREADY_SUCCEEDED)', r2.outcome === 'ALREADY_SUCCEEDED', r2);

    const d2 = '2026-01-11';
    await db.query(`INSERT INTO scheduled_job_runs (job_name, business_date, status, host) VALUES ($1, $2, 'RUNNING', 'other-host');`, [DAILY_DELINQUENCY_JOB, d2]);
    const r3 = await runDailyDelinquencyJob({ businessDate: d2, host: 'test-host-b' });
    check('64J.7 a run in progress on another host is not duplicated', r3.outcome === 'IN_PROGRESS_ELSEWHERE', r3);

    await db.query(`UPDATE scheduled_job_runs SET started_at = CURRENT_TIMESTAMP - INTERVAL '3 hours' WHERE job_name = $1 AND business_date = $2;`, [DAILY_DELINQUENCY_JOB, d2]);
    const r4 = await runDailyDelinquencyJob({ businessDate: d2, host: 'test-host-b' });
    check('64J.8 a stale RUNNING claim (crashed host) is taken over as attempt 2', r4.outcome === 'SUCCEEDED' && r4.attempt === 2, r4);

    const d3 = '2026-01-12';
    await db.query(`INSERT INTO scheduled_job_runs (job_name, business_date, status, host, error_message, finished_at) VALUES ($1, $2, 'FAILED', 'x', 'simulated failure', CURRENT_TIMESTAMP);`, [DAILY_DELINQUENCY_JOB, d3]);
    const r5 = await runDailyDelinquencyJob({ businessDate: d3 });
    const row5 = (await db.query(`SELECT status, attempt, error_message FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [DAILY_DELINQUENCY_JOB, d3])).rows[0];
    check('64J.9 a FAILED run is retried and the error is cleared on success', r5.outcome === 'SUCCEEDED' && Number(row5?.attempt) === 2 && row5?.error_message === null, { r5, row5 });

    const dup = await db.query(`SELECT COUNT(*)::int AS n FROM scheduled_job_runs WHERE job_name = $1 AND business_date IN ($2, $3, $4);`, [DAILY_DELINQUENCY_JOB, d1, d2, d3]);
    check('64J.10 exactly one run record per business date', dup.rows[0].n === 3, dup.rows[0]);
  } catch (e: any) {
    check('64J.x unexpected error', false, String(e?.message || e));
  }
  console.log(`\n  Phase 64 job suite: ${passed} passed, ${errors.length} failed`);
  return { passed, failed: errors.length, errors };
}
