// =============================================================================
// Phase 95: follow-up of overdue loans on the current, agreement-based servicing cases (p2p_servicing_cases).
// The older collection case system (collection_cases, promise_to_pay_records) belongs to the retired loan book and is
// not used here.
//
// A contact is logged once and never changed. A promise is kept when repayments recorded after the contact, dated on or
// before the promised day, add up to the promised amount; broken when that day has passed without it. Reversed
// repayments do not count, so the answer always follows the money.
// =============================================================================

import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { CUSTOMER_NAME, customerJoins } from '@/lib/admin/lists/sql';
import { maskMobile, realDate } from '@/lib/admin/lists/query';
import { staffLabel } from '@/lib/admin/staff-names';
import { indiaDate } from '@/lib/time/india-date';
import { formatIndiaDate } from '@/lib/ui/format';
import { istBusinessDate } from './date-utils';
import {
  CONTACT_CHANNELS, CONTACT_OUTCOMES, FOLLOW_UP_ROLES, indiaClock, LOG_WITHIN_DAYS, NOTE_MAX, NOTE_MIN, parseIndiaDateTime, withinContactHours,
  type ContactChannel, type ContactOutcome, type PromiseState,
} from './follow-up-policy';

export class FollowUpError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number) { super(message); }
}
export interface FollowUpActor { auth: AuthContext; userId: number; ipAddress?: string; userAgent?: string }

/** Loans that need following up: behind on repayments, or in a case that is not back to normal. Aliases sc and a. */
export const OVERDUE_CASE_SQL = `a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
  AND sc.case_status NOT IN ('CLOSED', 'RESOLVED') AND (sc.current_dpd > 0 OR sc.case_status <> 'STANDARD_SERVICING')`;

/** Repaid towards the promise in contact c. */
const PAID_ON_PROMISE = `(SELECT COALESCE(SUM(e.amount_paise), 0) FROM p2p_simulated_payment_events e
  WHERE e.agreement_id = c.agreement_id AND e.status = 'RECORDED' AND e.created_at >= c.contacted_at AND e.payment_date <= c.promise_date)`;
/** `today` is a placeholder holding India's date. */
export const promiseStateSql = (today: string) => `CASE WHEN c.promise_date IS NULL THEN NULL
  WHEN ${PAID_ON_PROMISE} >= c.promise_amount_paise THEN 'KEPT'
  WHEN c.promise_date < ${today}::date THEN 'BROKEN' ELSE 'OPEN' END`;

/** False until migration 082 is applied. The case list still works then; only the contact log waits for it. */
export async function followUpsReady(db: DatabaseClient): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.p2p_collection_contacts') IS NOT NULL AS ok;`)).rows[0]?.ok);
}
const NOT_READY = 'The follow-up log needs a database update (migration 082). Ask the person who manages the database to apply it.';

const inTx = async <T>(fn: (tx: DatabaseClient) => Promise<T>): Promise<T> => {
  const db = await PostgresConnectionManager.getClient();
  if (!db.withTransaction) throw new Error('TRANSACTIONS_REQUIRED: this database connection cannot run transactions.');
  return db.withTransaction(fn);
};
const wrong = (message: string) => new FollowUpError('VALIDATION_ERROR', message, 400);

async function overdueCase(db: DatabaseClient, caseId: string, lock = false) {
  if (!/^\d{1,18}$/.test(caseId)) throw new FollowUpError('CASE_NOT_FOUND', 'No case has this number.', 404);
  const row = (await db.query<any>(
    `SELECT sc.id, sc.agreement_id, sc.borrower_id, sc.current_dpd, sc.dpd_bucket, sc.total_overdue_paise, sc.oldest_unpaid_due_date, sc.case_status, sc.assigned_to_user_id,
            a.agreement_number, s.outstanding_total_paise, (${OVERDUE_CASE_SQL}) AS needs_follow_up
       FROM p2p_servicing_cases sc JOIN p2p_loan_agreements a ON a.id = sc.agreement_id
       LEFT JOIN p2p_repayment_schedules s ON s.agreement_id = sc.agreement_id
      WHERE sc.id = $1::bigint${lock ? ' FOR UPDATE OF sc' : ''};`, [caseId])).rows[0];
  if (!row) throw new FollowUpError('CASE_NOT_FOUND', 'No case has this number.', 404);
  return row;
}

export interface ContactInput {
  requestId?: unknown; channel?: unknown; outcome?: unknown; note?: unknown; contactedAt?: unknown;
  promiseAmountPaise?: unknown; promiseDate?: unknown; nextActionDate?: unknown;
}

