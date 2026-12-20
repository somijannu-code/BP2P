// =============================================================================
// Phase 74: PORTFOLIO_SNAPSHOT — store the public portfolio-performance figures as at each month end
// (RBI NBFC-P2P directions: portfolio performance published monthly). Runs daily as part of the
// DAILY schedule but only stores months that have ended and are not stored yet; each month-end is
// stored once and never rewritten, so published history stays fixed. One run per Indian business
// date. Reads and writes reporting rows only; never moves money.
// =============================================================================
import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { storeMonthEndSnapshots } from '@/lib/reporting/portfolio-performance';

export const PORTFOLIO_SNAPSHOT_JOB = 'PORTFOLIO_SNAPSHOT';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function runPortfolioSnapshotJob(opts: { businessDate?: string; host?: string } = {}) {
  const today = istBusinessDate(new Date());
  const businessDate = opts.businessDate || today;
  if (!DATE_RE.test(businessDate) || Number.isNaN(Date.parse(`${businessDate}T00:00:00Z`))) {
    throw new Error(`INVALID_BUSINESS_DATE: '${businessDate}' is not a YYYY-MM-DD date.`);
  }
  if (businessDate > today) throw new Error(`FUTURE_BUSINESS_DATE_REFUSED: ${businessDate} is after today's Indian business date ${today}.`);
  const host = (opts.host || os.hostname()).slice(0, 128);
  const db = await PostgresConnectionManager.getClient();
  const claim = await db.query<any>(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host)
     VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO UPDATE
       SET status = 'RUNNING', attempt = scheduled_job_runs.attempt + 1, host = EXCLUDED.host,
           started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL
       WHERE scheduled_job_runs.status = 'FAILED'
     RETURNING id, attempt;`,
    [PORTFOLIO_SNAPSHOT_JOB, businessDate, host]
  );
  if (claim.rows.length === 0) {
    const existing = (await db.query<any>(`SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [PORTFOLIO_SNAPSHOT_JOB, businessDate])).rows[0];
    return { outcome: existing?.status === 'SUCCEEDED' ? 'ALREADY_SUCCEEDED' : 'IN_PROGRESS_ELSEWHERE', businessDate };
  }
  const runId = claim.rows[0].id;
  try {
    const summary = await storeMonthEndSnapshots(db, { today: businessDate, by: `${PORTFOLIO_SNAPSHOT_JOB}:${host}`.slice(0, 128) });
    await db.query(`UPDATE scheduled_job_runs SET status = 'SUCCEEDED', finished_at = CURRENT_TIMESTAMP, result_summary = $2::jsonb WHERE id = $1;`, [runId, JSON.stringify(summary)]);
    return { outcome: 'SUCCEEDED', businessDate, attempt: Number(claim.rows[0].attempt), summary };
  } catch (err: any) {
    const message = String(err?.message || err).slice(0, 500);
    await db.query(`UPDATE scheduled_job_runs SET status = 'FAILED', finished_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1;`, [runId, message]);
    return { outcome: 'FAILED', businessDate, error: message };
  }
}
