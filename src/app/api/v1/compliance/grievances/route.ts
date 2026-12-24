// GET  /api/v1/compliance/grievances — a customer's own complaints (staff who can see complaints: all, or ?participantId=).
// POST /api/v1/compliance/grievances — { action: 'SUBMIT' | 'REOPEN' | 'FEEDBACK' | 'RESOLVE', ... }.
//      SUBMIT and REOPEN: the customer, for themselves; complaint staff on a customer's behalf. RESOLVE: complaint staff.
//      FEEDBACK { ticketId, satisfied }: the customer says whether the resolution solved the problem.
// Phase 91: staff actions here need the same permission as the complaints screen, and are audited. The messages are at
// [id]/messages and the files at [id]/attachments.
import { NextRequest, NextResponse } from 'next/server';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { RBACGuard, type AuthContext } from '@/lib/auth/rbac';
import { caseErrorResponse, NO_STORE, ownParticipantId } from '@/lib/cases/http';
import { GrievanceRedressalService, GRIEVANCE_CATEGORIES, type GrievanceCategory } from '@/lib/compliance/grievance';
import { customerTicket, moveComplaint, receivedNotice, recordFeedback, reopenComplaint, sendComplaintNotice, type ComplaintActor } from '@/lib/compliance/complaints';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { staffActor, inTx } from '@/lib/staff/tx';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

const isCustomer = (auth: AuthContext) => auth.role === 'BORROWER' || auth.role === 'LENDER';
/** Names the old borrower form sent, which the database never accepted. */
const ALIASES: Record<string, GrievanceCategory> = { REPAYMENT_ISSUE: 'REPAYMENT_ALLOCATION', DISBURSEMENT: 'ESCROW_DISBURSEMENT' };

