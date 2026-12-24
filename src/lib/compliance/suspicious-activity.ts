// =============================================================================
// Phase 93: suspicious-activity register. ADMIN and COMPLIANCE only.
// Telling a customer that their activity is being looked at can be an offence, so:
//  - nothing here is read by customer routes, data exports, messages, account blocks or ordinary staff screens;
//  - audit events carry the case number only, and are hidden from other roles by HIDE_FROM_OTHERS;
//  - the person who submits a concern gets no case number and can't see what happens next.
// The platform files nothing. FIU-IND reporting is done outside; a person types in the reference and date.
// =============================================================================
import { type DatabaseClient } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { inTx, type StaffActor } from '@/lib/staff/tx';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { NEEDS_083, typed, typedDate } from './registers-http';
import { RESTRICTED_AUDIT_ENTITY } from './restricted-audit';

type Db = Pick<DatabaseClient, 'query'>;
const caseNumber = (id: unknown) => `SA-${String(id).padStart(6, '0')}`;

export async function suspiciousSchemaReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.suspicious_activity_cases') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

const audit = (tx: Db, actor: StaffActor, action: string, id: string) => recordAdminAuditEvent({
  auth: actor.auth, client: tx as DatabaseClient, actionType: `SUSPICIOUS_ACTIVITY_${action}`, targetEntityType: RESTRICTED_AUDIT_ENTITY, targetEntityId: id, ipAddress: actor.ipAddress, userAgent: actor.userAgent,
});
const history = (tx: Db, id: string, actor: StaffActor, action: string, note: string | null = null) =>
  tx.query(`INSERT INTO suspicious_activity_history (case_id, action, note, actor_user_id, actor_role) VALUES ($1, $2, $3, $4, $5);`, [id, action, note, actor.userId, actor.auth.role]);

async function customerNumbers(tx: Db, raw: unknown): Promise<string[]> {
  const ids = [...new Set((Array.isArray(raw) ? raw : String(raw ?? '').split(/[\s,]+/)).map((x) => String(x).trim()).filter(Boolean))];
  if (ids.some((x) => !/^\d{1,18}$/.test(x)) || ids.length > 20) throw new Error('VALIDATION_ERROR: Write customer numbers only, with commas between them (20 at most).');
  if (!ids.length) return [];
  const found = (await tx.query<any>(`SELECT id FROM participants WHERE id = ANY($1::bigint[]);`, [ids])).rows.map((r) => String(r.id));
  const missing = ids.filter((x) => !found.includes(x));
  if (missing.length) throw new Error(`VALIDATION_ERROR: No customer has number ${missing[0]}.`);
  return ids;
}

export async function openCase(tx: Db, actor: StaffActor, p: { concern: unknown; customers?: unknown; loanReference?: unknown; source: 'STAFF_CONCERN' | 'INDICATOR'; indicatorKey?: string }): Promise<string> {
  if (!(await suspiciousSchemaReady(tx))) throw new Error(NEEDS_083);
  const concern = typed(p.concern, 'Describe what you saw');
  const loan = String(p.loanReference ?? '').trim();
  if (loan.length > 64) throw new Error('VALIDATION_ERROR: The loan reference is too long.');
  const customers = await customerNumbers(tx, p.customers);
  const id = String((await tx.query<any>(
    `INSERT INTO suspicious_activity_cases (source, concern, loan_reference, indicator_key, submitted_by_user_id, submitted_by_role) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id;`,
    [p.source, concern, loan || null, p.indicatorKey || null, actor.userId, actor.auth.role])).rows[0].id);
  for (const c of customers) await tx.query(`INSERT INTO suspicious_activity_customers (case_id, participant_id) VALUES ($1, $2);`, [id, c]);
  await history(tx, id, actor, 'OPENED');
  await audit(tx, actor, 'OPENED', id);
  return id;
}

export const submitConcern = (actor: StaffActor, p: { concern: unknown; customers?: unknown; loanReference?: unknown }) => inTx((tx) => openCase(tx, actor, { ...p, source: 'STAFF_CONCERN' }));

