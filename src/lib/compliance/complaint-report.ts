// =============================================================================
// Phase 91: the complaints report for the Board (NBFC-P2P Directions 2025, paras 49 and 51), for a chosen period.
// Counts and times only: no names, ticket numbers or complaint text. What Compliance observed about the Fair
// Practices Code is typed by a person and kept as written. The report never says the Board has reviewed it: a
// review is recorded only when someone enters the meeting date and reference.
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { NEEDS_080, text } from '@/lib/cases/http';
import { complaintEventsSql, complaintStatement } from '@/lib/reporting/rbi-quarterly-return';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { inTx, type StaffActor } from '@/lib/staff/tx';
import { indiaDate } from '@/lib/time/india-date';
import { complaintsReady } from './complaints';

type Db = Pick<DatabaseClient, 'query'>;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const REPORT_WRITER_ROLES = ['ADMIN', 'COMPLIANCE'] as const;

export function reportPeriod(from: unknown, to: unknown, today = istBusinessDate()): { from: string; to: string; asOn: string } {
  const valid = (v: unknown) => typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
  if (!valid(from) || !valid(to)) throw new Error('VALIDATION_ERROR: Choose a start and an end date.');
  const [f, t] = [from as string, to as string];
  if (f > t) throw new Error('VALIDATION_ERROR: The start date is after the end date.');
  if (f > today) throw new Error('VALIDATION_ERROR: That period has not started yet.');
  return { from: f, to: t, asOn: t < today ? t : today };
}

/** Median and longest of a list, to one decimal place; null when there is nothing to measure. */
export function spread(values: number[]): { count: number; median: number | null; longest: number | null } {
  if (values.length === 0) return { count: 0, median: null, longest: null };
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  const r = (n: number) => Math.round(n * 10) / 10;
  return { count: v.length, median: r(median), longest: r(v[v.length - 1]) };
}

const IST = (c: string) => `(${c} AT TIME ZONE 'Asia/Kolkata')::date`;

export async function buildComplaintReport(db: Db, p: { from: string; to: string; asOn: string }) {
  const ready = await complaintsReady(db);
  const events = await complaintEventsSql(db);
  const [byWho, cats, acks, solved, stillOpen, feedback] = await Promise.all([
    complaintStatement(db, { start: p.from }, p.asOn),
    db.query<any>(
      `WITH ev AS (SELECT ticket_id, what, ${IST('at')} AS d FROM (${events}) e),
            t AS (SELECT g.id, g.category, ${IST('g.created_at')} AS created_d,
                         COUNT(*) FILTER (WHERE ev.what = 'DISPOSED' AND ev.d <= $2::date) - COUNT(*) FILTER (WHERE ev.what = 'REOPENED' AND ev.d <= $2::date) AS closed_by_end,
                         COUNT(*) FILTER (WHERE ev.what = 'DISPOSED' AND ev.d BETWEEN $1::date AND $2::date) AS disposed,
                         COUNT(*) FILTER (WHERE ev.what = 'REOPENED' AND ev.d BETWEEN $1::date AND $2::date) AS reopened
                    FROM grievance_tickets g LEFT JOIN ev ON ev.ticket_id = g.id GROUP BY g.id)
       SELECT category, COUNT(*) FILTER (WHERE created_d BETWEEN $1::date AND $2::date)::int AS received, SUM(reopened)::int AS reopened,
              SUM(disposed)::int AS resolved, COUNT(*) FILTER (WHERE created_d <= $2::date AND closed_by_end <= 0)::int AS outstanding
         FROM t GROUP BY category ORDER BY category;`, [p.from, p.asOn]),
    db.query<any>(
      `SELECT status, ${ready ? `EXTRACT(EPOCH FROM (acknowledged_at - created_at)) / 3600` : 'NULL'} AS hours
         FROM grievance_tickets WHERE ${IST('created_at')} BETWEEN $1::date AND $2::date;`, [p.from, p.asOn]),
    // From the day the complaint was first received to each resolution in the period: reopening does not restart the clock.
    db.query<any>(
      `SELECT ${IST('ev.at')} - ${IST('g.created_at')} AS days, ${IST('ev.at')} > ${IST('g.resolution_due_at')} AS late
         FROM (${events}) ev JOIN grievance_tickets g ON g.id = ev.ticket_id
        WHERE ev.what = 'DISPOSED' AND ${IST('ev.at')} BETWEEN $1::date AND $2::date;`, [p.from, p.asOn]),
    db.query<any>(
      `SELECT COUNT(*)::int AS n FROM grievance_tickets g
        WHERE ${IST('g.created_at')} <= $1::date AND ${IST('g.resolution_due_at')} < $1::date
          AND (SELECT COUNT(*) FILTER (WHERE what = 'DISPOSED') - COUNT(*) FILTER (WHERE what = 'REOPENED') FROM (${events}) ev WHERE ev.ticket_id = g.id AND ${IST('ev.at')} <= $1::date) <= 0;`, [p.asOn]),
    ready
      // One answer per resolution: the last thing the customer said before it was resolved again.
      ? db.query<any>(
          `WITH res AS (SELECT ticket_id, at, LEAD(at) OVER (PARTITION BY ticket_id ORDER BY at) AS next_at FROM (${events}) e WHERE what = 'DISPOSED'),
                ans AS (SELECT (SELECT f.satisfied FROM grievance_events f WHERE f.ticket_id = res.ticket_id AND f.kind = 'FEEDBACK' AND f.created_at >= res.at AND (res.next_at IS NULL OR f.created_at < res.next_at) ORDER BY f.id DESC LIMIT 1) AS satisfied
                          FROM res WHERE ${IST('res.at')} BETWEEN $1::date AND $2::date)
           SELECT COUNT(*) FILTER (WHERE satisfied)::int AS yes, COUNT(*) FILTER (WHERE satisfied = FALSE)::int AS no, COUNT(*) FILTER (WHERE satisfied IS NULL)::int AS none FROM ans;`, [p.from, p.asOn])
      : Promise.resolve({ rows: [{ yes: 0, no: 0, none: 0 }] }),
  ]);
  const measured = acks.rows.filter((r) => r.hours !== null).map((r) => Number(r.hours));
  const f = feedback.rows[0];
  return {
    period: { from: p.from, to: p.to, asOn: p.asOn, complete: p.to <= p.asOn },
    byCustomerType: { borrowers: byWho.borrowers, lenders: byWho.lenders, others: byWho.others, total: byWho.total },
    byCategory: cats.rows.map((r) => ({ category: String(r.category), received: Number(r.received), reopened: Number(r.reopened), resolved: Number(r.resolved), outstandingAtEnd: Number(r.outstanding) }))
      .filter((r) => r.received + r.reopened + r.resolved + r.outstandingAtEnd > 0),
    acknowledgement: {
      targetHours: 48, ...spread(measured), late: measured.filter((h) => h > 48).length,
      notYetAcknowledged: acks.rows.filter((r) => r.status === 'SUBMITTED').length,
      /** Acknowledged before the time was recorded (migration 080), so they cannot be measured. */
      notRecorded: acks.rows.filter((r) => r.status !== 'SUBMITTED' && r.hours === null).length,
    },
    resolution: { ...spread(solved.rows.map((r) => Number(r.days))), beyondOneMonth: solved.rows.filter((r) => r.late).length },
    openBeyondOneMonth: Number(stillOpen.rows[0].n),
    feedback: { satisfied: Number(f.yes), notSatisfied: Number(f.no), noAnswer: Number(f.none) },
    reconciles: byWho.reconciles,
    schemaReady: ready,
  };
}