function actorOf(req: NextRequest, auth: AuthContext): ComplaintActor {
  const s = staffActor(req, auth);
  return { userId: s.userId, role: auth.role, auth, ipAddress: s.ipAddress, userAgent: s.userAgent };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    const db = await PostgresConnectionManager.getClient();
    if (isCustomer(auth)) {
      // Customer can ONLY view their own tickets; client-supplied participantId query is ignored
      const rows = (await db.query<any>(`SELECT * FROM grievance_tickets WHERE participant_id = $1 ORDER BY created_at DESC;`, [ownParticipantId(auth)])).rows;
      return NextResponse.json({ success: true, count: rows.length, tickets: rows.map(customerTicket) }, { headers: NO_STORE });
    }
    if (!AdminRbacService.hasPermission(auth, 'VIEW_GRIEVANCES')) throw new Error("ADMIN_RBAC_DENIED: You don't have permission to see complaints.");
    const pid = req.nextUrl.searchParams.get('participantId');
    const rows = (await db.query<any>(
      `SELECT * FROM grievance_tickets ${pid ? 'WHERE participant_id = $1' : ''} ORDER BY created_at DESC;`, pid ? [Number(pid) || 0] : [])).rows;
    return NextResponse.json({ success: true, count: rows.length, tickets: rows }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    // Phase 93: route-level CSRF + per-account throttle defense-in-depth.
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const limited = await throttle(req, THROTTLE_RULES.grievanceWrite, String(auth.authUserId || auth.userId));
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'SUBMIT');
    const customer = isCustomer(auth);
    if (!customer && !AdminRbacService.hasPermission(auth, 'MANAGE_GRIEVANCES')) {
      throw new Error("ADMIN_RBAC_DENIED: You don't have permission to handle complaints.");
    }
    const db = await PostgresConnectionManager.getClient();
    const ticketId = String(body.ticketId || '').trim();

    if (action === 'RESOLVE') {
      if (customer) throw new Error('FORBIDDEN: Only the complaints team can resolve a complaint.');
      const summary = String(body.resolutionSummary || '').trim();
      if (!ticketId || summary.length < 10) throw new Error('VALIDATION_ERROR: Write how the complaint was resolved, in your own words (at least 10 characters).');
      const r = await inTx(async (tx) => {
        const t = (await tx.query<any>('SELECT gro_assigned_user_id FROM grievance_tickets WHERE id::text = $1', [ticketId])).rows[0];
        return moveComplaint(tx, { ticketId, to: 'RESOLVED', resolutionSummary: summary, assignToSelf: !t?.gro_assigned_user_id, anyOpenToResolved: true, actor: actorOf(req, auth) });
      });
      await sendComplaintNotice(db, r.notice);
      return NextResponse.json({ success: true, message: `Complaint ${r.ticket.ticket_number} resolved.` }, { headers: NO_STORE });
    }

    if (action === 'REOPEN') {
      const r = await inTx((tx) => reopenComplaint(tx, { ticketId, reason: String(body.reason || ''), actor: actorOf(req, auth), ...(customer ? { participantId: ownParticipantId(auth) } : {}) }));
      await sendComplaintNotice(db, r.notice);
      return NextResponse.json({ success: true, message: `Complaint ${r.ticket.ticket_number} reopened.`, ticket: customer ? customerTicket(r.ticket) : r.ticket }, { headers: NO_STORE });
    }
    if (action === 'FEEDBACK') {
      if (!customer || typeof body.satisfied !== 'boolean') throw new Error('VALIDATION_ERROR: Say whether you are satisfied.');
      await inTx((tx) => recordFeedback(tx, { ticketId, satisfied: body.satisfied, actor: actorOf(req, auth), participantId: ownParticipantId(auth) }));
      return NextResponse.json({ success: true }, { headers: NO_STORE });
    }
    if (action !== 'SUBMIT') throw new Error('VALIDATION_ERROR: Unknown action.');

    // Customers can only complain for themselves; complaint staff must say whose complaint it is.
    if (customer && body.participantId && String(body.participantId) !== String(auth.userId)) throw new Error('FORBIDDEN: Forbidden: BOLA/IDOR violation. Cannot submit grievance under another customer ID.');
    const participantId = customer ? Number(ownParticipantId(auth)) : Number(body.participantId);
    if (!customer && !(await db.query(`SELECT 1 FROM participants WHERE id = $1;`, [Number.isSafeInteger(participantId) ? participantId : 0])).rows.length) {
      throw new Error('VALIDATION_ERROR: Say which customer the complaint is from.');
    }
    const asked = String(body.category || 'OTHER').toUpperCase();
    const category = ALIASES[asked] || (asked as GrievanceCategory);
    if (!GRIEVANCE_CATEGORIES.includes(category)) throw new Error('VALIDATION_ERROR: Choose what the complaint is about.');
    const priority = String(body.priority || 'NORMAL').toUpperCase();
    if (!['NORMAL', 'HIGH', 'URGENT'].includes(priority)) throw new Error('VALIDATION_ERROR: Choose how urgent it is.');
    // UX audit (Phase 66): a complaint must be in the customer's own words — never invented defaults.
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!subject || subject.length > 255 || description.length < 10 || description.length > 10_000) {
      throw new Error('VALIDATION_ERROR: Add a short subject and describe your complaint in at least 10 characters.');
    }

    // The same complaint sent twice within a minute is one complaint.
    const existing = (await db.query<any>(
      `SELECT * FROM grievance_tickets WHERE participant_id = $1 AND subject = $2 AND description = $3
         AND created_at > (CURRENT_TIMESTAMP - INTERVAL '60 seconds') LIMIT 1;`, [participantId, subject, description])).rows[0];
    if (existing) return NextResponse.json({ success: true, message: `We already have this complaint: ${existing.ticket_number}`, ticket: customerTicket(existing) }, { headers: NO_STORE });

    const ticket = await GrievanceRedressalService.submitTicket({ participantId, category, subject, description, priority: priority as 'NORMAL' | 'HIGH' | 'URGENT' });
    StructuredLogger.audit('GRIEVANCE_SUBMITTED', String(auth.authUserId || auth.userId), `grievance:${ticket.id}`, 'SUCCESS', { ticketNumber: ticket.ticketNumber, category, priority });
    await sendComplaintNotice(db, receivedNotice(ticket));
    return NextResponse.json({ success: true, message: `Complaint received: ${ticket.ticketNumber}`, ticket }, { headers: NO_STORE });
  } catch (err) {
    if (/CSRF_|Authentication Required/.test(String((err as Error)?.message))) return RBACGuard.handleAuthError(err);
    return caseErrorResponse(err);
  }
}
