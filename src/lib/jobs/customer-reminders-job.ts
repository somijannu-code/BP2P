// =============================================================================
// Phase 73: daily customer reminders — EMI due in 3 days and due today (borrowers), pay-in due today
// (lenders). One run per Indian business date; each reminder is also de-duplicated per instalment or
// pay-in, so a re-run never sends the same reminder twice. Phase 89B: also puts new bank accounts whose
// 24-hour wait has ended into use and tells those customers. Never moves money.
// =============================================================================
import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import { runDueBankChanges } from '@/lib/customer/bank-change';

export const CUSTOMER_REMINDERS_JOB = 'CUSTOMER_REMINDERS';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function runCustomerRemindersJob(opts: { businessDate?: string; host?: string } = {}) {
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
    [CUSTOMER_REMINDERS_JOB, businessDate, host]
  );
  if (claim.rows.length === 0) {
    const existing = (await db.query<any>(`SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [CUSTOMER_REMINDERS_JOB, businessDate])).rows[0];
    return { outcome: existing?.status === 'SUCCEEDED' ? 'ALREADY_SUCCEEDED' : 'IN_PROGRESS_ELSEWHERE', businessDate };
  }
  const runId = claim.rows[0].id;
  try {
    const bankChanges = await runDueBankChanges(db);
    const summary = { ...(await LifecycleHooks.dueReminders(businessDate)), bankAccountsActivated: bankChanges.activated };
    await db.query(`UPDATE scheduled_job_runs SET status = 'SUCCEEDED', finished_at = CURRENT_TIMESTAMP, result_summary = $2::jsonb WHERE id = $1;`, [runId, JSON.stringify(summary)]);
    return { outcome: 'SUCCEEDED', businessDate, attempt: Number(claim.rows[0].attempt), summary };
  } catch (err: any) {
    const message = String(err?.message || err).slice(0, 500);
    await db.query(`UPDATE scheduled_job_runs SET status = 'FAILED', finished_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1;`, [runId, message]);
    return { outcome: 'FAILED', businessDate, error: message };
  }
}