export async function listBoardNotes(db: Db, p: { from: string; to: string }, viewerUserId: number) {
  if (!(await complaintsReady(db))) return [];
  const rows = (await db.query<any>(
    `SELECT n.*, a.display_name FROM complaint_board_notes n LEFT JOIN auth_users a ON a.id = n.author_user_id
      WHERE n.period_from <= $2::date AND n.period_to >= $1::date ORDER BY n.id DESC LIMIT 100;`, [p.from, p.to])).rows;
  return rows.map((r) => ({
    id: String(r.id), kind: r.kind as 'FAIR_PRACTICES' | 'BOARD_REVIEW', periodFrom: indiaDate(r.period_from), periodTo: indiaDate(r.period_to), note: r.note as string | null,
    meetingDate: r.meeting_date ? indiaDate(r.meeting_date) : null, meetingReference: r.meeting_reference as string | null,
    author: staffLabel(r.author_user_id, r.author_role, viewerUserId, r.display_name), at: new Date(r.created_at).toISOString(),
  }));
}

export async function addBoardNote(p: { actor: StaffActor; kind: string; from: unknown; to: unknown; note?: unknown; meetingDate?: unknown; meetingReference?: unknown }): Promise<void> {
  const period = reportPeriod(p.from, p.to);
  let note: string | null = null;
  let meetingDate: string | null = null;
  let reference: string | null = null;
  if (p.kind === 'FAIR_PRACTICES') note = text(p.note, 10, 4000, 'Write what you observed, in your own words (10 to 4,000 characters).');
  else if (p.kind === 'BOARD_REVIEW') {
    meetingDate = reportPeriod(p.meetingDate, p.meetingDate).from; // a real date, not in the future
    if (meetingDate < period.from) throw new Error('VALIDATION_ERROR: The meeting is before this period began.');
    reference = text(p.meetingReference, 2, 120, 'Enter the meeting or minutes reference.');
    note = String(p.note || '').trim().slice(0, 4000) || null;
  } else throw new Error('VALIDATION_ERROR: Unknown entry.');
  await inTx(async (tx) => {
    if (!(await complaintsReady(tx))) throw new Error(NEEDS_080);
    const id = (await tx.query<any>(
      `INSERT INTO complaint_board_notes (kind, period_from, period_to, note, meeting_date, meeting_reference, author_user_id, author_role)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id;`,
      [p.kind, period.from, period.to, note, meetingDate, reference, p.actor.userId, p.actor.auth.role])).rows[0].id;
    await recordAdminAuditEvent({
      auth: p.actor.auth, client: tx, actionType: p.kind === 'BOARD_REVIEW' ? 'COMPLAINT_REPORT_BOARD_REVIEW_RECORDED' : 'FAIR_PRACTICES_OBSERVATION_ADDED', targetEntityType: 'COMPLAINT_BOARD_NOTE', targetEntityId: String(id),
      ipAddress: p.actor.ipAddress, userAgent: p.actor.userAgent, details: { periodFrom: period.from, periodTo: period.to, meetingDate, meetingReference: reference },
    });
  });
}
