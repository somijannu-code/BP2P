// =============================================================================
// Phase 91: COMPLAINT_DEADLINES — daily check of open complaints. Warns staff when an acknowledgement is late,
// and when a complaint reaches 20, 25 and 28 days and passes one month (RBI P2P Directions 2025, para 51).
// Staff have no in-app inbox, so the warning is one operations alert a day with counts only (no names or
// references), plus the counts and "late" marks on the Complaints page. Late acknowledgements and complaints past
// one month are repeated every day until fixed; the 20, 25 and 28 day warnings are given once each.
// =============================================================================
import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { sendAlert } from '@/lib/infra/alerts';
import { complaintsReady } from '@/lib/compliance/complaints';
import { complaintDeadline, type DeadlineStage } from '@/lib/compliance/complaint-deadlines';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const COMPLAINT_DEADLINES_JOB = 'COMPLAINT_DEADLINES';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAILY: DeadlineStage[] = ['ACK_LATE', 'PAST_MONTH'];
const WORDS: Record<DeadlineStage, string> = {
  PAST_MONTH: 'past one month', DAY_28: 'at 28 days', DAY_25: 'at 25 days', DAY_20: 'at 20 days', ACK_LATE: 'waiting too long for acknowledgement',
};

/** Which warnings are due now, and records them so each is given once (daily ones: once a day). */
export async function dueComplaintWarnings(db: { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> }, businessDate: string, now: Date) {
  const ready = await complaintsReady(db as any);
  const open = (await db.query(`SELECT id, status, created_at, acknowledgment_due_at, resolution_due_at FROM grievance_tickets WHERE status NOT IN ('RESOLVED', 'CLOSED');`)).rows;
  const counts: Record<DeadlineStage, number> = { PAST_MONTH: 0, DAY_28: 0, DAY_25: 0, DAY_20: 0, ACK_LATE: 0 };
  for (const t of open) {
    const d = complaintDeadline(t, now);
    const stages = [d.ackLate ? 'ACK_LATE' : null, d.stage].filter(Boolean) as DeadlineStage[];
    for (const stage of stages) {
      if (ready) {
        const added = await db.query(
          `INSERT INTO grievance_deadline_alerts (ticket_id, stage, business_date)
           SELECT $1, $2::varchar, $3::date WHERE $4::boolean OR NOT EXISTS (SELECT 1 FROM grievance_deadline_alerts WHERE ticket_id = $1 AND stage = $2::varchar)
           ON CONFLICT DO NOTHING RETURNING id;`, [t.id, stage, businessDate, DAILY.includes(stage)]);
        if (added.rows.length === 0) continue;
      }
      counts[stage]++;
    }
  }
  return { open: open.length, counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}

export async function runComplaintDeadlinesJob(opts: { businessDate?: string; host?: string; now?: Date } = {}) {
  const today = istBusinessDate(new Date());
  const businessDate = opts.businessDate || today;
  if (!DATE_RE.test(businessDate) || Number.isNaN(Date.parse(`${businessDate}T00:00:00Z`))) throw new Error(`INVALID_BUSINESS_DATE: '${businessDate}' is not a YYYY-MM-DD date.`);
  if (businessDate > today) throw new Error(`FUTURE_BUSINESS_DATE_REFUSED: ${businessDate} is after today's Indian business date ${today}.`);
  const db = await PostgresConnectionManager.getClient();
  const claim = await db.query<any>(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host)
     VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO UPDATE
       SET status = 'RUNNING', attempt = scheduled_job_runs.attempt + 1, host = EXCLUDED.host,
           started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL
       WHERE scheduled_job_runs.status = 'FAILED'
     RETURNING id, attempt;`, [COMPLAINT_DEADLINES_JOB, businessDate, (opts.host || os.hostname()).slice(0, 128)]);
  if (claim.rows.length === 0) {
    const existing = (await db.query<any>(`SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [COMPLAINT_DEADLINES_JOB, businessDate])).rows[0];
    return { outcome: existing?.status === 'SUCCEEDED' ? 'ALREADY_SUCCEEDED' : 'IN_PROGRESS_ELSEWHERE', businessDate };
  }
  const runId = claim.rows[0].id;
  try {
    const summary = await dueComplaintWarnings(db, businessDate, opts.now || new Date());
    let alerted = false;
    if (summary.total > 0) {
      const parts = (Object.keys(WORDS) as DeadlineStage[]).filter((s) => summary.counts[s] > 0).map((s) => `${summary.counts[s]} ${WORDS[s]}`);
      alerted = sendAlert({ kind: 'COMPLAINT_DEADLINE', key: businessDate, summary: `Complaints need attention: ${parts.join('; ')}`, detail: 'Open the Complaints page' });
    }
    await db.query(`UPDATE scheduled_job_runs SET status = 'SUCCEEDED', finished_at = CURRENT_TIMESTAMP, result_summary = $2::jsonb WHERE id = $1;`, [runId, JSON.stringify({ ...summary, alerted })]);
    return { outcome: 'SUCCEEDED', businessDate, attempt: Number(claim.rows[0].attempt), summary: { ...summary, alerted } };
  } catch (err: any) {
    const message = String(err?.message || err).slice(0, 500);
    await db.query(`UPDATE scheduled_job_runs SET status = 'FAILED', finished_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1;`, [runId, message]);
    return { outcome: 'FAILED', businessDate, error: message };
  }
}
