// =============================================================================
// Phase 91: a complaint from start to finish.
// - Every change goes through here, inside one transaction: the ticket, its message thread and the audit event.
// - `resolved_at` is always the CURRENT resolution. Reopening moves it into grievance_reopenings and clears it, so
//   the complaint counts as outstanding again while the figures for an earlier quarter stay as they were filed.
// - The 30-day clock starts when we first receive the complaint. Reopening does not restart it.
// - Messages are in grievance_messages (073), files in grievance_attachments (075), status changes, assignments and
//   the customer's answer in grievance_events (080). Internal notes and assignments never reach the customer.
// Before migration 080 complaints can still be raised, answered, acknowledged, resolved and reopened; staff notes,
// assignment and the customer's answer say they need the update.
// =============================================================================
import type { DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { NEEDS_080, text } from '@/lib/cases/http';
import { notify, type LifecycleEvent } from '@/lib/notifications/lifecycle';
import { canReopen, complaintDeadline, isOpenComplaint, reopenUntil, REOPEN_DAYS } from './complaint-deadlines';

type Db = Pick<DatabaseClient, 'query'>;

export interface ComplaintActor { userId: number | null; role: string; auth?: AuthContext; ipAddress?: string; userAgent?: string }

export const COMPLAINT_TRANSITIONS: Record<string, string[]> = {
  SUBMITTED: ['ACKNOWLEDGED', 'IN_INVESTIGATION', 'ESCALATED_TO_GRO'],
  ACKNOWLEDGED: ['IN_INVESTIGATION', 'RESOLVED', 'ESCALATED_TO_GRO'],
  IN_INVESTIGATION: ['RESOLVED', 'ESCALATED_TO_GRO', 'ESCALATED_OMBUDSMAN', 'ESCALATED_TO_OMBUDSMAN'],
  REOPENED: ['IN_INVESTIGATION', 'RESOLVED', 'ESCALATED_TO_GRO'],
  ESCALATED_TO_GRO: ['IN_INVESTIGATION', 'RESOLVED', 'ESCALATED_OMBUDSMAN', 'ESCALATED_TO_OMBUDSMAN'],
  ESCALATED_OMBUDSMAN: ['RESOLVED', 'CLOSED'],
  ESCALATED_TO_OMBUDSMAN: ['RESOLVED', 'CLOSED'],
  RESOLVED: ['CLOSED', 'REOPENED'],
  CLOSED: [],
};
const HANDLER_ROLES = ['ADMIN', 'GRO'] as const; // the roles that hold MANAGE_GRIEVANCES (a test keeps them equal)
export const MAX_COMPLAINT_MESSAGE = 2000;
/** How the reason for a reopening is stored in the thread (since Phase 92). Screens show it without the prefix. */
const REOPENED_PREFIX = '[Reopened] ';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function complaintsReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.grievance_events') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

async function lockTicket(tx: Db, ticketId: string): Promise<any> {
  const t = UUID_RE.test(ticketId) ? (await tx.query<any>(`SELECT * FROM grievance_tickets WHERE id = $1 FOR UPDATE;`, [ticketId])).rows[0] : null;
  if (!t) throw new Error('NOT_FOUND: Complaint not found.');
  return t;
}

type MessageKind = 'MESSAGE' | 'INTERNAL_NOTE' | 'REOPENED';
async function addMessage(tx: Db, ready: boolean, ticketId: string, a: ComplaintActor, m: { kind: MessageKind; byCustomer: boolean; text: string }): Promise<any> {
  return (await tx.query<any>(
    `INSERT INTO grievance_messages (ticket_id, sender_auth_user_id, sender_role, sender_kind, message_text${ready ? ', kind' : ''})
     VALUES ($1, $2, $3, $4, $5${ready ? ', $6' : ''}) RETURNING *;`,
    [ticketId, a.auth ? a.auth.authUserId ?? null : a.userId, a.role, m.byCustomer ? 'CUSTOMER' : 'STAFF', m.text, ...(ready ? [m.kind] : [])])).rows[0];
}

async function addEvent(tx: Db, ticketId: string, a: ComplaintActor, e: { kind: 'STATUS_CHANGE' | 'ASSIGNED' | 'FEEDBACK'; from?: string; to?: string; summary?: string | null; satisfied?: boolean; assignedTo?: number }): Promise<void> {
  await tx.query(
    `INSERT INTO grievance_events (ticket_id, kind, from_status, to_status, resolution_summary, satisfied, assigned_to_user_id, actor_user_id, actor_role)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`,
    [ticketId, e.kind, e.from ?? null, e.to ?? null, e.summary ?? null, e.satisfied ?? null, e.assignedTo ?? null, a.userId, a.role]);
}

async function audit(tx: Db, a: ComplaintActor, actionType: string, ticketId: string, details: Record<string, unknown>) {
  if (!a.auth) return; // service-level callers without a session (seeders, tests) have no actor to record
  await recordAdminAuditEvent({ auth: a.auth, client: tx as DatabaseClient, actionType, targetEntityType: 'GRIEVANCE_TICKET', targetEntityId: ticketId, ipAddress: a.ipAddress, userAgent: a.userAgent, details });
}

/** What to tell the customer once the transaction has committed. */
export interface ComplaintNotice { event: LifecycleEvent; participantId: string; reference: string; entityKey: string }

export async function sendComplaintNotice(db: DatabaseClient, n: ComplaintNotice | null): Promise<void> {
  if (!n) return;
  const type = String((await db.query<any>(`SELECT participant_type FROM participants WHERE id = $1;`, [n.participantId])).rows[0]?.participant_type || '');
  await notify(n.event, [n.participantId], { entityKey: n.entityKey, reference: n.reference, actionUrl: type.includes('LENDER') ? '/lender/support' : '/borrower/support' }, db);
}
const notice = (t: any, event: LifecycleEvent, key: string): ComplaintNotice =>
  ({ event, participantId: String(t.participant_id), reference: String(t.ticket_number), entityKey: `grievance:${t.id}:${key}` });
export const receivedNotice = (t: { id: string; participantId: number; ticketNumber: string }): ComplaintNotice =>
  notice({ id: t.id, participant_id: t.participantId, ticket_number: t.ticketNumber }, 'GRIEVANCE_RECEIVED', 'received');

async function writeStatus(tx: Db, ready: boolean, t: any, a: ComplaintActor, p: { to: string; summary?: string | null; assignTo?: number | null }): Promise<any> {
  const closing = isOpenComplaint(t.status) && !isOpenComplaint(p.to);
  const extra = ready
    ? `, acknowledged_at = COALESCE(acknowledged_at, CASE WHEN $6::boolean THEN CURRENT_TIMESTAMP END), customer_satisfied = CASE WHEN $5::boolean THEN NULL ELSE customer_satisfied END`
    : '';
  const params: unknown[] = [t.id, p.to, p.assignTo ?? t.gro_assigned_user_id ?? null, p.summary ?? t.resolution_summary ?? null, closing];
  if (ready) params.push(t.status === 'SUBMITTED');
  const row = (await tx.query<any>(
    `UPDATE grievance_tickets
        SET status = $2, gro_assigned_user_id = $3, resolution_summary = $4,
            resolved_at = CASE WHEN $5::boolean THEN CURRENT_TIMESTAMP ELSE resolved_at END,
            updated_at = CURRENT_TIMESTAMP${extra}
      WHERE id = $1 RETURNING *;`, params)).rows[0];
  if (ready && p.to !== t.status) await addEvent(tx, t.id, a, { kind: 'STATUS_CHANGE', from: t.status, to: p.to, summary: closing ? p.summary : null });
  return row;
}

/** Reopens a resolved complaint: the same ticket, the same 30-day clock, and the old resolution kept in the history. */
export async function reopenComplaint(tx: Db, p: { ticketId: string; reason: string; actor: ComplaintActor; participantId?: string | number }): Promise<{ ticket: any; notice: ComplaintNotice }> {
  const reason = text(p.reason, 10, 2000, 'Say why it should be reopened, in your own words (10 to 2,000 characters).');
  const ready = await complaintsReady(tx);
  const t = await lockTicket(tx, p.ticketId);
  const byCustomer = p.participantId !== undefined;
  if (byCustomer && String(t.participant_id) !== String(p.participantId)) throw new Error('FORBIDDEN: You can only reopen your own complaint.');
  if (isOpenComplaint(t.status)) throw new Error('INVALID_STATUS_TRANSITION: This complaint is already open.');
  if (!byCustomer && t.status !== 'RESOLVED') throw new Error('INVALID_STATUS_TRANSITION: Only a resolved complaint can be reopened.');
  if (byCustomer && !canReopen(t.status, t.resolved_at)) {
    throw new Error(`REOPEN_WINDOW_EXPIRED: A complaint can be reopened within ${REOPEN_DAYS} days after it was resolved. Please raise a new one and mention ${t.ticket_number}.`);
  }
  let ticket: any;
  if (ready) {
    await tx.query(
      `INSERT INTO grievance_reopenings (ticket_id, previous_resolved_at, previous_resolution_summary, reopened_at, reopened_by, reopened_by_user_id)
       VALUES ($1, $2, $3, GREATEST(CURRENT_TIMESTAMP, $2::timestamptz), $4, $5);`,
      [t.id, t.resolved_at || t.updated_at, t.resolution_summary, byCustomer ? 'CUSTOMER' : 'STAFF', p.actor.userId]);
    ticket = (await tx.query<any>(
      `UPDATE grievance_tickets
          SET status = 'REOPENED', resolved_at = NULL, resolution_summary = NULL, customer_satisfied = NULL,
              reopen_count = reopen_count + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1 RETURNING *;`, [t.id])).rows[0];
  } else {
    // Before migration 080 there is nowhere to keep the old resolution, so it stays on the ticket until then.
    ticket = (await tx.query<any>(`UPDATE grievance_tickets SET status = 'REOPENED', updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`, [t.id])).rows[0];
  }
  const message = await addMessage(tx, ready, t.id, p.actor, { kind: 'REOPENED', byCustomer, text: `${REOPENED_PREFIX}${reason}` });
  await audit(tx, p.actor, 'GRIEVANCE_REOPENED', t.id, { previousStatus: t.status, previouslyResolvedAt: t.resolved_at, reopenedBy: byCustomer ? 'CUSTOMER' : 'STAFF', reopenCount: ticket.reopen_count ?? null });
  return { ticket, notice: notice(t, 'GRIEVANCE_REOPENED', `reopened:${message.id}`) };
}

/** Staff: move a complaint on (acknowledge, investigate, resolve, close, escalate). */
export async function moveComplaint(tx: Db, p: { ticketId: string; to?: string; actor: ComplaintActor; resolutionSummary?: string; note?: string; reopenReason?: string; assignToSelf?: boolean; anyOpenToResolved?: boolean }): Promise<{ ticket: any; notice: ComplaintNotice | null }> {
  const ready = await complaintsReady(tx);
  const t = await lockTicket(tx, p.ticketId);
  const to = p.to || t.status;
  if (to === 'REOPENED' && to !== t.status) {
    // The customer reads the reason for a reopening. A staff note is never used for it.
    if (!p.reopenReason?.trim()) throw new Error('INVALID_INPUT: Write the reason for reopening. The customer will see it.');
    const r = await reopenComplaint(tx, { ticketId: p.ticketId, reason: p.reopenReason, actor: p.actor });
    if (p.note?.trim() && ready) await addMessage(tx, true, t.id, p.actor, { kind: 'INTERNAL_NOTE', byCustomer: false, text: p.note.trim().slice(0, 4000) });
    return r;
  }
  const allowed = p.anyOpenToResolved && to === 'RESOLVED' && isOpenComplaint(t.status);
  if (to !== t.status && !allowed && !(COMPLAINT_TRANSITIONS[t.status] || []).includes(to)) {
    throw new Error('INVALID_STATUS_TRANSITION: The complaint cannot move to that step from where it is now. Refresh the page and try again.');
  }
  if (to.includes('OMBUDSMAN') && to !== t.status) {
    const eligible = (await tx.query<any>(`SELECT ombudsman_eligible FROM grievance_governance_config WHERE id = 1 AND config_status = 'CONFIGURED';`)).rows[0]?.ombudsman_eligible;
    if (!eligible) throw new Error('INAPPLICABLE_OMBUDSMAN_ROUTE: The RBI Ombudsman scheme does not cover Bankscart yet: it applies after registration and notification (para 53).');
  }
  const summary = p.resolutionSummary !== undefined ? p.resolutionSummary.trim() : t.resolution_summary;
  if (to !== t.status && !isOpenComplaint(to) && String(summary || '').trim().length < 10) {
    throw new Error('INVALID_INPUT: Write how the complaint was resolved, in your own words (at least 10 characters).');
  }
  const ticket = await writeStatus(tx, ready, t, p.actor, { to, summary, assignTo: p.assignToSelf ? p.actor.userId : null });
  if (p.note?.trim() && ready) await addMessage(tx, true, t.id, p.actor, { kind: 'INTERNAL_NOTE', byCustomer: false, text: p.note.trim().slice(0, 4000) });
  const escalated = to.includes('ESCALATED') && to !== t.status;
  await audit(tx, p.actor, escalated ? 'GRIEVANCE_ESCALATED' : 'GRIEVANCE_UPDATED', t.id, { previousStatus: t.status, newStatus: to, assignedGroId: ticket.gro_assigned_user_id });
  let n: ComplaintNotice | null = null;
  if (to !== t.status) {
    if (!isOpenComplaint(to) && isOpenComplaint(t.status)) n = notice(t, 'GRIEVANCE_RESOLVED', `resolved:${new Date(ticket.resolved_at).toISOString()}`);
    else if (escalated) n = notice(t, 'GRIEVANCE_ESCALATED', `escalated:${new Date(ticket.updated_at).toISOString()}`);
    else if (t.status === 'SUBMITTED') n = notice(t, 'GRIEVANCE_ACKNOWLEDGED', 'acknowledged');
  }
  return { ticket, notice: n };
}

/** A customer's or a staff member's message. A first staff reply also acknowledges the complaint. */
export async function replyToComplaint(tx: Db, p: { ticketId: string; message: string; byCustomer: boolean; actor: ComplaintActor }): Promise<{ message: any; notice: ComplaintNotice | null }> {
  const ready = await complaintsReady(tx);
  const t = await lockTicket(tx, p.ticketId);
  if (t.status === 'CLOSED') throw new Error('TICKET_CLOSED: This complaint is closed and cannot receive new replies.');
  const message = await addMessage(tx, ready, t.id, p.actor, { kind: 'MESSAGE', byCustomer: p.byCustomer, text: p.message });
  if (!p.byCustomer && t.status === 'SUBMITTED') await writeStatus(tx, ready, t, p.actor, { to: 'ACKNOWLEDGED', assignTo: t.gro_assigned_user_id ?? p.actor.userId });
  else await tx.query(`UPDATE grievance_tickets SET updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [t.id]);
  if (p.byCustomer) return { message, notice: null };
  await audit(tx, p.actor, 'GRIEVANCE_REPLIED', t.id, { messageId: String(message.id), acknowledged: t.status === 'SUBMITTED' });
  return { message, notice: notice(t, 'GRIEVANCE_REPLIED', `reply:${message.id}`) };
}

export async function addComplaintNote(tx: Db, p: { ticketId: string; note: string; actor: ComplaintActor }): Promise<void> {
  const body = text(p.note, 2, 4000, 'Write the note (up to 4,000 characters).');
  if (!(await complaintsReady(tx))) throw new Error(NEEDS_080);
  const t = await lockTicket(tx, p.ticketId);
  const message = await addMessage(tx, true, t.id, p.actor, { kind: 'INTERNAL_NOTE', byCustomer: false, text: body });
  await audit(tx, p.actor, 'GRIEVANCE_NOTE_ADDED', t.id, { messageId: String(message.id) });
}

export async function complaintHandlers(db: Db, viewerUserId?: number): Promise<Array<{ id: string; label: string }>> {
  const rows = (await db.query<any>(
    `SELECT id, role, display_name FROM auth_users WHERE role = ANY($1::text[]) AND status = 'ACTIVE' ORDER BY display_name NULLS LAST, id;`, [[...HANDLER_ROLES]])).rows;
  return rows.map((r) => ({ id: String(r.id), label: staffLabel(r.id, r.role, viewerUserId, r.display_name) || `Staff #${r.id}` }));
}

export async function assignComplaint(tx: Db, p: { ticketId: string; toUserId: string; actor: ComplaintActor }): Promise<void> {
  if (!(await complaintsReady(tx))) throw new Error(NEEDS_080);
  const t = await lockTicket(tx, p.ticketId);
  if (!isOpenComplaint(t.status)) throw new Error('CASE_CLOSED: This complaint is closed.');
  const to = /^\d{1,15}$/.test(p.toUserId) ? (await tx.query<any>(`SELECT id, role FROM auth_users WHERE id = $1 AND status = 'ACTIVE';`, [p.toUserId])).rows[0] : null;
  if (!to || !AdminRbacService.getPermissionsForRole(String(to.role)).includes('MANAGE_GRIEVANCES')) {
    throw new Error('VALIDATION_ERROR: Choose a colleague who can handle complaints.');
  }
  if (String(t.gro_assigned_user_id) === String(to.id)) return;
  await tx.query(`UPDATE grievance_tickets SET gro_assigned_user_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [t.id, to.id]);
  await addEvent(tx, t.id, p.actor, { kind: 'ASSIGNED', assignedTo: Number(to.id) });
  await audit(tx, p.actor, 'GRIEVANCE_ASSIGNED', t.id, { from: t.gro_assigned_user_id ? String(t.gro_assigned_user_id) : null, to: String(to.id) });
}

/** The customer says whether the resolution solved the problem. They can change their answer while it stays resolved. */
export async function recordFeedback(tx: Db, p: { ticketId: string; satisfied: boolean; actor: ComplaintActor; participantId: string | number }): Promise<void> {
  if (!(await complaintsReady(tx))) throw new Error(NEEDS_080);
  const t = await lockTicket(tx, p.ticketId);
  if (String(t.participant_id) !== String(p.participantId)) throw new Error('NOT_FOUND: Complaint not found.');
  if (isOpenComplaint(t.status)) throw new Error('INVALID_STATUS_TRANSITION: You can answer this once the complaint is resolved.');
  if (t.customer_satisfied === p.satisfied) return;
  await tx.query(`UPDATE grievance_tickets SET customer_satisfied = $2 WHERE id = $1;`, [t.id, p.satisfied]);
  await addEvent(tx, t.id, p.actor, { kind: 'FEEDBACK', satisfied: p.satisfied });
}

// ---- What people see ------------------------------------------------------------------------------------------

export interface ThreadMessage { id: string; ticketId: string; senderRole: string; senderKind: 'CUSTOMER' | 'STAFF'; messageText: string; createdAt: unknown; kind: MessageKind; author: string | null }
export interface ThreadEvent { id: string; kind: 'STATUS_CHANGE' | 'ASSIGNED' | 'FEEDBACK'; toStatus: string | null; resolutionSummary: string | null; satisfied: boolean | null; author: string | null; assignee: string | null; createdAt: unknown }

const messageKind = (m: any): MessageKind => (m.kind && m.kind !== 'MESSAGE' ? m.kind : String(m.message_text).startsWith(REOPENED_PREFIX.trim()) ? 'REOPENED' : 'MESSAGE');
/** One message as the API returns it. Staff see who wrote it; a customer sees only "Bankscart". */
export function messageJson(m: any, viewer: { customer: boolean; userId?: number }): ThreadMessage {
  const kind = messageKind(m);
  return {
    id: String(m.id), ticketId: String(m.ticket_id), senderRole: m.sender_role, senderKind: m.sender_kind, createdAt: m.created_at, kind,
    messageText: kind === 'REOPENED' ? String(m.message_text).replace(/^\[Reopened\]\s*/, '') : m.message_text,
    author: viewer.customer || m.sender_kind === 'CUSTOMER' ? null : staffLabel(m.sender_auth_user_id, m.account_role || m.sender_role, viewer.userId, m.display_name),
  };
}

/** The conversation and what happened, oldest first. For a customer: no internal notes, no assignments, no staff names. */
export async function complaintThread(db: Db, ticketId: string, viewer: { customer: boolean; userId?: number }): Promise<{ messages: ThreadMessage[]; events: ThreadEvent[] }> {
  const ready = await complaintsReady(db);
  const [msgs, events] = await Promise.all([
    db.query<any>(
      `SELECT m.*, a.display_name, a.role AS account_role FROM grievance_messages m LEFT JOIN auth_users a ON a.id = m.sender_auth_user_id
        WHERE m.ticket_id = $1 ${ready && viewer.customer ? `AND m.kind <> 'INTERNAL_NOTE'` : ''} ORDER BY m.created_at ASC, m.id ASC;`, [ticketId]),
    ready
      ? db.query<any>(
          `SELECT e.*, a.display_name, a.role AS account_role, x.display_name AS assignee_name, x.role AS assignee_role
             FROM grievance_events e LEFT JOIN auth_users a ON a.id = e.actor_user_id LEFT JOIN auth_users x ON x.id = e.assigned_to_user_id
            WHERE e.ticket_id = $1 ${viewer.customer ? `AND e.kind <> 'ASSIGNED'` : ''} ORDER BY e.id;`, [ticketId])
      : Promise.resolve({ rows: [] as any[] }),
  ]);
  return {
    messages: msgs.rows.map((m) => messageJson(m, viewer)),
    events: events.rows.map((e) => ({
      id: String(e.id), kind: e.kind, toStatus: e.to_status, resolutionSummary: e.resolution_summary, satisfied: e.satisfied, createdAt: e.created_at,
      author: viewer.customer || e.kind === 'FEEDBACK' ? null : staffLabel(e.actor_user_id, e.account_role || e.actor_role, viewer.userId, e.display_name),
      assignee: viewer.customer || e.kind !== 'ASSIGNED' ? null : staffLabel(e.assigned_to_user_id, e.assignee_role, viewer.userId, e.assignee_name),
    })),
  };
}

/** One complaint as its customer sees it. Column names match what the support pages already read. */
export function customerTicket(t: any) {
  const until = reopenUntil(t.resolved_at);
  return {
    id: String(t.id), ticket_number: t.ticket_number, participant_id: t.participant_id, category: t.category, subject: t.subject, description: t.description, status: t.status, priority: t.priority,
    created_at: t.created_at, acknowledgment_due_at: t.acknowledgment_due_at, resolution_due_at: t.resolution_due_at, resolved_at: t.resolved_at,
    resolution_summary: t.resolution_summary, reopen_count: Number(t.reopen_count || 0), customer_satisfied: t.customer_satisfied ?? null,
    can_reopen: canReopen(t.status, t.resolved_at), reopen_until: until ? until.toISOString() : null, is_open: isOpenComplaint(t.status),
  };
}

export interface ComplaintFilters { search?: string; status?: string; category?: string; overdue?: boolean; mine?: boolean; open?: boolean; newestFirst?: boolean; page: number; limit: number }

const OPEN_SQL = `gt.status NOT IN ('RESOLVED', 'CLOSED')`;
/** What "open", "past one month" and "acknowledgement late" mean (alias gt), shared by the list and its export. */
export const COMPLAINT_SQL = {
  OPEN: OPEN_SQL,
  PAST: `${OPEN_SQL} AND (gt.resolution_due_at AT TIME ZONE 'Asia/Kolkata')::date < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date`,
  ACK: `gt.status = 'SUBMITTED' AND gt.acknowledgment_due_at < CURRENT_TIMESTAMP`,
};

export async function listComplaints(db: Db, viewerUserId: number, f: ComplaintFilters) {
  const ready = await complaintsReady(db);
  const where: string[] = ['TRUE'];
  const params: any[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  const { OPEN, PAST, ACK } = COMPLAINT_SQL;
  if (f.status) add('gt.status = ?', f.status);
  if (f.category) add('gt.category = ?', f.category);
  if (f.mine) add('gt.gro_assigned_user_id = ?', viewerUserId);
  if (f.search) {
    const text = f.search.replace(/[\\%_]/g, (c) => `\\${c}`);
    params.push(`%${text}%`);
    const p = `$${params.length}::text`;
    where.push(`(gt.ticket_number ILIKE ${p} OR gt.subject ILIKE ${p} OR gt.participant_id::text ILIKE ${p}
      OR EXISTS (SELECT 1 FROM identity_records i WHERE i.participant_id = gt.participant_id AND i.full_legal_name ILIKE ${p}))`);
  }
  if (f.open) where.push(OPEN);
  if (f.overdue) where.push(`((${PAST}) OR (${ACK}))`);
  const w = where.join(' AND ');
  const offset = (f.page - 1) * f.limit;
  const waiting = `(SELECT m.sender_kind FROM grievance_messages m WHERE m.ticket_id = gt.id ${ready ? `AND m.kind <> 'INTERNAL_NOTE'` : ''} ORDER BY m.id DESC LIMIT 1)`;
  const [total, rows, counts] = await Promise.all([
    db.query<any>(`SELECT COUNT(*)::int AS n FROM grievance_tickets gt WHERE ${w};`, params),
    db.query<any>(
      `SELECT gt.*, p.participant_type, p.email, a.display_name AS assignee_name, a.role AS assignee_role, ${waiting} AS last_sender
         FROM grievance_tickets gt JOIN participants p ON p.id = gt.participant_id LEFT JOIN auth_users a ON a.id = gt.gro_assigned_user_id
        WHERE ${w}
        ORDER BY ${f.newestFirst ? 'gt.created_at DESC' : `(CASE WHEN ${OPEN} THEN 0 ELSE 1 END), (CASE WHEN ${OPEN} THEN gt.resolution_due_at END) ASC NULLS LAST, (CASE gt.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END), gt.created_at DESC`}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2};`, [...params, f.limit, offset]),
    db.query<any>(
      `SELECT COUNT(*) FILTER (WHERE ${OPEN})::int AS open, COUNT(*) FILTER (WHERE ${ACK})::int AS ack_late, COUNT(*) FILTER (WHERE ${PAST})::int AS past_month,
              COUNT(*) FILTER (WHERE ${OPEN} AND NOT (${PAST}) AND gt.created_at < CURRENT_TIMESTAMP - INTERVAL '20 days')::int AS due_soon,
              COUNT(*) FILTER (WHERE ${OPEN} AND gt.gro_assigned_user_id = $1)::int AS mine, COUNT(*) FILTER (WHERE ${OPEN} AND gt.gro_assigned_user_id IS NULL)::int AS unassigned
         FROM grievance_tickets gt;`, [viewerUserId]),
  ]);
  const c = counts.rows[0];
  return {
    schemaReady: ready,
    pagination: { page: f.page, limit: f.limit, total: Number(total.rows[0].n) },
    counts: { open: c.open, ackLate: c.ack_late, pastMonth: c.past_month, dueSoon: c.due_soon, mine: c.mine, unassigned: c.unassigned },
    tickets: rows.rows.map((t) => ({
      id: String(t.id), ticket_number: t.ticket_number, participant_id: t.participant_id, participant_type: t.participant_type, email: t.email, category: t.category, subject: t.subject, description: t.description,
      status: t.status, priority: t.priority, gro_assigned_user_id: t.gro_assigned_user_id, resolution_summary: t.resolution_summary, acknowledgment_due_at: t.acknowledgment_due_at,
      resolution_due_at: t.resolution_due_at, resolved_at: t.resolved_at, created_at: t.created_at, updated_at: t.updated_at, reopen_count: Number(t.reopen_count || 0), customer_satisfied: t.customer_satisfied ?? null,
      assignee: staffLabel(t.gro_assigned_user_id, t.assignee_role, viewerUserId, t.assignee_name), deadline: complaintDeadline(t),
      customerWaiting: t.last_sender === 'CUSTOMER' && t.status !== 'CLOSED',
    })),
  };
}
