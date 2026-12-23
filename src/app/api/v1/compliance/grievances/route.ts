import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { RBACGuard } from '@/lib/auth/rbac';
import { GrievanceRedressalService, GrievanceCategory } from '@/lib/compliance/grievance';
import { PostgresConnectionManager } from '@/db/client';
import { throttle, THROTTLE_RULES } from '@/lib/security/request-throttle';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const db = await PostgresConnectionManager.getClient();
    const isAdminOrOps = auth.isOperations || auth.isCompliance || auth.role === 'ADMIN';

    let query = 'SELECT * FROM grievance_tickets';
    const params: any[] = [];

    const url = new URL(req.url);
    const filterParticipant = url.searchParams.get('participantId');

    if (!isAdminOrOps) {
      // Customer can ONLY view their own tickets; client-supplied participantId query is ignored
      query += ' WHERE participant_id = $1';
      params.push(Number(auth.userId));
    } else if (filterParticipant) {
      query += ' WHERE participant_id = $1';
      params.push(Number(filterParticipant));
    }

    query += ' ORDER BY created_at DESC;';
    const res = await db.query(query, params);

    return NextResponse.json({
      success: true,
      count: res.rows.length,
      tickets: res.rows,
    });
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth || !auth.userId) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    // Phase 93: route-level CSRF + per-account throttle defense-in-depth.
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    const limited = await throttle(req, THROTTLE_RULES.grievanceWrite, String(auth.authUserId || auth.userId));
    if (limited) return limited;

    const body = await req.json();
    const action = body.action || 'SUBMIT';
    const isAdminOrOps = auth.isOperations || auth.isCompliance || auth.role === 'ADMIN';

    // Action: RESOLVE
    if (action === 'RESOLVE') {
      if (!isAdminOrOps) {
        return NextResponse.json(
          { success: false, error: 'Access Denied: Only Grievance Redressal Officers can resolve complaints.' },
          { status: 403 }
        );
      }

      const ticketId = body.ticketId;
      const resolution = body.resolutionSummary;
      if (!ticketId || !resolution || !resolution.trim()) {
        return NextResponse.json(
          { success: false, error: 'ticketId and resolutionSummary are mandatory for resolution.' },
          { status: 400 }
        );
      }

      const groUserId = Number(auth.userId);

      await GrievanceRedressalService.resolveTicket(ticketId, resolution.trim(), groUserId);
      return NextResponse.json({
        success: true,
        message: `Ticket ${ticketId} resolved successfully.`,
      });
    }

    // Action: REOPEN (Phase 89 A9: customer or staff reopens a RESOLVED ticket without creating a duplicate)
    if (action === 'REOPEN') {
      const ticketId = String(body.ticketId || '').trim();
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!ticketId || reason.length < 10) {
        return NextResponse.json(
          { success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: Provide the ticket ID and explain why it should be reopened (at least 10 characters).' },
          { status: 400 }
        );
      }
      const db = await PostgresConnectionManager.getClient();
      const tRes = await db.query<any>(`SELECT * FROM grievance_tickets WHERE id = $1;`, [ticketId]);
      if (tRes.rows.length === 0) {
        return NextResponse.json({ success: false, code: 'NOT_FOUND', error: 'Grievance ticket not found.' }, { status: 404 });
      }
      const ticket = tRes.rows[0];
      if (!isAdminOrOps && Number(ticket.participant_id) !== Number(auth.userId)) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN', error: 'Forbidden: you can only reopen your own complaint.' },
          { status: 403 }
        );
      }
      if (ticket.status !== 'RESOLVED') {
        return NextResponse.json(
          { success: false, code: 'INVALID_STATUS_TRANSITION', error: `Only a RESOLVED complaint can be reopened (current status: ${ticket.status}).` },
          { status: 400 }
        );
      }
      const updated = await db.query<any>(
        `UPDATE grievance_tickets
         SET status = 'REOPENED',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING *;`,
        [ticketId]
      );
      await db.query(
        `INSERT INTO grievance_messages (ticket_id, sender_auth_user_id, sender_role, sender_kind, message_text)
         VALUES ($1, $2, $3, $4, $5);`,
        [ticketId, auth.authUserId || null, auth.role, isAdminOrOps ? 'STAFF' : 'CUSTOMER', `[Reopened] ${reason}`]
      );
      return NextResponse.json({
        success: true,
        message: `Complaint ${ticket.ticket_number || ticketId} reopened.`,
        ticket: updated.rows[0],
      });
    }

    // Action: SUBMIT
    // BOLA/IDOR check: customers can only submit complaints under their own participant ID
    let participantId = Number(auth.userId);
    if (body.participantId && !isAdminOrOps && Number(body.participantId) !== Number(auth.userId)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: BOLA/IDOR violation. Cannot submit grievance under another customer ID.' },
        { status: 403 }
      );
    }
    if (body.participantId && isAdminOrOps) {
      participantId = Number(body.participantId);
    }

    const category = (body.category || 'OTHER') as GrievanceCategory;
    // UX audit (Phase 66): a complaint must be in the customer's own words — never invented defaults.
    const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (!subject || description.length < 10) {
      return NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: 'VALIDATION_ERROR: Add a short subject and describe your complaint in at least 10 characters.' },
        { status: 400 }
      );
    }
    const priority = body.priority || 'NORMAL';

    // Idempotency check: check if an identical open ticket was created in the last 60 seconds
    const db = await PostgresConnectionManager.getClient();
    const existingRes = await db.query(
      `SELECT * FROM grievance_tickets
       WHERE participant_id = $1 AND category = $2 AND subject = $3
         AND created_at > (CURRENT_TIMESTAMP - INTERVAL '60 seconds')
       LIMIT 1;`,
      [participantId, category, subject]
    );

    if (existingRes.rows.length > 0) {
      const existing = existingRes.rows[0];
      return NextResponse.json({
        success: true,
        message: `Existing grievance ticket returned (idempotency): ${existing.ticket_number}`,
        ticket: existing,
      });
    }

    const ticket = await GrievanceRedressalService.submitTicket({
      participantId,
      category,
      subject,
      description,
      priority,
    });

    StructuredLogger.audit('GRIEVANCE_SUBMITTED', String(auth.authUserId || auth.userId), `grievance:${ticket.id}`, 'SUCCESS', {
      ticketNumber: ticket.ticketNumber,
      category,
      priority,
    });

    return NextResponse.json({
      success: true,
      message: `Grievance ticket created: ${ticket.ticketNumber}`,
      ticket,
    });
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('CSRF_') || msg.includes('Authentication Required')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message) }, { status: 400 });
  }
}
