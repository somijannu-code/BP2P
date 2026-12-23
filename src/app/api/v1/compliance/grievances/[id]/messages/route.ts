// =============================================================================
// Phase 92: Grievance reply thread API
// GET  /api/v1/compliance/grievances/[id]/messages -> list replies on a ticket
// POST /api/v1/compliance/grievances/[id]/messages -> append a reply (customer or GRO/staff)
// Access: ticket owner (BORROWER / LENDER) OR staff with VIEW_GRIEVANCES (GET) / MANAGE_GRIEVANCES (POST).
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { notify } from '@/lib/notifications/lifecycle';
import { internalErrorMessage } from '@/lib/http/safe-error';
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

    const { db, ticket } = access;
    const msgs = await db.query(
      `SELECT id, ticket_id, sender_role, sender_kind, message_text, created_at
       FROM grievance_messages
       WHERE ticket_id = $1
       ORDER BY created_at ASC, id ASC;`,
      [ticket.id]
    );
    return NextResponse.json({
      success: true,
      messages: msgs.rows.map((m: any) => ({
        id: String(m.id),
        ticketId: String(m.ticket_id),
        senderRole: m.sender_role,
        senderKind: m.sender_kind,
        messageText: m.message_text,
        createdAt: m.created_at,
      })),
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: internalErrorMessage(err, 'Could not load complaint replies.') },
      { status: 500 }
    );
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
    if (messageText.length < 2 || messageText.length > 2000) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'Write a reply between 2 and 2,000 characters.' },
        { status: 400 }
      );
    }
    if (ticket.status === 'CLOSED') {
      return NextResponse.json(
        { success: false, code: 'TICKET_CLOSED', error: 'This complaint is closed and cannot receive new replies.' },
        { status: 409 }
      );
    }

    const ins = await db.query(
      `INSERT INTO grievance_messages (ticket_id, sender_auth_user_id, sender_role, sender_kind, message_text)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, ticket_id, sender_role, sender_kind, message_text, created_at;`,
      [ticket.id, auth.authUserId || null, auth.role, senderKind, messageText]
    );
    await db.query(`UPDATE grievance_tickets SET updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [ticket.id]);

    if (senderKind === 'STAFF' && ticket.participant_id) {
      const isLender = String(ticket.participant_type || '').includes('LENDER');
      await notify(
        'GRIEVANCE_REPLIED',
        [ticket.participant_id],
        {
          entityKey: `grievance:${ticket.id}:reply:${ins.rows[0].id}`,
          reference: ticket.ticket_number || `#${ticket.id}`,
          actionUrl: isLender ? '/lender/support' : '/borrower/support',
        },
        db
      );
    }

    const m = ins.rows[0];
    return NextResponse.json(
      {
        success: true,
        message: {
          id: String(m.id),
          ticketId: String(m.ticket_id),
          senderRole: m.sender_role,
          senderKind: m.sender_kind,
          messageText: m.message_text,
          createdAt: m.created_at,
        },
      },
      { status: 201 }
    );
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('CSRF_') || msg.includes('Authentication Required')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json(
      { success: false, error: internalErrorMessage(err, 'Could not post complaint reply.') },
      { status: 500 }
    );
  }
}
