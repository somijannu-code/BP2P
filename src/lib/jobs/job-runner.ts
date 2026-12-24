// =============================================================================
// Phase 72: one place that runs the scheduled jobs, used by the staff "Run now" button and by the
// machine cron endpoint. Daily jobs claim one run per business date (idempotent). The weekly UN
// sanctions refresh records its run in scheduled_job_runs too, so staff can see the last outcome.
// Failed runs raise an operator alert (no personal data). Never moves money outside the sandbox:
// the payin sweep itself refuses to run unless FINANCIAL_ENVIRONMENT=sandbox semantics hold.
// =============================================================================
import { PostgresConnectionManager } from '@/db/client';
import { runLenderPayinSweepJob, LENDER_PAYIN_SWEEP_JOB } from '@/lib/jobs/lender-payin-sweep-job';
import { runDailyDelinquencyJob, DAILY_DELINQUENCY_JOB } from '@/lib/jobs/daily-delinquency-job';
import { runCustomerRemindersJob, CUSTOMER_REMINDERS_JOB } from '@/lib/jobs/customer-reminders-job';
import { runPortfolioSnapshotJob, PORTFOLIO_SNAPSHOT_JOB } from '@/lib/jobs/portfolio-snapshot-job';
import { runLenderStatementsJob, LENDER_STATEMENTS_JOB } from '@/lib/jobs/lender-statements-job';
import { runListingExpiryJob, LISTING_EXPIRY_JOB } from '@/lib/jobs/listing-expiry-job';
import { runComplaintDeadlinesJob, COMPLAINT_DEADLINES_JOB } from '@/lib/jobs/complaint-deadlines-job';
import { refreshUnSanctionsList } from '@/lib/compliance/un-sanctions-refresh';
import { CUSTOMER_RESCREENING_JOB, listRuns, rescreenCustomers } from '@/lib/compliance/rescreening';
import { KYC_REFRESH_REMINDERS_JOB, sendKycRefreshReminders } from '@/lib/compliance/kyc-refresh';
import { sendAlert } from '@/lib/infra/alerts';
import { indiaDate } from '@/lib/time/india-date';

export const UN_SANCTIONS_REFRESH_JOB = 'UN_SANCTIONS_REFRESH';
export const KNOWN_JOBS = [LENDER_PAYIN_SWEEP_JOB, DAILY_DELINQUENCY_JOB, CUSTOMER_REMINDERS_JOB, LISTING_EXPIRY_JOB, COMPLAINT_DEADLINES_JOB, LENDER_STATEMENTS_JOB, PORTFOLIO_SNAPSHOT_JOB, UN_SANCTIONS_REFRESH_JOB, CUSTOMER_RESCREENING_JOB, KYC_REFRESH_REMINDERS_JOB] as const;
export type JobName = (typeof KNOWN_JOBS)[number];

export function isKnownJob(v: string): v is JobName {
  return (KNOWN_JOBS as readonly string[]).includes(v);
}

async function runSanctionsRefresh(host: string) {
  const db = await PostgresConnectionManager.getClient();
  const businessDate = indiaDate(new Date())!;
  const started = await db.query(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host)
     VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO UPDATE
       SET status = 'RUNNING', attempt = scheduled_job_runs.attempt + 1, host = EXCLUDED.host,
           started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL
     RETURNING attempt;`,
    [UN_SANCTIONS_REFRESH_JOB, businessDate, host.slice(0, 128)]
  );
  const result = await refreshUnSanctionsList();
  const ok = result.outcome === 'SUCCEEDED';
  await db.query(
    `UPDATE scheduled_job_runs
        SET status = $3, finished_at = CURRENT_TIMESTAMP, result_summary = $4::jsonb, error_message = $5
      WHERE job_name = $1 AND business_date = $2;`,
    [
      UN_SANCTIONS_REFRESH_JOB,
      businessDate,
      ok ? 'SUCCEEDED' : 'FAILED',
      JSON.stringify({ listVersion: result.listVersion || null, entriesLoaded: result.entriesLoaded || 0, bySource: result.bySource || {} }),
      ok ? null : result.error || 'Refresh failed.',
    ]
  );
  return { outcome: result.outcome, businessDate, attempt: Number(started.rows[0]?.attempt || 1), summary: result, error: result.error };
}

/** Phase 93: jobs that decide for themselves what is still to do, so they may run any number of times a day. */
async function runRecorded(job: string, host: string, work: () => Promise<{ outcome: string; error?: string; summary?: unknown }>) {
  const db = await PostgresConnectionManager.getClient();
  const businessDate = indiaDate(new Date())!;
  await db.query(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host) VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO UPDATE
       SET status = 'RUNNING', attempt = scheduled_job_runs.attempt + 1, host = EXCLUDED.host, started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL;`,
    [job, businessDate, host.slice(0, 128)]
  );
  let r: { outcome: string; error?: string; summary?: unknown };
  try { r = await work(); } catch { r = { outcome: 'FAILED', error: 'The job could not finish.' }; }
  await db.query(
    `UPDATE scheduled_job_runs SET status = $3, finished_at = CURRENT_TIMESTAMP, result_summary = $4::jsonb, error_message = $5 WHERE job_name = $1 AND business_date = $2;`,
    [job, businessDate, r.outcome === 'FAILED' || ['LISTS_NOT_LOADED', 'INCOMPLETE'].includes(r.outcome) ? 'FAILED' : 'SUCCEEDED', JSON.stringify({ outcome: r.outcome, ...((r.summary as object) || {}) }), r.error || null]
  );
  return { ...r, businessDate };
}