export async function countOpen(db: Db): Promise<number> {
  if (!(await suspiciousSchemaReady(db))) return 0;
  return (await db.query<any>(`SELECT COUNT(*)::int AS n FROM suspicious_activity_cases WHERE status NOT IN ('CLOSED_NO_REPORT', 'REPORT_FILED');`)).rows[0].n;
}

/** Opening the register or a case is itself recorded. */
export async function listCases(actor: StaffActor) {
  return inTx(async (tx) => {
    await audit(tx, actor, 'LIST_VIEWED', 'register');
    const rows = (await tx.query<any>(
      `SELECT c.id, c.status, c.source, c.submitted_at, c.loan_reference, left(c.concern, 160) AS concern, COALESCE(array_agg(k.participant_id::text) FILTER (WHERE k.participant_id IS NOT NULL), '{}') AS customers
         FROM suspicious_activity_cases c LEFT JOIN suspicious_activity_customers k ON k.case_id = c.id GROUP BY c.id
        ORDER BY (c.status IN ('CLOSED_NO_REPORT', 'REPORT_FILED')), c.id DESC LIMIT 200;`)).rows;
    return rows.map((c) => ({ id: String(c.id), number: caseNumber(c.id), status: c.status, source: c.source, submittedAt: new Date(c.submitted_at).toISOString(), loanReference: c.loan_reference, concern: c.concern, customers: c.customers }));
  });
}

export async function viewCase(actor: StaffActor, id: string) {
  if (!/^\d{1,18}$/.test(id)) throw new Error('RECORD_NOT_FOUND: No such case.');
  return inTx(async (tx) => {
    if (!(await suspiciousSchemaReady(tx))) throw new Error(NEEDS_083);
    const c = (await tx.query<any>(`SELECT * FROM suspicious_activity_cases WHERE id = $1;`, [id])).rows[0];
    if (!c) throw new Error('RECORD_NOT_FOUND: No such case.');
    await audit(tx, actor, 'VIEWED', id);
    const customers = (await tx.query<any>(
      `SELECT p.id, p.participant_type, COALESCE(i.full_legal_name, concat_ws(' ', f.first_name, f.last_name)) AS name
         FROM suspicious_activity_customers k JOIN participants p ON p.id = k.participant_id LEFT JOIN identity_records i ON i.participant_id = p.id LEFT JOIN customer_profiles f ON f.participant_id = p.id
        WHERE k.case_id = $1 ORDER BY p.id;`, [id])).rows;
    const steps = (await tx.query<any>(`SELECT h.*, u.display_name FROM suspicious_activity_history h LEFT JOIN auth_users u ON u.id = h.actor_user_id WHERE h.case_id = $1 ORDER BY h.id;`, [id])).rows;
    return {
      id: String(c.id), number: caseNumber(c.id), status: c.status, source: c.source, concern: c.concern, loanReference: c.loan_reference, proposedOutcome: c.proposed_outcome, proposedGrounds: c.proposed_grounds, proposedAt: c.proposed_at ? new Date(c.proposed_at).toISOString() : null,
      proposedByMe: Number(c.proposed_by_user_id) === actor.userId, decisionReason: c.decision_reason, filingReference: c.filing_reference, filingDate: indiaDate(c.filing_date),
      customers: customers.map((p) => ({ id: String(p.id), kind: p.participant_type === 'BORROWER' ? 'Borrower' : 'Lender', name: String(p.name || '').trim() || 'No name on record' })),
      history: steps.map((h) => ({ action: h.action, note: h.note, at: new Date(h.at).toISOString(), by: staffLabel(h.actor_user_id, h.actor_role, actor.userId, h.display_name) })),
    };
  });
}

