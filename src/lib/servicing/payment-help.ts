// =============================================================================
// Phase 91: "I'm having trouble paying". A borrower tells us why, what they could pay and when; collections or
// operations staff read it, answer, agree a contact plan and note a promise to pay.
// It is a conversation, nothing more: no code here touches a repayment schedule, an EMI, a charge or a payment, and
// a promise to pay is a note, not a mandate. While a request is open, staff screens show a mark on the loan.
// =============================================================================
import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { staffLabel } from '@/lib/admin/staff-names';
import { attachCaseFiles, caseFilesFor } from '@/lib/cases/files';
import { NEEDS_080, text, type CaseFile } from '@/lib/cases/http';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import type { StaffActor } from '@/lib/staff/tx';
import { indiaDate } from '@/lib/time/india-date';
import { PAYMENT_HELP_REASONS } from './payment-help-policy';

type Db = Pick<DatabaseClient, 'query'>;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS_AHEAD = 366;

export async function paymentHelpReady(db: Db): Promise<boolean> {
  return Boolean((await db.query<any>(`SELECT to_regclass('public.payment_help_requests') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

const paise = (v: unknown, what: string): string => {
  const s = String(v ?? '').trim();
  if (!/^\d{1,13}$/.test(s) || BigInt(s) < 100n) throw new Error(`VALIDATION_ERROR: Enter ${what} of at least ₹1.`);
  return s;
};
function futureDate(v: unknown, what: string): string {
  const s = String(v ?? '');
  const today = istBusinessDate();
  const days = DATE_RE.test(s) ? (Date.parse(`${s}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000 : NaN;
  if (!(days >= 0) || days > MAX_DAYS_AHEAD) throw new Error(`VALIDATION_ERROR: Choose ${what} from today up to one year ahead.`);
  return s;
}

/** The borrower's loans that are running: paid out and not closed. */
async function runningLoans(db: Db, borrowerId: string) {
  return (await db.query<any>(
    `SELECT a.id, a.agreement_number FROM p2p_loan_agreements a LEFT JOIN p2p_repayment_schedules s ON s.agreement_id = a.id
      WHERE a.borrower_id = $1 AND a.status = 'DISBURSED' AND COALESCE(s.status, 'ACTIVE') IN ('ACTIVE', 'IN_DEFAULT') ORDER BY a.id DESC;`, [borrowerId])).rows;
}

const requestJson = (r: any) => ({
  id: String(r.id), reference: r.reference, agreementId: String(r.agreement_id), agreementNumber: r.agreement_number, reason: r.reason,
  reasonLabel: (PAYMENT_HELP_REASONS as Record<string, string>)[r.reason] || r.reason, description: r.description,
  canPayPaise: r.can_pay_paise === null ? null : String(r.can_pay_paise), canPayOn: r.can_pay_on ? indiaDate(r.can_pay_on) : null,
  status: r.status as 'OPEN' | 'CLOSED', contactPlan: r.contact_plan, promisedPaise: r.promised_paise === null ? null : String(r.promised_paise), promisedOn: r.promised_on ? indiaDate(r.promised_on) : null,
  createdAt: new Date(r.created_at).toISOString(), closedAt: r.closed_at ? new Date(r.closed_at).toISOString() : null,
});

async function messagesOf(db: Db, requestIds: string[], viewer: { customer: boolean; userId?: number }) {
  if (requestIds.length === 0) return new Map<string, any[]>();
  const rows = (await db.query<any>(
    `SELECT m.*, a.display_name FROM payment_help_messages m LEFT JOIN auth_users a ON a.id = m.author_user_id
      WHERE m.request_id = ANY($1::bigint[]) ${viewer.customer ? `AND m.kind <> 'INTERNAL_NOTE'` : ''} ORDER BY m.id;`, [requestIds])).rows;
  const files = await caseFilesFor(db, 'HELP', rows.map((r) => String(r.id)));
  const out = new Map<string, any[]>();
  for (const r of rows) {
    const byCustomer = r.author_role === 'BORROWER';
    const k = String(r.request_id);
    out.set(k, [...(out.get(k) || []), {
      id: String(r.id), kind: r.kind, from: viewer.customer ? (byCustomer ? 'YOU' : 'BANKSCART') : byCustomer ? 'CUSTOMER' : 'STAFF',
      author: viewer.customer || byCustomer ? null : staffLabel(r.author_user_id, r.author_role, viewer.userId, r.display_name),
      body: r.body, promisedPaise: r.promised_paise === null ? null : String(r.promised_paise), promisedOn: r.promised_on ? indiaDate(r.promised_on) : null,
      at: new Date(r.created_at).toISOString(), files: files.get(String(r.id)) || [], internal: r.kind === 'INTERNAL_NOTE',
    }]);
  }
  return out;
}

async function addMessage(tx: Db, requestId: string, a: { userId: number; role: string }, m: { kind: string; body: string | null; paise?: string; on?: string }): Promise<string> {
  return String((await tx.query<any>(
    `INSERT INTO payment_help_messages (request_id, kind, body, promised_paise, promised_on, author_user_id, author_role)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id;`, [requestId, m.kind, m.body, m.paise ?? null, m.on ?? null, a.userId, a.role])).rows[0].id);
}

// ---- Borrower --------------------------------------------------------------------------------------------------

export async function borrowerPaymentHelp(db: Db, borrowerId: string) {
  const loans = (await runningLoans(db, borrowerId)).map((l) => ({ id: String(l.id), number: String(l.agreement_number) }));
  if (!(await paymentHelpReady(db))) return { schemaReady: false, loans, requests: [] };
  const rows = (await db.query<any>(
    `SELECT r.*, a.agreement_number FROM payment_help_requests r JOIN p2p_loan_agreements a ON a.id = r.agreement_id
      WHERE r.borrower_id = $1 ORDER BY r.id DESC LIMIT 20;`, [borrowerId])).rows;
  const msgs = await messagesOf(db, rows.map((r) => String(r.id)), { customer: true });
  return { schemaReady: true, loans, requests: rows.map((r) => ({ ...requestJson(r), messages: msgs.get(String(r.id)) || [] })) };
}

export async function askForPaymentHelp(tx: Db, p: { borrowerId: string; userId: number; agreementId: string; reason: string; description: string; canPayPaise?: unknown; canPayOn?: unknown; files: CaseFile[] }) {
  if (!(await paymentHelpReady(tx))) throw new Error(NEEDS_080);
  if (!Object.hasOwn(PAYMENT_HELP_REASONS, p.reason)) throw new Error('VALIDATION_ERROR: Choose what has happened.');
  const description = text(p.description, 10, 4000, 'Tell us what has happened, in your own words (at least 10 characters).');
  const canPay = p.canPayPaise ? paise(p.canPayPaise, 'the amount you could pay') : null;
  const canPayOn = p.canPayOn ? futureDate(p.canPayOn, 'a date') : null;
  const loan = (await runningLoans(tx, p.borrowerId)).find((l) => String(l.id) === p.agreementId);
  if (!loan) throw new Error('NOT_FOUND: Choose one of your running loans.');
  const open = (await tx.query<any>(`SELECT reference FROM payment_help_requests WHERE agreement_id = $1 AND status = 'OPEN';`, [loan.id])).rows[0];
  if (open) throw new Error(`ALREADY_OPEN: You already have an open request for this loan (${open.reference}). Add a message to it instead.`);
  const reference = `PH-${istBusinessDate().replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const row = (await tx.query<any>(
    `INSERT INTO payment_help_requests (reference, borrower_id, agreement_id, reason, description, can_pay_paise, can_pay_on)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id;`, [reference, p.borrowerId, loan.id, p.reason, description, canPay, canPayOn])).rows[0];
  const messageId = await addMessage(tx, String(row.id), { userId: p.userId, role: 'BORROWER' }, { kind: 'CUSTOMER_MESSAGE', body: description });
  await attachCaseFiles(tx, 'HELP', { caseId: String(row.id), entryId: messageId, files: p.files });
  return { id: String(row.id), reference };
}

async function lockRequest(tx: Db, id: string, borrowerId?: string): Promise<any> {
  if (!(await paymentHelpReady(tx))) throw new Error(NEEDS_080);
  const r = /^\d{1,18}$/.test(id) ? (await tx.query<any>(`SELECT * FROM payment_help_requests WHERE id = $1 FOR UPDATE;`, [id])).rows[0] : null;
  if (!r || (borrowerId !== undefined && String(r.borrower_id) !== borrowerId)) throw new Error('NOT_FOUND: Request not found.');
  if (r.status !== 'OPEN') throw new Error('CASE_CLOSED: This request is closed. Start a new one if you still need help.');
  return r;
}

export async function borrowerMessage(tx: Db, p: { id: string; borrowerId: string; userId: number; message: string; files: CaseFile[] }) {
  const body = text(p.message, 2, 4000, 'Write your message (up to 4,000 characters).');
  const r = await lockRequest(tx, p.id, p.borrowerId);
  const messageId = await addMessage(tx, String(r.id), { userId: p.userId, role: 'BORROWER' }, { kind: 'CUSTOMER_MESSAGE', body });
  await attachCaseFiles(tx, 'HELP', { caseId: String(r.id), entryId: messageId, files: p.files });
  await tx.query(`UPDATE payment_help_requests SET updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [r.id]);
}

// ---- Staff -----------------------------------------------------------------------------------------------------

/** Loans with an open request, for the marks on collection screens. */
export async function openPaymentHelpFlags(db: Db) {
  if (!(await paymentHelpReady(db))) return [];
  return (await db.query<any>(
    `SELECT r.agreement_id, r.reference, r.promised_on, r.contact_plan IS NOT NULL AS has_plan FROM payment_help_requests r WHERE r.status = 'OPEN' ORDER BY r.created_at;`)).rows
    .map((r) => ({ agreementId: String(r.agreement_id), reference: String(r.reference), promisedOn: r.promised_on ? indiaDate(r.promised_on) : null, hasContactPlan: Boolean(r.has_plan) }));
}

/** Open requests whose last message is the borrower's. */
export async function paymentHelpWaiting(db: Db): Promise<number> {
  if (!(await paymentHelpReady(db))) return 0;
  return Number((await db.query<any>(
    `SELECT COUNT(*)::int AS n FROM payment_help_requests r WHERE r.status = 'OPEN'
        AND (SELECT m.kind FROM payment_help_messages m WHERE m.request_id = r.id AND m.kind <> 'INTERNAL_NOTE' ORDER BY m.id DESC LIMIT 1) = 'CUSTOMER_MESSAGE';`)).rows[0].n);
}

export async function listPaymentHelp(db: Db, status: 'OPEN' | 'CLOSED') {
  const rows = (await db.query<any>(
    `SELECT r.*, a.agreement_number, p.participant_type, i.full_legal_name,
            (SELECT m.kind FROM payment_help_messages m WHERE m.request_id = r.id AND m.kind <> 'INTERNAL_NOTE' ORDER BY m.id DESC LIMIT 1) AS last_kind
       FROM payment_help_requests r JOIN p2p_loan_agreements a ON a.id = r.agreement_id JOIN participants p ON p.id = r.borrower_id
       LEFT JOIN LATERAL (SELECT full_legal_name FROM identity_records WHERE participant_id = r.borrower_id ORDER BY id DESC LIMIT 1) i ON TRUE
      WHERE r.status = $1 ORDER BY ${status === 'OPEN' ? 'r.created_at ASC' : 'r.closed_at DESC'} LIMIT 200;`, [status])).rows;
  return rows.map((r) => ({ ...requestJson(r), borrowerId: String(r.borrower_id), borrowerName: r.full_legal_name || null, waitingForUs: r.status === 'OPEN' && r.last_kind === 'CUSTOMER_MESSAGE', firstReplyAt: r.first_reply_at ? new Date(r.first_reply_at).toISOString() : null }));
}

export async function paymentHelpDetail(db: Db, id: string, viewerUserId: number) {
  const r = /^\d{1,18}$/.test(id) && (await paymentHelpReady(db))
    ? (await db.query<any>(`SELECT r.*, a.agreement_number FROM payment_help_requests r JOIN p2p_loan_agreements a ON a.id = r.agreement_id WHERE r.id = $1;`, [id])).rows[0] : null;
  if (!r) throw new Error('NOT_FOUND: Request not found.');
  return { request: { ...requestJson(r), borrowerId: String(r.borrower_id) }, messages: (await messagesOf(db, [id], { customer: false, userId: viewerUserId })).get(id) || [] };
}

/** One staff step. Returns the message id when the borrower should be told. */
export async function workPaymentHelp(tx: Db, p: { id: string; action: string; body?: unknown; amountPaise?: unknown; date?: unknown; files?: CaseFile[]; actor: StaffActor }): Promise<{ borrowerId: string; reference: string; notifyKey: string | null }> {
  const r = await lockRequest(tx, p.id);
  const who = { userId: p.actor.userId, role: p.actor.auth.role };
  const id = String(r.id);
  let messageId: string;
  let details: Record<string, unknown> = {};
  if (p.action === 'REPLY') {
    messageId = await addMessage(tx, id, who, { kind: 'STAFF_REPLY', body: text(p.body, 2, 4000, 'Write your reply (up to 4,000 characters).') });
    await attachCaseFiles(tx, 'HELP', { caseId: id, entryId: messageId, files: p.files || [] });
  } else if (p.action === 'NOTE') messageId = await addMessage(tx, id, who, { kind: 'INTERNAL_NOTE', body: text(p.body, 2, 4000, 'Write the note (up to 4,000 characters).') });
  else if (p.action === 'CONTACT_PLAN') {
    const plan = text(p.body, 10, 2000, 'Write how and when you will contact the borrower (at least 10 characters).');
    messageId = await addMessage(tx, id, who, { kind: 'CONTACT_PLAN', body: plan });
    await tx.query(`UPDATE payment_help_requests SET contact_plan = $2 WHERE id = $1;`, [id, plan]);
  } else if (p.action === 'PROMISE') {
    const amount = paise(p.amountPaise, 'the amount promised');
    const on = futureDate(p.date, 'the date promised');
    const note = String(p.body || '').trim().slice(0, 2000) || null;
    messageId = await addMessage(tx, id, who, { kind: 'PROMISE_TO_PAY', body: note, paise: amount, on });
    await tx.query(`UPDATE payment_help_requests SET promised_paise = $2, promised_on = $3 WHERE id = $1;`, [id, amount, on]);
    details = { promisedPaise: amount, promisedOn: on };
  } else if (p.action === 'CLOSE') {
    messageId = await addMessage(tx, id, who, { kind: 'CLOSED', body: text(p.body, 10, 2000, 'Say how it ended. The borrower sees this (at least 10 characters).') });
    await tx.query(`UPDATE payment_help_requests SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP, closed_by_user_id = $2 WHERE id = $1;`, [id, p.actor.userId]);
  } else throw new Error('VALIDATION_ERROR: Unknown action.');
  await tx.query(`UPDATE payment_help_requests SET updated_at = CURRENT_TIMESTAMP, first_reply_at = COALESCE(first_reply_at, CASE WHEN $2::boolean THEN CURRENT_TIMESTAMP END) WHERE id = $1;`, [id, p.action !== 'NOTE']);
  await recordAdminAuditEvent({
    auth: p.actor.auth, client: tx as DatabaseClient, actionType: `PAYMENT_HELP_${p.action}`, targetEntityType: 'PAYMENT_HELP_REQUEST', targetEntityId: id,
    ipAddress: p.actor.ipAddress, userAgent: p.actor.userAgent, details: { reference: r.reference, agreementId: String(r.agreement_id), messageId, ...details },
  });
  return { borrowerId: String(r.borrower_id), reference: String(r.reference), notifyKey: p.action === 'NOTE' ? null : `payment-help:${id}:message:${messageId}` };
}
