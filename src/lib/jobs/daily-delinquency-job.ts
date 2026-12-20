// =============================================================================
// Daily delinquency job (Phase 64).
// Recomputes days-past-due and buckets for every active schedule as of the Indian business date.
// - One claimed run per business date across replicas/hosts (scheduled_job_runs, migration 042).
// - Re-running is harmless (the evaluation recomputes from source data); a FAILED or stale RUNNING
//   run may be retried; a SUCCEEDED run is not repeated.
// - Never evaluates a future date. Moves no money; touches no live rails.
// =============================================================================

import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { DelinquencyService } from '@/lib/servicing/delinquency-service';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const DAILY_DELINQUENCY_JOB = 'DAILY_DELINQUENCY';
export const STALE_RUNNING_MINUTES = 120;

export type JobOutcome = 'SUCCEEDED' | 'ALREADY_SUCCEEDED' | 'IN_PROGRESS_ELSEWHERE' | 'FAILED';

export interface DailyDelinquencyJobResult {
  outcome: JobOutcome;
  businessDate: string;
  attempt?: number;
  summary?: { totalInstallmentsUpdated: number; totalCasesUpdated: number; bucketCounts: Record<string, number> };
  /** Phase 73: lender notices created after the run (overdue / non-performing). */
  notices?: { overdue: number; npa: number };
  error?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function runDailyDelinquencyJob(opts: { businessDate?: string; host?: string; now?: Date } = {}): Promise<DailyDelinquencyJobResult> {
  const now = opts.now || new Date();
  const today = istBusinessDate(now);
  const businessDate = opts.businessDate || today;
  if (!DATE_RE.test(businessDate) || Number.isNaN(Date.parse(`${businessDate}T00:00:00Z`))) {
    throw new Error(`INVALID_BUSINESS_DATE: '${businessDate}' is not a YYYY-MM-DD date.`);
  }
  if (businessDate > today) {
    throw new Error(`FUTURE_BUSINESS_DATE_REFUSED: ${businessDate} is after today's Indian business date ${today}.`);
  }
  const host = (opts.host || os.hostname()).slice(0, 128);
  const db = await PostgresConnectionManager.getClient();

  // ---- Claim -----------------------------------------------------------------------------------
  let claim = await db.query<{ id: string; attempt: number }>(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host)
     VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO NOTHING
     RETURNING id, attempt;`,
    [DAILY_DELINQUENCY_JOB, businessDate, host]
  );
  if (claim.rows.length === 0) {
    const existing = (await db.query<{ status: string }>(
      `SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`,
      [DAILY_DELINQUENCY_JOB, businessDate]
    )).rows[0];
    if (existing?.status === 'SUCCEEDED') return { outcome: 'ALREADY_SUCCEEDED', businessDate };
    claim = await db.query<{ id: string; attempt: number }>(
      `UPDATE scheduled_job_runs
          SET status = 'RUNNING', attempt = attempt + 1, host = $3, started_at = CURRENT_TIMESTAMP,
              finished_at = NULL, error_message = NULL
        WHERE job_name = $1 AND business_date = $2
          AND (status = 'FAILED'
               OR (status = 'RUNNING' AND started_at < CURRENT_TIMESTAMP - ($4 || ' minutes')::interval))
        RETURNING id, attempt;`,
      [DAILY_DELINQUENCY_JOB, businessDate, host, String(STALE_RUNNING_MINUTES)]
    );
    if (claim.rows.length === 0) return { outcome: 'IN_PROGRESS_ELSEWHERE', businessDate };
  }
  const runId = claim.rows[0].id;
  const attempt = Number(claim.rows[0].attempt);

  // ---- Run --------------------------------------------------------------------------------------
  try {
    const r = await DelinquencyService.evaluateDelinquency(businessDate);
    const summary = {
      totalInstallmentsUpdated: r.totalInstallmentsUpdated,
      totalCasesUpdated: r.totalCasesUpdated,
      bucketCounts: r.bucketCounts as Record<string, number>,
    };
    await db.query(
      `UPDATE scheduled_job_runs SET status = 'SUCCEEDED', finished_at = CURRENT_TIMESTAMP, result_summary = $2::jsonb WHERE id = $1;`,
      [runId, JSON.stringify(summary)]
    );
    // Phase 73: after the run has committed, tell lenders about loans that fell behind or became non-performing.
    const notices = await LifecycleHooks.delinquencyNotices();
    return { outcome: 'SUCCEEDED', businessDate, attempt, summary, notices };
  } catch (err: any) {
    const message = String(err?.message || err).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>').slice(0, 1000);
    await db.query(
      `UPDATE scheduled_job_runs SET status = 'FAILED', finished_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1;`,
      [runId, message]
    );
    return { outcome: 'FAILED', businessDate, attempt, error: message };
  }
}
