// =============================================================================
// Phase 92: Grievance reply thread API
// GET  /api/v1/compliance/grievances/[id]/messages -> list replies on a ticket
// POST /api/v1/compliance/grievances/[id]/messages -> append a reply (customer or GRO/staff)
// Phase 91: one service (complaints.ts) writes and reads the thread. GET also returns `events` (status changes,
// the customer's answer and, for staff, assignments). Internal notes and staff names are for staff only. A first staff
// reply acknowledges the complaint.
// Access: ticket owner (BORROWER / LENDER) OR staff with VIEW_GRIEVANCES (GET) / MANAGE_GRIEVANCES (POST).
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { complaintThread, MAX_COMPLAINT_MESSAGE, messageJson, replyToComplaint, sendComplaintNotice } from '@/lib/compliance/complaints';
import { inTx, staffActor } from '@/lib/staff/tx';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CUSTOMER_ROLES = new Set(['BORROWER', 'LENDER']);

async function authorizeTicketAccess(req: NextRequest, ticketId: string, mutating: boolean): Promise<
  | { ok: false; error: NextResponse }
  | { ok: true; auth: any; db: any; ticket: any; senderKind: 'CUSTOMER' | 'STAFF' }
> {
  const auth = await RBACGuard.extractAuthVerified(req);
  if (!auth.isAuthenticated) {
    return { ok: false, error: NextResponse.json({ success: false, code: 'AUTHENTICATION_REQUIRED', error: 'Sign in required.' }, { status: 401 }) };
  }
  if (mutating) {
    RBACGuard.requireCsrfForCookieMutation(req, auth);
  }
  if (!UUID_RE.test(ticketId)) {
    return { ok: false, error: NextResponse.json({ success: false, code: 'INVALID_INPUT', error: 'Invalid ticket ID.' }, { status: 400 }) };
  }

  const db = await PostgresConnectionManager.getClient();
  const tRes = await db.query<any>(
    `SELECT gt.id, gt.ticket_number, gt.participant_id, gt.status, p.participant_type
     FROM grievance_tickets gt
     JOIN participants p ON p.id = gt.participant_id
     WHERE gt.id = $1;`,
    [ticketId]
  );
  if (tRes.rows.length === 0) {
    return { ok: false, error: NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Complaint ticket not found.' }, { status: 404 }) };
  }
  const ticket = tRes.rows[0];
  const isCustomer = CUSTOMER_ROLES.has(auth.role);
  if (isCustomer) {
    if (String(ticket.participant_id) !== String(auth.userId)) {
      return { ok: false, error: NextResponse.json({ success: false, code: 'FORBIDDEN', error: 'You can only view or reply to your own complaint.' }, { status: 403 }) };
    }
    return { ok: true, auth, db, ticket, senderKind: 'CUSTOMER' };
  }

  const needed = mutating ? 'MANAGE_GRIEVANCES' : 'VIEW_GRIEVANCES';
  if (!AdminRbacService.hasPermission(auth, needed)) {
    return { ok: false, error: NextResponse.json({ success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: 'Your role cannot access complaint replies.' }, { status: 403 }) };
  }
  return { ok: true, auth, db, ticket, senderKind: 'STAFF' };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const access = await authorizeTicketAccess(req, String(params.id || '').trim(), false);
    if (!access.ok) return access.error;

    const { auth, db, ticket, senderKind } = access;
    const thread = await complaintThread(db, String(ticket.id), { customer: senderKind === 'CUSTOMER', userId: auth.authUserId });
    return NextResponse.json({ success: true, ...thread }, { headers: NO_STORE });
  } catch (err: any) {
    return caseErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const access = await authorizeTicketAccess(req, String(params.id || '').trim(), true);
    if (!access.ok) return access.error;

    const { auth, db, ticket, senderKind } = access;
    const limited = await throttle(req, THROTTLE_RULES.grievanceReply, String(auth.authUserId || auth.userId));
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const messageText = String(body?.messageText || '').trim();
    if (messageText.length < 2 || messageText.length > MAX_COMPLAINT_MESSAGE) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'Write a reply between 2 and 2,000 characters.' },
        { status: 400 }
      );
    }
    const customer = senderKind === 'CUSTOMER';
    const sent = await inTx((tx) => replyToComplaint(tx, { ticketId: String(ticket.id), message: messageText, byCustomer: customer, actor: { ...staffActor(req, auth), role: auth.role } }));
    await sendComplaintNotice(db, sent.notice);
    return NextResponse.json({ success: true, message: messageJson(sent.message, { customer, userId: auth.authUserId }) }, { status: 201, headers: NO_STORE });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('CSRF_') || msg.includes('Authentication Required')) {
      return RBACGuard.handleAuthError(err);
    }
    return caseErrorResponse(err);
  }
}