async function runRescreening() {
  const r = await rescreenCustomers();
  const run = r.runId ? (await listRuns(await PostgresConnectionManager.getClient(), 5)).find((x) => x.id === r.runId) : null;
  return { outcome: r.outcome, error: r.error, summary: run ? { checked: run.checked, possibleMatches: run.possibleMatches, failed: run.failed } : {} };
}

/** Runs one job. Never throws for an ordinary job failure: returns { outcome: 'FAILED', error }. */
export async function runJob(job: JobName, host: string): Promise<{ outcome: string; error?: string; [k: string]: unknown }> {
  let result: any;
  try {
    if (job === LENDER_PAYIN_SWEEP_JOB) result = await runLenderPayinSweepJob({ host });
    else if (job === DAILY_DELINQUENCY_JOB) result = await runDailyDelinquencyJob({ host });
    else if (job === CUSTOMER_REMINDERS_JOB) result = await runCustomerRemindersJob({ host });
    else if (job === PORTFOLIO_SNAPSHOT_JOB) result = await runPortfolioSnapshotJob({ host });
    else if (job === LENDER_STATEMENTS_JOB) result = await runLenderStatementsJob({ host });
    else if (job === LISTING_EXPIRY_JOB) result = await runListingExpiryJob({ host });
    else if (job === CUSTOMER_RESCREENING_JOB) result = await runRecorded(job, host, runRescreening);
    else if (job === KYC_REFRESH_REMINDERS_JOB) result = await runRecorded(job, host, sendKycRefreshReminders);
    else if (job === COMPLAINT_DEADLINES_JOB) result = await runComplaintDeadlinesJob({ host });
    else result = await runSanctionsRefresh(host);
  } catch (e: any) {
    result = { outcome: 'FAILED', error: String(e?.message || 'The job could not run.').slice(0, 200) };
  }
  if (result?.outcome === 'FAILED') {
    sendAlert({ kind: 'SCHEDULED_JOB_FAILED', key: job, summary: `Scheduled job ${job} failed`, detail: String(result.error || '').slice(0, 120) });
  }
  return result;
}

/** Latest run of each job, for the staff screen. */
export async function lastJobRuns() {
  const db = await PostgresConnectionManager.getClient();
  const rows = (await db.query(
    `SELECT DISTINCT ON (job_name) job_name, business_date, status, attempt, host, started_at, finished_at, error_message
       FROM scheduled_job_runs
      WHERE job_name = ANY($1::text[])
      ORDER BY job_name, started_at DESC;`,
    [[...KNOWN_JOBS]]
  )).rows;
  return rows.map((r: any) => ({
    job: r.job_name,
    businessDate: indiaDate(r.business_date),
    status: r.status,
    attempt: Number(r.attempt),
    trigger: String(r.host || '').startsWith('cron') ? 'Schedule' : 'Staff',
    startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
    finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null,
    error: r.error_message ? String(r.error_message).slice(0, 200) : null,
  }));
}
