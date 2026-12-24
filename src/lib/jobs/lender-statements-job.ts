// =============================================================================
// Phase 94: LENDER_MONTHLY_STATEMENTS — on the 1st, 2nd and 3rd (India dates), makes last month's statement for every
// lender with activity and tells them it is ready. Runs as part of DAILY; on other days it does nothing. Each statement
// is made once per lender and month, so running again only picks up lenders that were missed. Never moves money.
// =============================================================================
import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { makeMonthlyStatement, previousMonth, statementsReady } from '@/lib/lender/monthly-statement';
import { notify } from '@/lib/notifications/lifecycle';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const LENDER_STATEMENTS_JOB = 'LENDER_MONTHLY_STATEMENTS';
export const STATEMENT_DAYS = [1, 2, 3];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function runLenderStatementsJob(opts: { businessDate?: string; host?: string } = {}) {
  const today = istBusinessDate(new Date());
  const businessDate = opts.businessDate || today;
  if (!DATE_RE.test(businessDate) || Number.isNaN(Date.parse(`${businessDate}T00:00:00Z`))) throw new Error(`INVALID_BUSINESS_DATE: '${businessDate}' is not a YYYY-MM-DD date.`);
  if (businessDate > today) throw new Error(`FUTURE_BUSINESS_DATE_REFUSED: ${businessDate} is after today's Indian business date ${today}.`);
  if (!STATEMENT_DAYS.includes(Number(businessDate.slice(8, 10)))) return { outcome: 'NOT_DUE', businessDate };
  const db = await PostgresConnectionManager.getClient();
  if (!(await statementsReady(db))) return { outcome: 'NEEDS_DATABASE_UPDATE', businessDate };

  const host = (opts.host || os.hostname()).slice(0, 128);
  const claim = await db.query<any>(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host)
     VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO UPDATE
       SET status = 'RUNNING', attempt = scheduled_job_runs.attempt + 1, host = EXCLUDED.host,
           started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL
       WHERE scheduled_job_runs.status = 'FAILED'
     RETURNING id, attempt;`,
    [LENDER_STATEMENTS_JOB, businessDate, host]
  );
  if (claim.rows.length === 0) {
    const existing = (await db.query<any>(`SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [LENDER_STATEMENTS_JOB, businessDate])).rows[0];
    return { outcome: existing?.status === 'SUCCEEDED' ? 'ALREADY_SUCCEEDED' : 'IN_PROGRESS_ELSEWHERE', businessDate };
  }
  const runId = claim.rows[0].id;
  const month = previousMonth(businessDate);
  const summary = { month, made: 0, alreadyMade: 0, noActivity: 0, failed: 0 };
  let firstError = '';
  try {
    const lenders = (await db.query<any>(
      `SELECT lender_id FROM lender_commitments WHERE committed_at IS NOT NULL UNION SELECT lender_id FROM p2p_loan_agreement_lender_participations ORDER BY 1;`)).rows;
    for (const { lender_id } of lenders) {
      try {
        const r = await makeMonthlyStatement(db, String(lender_id), month, businessDate, `${LENDER_STATEMENTS_JOB}:${host}`);
        if (r === 'NO_ACTIVITY') { summary.noActivity++; continue; }
        if (r === 'MADE') summary.made++; else summary.alreadyMade++;
        // De-duplicated per lender and month, so a message lost by a crash is sent on the next run and never twice.
        await notify('MONTHLY_STATEMENT_READY', [lender_id], { entityKey: `monthly-statement:${month}`, reference: month }, db);
      } catch (e: any) {
        summary.failed++;
        firstError ||= String(e?.message || e).slice(0, 300);
      }
    }
  } catch (e: any) {
    firstError = String(e?.message || e).slice(0, 300);
    summary.failed++;
  }
  const ok = summary.failed === 0;
  const error = ok ? null : `${summary.failed} statement(s) could not be made. ${firstError}`.slice(0, 500);
  await db.query(`UPDATE scheduled_job_runs SET status = $2, finished_at = CURRENT_TIMESTAMP, result_summary = $3::jsonb, error_message = $4 WHERE id = $1;`,
    [runId, ok ? 'SUCCEEDED' : 'FAILED', JSON.stringify(summary), error]);
  return { outcome: ok ? 'SUCCEEDED' : 'FAILED', businessDate, attempt: Number(claim.rows[0].attempt), summary, ...(error ? { error } : {}) };
}