export async function logContact(actor: FollowUpActor, caseId: string, input: ContactInput, now = new Date()) {
  const db = await PostgresConnectionManager.getClient();
  if (!(await followUpsReady(db))) throw new FollowUpError('DATABASE_UPDATE_NEEDED', NOT_READY, 503);
  const text = (v: unknown) => String(v ?? '').trim();
  const today = indiaClock(now).date;

  const requestId = text(input.requestId).toLowerCase();
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(requestId)) throw wrong('Reload the page and try again.');
  const channel = text(input.channel) as ContactChannel;
  if (!(channel in CONTACT_CHANNELS)) throw wrong('Choose how you contacted the borrower.');
  const outcome = text(input.outcome) as ContactOutcome;
  if (!(outcome in CONTACT_OUTCOMES)) throw wrong('Choose what came of it.');
  const note = text(input.note);
  if (note.length < NOTE_MIN || note.length > NOTE_MAX) throw wrong(`Write what was said in your own words (${NOTE_MIN} to ${NOTE_MAX} characters).`);

  const typed = text(input.contactedAt);
  const contactedAt = typed ? parseIndiaDateTime(typed) : now;
  if (!contactedAt) throw wrong('Enter the date and time of the contact.');
  if (contactedAt.getTime() > now.getTime() + 60_000) throw wrong('The contact cannot be in the future.');
  if (now.getTime() - contactedAt.getTime() > LOG_WITHIN_DAYS * 86_400_000) throw wrong(`Log a contact within ${LOG_WITHIN_DAYS} days of it happening.`);

  const promised = outcome === 'PROMISED_TO_PAY';
  const promiseDate = promised ? text(input.promiseDate) : '';
  const amountText = promised ? text(input.promiseAmountPaise) : '';
  const contactDay = indiaClock(contactedAt).date;
  const inAYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`;
  if (promised) {
    if (!/^\d{1,12}$/.test(amountText) || BigInt(amountText) <= 0n) throw wrong('Enter the amount the borrower promised to pay.');
    if (!realDate(promiseDate) || promiseDate < contactDay || promiseDate > inAYear) throw wrong('Enter the day the borrower promised to pay by. It cannot be before the contact.');
  }
  const nextActionDate = text(input.nextActionDate);
  if (nextActionDate && (!realDate(nextActionDate) || nextActionDate < today || nextActionDate > inAYear)) throw wrong('The next action date must be today or later.');

  if (!withinContactHours(contactedAt)) {
    const c = await overdueCase(db, caseId);
    // Recorded even though it is refused: a contact outside the hours is something compliance should hear about.
    await recordAdminAuditEvent({
      auth: actor.auth, actionType: 'COLLECTION_CONTACT_REFUSED_OUTSIDE_HOURS', targetEntityType: 'P2P_SERVICING_CASE', targetEntityId: String(c.id),
      ipAddress: actor.ipAddress, userAgent: actor.userAgent, client: db, details: { participantId: String(c.borrower_id), channel, contactedAt: contactedAt.toISOString() },
    });
    throw new FollowUpError('OUTSIDE_CONTACT_HOURS',
      `Not saved. Borrowers may be contacted only between 8 am and 7 pm India time, and this contact was at ${indiaClock(contactedAt).time}. If someone did contact the borrower then, tell the compliance team.`, 409);
  }

  return inTx(async (tx) => {
    const c = await overdueCase(tx, caseId, true);
    const before = (await tx.query<any>(`SELECT id, case_id FROM p2p_collection_contacts WHERE request_id = $1::uuid;`, [requestId])).rows[0];
    if (before) {
      if (String(before.case_id) !== String(c.id)) throw wrong('Reload the page and try again.');
      return { id: String(before.id), repeated: true };
    }
    if (!c.needs_follow_up) throw new FollowUpError('LOAN_NOT_OVERDUE', 'This loan is not overdue any more, so there is nothing to follow up.', 409);
    if (promised && c.outstanding_total_paise !== null && BigInt(amountText) > BigInt(c.outstanding_total_paise)) throw wrong('The promise is more than the borrower still owes on this loan.');
    const row = (await tx.query<any>(
      `INSERT INTO p2p_collection_contacts (request_id, case_id, agreement_id, contacted_at, channel, outcome, note, promise_amount_paise, promise_date, next_action_date, logged_by_user_id, logged_by_role)
       VALUES ($1::uuid, $2, $3, $4::timestamptz, $5, $6, $7, $8::bigint, $9::date, $10::date, $11, $12) RETURNING id;`,
      [requestId, String(c.id), String(c.agreement_id), contactedAt.toISOString(), channel, outcome, note, promised ? amountText : null, promised ? promiseDate : null, nextActionDate || null, actor.userId, actor.auth.role]
    )).rows[0];
    await recordAdminAuditEvent({
      auth: actor.auth, actionType: 'COLLECTION_CONTACT_LOGGED', targetEntityType: 'P2P_SERVICING_CASE', targetEntityId: String(c.id),
      ipAddress: actor.ipAddress, userAgent: actor.userAgent, client: tx,
      details: { participantId: String(c.borrower_id), contactId: String(row.id), channel, outcome, ...(promised ? { promiseAmountPaise: amountText, promiseDate } : {}), nextActionDate: nextActionDate || null },
    });
    return { id: String(row.id), repeated: false };
  });
}

/** Staff who can open this screen, so a case is never given to someone who cannot see it. */
export async function followUpStaff(db: DatabaseClient, viewerUserId: number) {
  const rows = (await db.query<any>(
    `SELECT id, role, display_name FROM auth_users WHERE status = 'ACTIVE' AND role = ANY($1::text[]) ORDER BY COALESCE(display_name, ''), id;`, [[...FOLLOW_UP_ROLES]])).rows;
  return rows.map((r) => ({ userId: String(r.id), label: staffLabel(r.id, r.role, viewerUserId, r.display_name) as string }));
}

export async function assignCase(actor: FollowUpActor, caseId: string, assignee: unknown) {
  // Null hands the case back on purpose. A missing value is a broken request, not an instruction to unassign.
  if (assignee === undefined) throw wrong('Choose a staff member from the list.');
  const to = assignee === null ? null : String(assignee);
  if (to !== null && !/^\d{1,18}$/.test(to)) throw wrong('Choose a staff member from the list.');
  return inTx(async (tx) => {
    const c = await overdueCase(tx, caseId, true);
    if (to !== null) {
      const who = (await tx.query<any>(`SELECT id FROM auth_users WHERE id = $1::bigint AND status = 'ACTIVE' AND role = ANY($2::text[]);`, [to, [...FOLLOW_UP_ROLES]])).rows[0];
      if (!who) throw wrong('This person cannot take cases. Choose a staff member from the list.');
    }
    const from = c.assigned_to_user_id === null ? null : String(c.assigned_to_user_id);
    if (from === to) return { assignedTo: to, changed: false };
    await tx.query(`UPDATE p2p_servicing_cases SET assigned_to_user_id = $2::bigint, updated_at = CURRENT_TIMESTAMP WHERE id = $1::bigint;`, [caseId, to]);
    await recordAdminAuditEvent({
      auth: actor.auth, actionType: 'SERVICING_CASE_ASSIGNED', targetEntityType: 'P2P_SERVICING_CASE', targetEntityId: String(c.id),
      ipAddress: actor.ipAddress, userAgent: actor.userAgent, client: tx, details: { participantId: String(c.borrower_id), fromUserId: from, toUserId: to },
    });
    return { assignedTo: to, changed: true };
  });
}

export async function caseDetail(db: DatabaseClient, caseId: string, viewerUserId: number) {
  const c = await overdueCase(db, caseId);
  const ready = await followUpsReady(db);
  const [person, complaints, contacts] = await Promise.all([
    db.query<any>(`SELECT ${CUSTOMER_NAME} AS name, p.mobile_number, p.preferred_language FROM participants p ${customerJoins('p.id')} WHERE p.id = $1::bigint;`, [String(c.borrower_id)]).then((r) => r.rows[0]),
    db.query<any>(`SELECT COUNT(*)::int AS n FROM grievance_tickets WHERE participant_id = $1::bigint AND status NOT IN ('RESOLVED', 'CLOSED');`, [String(c.borrower_id)]).then((r) => Number(r.rows[0]?.n || 0)),
    ready ? db.query<any>(
      `SELECT c.*, ${promiseStateSql('$2')} AS promise_state, CASE WHEN c.promise_date IS NULL THEN NULL ELSE ${PAID_ON_PROMISE} END AS paid_on_promise, au.display_name
         FROM p2p_collection_contacts c LEFT JOIN auth_users au ON au.id = c.logged_by_user_id
        WHERE c.case_id = $1::bigint ORDER BY c.contacted_at DESC, c.id DESC;`, [caseId, istBusinessDate()]).then((r) => r.rows) : Promise.resolve([] as any[]),
  ]);
  return {
    ready, updateNeeded: ready ? null : NOT_READY,
    case: {
      id: String(c.id), agreementId: String(c.agreement_id), agreementNumber: c.agreement_number, borrowerId: String(c.borrower_id), borrowerName: person?.name || null,
      mobileMasked: maskMobile(person?.mobile_number), language: person?.preferred_language === 'hi' ? 'Hindi' : 'English', openComplaints: complaints,
      dpd: Number(c.current_dpd), overduePaise: String(c.total_overdue_paise), outstandingPaise: c.outstanding_total_paise === null ? null : String(c.outstanding_total_paise),
      oldestUnpaid: indiaDate(c.oldest_unpaid_due_date), assignedTo: c.assigned_to_user_id === null ? null : String(c.assigned_to_user_id), needsFollowUp: Boolean(c.needs_follow_up),
    },
    contacts: contacts.map((x) => ({
      id: String(x.id), contactedAt: new Date(x.contacted_at).toISOString(), channel: CONTACT_CHANNELS[x.channel as ContactChannel], outcome: CONTACT_OUTCOMES[x.outcome as ContactOutcome], note: x.note,
      promise: x.promise_date ? { amountPaise: String(x.promise_amount_paise), date: indiaDate(x.promise_date), state: x.promise_state as PromiseState, paidPaise: String(x.paid_on_promise) } : null,
      nextActionDate: indiaDate(x.next_action_date), by: staffLabel(x.logged_by_user_id, x.logged_by_role, viewerUserId, x.display_name), loggedAt: formatIndiaDate(x.created_at, { withTime: true }),
    })),
  };
}