export async function actOnCase(actor: StaffActor, id: string, b: any): Promise<void> {
  if (!/^\d{1,18}$/.test(id)) throw new Error('RECORD_NOT_FOUND: No such case.');
  await inTx(async (tx) => {
    if (!(await suspiciousSchemaReady(tx))) throw new Error(NEEDS_083);
    const c = (await tx.query<any>(`SELECT * FROM suspicious_activity_cases WHERE id = $1 FOR UPDATE;`, [id])).rows[0];
    if (!c) throw new Error('RECORD_NOT_FOUND: No such case.');
    const need = (...s: string[]) => { if (!s.includes(c.status)) throw new Error('RECORD_CHANGED: Someone else has already moved this case on. Refresh the page.'); };
    const set = (sql: string, params: unknown[]) => tx.query(`UPDATE suspicious_activity_cases SET ${sql}, updated_at = NOW() WHERE id = $1;`, [id, ...params]);
    const done = async (action: string, note: string | null = null) => { await history(tx, id, actor, action, note); await audit(tx, actor, action, id); };
    switch (String(b?.action || '')) {
      case 'START_REVIEW':
        need('OPEN');
        await set(`status = 'UNDER_REVIEW', reviewer_user_id = $2`, [actor.userId]);
        return done('REVIEW_STARTED');
      case 'ADD_NOTE': {
        need('OPEN', 'UNDER_REVIEW', 'WAITING_DECISION', 'REPORT_TO_FILE');
        return done('NOTE_ADDED', typed(b.note, 'Write the note'));
      }
      case 'LINK_CUSTOMERS': {
        need('OPEN', 'UNDER_REVIEW');
        const ids = await customerNumbers(tx, b.customers);
        if (!ids.length) throw new Error('VALIDATION_ERROR: Write at least one customer number.');
        for (const x of ids) await tx.query(`INSERT INTO suspicious_activity_customers (case_id, participant_id) VALUES ($1, $2) ON CONFLICT DO NOTHING;`, [id, x]);
        return done('CUSTOMERS_LINKED', `Customer ${ids.join(', ')}`);
      }
      case 'PROPOSE': {
        need('UNDER_REVIEW');
        if (b.outcome !== 'CLOSED_NO_REPORT' && b.outcome !== 'REPORT_TO_FILE') throw new Error('VALIDATION_ERROR: Choose an outcome.');
        const grounds = typed(b.grounds, 'Write the grounds');
        await set(`status = 'WAITING_DECISION', proposed_outcome = $2, proposed_grounds = $3, proposed_by_user_id = $4, proposed_at = NOW(), decided_by_user_id = NULL, decision_reason = NULL, decided_at = NULL`, [b.outcome, grounds, actor.userId]);
        return done(b.outcome === 'REPORT_TO_FILE' ? 'PROPOSED_REPORT' : 'PROPOSED_NO_REPORT', grounds);
      }
      case 'DECIDE': {
        need('WAITING_DECISION');
        if (Number(c.proposed_by_user_id) === actor.userId) throw new Error('SELF_APPROVAL_BLOCKED: A different person must decide.');
        if (typeof b.agree !== 'boolean') throw new Error('VALIDATION_ERROR: Agree or send it back.');
        // The decision is about the recommendation the person read, not a newer one.
        if (b.seen?.outcome !== c.proposed_outcome || b.seen?.at !== new Date(c.proposed_at).toISOString()) throw new Error('RECORD_CHANGED: The recommendation has changed since you opened this case. Refresh and read it again.');
        const why = typed(b.reason, 'Write your reason');
        if (b.agree) await set(`status = proposed_outcome, decided_by_user_id = $2, decision_reason = $3, decided_at = NOW()`, [actor.userId, why]);
        else await set(`status = 'UNDER_REVIEW', proposed_outcome = NULL, proposed_grounds = NULL, proposed_by_user_id = NULL, proposed_at = NULL`, []);
        return done(b.agree ? 'AGREED' : 'SENT_BACK', why);
      }
      case 'RECORD_FILING': {
        need('REPORT_TO_FILE');
        const reference = typed(b.reference, 'Write the filing reference', 3, 100);
        const date = typedDate(b.date, 'The filing date');
        if (!date) throw new Error('VALIDATION_ERROR: Write the filing date.');
        if (date > istBusinessDate(new Date())) throw new Error('VALIDATION_ERROR: The filing date is in the future.');
        if (date < indiaDate(new Date(c.submitted_at))!) throw new Error('VALIDATION_ERROR: The filing date is before the case was opened.');
        await set(`status = 'REPORT_FILED', filing_reference = $2, filing_date = $3, filing_recorded_by_user_id = $4`, [reference, date, actor.userId]);
        return done('FILING_RECORDED', `${reference}, ${date}`);
      }
      default: throw new Error('VALIDATION_ERROR: Unknown action.');
    }
  });
}
