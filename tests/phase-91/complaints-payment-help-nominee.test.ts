// Phase 91 — complaints that talk back (thread, reopening, deadlines, Board report), "trouble paying" requests and
// nominee claims, through the real route handlers on PGlite. Synthetic data only.
import * as fs from 'fs';
import * as path from 'path';
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '../../src/db/client';
import { runPhase61ServicingUat } from '../../scripts/uat/phase61-servicing-flow';
import { BASE, UatRecorder, call, createParticipantUser, createStaff, disableUatData, issueSession, newTag, syntheticPdf, type Actor } from '../../scripts/uat/uat-kit';
import { AdminRbacService, ADMIN_ROLE_DEFINITIONS } from '../../src/lib/admin/admin-rbac';
import { ADMIN_PAGE_ACCESS } from '../../src/lib/admin/page-access';
import { complaintDeadline, canReopen } from '../../src/lib/compliance/complaint-deadlines';
import { complaintHandlers, listComplaints, moveComplaint, reopenComplaint, replyToComplaint } from '../../src/lib/compliance/complaints';
import { spread } from '../../src/lib/compliance/complaint-report';
import { fileDownload } from '../../src/lib/cases/files';
import { compareNominee } from '../../src/lib/compliance/nominee-claim-policy';
import { dueComplaintWarnings, runComplaintDeadlinesJob } from '../../src/lib/jobs/complaint-deadlines-job';
import { setAlertSenderForTesting } from '../../src/lib/infra/alerts';
import { complaintStatement } from '../../src/lib/reporting/rbi-quarterly-return';
import { istBusinessDate } from '../../src/lib/servicing/date-utils';
import { GET as listMine, POST as postMine } from '../../src/app/api/v1/compliance/grievances/route';
import { GET as getThread, POST as postMessage } from '../../src/app/api/v1/compliance/grievances/[id]/messages/route';
import { POST as postFile } from '../../src/app/api/v1/compliance/grievances/[id]/attachments/route';
import { GET as staffAlerts } from '../../src/app/api/v1/admin/alerts/route';
import { GET as staffList, PATCH as staffMove } from '../../src/app/api/v1/admin/grievances/route';
import { GET as staffOne, POST as staffAct } from '../../src/app/api/v1/admin/grievances/[id]/route';
import { GET as listFiles } from '../../src/app/api/v1/compliance/grievances/[id]/attachments/route';
import { GET as openComplaintFile } from '../../src/app/api/v1/compliance/grievances/[id]/attachments/[attachmentId]/route';
import { GET as openClaimFile } from '../../src/app/api/v1/admin/nominee-claims/[id]/files/[fileId]/route';
import { GET as openHelpFile } from '../../src/app/api/v1/payment-help/files/[id]/route';
import { GET as getReport, POST as postReport } from '../../src/app/api/v1/admin/complaint-report/route';
import { GET as myHelp, POST as askHelp } from '../../src/app/api/v1/borrower/payment-help/route';
import { GET as helpQueue } from '../../src/app/api/v1/admin/payment-help/route';
import { GET as helpFlags } from '../../src/app/api/v1/admin/payment-help/flags/route';
import { GET as helpOne, POST as helpAct } from '../../src/app/api/v1/admin/payment-help/[id]/route';
import { GET as claims, POST as recordClaim } from '../../src/app/api/v1/admin/nominee-claims/route';
import { GET as claimOne, POST as claimAct } from '../../src/app/api/v1/admin/nominee-claims/[id]/route';

export interface SuiteResult { passed: number; failed: number; errors: string[] }
const ROOT = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

async function send(handler: any, method: string, url: string, token: string, body: unknown, params?: Record<string, string>) {
  const form = body instanceof FormData;
  const req = new NextRequest(`${BASE}${url}`, { method, headers: { ...(form ? {} : { 'content-type': 'application/json' }), authorization: `Bearer ${token}` }, body: form ? body : JSON.stringify(body) } as any);
  const res: Response = await handler(req, { params: Promise.resolve(params || {}) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const formOf = (fields: Record<string, string>, files: Array<{ name: string; type: string; bytes: Buffer }> = []) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  for (const x of files) f.append('files', new File([new Uint8Array(x.bytes)], x.name, { type: x.type }));
  return f;
};

/** Splits a migration into statements, keeping $$ bodies whole (PGlite runs one statement per query). */
function splitSql(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inBody = false;
  for (const line of sql.split('\n')) {
    if (!inBody && line.trim().startsWith('--')) continue;
    cur += `${line}\n`;
    if ((line.match(/\$\$/g) || []).length % 2 === 1) inBody = !inBody;
    if (!inBody && /;\s*$/.test(line)) { out.push(cur); cur = ''; }
  }
  return cur.trim() ? [...out, cur] : out;
}

export async function runPhase91CaseTests(): Promise<SuiteResult> {
  console.log('\n=============================================================================');
  console.log(' Phase 91: complaints, payment-help requests and nominee claims');
  console.log('=============================================================================\n');
  let passed = 0;
  const errors: string[] = [];
  const check = (name: string, ok: boolean, detail?: unknown) => {
    if (ok) { passed++; console.log(`  ✓ ${name}`); }
    else { errors.push(`91 ${name}: ${JSON.stringify(detail ?? '', (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 500)}`); console.log(`  ✗ ${name}`); }
  };
  const db: any = await PostgresConnectionManager.getClient();
  const today = istBusinessDate();
  const rec = new UatRecorder(newTag('p91'));

  // ---- 1. Rules without a database --------------------------------------------------------------------------
  const at = (d: string) => new Date(`${d}T06:00:00Z`);
  const t = (created: string, status = 'IN_INVESTIGATION') => ({ status, created_at: at(created), acknowledgment_due_at: new Date(at(created).getTime() + 48 * 3600e3), resolution_due_at: new Date(at(created).getTime() + 30 * 86400e3) });
  const stage = (day: string) => complaintDeadline(t('2026-11-01'), at(day)).stage;
  check('91.1 deadlines count India calendar days: 20, 25 and 28 days, then past one month; an acknowledgement is late after 48 hours',
    stage('2026-11-20') === null && stage('2026-11-21') === 'DAY_20' && stage('2026-11-26') === 'DAY_25' && stage('2026-11-29') === 'DAY_28' && stage('2026-12-01') === 'DAY_28' && stage('2026-12-02') === 'PAST_MONTH' &&
    complaintDeadline(t('2026-11-01'), at('2026-11-29')).daysLeft === 2 && complaintDeadline(t('2026-11-01', 'SUBMITTED'), at('2026-11-04')).ackLate && !complaintDeadline(t('2026-11-01', 'SUBMITTED'), at('2026-11-02')).ackLate &&
    complaintDeadline(t('2026-11-01', 'RESOLVED'), at('2026-12-20')).stage === null, [stage('2026-11-21'), stage('2026-12-01'), stage('2026-12-02')]);
  check('91.2 a customer can reopen within 30 days of the resolution, not later', canReopen('RESOLVED', at('2026-11-01'), at('2026-11-30')) && !canReopen('RESOLVED', at('2026-11-01'), at('2026-12-02')) && !canReopen('REOPENED', at('2026-11-01'), at('2026-11-02')));
  check('91.3 median and longest times are worked out plainly', spread([4, 1, 10]).median === 4 && spread([1, 2, 3, 10]).median === 2.5 && spread([1, 2, 3, 10]).longest === 10 && spread([]).median === null);
  const m = compareNominee({ name: 'Smt. Asha  Rao', relationship: 'Spouse', contact: '+91 98765 43210' }, { name: 'asha rao', relationship: 'Mother', contact: '9876543210' });
  check('91.4 the claimant is compared with the nominee on file, ignoring titles, spacing and +91', m.name === 'MATCH' && m.relationship === 'DIFFERENT' && m.contact === 'MATCH' && compareNominee({ name: 'A', relationship: 'B', contact: 'C' }, { name: null, relationship: null, contact: null }).name === 'NOT_ON_FILE', m);

  try {
    // ---- 2. A complaint from start to finish ------------------------------------------------------------------
    const borrower = await createParticipantUser(db, rec, 'BORROWER', 'p91b');
    const lender = await createParticipantUser(db, rec, 'LENDER', 'p91l');
    const gro = await createStaff(db, rec, 'GRO' as any);
    const admin = await createStaff(db, rec, 'ADMIN' as any);
    const compliance = await createStaff(db, rec, 'COMPLIANCE');
    const auditor = await createStaff(db, rec, 'AUDITOR');
    const underwriter = await createStaff(db, rec, 'UNDERWRITER');
    const maker = await createStaff(db, rec, 'OPERATIONS_MAKER');
    const checker = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const collections = await createStaff(db, rec, 'COLLECTIONS' as any);
    const told = async (a: Actor, event: string) => Number((await db.query(`SELECT COUNT(*)::int AS n FROM in_app_notifications WHERE recipient_id = $1 AND event_key LIKE $2;`, [a.participantId, `${event}:%`])).rows[0].n);
    const audited = async (action: string, id: string) => Number((await db.query(`SELECT COUNT(*)::int AS n FROM audit_events WHERE action_type = $1 AND target_entity_id = $2;`, [action, id])).rows[0].n);
    const C = '/api/v1/compliance/grievances';
    const A = '/api/v1/admin/grievances';

    const submitted: string[] = [];
    for (const category of ['REPAYMENT_ISSUE', 'LOAN_APPLICATION', 'DISBURSEMENT', 'KYC_VERIFICATION', 'CREDIT_BUREAU', 'TECHNICAL_SUPPORT', 'OTHER']) {
      const r = await call(postMine, C, borrower.token, { action: 'SUBMIT', category, subject: `P91 ${category}`, description: `Synthetic complaint about ${category}` });
      if (r.status === 200) submitted.push(r.json.ticket.id);
    }
    const bad = await call(postMine, C, borrower.token, { action: 'SUBMIT', category: 'NONSENSE', subject: 'P91', description: 'Synthetic complaint, bad category' });
    check('91.5 every category on the borrower form is accepted and saved (five of the seven used to be refused); an unknown one is not', submitted.length === 7 && bad.status === 400, { n: submitted.length, bad });
    const id = submitted[0];
    check('91.6 the customer is told their complaint was received', (await told(borrower, 'GRIEVANCE_RECEIVED')) === 7);

    const thread = async (a: Actor, x: string) => (await call(getThread, `${C}/${x}/messages`, a.token, undefined, { id: x })).json;
    const say = (a: Actor, x: string, messageText: string) => call(postMessage, `${C}/${x}/messages`, a.token, { messageText }, { id: x });
    const mineOf = async (x: string) => (await call(listMine, C, borrower.token)).json.tickets.find((t: any) => t.id === x);
    const uwList = await call(listMine, C, underwriter.token);
    const uwPost = await call(postMine, C, maker.token, { action: 'RESOLVE', ticketId: id, resolutionSummary: 'Should not be allowed here' });
    const noCustomer = await call(postMine, C, gro.token, { action: 'SUBMIT', category: 'OTHER', subject: 'P91 whose', description: 'Synthetic complaint without a customer' });
    check('91.7 staff without the complaints permission cannot list or resolve complaints on the customer route; staff must say whose complaint they are recording', uwList.status === 403 && uwPost.status === 403 && noCustomer.status === 400, [uwList.status, uwPost.status, noCustomer.status]);

    const said = await say(borrower, id, 'Here is my receipt.');
    const file = await send(postFile, 'POST', `${C}/${id}/attachments`, borrower.token, (() => { const f = new FormData(); f.append('file', new File([new Uint8Array(syntheticPdf('P91 receipt'))], 'receipt.pdf', { type: 'application/pdf' })); return f; })(), { id });
    const waiting = (await call(staffList, `${A}?limit=100`, gro.token)).json.tickets.find((t: any) => t.id === id);
    check('91.8 a customer writes and attaches a file on their complaint; staff see that the customer is waiting', said.status === 201 && file.status === 201 && waiting?.customerWaiting === true, { said: said.status, file: file.status });

    // Staff: note, assignment, reply (which acknowledges), resolve.
    const note = await call(staffAct, `${A}/${id}`, gro.token, { action: 'NOTE', note: 'Internal: check the escrow credit first' }, { id });
    const toMaker = await call(staffAct, `${A}/${id}`, gro.token, { action: 'ASSIGN', userId: String(maker.authUserId) }, { id });
    const toAdmin = await call(staffAct, `${A}/${id}`, gro.token, { action: 'ASSIGN', userId: String(admin.authUserId) }, { id });
    const compAct = await call(staffAct, `${A}/${id}`, compliance.token, { action: 'NOTE', note: 'Compliance may only read' }, { id });
    const reply = await say(gro, id, 'We are checking the credit with the bank.');
    const mineNow = { ...(await thread(borrower, id)), ticket: await mineOf(id) };
    const staffView = { ...(await call(staffOne, `${A}/${id}`, auditor.token, undefined, { id })).json, ...(await thread(auditor, id)) };
    check('91.10 a complaint can be assigned only to someone who handles complaints; read-only roles cannot act', note.status === 200 && toMaker.status === 400 && toAdmin.status === 200 && compAct.status === 403 && String(staffView.ticket.assignedTo) === String(admin.authUserId), [note.status, toMaker.status, toAdmin.status, compAct.status]);
    check('91.11 a first reply acknowledges the complaint and tells the customer once; internal notes, assignments and staff names never reach the customer',
      reply.status === 201 && mineNow.ticket.status === 'ACKNOWLEDGED' && (await told(borrower, 'GRIEVANCE_REPLIED')) === 1 && !JSON.stringify(mineNow).includes('Internal:') && !mineNow.events.some((x: any) => x.kind === 'ASSIGNED' || x.author) && !mineNow.messages.some((x: any) => x.author) &&
      staffView.messages.some((x: any) => x.kind === 'INTERNAL_NOTE' && x.author) && staffView.events.some((x: any) => x.kind === 'ASSIGNED' && x.assignee) && staffView.canManage === false && staffView.handlers.length === 0, mineNow);
    // Another customer, and staff without the complaints permission, reach neither the conversation nor the files.
    const fileId = String(file.json?.attachment?.id);
    const openFile = (x: Actor) => openComplaintFile(new NextRequest(`${BASE}${C}/${id}/attachments/${fileId}`, { headers: { authorization: `Bearer ${x.token}` } }), { params: Promise.resolve({ id, attachmentId: fileId }) });
    const reach = async (x: Actor) => [
      (await call(getThread, `${C}/${id}/messages`, x.token, undefined, { id })).status, (await call(listFiles, `${C}/${id}/attachments`, x.token, undefined, { id })).status, (await openFile(x)).status,
      (await call(staffOne, `${A}/${id}`, x.token, undefined, { id })).status, (await say(x, id, 'Not my complaint')).status];
    const [strangers, outsiders, own] = [await reach(lender), await reach(underwriter), await openFile(borrower)];
    const lenderList = JSON.stringify((await call(listMine, `${C}?participantId=${borrower.participantId}`, lender.token)).json);
    check('91.9 another customer cannot read, list, open or write anything on a complaint, nor can staff without the permission; asking for another customer number is ignored; no customer reaches the staff view',
      strangers.every((x) => x === 403) && outsiders.every((x) => x === 403) && own.status === 200 && !lenderList.includes(id) && (await call(staffOne, `${A}/${id}`, borrower.token, undefined, { id })).status === 403, { strangers, outsiders, own: own.status });
    const short = await send(staffMove, 'PATCH', A, gro.token, { ticketId: id, status: 'RESOLVED', resolutionSummary: 'done' });
    const early = await call(postMine, C, borrower.token, { action: 'FEEDBACK', ticketId: id, satisfied: true });
    const resolved = await send(staffMove, 'PATCH', A, gro.token, { ticketId: id, status: 'RESOLVED', resolutionSummary: 'The EMI was credited; receipt attached to the loan.' });
    const foreignFeedback = await call(postMine, C, lender.token, { action: 'FEEDBACK', ticketId: id, satisfied: true });
    const feedback = await call(postMine, C, borrower.token, { action: 'FEEDBACK', ticketId: id, satisfied: false });
    const rated = await mineOf(id);
    check('91.12 resolving needs a real explanation; the customer is told and can say whether they are satisfied, for their own complaint only',
      short.status === 400 && early.status === 400 && resolved.status === 200 && (await told(borrower, 'GRIEVANCE_RESOLVED')) === 1 && foreignFeedback.status === 404 && feedback.status === 200 && rated.customer_satisfied === false && rated.can_reopen === true, { short: short.status, early: early.status, foreign: foreignFeedback.status, rated });
    const before = (await db.query(`SELECT * FROM grievance_tickets WHERE id = $1;`, [id])).rows[0];
    const noReason = await call(postMine, C, borrower.token, { action: 'REOPEN', ticketId: id, reason: 'no' });
    const foreign = await call(postMine, C, lender.token, { action: 'REOPEN', ticketId: id, reason: 'This is not my complaint at all' });
    const reopened = await call(postMine, C, borrower.token, { action: 'REOPEN', ticketId: id, reason: 'The amount credited is still wrong by a rupee' });
    const after = (await db.query(`SELECT * FROM grievance_tickets WHERE id = $1;`, [id])).rows[0];
    const history = (await db.query(`SELECT * FROM grievance_reopenings WHERE ticket_id = $1;`, [id])).rows;
    const t2 = await thread(borrower, id);
    check('91.13 the customer reopens the same complaint with a reason: it is open again, the 30-day clock is unchanged, the old resolution is kept, and their first description is untouched',
      noReason.status === 400 && foreign.status === 403 && reopened.status === 200 && after.status === 'REOPENED' && after.resolved_at === null && Number(after.reopen_count) === 1 && after.customer_satisfied === null &&
      new Date(after.resolution_due_at).getTime() === new Date(before.resolution_due_at).getTime() && after.description === before.description && history.length === 1 && new Date(history[0].previous_resolved_at).getTime() === new Date(before.resolved_at).getTime() &&
      t2.messages.some((x: any) => x.kind === 'REOPENED' && x.messageText === 'The amount credited is still wrong by a rupee') && (await audited('GRIEVANCE_REOPENED', id)) === 1 && (await told(borrower, 'GRIEVANCE_REOPENED')) === 1, { noReason: noReason.status, foreign: foreign.status, reopened, history });
    await db.query(`SELECT pg_sleep(0.02);`);
    await send(staffMove, 'PATCH', A, gro.token, { ticketId: id, status: 'RESOLVED', resolutionSummary: 'Corrected the rupee and confirmed with the bank.' });
    const again = (await db.query(`SELECT * FROM grievance_tickets WHERE id = $1;`, [id])).rows[0];
    const esc = await send(staffMove, 'PATCH', A, gro.token, { ticketId: submitted[1], status: 'ESCALATED_TO_GRO' });
    const omb = await send(staffMove, 'PATCH', A, gro.token, { ticketId: submitted[1], status: 'ESCALATED_TO_OMBUDSMAN' });
    check('91.14 resolving again records a new date and tells the customer again; escalation is notified; the RBI Ombudsman step stays closed until the scheme covers us',
      new Date(again.resolved_at).getTime() > new Date(before.resolved_at).getTime() && (await told(borrower, 'GRIEVANCE_RESOLVED')) === 2 && esc.status === 200 && (await told(borrower, 'GRIEVANCE_ESCALATED')) === 1 && omb.status === 409, { omb });
    let tampered = 0;
    for (const sql of [`UPDATE grievance_messages SET message_text = 'x' WHERE ticket_id = $1;`, `DELETE FROM grievance_events WHERE ticket_id = $1;`, `DELETE FROM grievance_reopenings WHERE ticket_id = $1;`]) await db.query(sql, [id]).catch(() => { tampered++; });
    check('91.15 messages cannot be edited, and the status and reopening history cannot be deleted', tampered === 3);
    await db.query(`UPDATE grievance_tickets SET resolved_at = CURRENT_TIMESTAMP - INTERVAL '31 days' WHERE id = $1;`, [id]);
    const lateReopen = await call(postMine, C, borrower.token, { action: 'REOPEN', ticketId: id, reason: 'I waited for more than a month' });
    check('91.16 after 30 days the customer is asked to raise a new complaint', lateReopen.status === 409 && /within 30 days/.test(lateReopen.json.error), lateReopen);
    await db.query(`UPDATE participants SET preferred_language = 'hi' WHERE id = $1;`, [borrower.participantId]);
    await say(gro, submitted[2], 'Synthetic reply for the Hindi notice');
    const hindi = (await db.query(`SELECT title FROM in_app_notifications WHERE recipient_id = $1 ORDER BY id DESC LIMIT 1;`, [borrower.participantId])).rows[0]?.title;
    check('91.17 a customer who chose Hindi gets the notice in Hindi', /[\u0900-\u097F]/.test(String(hindi)), hindi);

    // ---- 3. The RBI quarterly return ----------------------------------------------------------------------------
    const Q2 = { start: '2026-04-01' }, Q4 = { start: '2026-10-01' };
    const stat = async (q: { start: string }, end: string) => complaintStatement(db, q, end);
    const old = (await db.query(
      `INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority, acknowledgment_due_at, resolution_due_at, resolution_summary, resolved_at, created_at, updated_at)
       VALUES ($1, $2, 'REPAYMENT_ALLOCATION', 'P91 across quarters', 'Synthetic complaint resolved in one quarter', 'RESOLVED', 'NORMAL', '2026-05-12T06:00:00Z', '2026-06-09T06:00:00Z', 'First resolution, explained', '2026-06-20T06:00:00Z', '2026-05-10T06:00:00Z', '2026-06-20T06:00:00Z') RETURNING id;`,
      [`P91-Q-${rec.tag}`.slice(0, 30), lender.participantId])).rows[0].id;
    const q4end = today > '2026-12-31' ? today : '2026-12-31';
    const [a2, a4] = [await stat(Q2, '2026-06-30'), await stat(Q4, q4end)];
    const reopenBare = await send(staffMove, 'PATCH', A, gro.token, { ticketId: old, status: 'REOPENED', noteText: 'SECRET staff suspicion' });
    const staffReopen = await send(staffMove, 'PATCH', A, gro.token, { ticketId: old, status: 'REOPENED', reopenReason: 'You showed us the split was wrong', noteText: 'SECRET staff suspicion' });
    const seenAfter = JSON.stringify((await call(getThread, `${C}/${old}/messages`, lender.token, undefined, { id: old })).json);
    check('91.17a a staff note given while reopening is never shown to the customer; the reason they will read is asked for separately',
      reopenBare.status === 400 && staffReopen.status === 200 && !seenAfter.includes('SECRET') && seenAfter.includes('You showed us'), [reopenBare.status, staffReopen.status, seenAfter.slice(0, 300)]);
    const [b2, b4] = [await stat(Q2, '2026-06-30'), await stat(Q4, q4end)];
    await send(staffMove, 'PATCH', A, gro.token, { ticketId: old, status: 'RESOLVED', resolutionSummary: 'Second resolution, corrected the split' });
    const [c2, c4] = [await stat(Q2, '2026-06-30'), await stat(Q4, q4end)];
    const L = (s: any) => s.lenders;
    check('91.18 a complaint resolved in one quarter and reopened in a later one leaves the earlier statement unchanged',
      staffReopen.status === 200 && JSON.stringify(a2) === JSON.stringify(b2) && JSON.stringify(b2) === JSON.stringify(c2) && L(a2).disposed >= 1, { a2: L(a2), b2: L(b2), c2: L(c2), staffReopen });
    check('91.19 in the later quarter it is reopened and outstanding, then disposed of again; every statement adds up',
      L(b4).outstandingAtStart === L(a4).outstandingAtStart && L(b4).reopened === L(a4).reopened + 1 && L(b4).outstandingAtEnd === L(a4).outstandingAtEnd + 1 && L(b4).disposed === L(a4).disposed &&
      L(c4).disposed === L(b4).disposed + 1 && L(c4).outstandingAtEnd === L(a4).outstandingAtEnd && [a2, a4, b2, b4, c2, c4].every((s) => s.reconciles), { a4: L(a4), b4: L(b4), c4: L(c4) });
    const PF = { start: '2026-01-01' };
    check('91.20 a complaint disposed of twice in one period counts once as received, once as reopened and twice as disposed of', (await stat(PF, q4end)).reconciles);

    // ---- 4. List, deadlines and the daily check -------------------------------------------------------------------
    const aged = async (days: number, status = 'IN_INVESTIGATION') => (await db.query(
      `INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority, acknowledgment_due_at, resolution_due_at, gro_assigned_user_id, created_at)
       VALUES ($1, $2, 'OTHER', 'P91 aged', 'Synthetic complaint of a known age', $3, 'NORMAL', CURRENT_TIMESTAMP - make_interval(days => $4) + INTERVAL '2 days', CURRENT_TIMESTAMP - make_interval(days => $4) + INTERVAL '30 days', $5, CURRENT_TIMESTAMP - make_interval(days => $4)) RETURNING id;`,
      [`P91-${days}-${rec.tag}`.slice(0, 30), lender.participantId, status, days, status === 'SUBMITTED' ? null : gro.authUserId])).rows[0].id as string;
    const [d40, d26, d21, d5] = [await aged(40), await aged(26), await aged(21), await aged(5, 'SUBMITTED')];
    const listAll = (await call(staffList, `${A}?limit=100&open=1`, gro.token)).json;
    const order = listAll.tickets.map((x: any) => x.id);
    const overdue = (await call(staffList, `${A}?limit=100&overdue=1`, gro.token)).json.tickets.map((x: any) => x.id);
    const mine = (await call(staffList, `${A}?limit=100&mine=1&open=1`, gro.token)).json.tickets.map((x: any) => x.id);
    check('91.21 the list puts the nearest deadline first and filters by overdue and mine',
      order.indexOf(d40) < order.indexOf(d26) && order.indexOf(d26) < order.indexOf(d21) && order.indexOf(d21) < order.indexOf(d5) && overdue.includes(d40) && overdue.includes(d5) && !overdue.includes(d26) && mine.includes(d26) && !mine.includes(d5) &&
      listAll.counts.pastMonth >= 1 && listAll.counts.ackLate >= 1 && listAll.tickets.find((x: any) => x.id === d40).deadline.daysLeft === -10, { overdue: overdue.length, counts: listAll.counts });
    const stagesOf = async (x: string) => (await db.query(`SELECT stage FROM grievance_deadline_alerts WHERE ticket_id = $1 ORDER BY id;`, [x])).rows.map((r: any) => r.stage).join(',');
    await dueComplaintWarnings(db, today, new Date());
    const repeat = await dueComplaintWarnings(db, today, new Date());
    const nextDay = await dueComplaintWarnings(db, new Date(Date.parse(`${today}T00:00:00Z`) + 86400e3).toISOString().slice(0, 10), new Date());
    check('91.22 the daily check warns once per stage and never twice on the same day; late acknowledgements and complaints past one month are repeated the next day',
      repeat.total === 0 && (await stagesOf(d40)) === 'PAST_MONTH,PAST_MONTH' && (await stagesOf(d26)) === 'DAY_25' && (await stagesOf(d21)) === 'DAY_20' && (await stagesOf(d5)) === 'ACK_LATE,ACK_LATE' && nextDay.counts.DAY_25 === 0, { repeat, nextDay, s: [await stagesOf(d40), await stagesOf(d26)] });
    const bell = async (a: Actor) => ((await call(staffAlerts, '/api/v1/admin/alerts', a.token)).json.items || []).map((i: any) => i.key);
    const [bellGro, bellUw] = [await bell(gro), await bell(underwriter)];
    check('91.22b the staff bell shows complaints past one month and due soon to people who see complaints, not to others', bellGro.includes('grievances_past_month') && bellGro.includes('grievances_due_soon') && !bellUw.some((k: string) => k.startsWith('grievances_')), { bellGro, bellUw });
    const sent: any[] = [];
    const savedUrl = process.env.ALERT_WEBHOOK_URL;
    process.env.ALERT_WEBHOOK_URL = 'https://alerts.example.test/hook';
    setAlertSenderForTesting(async (_u, init) => { sent.push(JSON.parse(String(init.body))); return new Response('ok'); });
    await db.query(`DELETE FROM grievance_deadline_alerts WHERE ticket_id = $1;`, [d40]);
    await db.query(`DELETE FROM scheduled_job_runs WHERE job_name = 'COMPLAINT_DEADLINES' AND business_date = $1;`, [today]);
    const run1 = await runComplaintDeadlinesJob({ host: 'test' });
    const run2 = await runComplaintDeadlinesJob({ host: 'test' });
    setAlertSenderForTesting(null);
    if (savedUrl === undefined) delete process.env.ALERT_WEBHOOK_URL; else process.env.ALERT_WEBHOOK_URL = savedUrl;
    check('91.23 the job sends one alert with counts only (no names, emails or ticket numbers) and a second run the same day does nothing',
      run1.outcome === 'SUCCEEDED' && run2.outcome === 'ALREADY_SUCCEEDED' && sent.length === 1 && /past one month/.test(sent[0].text) && !/GRV-|P91|@/.test(JSON.stringify(sent[0])), { run1, run2, sent });

    // ---- 5. Board report ----------------------------------------------------------------------------------------------
    const R = '/api/v1/admin/complaint-report';
    const range = `?from=2026-10-01&to=${q4end}`;
    const rep = await call(getReport, `${R}${range}`, auditor.token);
    const p = rep.json?.report;
    const cat = (p?.byCategory || []).reduce((s: any, c: any) => ({ received: s.received + c.received, resolved: s.resolved + c.resolved, reopened: s.reopened + c.reopened, end: s.end + c.outstandingAtEnd }), { received: 0, resolved: 0, reopened: 0, end: 0 });
    check('91.24 the Board report adds up by customer type and by category, and shows time to resolve, complaints beyond one month and reopened ones',
      rep.status === 200 && p.reconciles && cat.received === p.byCustomerType.total.received && cat.resolved === p.byCustomerType.total.disposed && cat.reopened === p.byCustomerType.total.reopened && cat.end === p.byCustomerType.total.outstandingAtEnd &&
      p.openBeyondOneMonth >= 1 && p.resolution.beyondOneMonth >= 1 && p.resolution.longest >= 200 && p.acknowledgement.count >= 1 && p.feedback.notSatisfied >= 1 && p.feedback.satisfied + p.feedback.notSatisfied + p.feedback.noAnswer === p.byCustomerType.total.disposed && !JSON.stringify(p).includes(rec.tag) && !/GRV-/.test(JSON.stringify(p)), { cat, p });
    const [rMaker, rBad, rFuture] = [await call(getReport, `${R}${range}`, maker.token), await call(getReport, `${R}?from=2026-12-31&to=2026-01-01`, auditor.token), await call(getReport, `${R}?from=2031-01-01&to=2031-02-01`, auditor.token)];
    const obs = { kind: 'FAIR_PRACTICES', from: '2026-10-01', to: '2026-12-31', note: 'Synthetic observation typed by the compliance officer' };
    const [oGro, oShort, oOk, brNone, brFuture, brOk] = [await call(postReport, R, gro.token, obs), await call(postReport, R, compliance.token, { ...obs, note: 'short' }), await call(postReport, R, compliance.token, obs),
      await call(postReport, R, compliance.token, { ...obs, kind: 'BOARD_REVIEW', meetingDate: today }), await call(postReport, R, compliance.token, { ...obs, kind: 'BOARD_REVIEW', meetingDate: '2031-01-01', meetingReference: 'BM/9' }), await call(postReport, R, compliance.token, { ...obs, kind: 'BOARD_REVIEW', note: '', meetingDate: today, meetingReference: 'P91-MINUTES-1' })];
    const notes = (await call(getReport, `${R}${range}`, compliance.token)).json.notes;
    check('91.25 only Compliance or an administrator writes observations; a Board review is recorded only with a real past date and a reference; both keep author and date',
      rMaker.status === 403 && rBad.status === 400 && rFuture.status === 400 && oGro.status === 403 && oShort.status === 400 && oOk.status === 201 && brNone.status === 400 && brFuture.status === 400 && brOk.status === 201 &&
      notes.some((n: any) => n.kind === 'FAIR_PRACTICES' && n.author && n.at) && notes.some((n: any) => n.kind === 'BOARD_REVIEW' && n.meetingReference === 'P91-MINUTES-1' && n.meetingDate === today), [rMaker, rBad, rFuture, oGro, oShort, oOk, brNone, brFuture, brOk].map((x) => x.status));

    // ---- 6. "I'm having trouble paying" -------------------------------------------------------------------------------
    const s61 = await runPhase61ServicingUat({ label: 'phase91-help' });
    const loan = (await db.query(`SELECT a.id, a.borrower_id, u.id AS auth_id FROM p2p_loan_agreements a JOIN p2p_repayment_schedules s ON s.agreement_id = a.id JOIN auth_users u ON u.participant_id = a.borrower_id WHERE a.status = 'DISBURSED' ORDER BY a.id DESC LIMIT 1;`)).rows[0];
    check('91.26 a paid-out loan is available to test with', s61.outcome === 'PASS' && !!loan);
    // The loan journey ends by cancelling its schedule; put it back while this suite uses the loan.
    await db.query(`UPDATE p2p_repayment_schedules SET status = 'ACTIVE' WHERE agreement_id = $1;`, [loan.id]);
    const payer: Actor = { participantId: String(loan.borrower_id), authUserId: Number(loan.auth_id), token: await issueSession(db, Number(loan.auth_id), String(loan.borrower_id), 'BORROWER') };
    await db.query(`UPDATE auth_users SET status = 'ACTIVE', email_verified = TRUE WHERE id = $1;`, [payer.authUserId]);
    const loanFacts = async () => JSON.stringify([(await db.query(`SELECT * FROM p2p_repayment_installments WHERE agreement_id = $1 ORDER BY id;`, [loan.id])).rows, (await db.query(`SELECT * FROM p2p_repayment_schedules WHERE agreement_id = $1;`, [loan.id])).rows,
      (await db.query(`SELECT COUNT(*)::int AS n FROM journal_entries;`)).rows], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    const factsBefore = await loanFacts();
    const H = '/api/v1/borrower/payment-help';
    const ask = { action: 'ASK', agreementId: String(loan.id), reason: 'LOWER_INCOME', description: 'My hours were cut this month (synthetic)', canPayPaise: '150000', canPayOn: today };
    const [hOther, hBad, hPast] = [await call(askHelp, H, borrower.token, ask), await call(askHelp, H, payer.token, { ...ask, reason: 'NOPE' }), await call(askHelp, H, payer.token, { ...ask, canPayOn: '2020-01-01' })];
    const asked = await send(askHelp, 'POST', H, payer.token, formOf({ ...ask }, [{ name: 'letter.pdf', type: 'application/pdf', bytes: syntheticPdf('P91 letter') }]));
    const fake = await send(askHelp, 'POST', H, payer.token, formOf({ action: 'MESSAGE', id: 'x', message: 'A fake file' }, [{ name: 'x.pdf', type: 'application/pdf', bytes: Buffer.from('<script>alert(1)</script>') }]));
    const twice = await call(askHelp, H, payer.token, ask);
    const mineHelp = (await call(myHelp, H, payer.token)).json;
    const req = mineHelp.requests?.[0];
    check('91.27 a borrower can ask for help on their own running loan once at a time; another customer, a wrong reason or a past date is refused',
      hOther.status === 404 && hBad.status === 400 && hPast.status === 400 && asked.status === 200 && twice.status === 409 && req.canPayPaise === '150000' && req.messages.length === 1 && req.messages[0].files.length === 1 && (await told(payer, 'PAYMENT_HELP_RECEIVED')) === 1, { s: [hOther.status, hBad.status, hPast.status, asked.status, twice.status], e: asked.json?.error });
    const helpFile = String(req.messages[0].files[0]?.id);
    const openAs = async (a: Actor) => openHelpFile(new NextRequest(`${BASE}/api/v1/payment-help/files/${helpFile}`, { headers: { authorization: `Bearer ${a.token}` } }), { params: Promise.resolve({ id: helpFile }) });
    const [fOwn, fCol, fOther, fAud] = [await openAs(payer), await openAs(collections), await openAs(borrower), await openAs(auditor)];
    const realId = await send(askHelp, 'POST', H, payer.token, formOf({ action: 'MESSAGE', id: String(req.id), message: 'A fake file' }, [{ name: 'x.pdf', type: 'application/pdf', bytes: Buffer.from('<script>alert(1)</script>') }]));
    const stored = (await db.query(`SELECT ciphertext FROM payment_help_attachments WHERE id = $1;`, [helpFile])).rows[0];
    check('91.27b the attached file is stored encrypted and opens only for the borrower and the staff who work on requests; a disguised file is refused and leaves no message',
      fOwn.status === 200 && Buffer.from(await fOwn.arrayBuffer()).equals(syntheticPdf('P91 letter')) && fCol.status === 200 && fOther.status === 404 && fAud.status === 403 && fake.status === 404 && realId.status === 422 && !Buffer.from(stored.ciphertext).includes(Buffer.from('%PDF')) &&
      (await call(myHelp, H, payer.token)).json.requests[0].messages.length === 1, { s: [fOwn.status, fCol.status, fOther.status, fAud.status, fake.status, realId.status] });
    const P = '/api/v1/admin/payment-help';
    const hid = String(req.id);
    const act = (a: Actor, body: any) => call(helpAct, `${P}/${hid}`, a.token, body, { id: hid });
    const [q1, qUw, qAud] = [await call(helpQueue, P, collections.token), await call(helpQueue, P, underwriter.token), await call(helpQueue, P, auditor.token)];
    const flags = (await call(helpFlags, `${P}/flags`, collections.token)).json.flags;
    const [aNote, aPlan, aPromise, aAud, aLate] = [await act(collections, { action: 'NOTE', body: 'Internal: called, no answer' }), await act(collections, { action: 'CONTACT_PLAN', body: 'We will call on Mondays between 10 and 11 am.' }), await act(collections, { action: 'PROMISE', amountPaise: '150000', date: today, body: '' }), await act(auditor, { action: 'REPLY', body: 'Not allowed' }), await act(collections, { action: 'PROMISE', amountPaise: '0', date: today })];
    const seen = (await call(myHelp, H, payer.token)).json.requests[0];
    check('91.28 collections see the request and a mark on the loan; they can note, agree a contact plan and record a promise; read-only roles cannot; the borrower never sees internal notes',
      q1.json.requests.some((x: any) => x.id === hid && x.waitingForUs) && qUw.status === 403 && qAud.status === 200 && qAud.json.canWork === false && flags.some((x: any) => x.agreementId === String(loan.id)) && aNote.status === 200 && aPlan.status === 200 && aPromise.status === 200 && aAud.status === 403 && aLate.status === 400 &&
      seen.contactPlan.includes('Mondays') && seen.promisedPaise === '150000' && !JSON.stringify(seen).includes('Internal:') && (await told(payer, 'PAYMENT_HELP_UPDATE')) === 2 && (await audited('PAYMENT_HELP_PROMISE', hid)) === 1, { s: [q1.status, qUw.status, aNote.status, aPlan.status, aPromise.status, aAud.status, aLate.status], seen });
    const foreignMsg = await call(askHelp, H, borrower.token, { action: 'MESSAGE', id: hid, message: 'Not my request' });
    const detail = (await call(helpOne, `${P}/${hid}`, collections.token, undefined, { id: hid })).json;
    const done = await act(collections, { action: 'CLOSE', body: 'The borrower paid the EMI today, as agreed.' });
    const flagsAfter = (await call(helpFlags, `${P}/flags`, collections.token)).json.flags;
    check('91.29 nothing about the loan changes: the schedule, its EMIs and the ledger are the same after asking, promising and closing; closing removes the mark',
      (await loanFacts()) === factsBefore && foreignMsg.status === 404 && detail.messages.length === 4 && done.status === 200 && !flagsAfter.some((x: any) => x.agreementId === String(loan.id)), { foreignMsg: foreignMsg.status, n: detail.messages?.length, done: done.status });

    await db.query(`UPDATE p2p_repayment_schedules SET status = 'CANCELLED' WHERE agreement_id = $1;`, [loan.id]);
    const endedLoan = await call(askHelp, H, payer.token, ask);
    check('91.29b a loan that has ended cannot be asked about', endedLoan.status === 404, endedLoan);

    const checker91 = await createStaff(db, rec, 'OPERATIONS_CHECKER');
    const plain = fileDownload({ caseId: '1', fileName: 'शिकायत"\r\n.pdf', mimeType: 'application/pdf', bytes: Buffer.from('x') }).headers.get('content-disposition') || '';
    check('91.29a a file with a Hindi name downloads under its own name, and the name cannot add headers', /filename\*=UTF-8''%E0%A4%B6/.test(plain) && !/[\r\n]/.test(plain), plain);

    // ---- 7. Nominee claims ---------------------------------------------------------------------------------------------
    await db.query(`INSERT INTO lender_profiles (participant_id, nominee_name, nominee_relationship, nominee_contact) VALUES ($1, 'Asha Rao', 'Spouse', '9876500011') ON CONFLICT (participant_id) DO UPDATE SET nominee_name = 'Asha Rao', nominee_relationship = 'Spouse', nominee_contact = '9876500011';`, [lender.participantId]);
    const N = '/api/v1/admin/nominee-claims';
    const claim = { lenderId: lender.participantId, name: 'Asha Rao', contact: '9876500011', relationship: 'Sister', dateOfDeath: '2026-12-01', documents: [], note: 'Called the help line (synthetic)' };
    const owned = async () => JSON.stringify([(await db.query(`SELECT * FROM bank_accounts WHERE participant_id = $1;`, [lender.participantId])).rows, (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_loan_agreement_lender_participations;`)).rows, (await db.query(`SELECT COUNT(*)::int AS n FROM journal_entries;`)).rows,
      (await db.query(`SELECT status FROM participants WHERE id = $1;`, [lender.participantId])).rows, (await db.query(`SELECT COUNT(*)::int AS n FROM customer_account_blocks WHERE participant_id = $1;`, [lender.participantId])).rows]);
    const ownedBefore = await owned();
    const [cAud, cBorrower, cFuture, cOk] = [await call(recordClaim, N, auditor.token, claim), await call(recordClaim, N, maker.token, { ...claim, lenderId: borrower.participantId }), await call(recordClaim, N, maker.token, { ...claim, dateOfDeath: '2031-01-01' }), await call(recordClaim, N, admin.token, claim)];
    const cid = String(cOk.json?.id);
    const work = (a: Actor, body: any) => call(claimAct, `${N}/${cid}`, a.token, body, { id: cid });
    const c1 = (await call(claimOne, `${N}/${cid}`, auditor.token, undefined, { id: cid })).json;
    const flag = (await call(claims, `${N}?lenderId=${lender.participantId}`, gro.token)).json;
    check('91.30 staff record a nominee claim and see what matches the nominee on file; the lender is marked while it is open; bad input is refused',
      cAud.status === 403 && cBorrower.status === 404 && cFuture.status === 400 && cOk.status === 201 && c1.claim.match.name === 'MATCH' && c1.claim.match.relationship === 'DIFFERENT' && c1.claim.match.contact === 'MATCH' && c1.claim.status === 'RECEIVED' && flag.open.length === 1, { s: [cAud.status, cBorrower.status, cFuture.status, cOk.status], c1: c1.claim?.match, e: cOk.json });
    const cert = { name: 'certificate.pdf', type: 'application/pdf', bytes: syntheticPdf('P91 certificate') };
    const addFiles = (x: Actor, files: Array<{ name: string; type: string; bytes: Buffer }>) => send(claimAct, 'POST', `${N}/${cid}`, x.token, formOf({ action: 'ADD_FILES' }, files), { id: cid });
    const [added, disguised, noFile, audAdds, custAdds] = [await addFiles(maker, [cert]), await addFiles(maker, [{ ...cert, bytes: Buffer.from('<script>alert(1)</script>') }]), await addFiles(maker, []), await addFiles(auditor, [cert]), await addFiles(lender, [cert])];
    const entry = (await call(claimOne, `${N}/${cid}`, maker.token, undefined, { id: cid })).json;
    const withFiles = entry.events.filter((e: any) => e.kind === 'FILES');
    const certId = String(withFiles[0]?.files[0]?.id);
    const openClaim = (x: Actor, id = cid) => openClaimFile(new NextRequest(`${BASE}${N}/${id}/files/${certId}`, { headers: { authorization: `Bearer ${x.token}` } }), { params: Promise.resolve({ id, fileId: certId }) });
    const [oCompliance, oMaker, oAuditor, oOfficer, oLender, oOtherClaim] = [await openClaim(compliance), await openClaim(maker), await openClaim(auditor), await openClaim(gro), await openClaim(lender), await openClaim(compliance, '999999')];
    const sealed = (await db.query(`SELECT ciphertext FROM nominee_claim_attachments WHERE id = $1;`, [certId])).rows[0];
    const swapped = await db.query(`DELETE FROM nominee_claim_attachments WHERE id = $1;`, [certId]).then(() => false, () => true);
    check('91.30b copies of documents on a claim are stored encrypted, cannot be removed, and open only for roles that may see identity documents; each opening is audited; a disguised or missing file is refused and leaves nothing',
      added.status === 200 && disguised.status === 422 && noFile.status === 400 && audAdds.status === 403 && custAdds.status === 403 && withFiles.length === 1 && withFiles[0].files.length === 1 && entry.canOpenFiles === false &&
      oCompliance.status === 200 && Buffer.from(await oCompliance.arrayBuffer()).equals(cert.bytes) && [oMaker, oAuditor, oOfficer, oLender].every((r) => r.status === 403) && oOtherClaim.status === 404 && !Buffer.from(sealed.ciphertext).includes(Buffer.from('%PDF')) && swapped && (await audited('NOMINEE_CLAIM_FILE_OPENED', cid)) === 1,
      { s: [added, disguised, noFile, audAdds, custAdds].map((r) => r.status), o: [oCompliance, oMaker, oAuditor, oOfficer, oLender, oOtherClaim].map((r) => r.status), n: withFiles.length, swapped, e: added.json });
    const tooSoon = await work(compliance, { action: 'ACCEPT', note: 'Trying before the review step' });
    await work(maker, { action: 'SEND_FOR_REVIEW', note: 'Spoke to the family; documents to follow' });
    await db.query(`INSERT INTO nominee_claim_events (claim_id, kind, body, author_user_id, author_role) VALUES ($1, 'DOCUMENTS', 'Death certificate', $2, 'OPERATIONS_CHECKER');`, [cid, checker91.authUserId]);
    const ownEvidence = await work(checker91, { action: 'ACCEPT', note: 'Accepting what I ticked myself' });
    check('91.30c someone who worked on the documents of a claim cannot decide it', ownEvidence.status === 403 && /documents of this claim/.test(ownEvidence.json.error), ownEvidence);
    const [sameRecorder, noCert] = [await work(admin, { action: 'ACCEPT', note: 'I recorded this claim myself' }), await work(compliance, { action: 'ACCEPT', note: 'Accepting without the certificate' })];
    await work(compliance, { action: 'SEND_BACK', note: 'Please get the death certificate first' });
    await work(maker, { action: 'DOCUMENTS', documents: ['DEATH_CERTIFICATE', 'CLAIMANT_IDENTITY', 'NOT_A_DOCUMENT'] });
    await work(maker, { action: 'SEND_FOR_REVIEW', note: 'Certificate and identity proof seen' });
    const [makerDecides, shortReason, accepted, afterwards] = [await work(maker, { action: 'ACCEPT', note: 'The maker tries to decide this' }), await work(compliance, { action: 'ACCEPT', note: 'ok' }), await work(compliance, { action: 'ACCEPT', note: 'Certificate and identity match the file' }), await work(maker, { action: 'NOTE', note: 'Too late to change' })];
    const c2v = (await call(claimOne, `${N}/${cid}`, auditor.token, undefined, { id: cid })).json;
    check('91.31 a different person decides, with a reason, after review and only with the death certificate; the recorder and the sender cannot',
      tooSoon.status === 409 && sameRecorder.status === 403 && noCert.status === 400 && makerDecides.status === 403 && shortReason.status === 400 && accepted.status === 200 && afterwards.status === 409 && c2v.claim.status === 'ACCEPTED' && c2v.claim.documents.length === 2 && (await audited('NOMINEE_CLAIM_ACCEPTED', cid)) === 1,
      [tooSoon.status, sameRecorder.status, noCert.status, makerDecides.status, shortReason.status, accepted.status, afterwards.status]);
    check('91.32 accepting a claim moves no money, changes no loan share, bank account or account status, and places no block by itself', (await owned()) === ownedBefore && c2v.accountBlocked === false);

    // ---- 8. Before migration 080 ------------------------------------------------------------------------------------------
    const ROLLBACK = new Error('rollback');
    let pre: any = {};
    await db.withTransaction(async (tx: any) => {
      await tx.query(`DROP TABLE nominee_claim_attachments, grievance_events, grievance_reopenings, grievance_deadline_alerts, payment_help_attachments, payment_help_messages, payment_help_requests, nominee_claim_events, nominee_claims, complaint_board_notes CASCADE;`);
      await tx.query(`DROP TRIGGER trg_grievance_messages_no_edit ON grievance_messages;`);
      await tx.query(`ALTER TABLE grievance_messages DROP COLUMN kind CASCADE;`);
      await tx.query(`ALTER TABLE grievance_tickets DROP COLUMN acknowledged_at, DROP COLUMN reopen_count, DROP COLUMN customer_satisfied;`);
      const actor = { userId: gro.authUserId, role: 'GRO' };
      const legacy = (await tx.query(`UPDATE grievance_tickets SET status = 'REOPENED', resolved_at = '2026-06-20T06:00:00Z', updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id;`, [old])).rows[0].id;
      const s2 = await complaintStatement(tx, Q2, '2026-06-30');
      const s4 = await complaintStatement(tx, Q4, q4end);
      pre.legacy = s2.reconciles && s4.reconciles && s2.lenders.disposed === c2.lenders.disposed && s4.lenders.reopened >= 1;
      pre.list = (await listComplaints(tx, gro.authUserId, { page: 1, limit: 5 })).schemaReady === false;
      pre.ack = (await moveComplaint(tx, { ticketId: d5, to: 'ACKNOWLEDGED', actor })).ticket.status;
      pre.res = (await moveComplaint(tx, { ticketId: legacy, to: 'RESOLVED', resolutionSummary: 'Resolved before the update', actor })).ticket;
      // The owner's version already lets a customer write and reopen; that keeps working, and the update then sorts out the dates.
      const said = await replyToComplaint(tx, { ticketId: d26, message: 'Written before the update', byCustomer: true, actor });
      await moveComplaint(tx, { ticketId: d26, to: 'RESOLVED', resolutionSummary: 'First resolution before the update', actor });
      await tx.query(`UPDATE grievance_tickets SET resolved_at = '2026-12-10T06:00:00Z' WHERE id = $1;`, [d26]);
      const re = await reopenComplaint(tx, { ticketId: d26, reason: 'Still not solved, before the update', actor: { userId: null, role: 'LENDER' }, participantId: lender.participantId });
      pre.reopen = !!said.message.id && re.ticket.status === 'REOPENED' && re.ticket.resolved_at !== null;
      pre.warn = (await dueComplaintWarnings(tx, today, new Date())).counts.PAST_MONTH;
      const sql = read('src/db/migrations/080_complaints_payment_help_and_nominee_claims.sql');
      for (const part of splitSql(sql)) await tx.query(part);
      for (const part of splitSql(sql)) await tx.query(part); // running it twice changes nothing more
      const moved = (await tx.query(`SELECT t.resolved_at, t.reopen_count, r.previous_resolved_at, r.reopened_at, (SELECT COUNT(*)::int FROM grievance_reopenings WHERE ticket_id = t.id) AS n FROM grievance_tickets t JOIN grievance_reopenings r ON r.ticket_id = t.id WHERE t.id = $1;`, [d26])).rows[0];
      pre.backfill = moved?.resolved_at === null && Number(moved.reopen_count) === 1 && Number(moved.n) === 1 && new Date(moved.previous_resolved_at).toISOString() === '2026-12-10T06:00:00.000Z' && new Date(moved.reopened_at).getTime() > Date.parse('2026-12-10T06:00:00Z');
      const kinds = (await tx.query(`SELECT kind FROM grievance_messages WHERE ticket_id = $1 ORDER BY id;`, [d26])).rows.map((x: any) => x.kind).join();
      pre.kinds = kinds === 'MESSAGE,REOPENED';
      throw ROLLBACK;
    }).catch((e: unknown) => { if (e !== ROLLBACK) pre = { error: String((e as Error).message) }; });
    check('91.33 before the migration complaints can still be listed, answered, acknowledged, resolved (with a new date) and reopened, and the return treats an already reopened one as outstanding; the update moves an old reopening into the history, once',
      pre.legacy && pre.reopen && pre.backfill && pre.kinds && pre.list && pre.ack === 'ACKNOWLEDGED' && pre.res?.status === 'RESOLVED' && new Date(pre.res.resolved_at).getTime() > Date.now() - 600e3 && pre.warn >= 1, pre);

    let back: any = null;
    await db.withTransaction(async (tx: any) => {
      await tx.query(`DROP TABLE grievance_reopenings CASCADE;`);
      const add = async (no: string, status: string, updated: string) => String((await tx.query(
        `INSERT INTO grievance_tickets (ticket_number, participant_id, category, subject, description, status, priority, acknowledgment_due_at, resolution_due_at, resolution_summary, resolved_at, created_at, updated_at)
         VALUES ($1, $2, 'OTHER', 'P91 audit', 'Synthetic', $3, 'NORMAL', '2026-09-03T06:00:00Z', '2026-10-01T06:00:00Z', 'First resolution, explained', '2026-09-20T06:00:00Z', '2026-09-01T06:00:00Z', $4) RETURNING id;`,
        [`P91-${no}-${rec.tag}`.slice(0, 30), lender.participantId, status, updated])).rows[0].id);
      const log = (t: string, to: string, at: string) => tx.query(`INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, details, created_at, ip_address, user_agent) VALUES ($1, 'GRO', 'GRIEVANCE_UPDATED', 'GRIEVANCE', $2, $3, $4, '127.0.0.1', 'test');`, [gro.authUserId, t, JSON.stringify({ newStatus: to }), at]);
      const again = await add('B', 'RESOLVED', '2026-10-10T06:00:00Z'); await log(again, 'REOPENED', '2026-09-25T06:00:00Z'); await log(again, 'RESOLVED', '2026-10-10T06:00:00Z');
      const open = await add('C', 'REOPENED', '2026-11-05T06:00:00Z'); await log(open, 'REOPENED', '2026-09-25T06:00:00Z');
      for (const part of splitSql(read('src/db/migrations/080_complaints_payment_help_and_nominee_claims.sql'))) await tx.query(part);
      const at = async (t: string) => (await tx.query(`SELECT t.resolved_at, r.reopened_at FROM grievance_tickets t LEFT JOIN grievance_reopenings r ON r.ticket_id = t.id WHERE t.id = $1;`, [t])).rows[0];
      const day = (d: any) => (d ? new Date(d).toISOString().slice(0, 10) : null);
      const [x, y] = [await at(again), await at(open)];
      back = [day(x.resolved_at), day(x.reopened_at), day(y.resolved_at), day(y.reopened_at)].join();
      throw ROLLBACK;
    }).catch((e: unknown) => { if (e !== ROLLBACK) back = String((e as Error).message); });
    check('91.33a complaints that staff reopened without a message are found in the audit log, with their real dates', back === '2026-10-10,2026-09-25,,2026-09-25', back);

    // ---- 9. Wiring ----------------------------------------------------------------------------------------------------------
    const handlerRoles = Object.keys(ADMIN_ROLE_DEFINITIONS).filter((r) => (AdminRbacService.getPermissionsForRole(r) as string[]).includes('MANAGE_GRIEVANCES')).sort().join();
    const offered = new Set((await complaintHandlers(db)).map((h) => h.id));
    const cron = read('src/app/api/v1/internal/cron/run/route.ts');
    check('91.34 pages are in the staff menu and access table, the daily job is scheduled, and people offered for assignment are exactly those who can handle complaints',
      ['/admin/complaint-report', '/admin/payment-help', '/admin/nominee-claims'].every((x) => ADMIN_PAGE_ACCESS[x] && read('src/components/admin/AdminAppShell.tsx').includes(`'${x}'`)) && /COMPLAINT_DEADLINES_JOB/.test(cron) && handlerRoles === 'ADMIN,GRO' && offered.has(String(gro.authUserId)) && !offered.has(String(maker.authUserId)), handlerRoles);
  } catch (e) {
    check('91.x the suite ran to the end', false, (e as Error).stack?.slice(0, 400));
  } finally {
    await disableUatData(db, rec);
  }
  return { passed, failed: errors.length, errors };
}
