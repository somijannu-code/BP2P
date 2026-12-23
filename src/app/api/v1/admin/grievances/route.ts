// =============================================================================
// Phase 21 Workstream K: Institutional Grievance Register Admin API
// GET   /api/v1/admin/grievances -> Paginated grievance register + SLA status
// PATCH /api/v1/admin/grievances -> Controlled transition, GRO assignment, resolution notes
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { notify } from '@/lib/notifications/lifecycle';

export const dynamic = 'force-dynamic';

const ALLOWED_GRIEVANCE_TRANSITIONS: Record<string, string[]> = {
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

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_GRIEVANCES');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const status = sp.get('status')?.trim();
    const category = sp.get('category')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (status) {
      params.push(status);
      conditions.push(`gt.status = $${params.length}`);
    }
    if (category) {
      params.push(category);
      conditions.push(`gt.category = $${params.length}`);
    }
    const whereClause = conditions.join(' AND ');

    const [countRes, listRes, govRes] = await Promise.all([
      db.query<any>(`SELECT COUNT(*)::int AS total FROM grievance_tickets gt WHERE ${whereClause};`, params),
      db.query<any>(
        `SELECT gt.id, gt.ticket_number, gt.participant_id, gt.category, gt.subject, gt.description,
                gt.status, gt.priority, gt.gro_assigned_user_id, gt.resolution_summary,
                gt.acknowledgment_due_at, gt.resolution_due_at, gt.resolved_at, gt.created_at, gt.updated_at,
                p.participant_type, p.email
         FROM grievance_tickets gt
         JOIN participants p ON p.id = gt.participant_id
         WHERE ${whereClause}
         ORDER BY CASE gt.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 ELSE 3 END, gt.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
        [...params, limit, offset]
      ),
      db.query<any>(`SELECT config_status, designation, ombudsman_eligible, ombudsman_scheme_notes FROM grievance_governance_config WHERE id = 1;`),
    ]);

    return NextResponse.json({
      success: true,
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      slaPolicy: {
        internalAcknowledgementTargetHours: 48,
        statutoryMaximumResolutionDays: 30,
        regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraphs 51 & 53',
      },
      governanceConfig: govRes.rows[0] || { config_status: 'PENDING_BOARD_APPOINTMENT' },
      tickets: listRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const targetStatus = String(body.status || '').trim();
    const isEscalation = targetStatus.includes('ESCALATED');

    const auth = await AdminRbacService.authorize(
      req,
      isEscalation ? 'ESCALATE_GRIEVANCE' : 'MANAGE_GRIEVANCES'
    );
    const db = await PostgresConnectionManager.getClient();

    const ticketId = String(body.ticketId || '').trim();
    if (!ticketId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'ticketId is required.' },
        { status: 400 }
      );
    }

    const existingRes = await db.query<any>(`SELECT * FROM grievance_tickets WHERE id = $1;`, [ticketId]);
    if (existingRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'NOT_FOUND', error: 'Grievance ticket not found.' },
        { status: 404 }
      );
    }

    const current = existingRes.rows[0];
    const nextStatus = targetStatus || current.status;
    if (nextStatus !== current.status) {
      const allowed = ALLOWED_GRIEVANCE_TRANSITIONS[current.status] || [];
      if (!allowed.includes(nextStatus)) {
        return NextResponse.json(
          {
            success: false,
            code: 'INVALID_STATUS_TRANSITION',
            error: `Cannot transition grievance ticket from '${current.status}' to '${nextStatus}'.`,
          },
          { status: 400 }
        );
      }
    }

    const resolutionSummary = body.resolutionSummary !== undefined
      ? String(body.resolutionSummary).trim()
      : current.resolution_summary;

    // The officer writes the actual resolution for the customer (10+ characters); no canned text.
    if ((nextStatus === 'RESOLVED' || nextStatus === 'CLOSED') && String(resolutionSummary || '').trim().length < 10) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'Write how the complaint was resolved, in your own words (at least 10 characters).' },
        { status: 400 }
      );
    }

    const actorId = auth.authUserId || Number(auth.userId);
    const assignedGroId = body.assignToSelf ? actorId : current.gro_assigned_user_id;

    const updatedRes = await db.query<any>(
      `UPDATE grievance_tickets
       SET status = $1::text,
           gro_assigned_user_id = $2,
           resolution_summary = $3,
           resolved_at = CASE WHEN $1::text IN ('RESOLVED', 'CLOSED') AND resolved_at IS NULL THEN CURRENT_TIMESTAMP ELSE resolved_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING *;`,
      [nextStatus, assignedGroId, resolutionSummary, ticketId]
    );

    if (body.noteText && String(body.noteText).trim()) {
      await db.query(
        `INSERT INTO admin_operational_notes (entity_type, entity_id, author_auth_user_id, author_role, note_text)
         VALUES ('GRIEVANCE', $1, $2, $3, $4);`,
        [ticketId, actorId, auth.role, String(body.noteText).trim()]
      );
    }

    await recordAdminAuditEvent({
      auth,
      actionType: isEscalation ? 'GRIEVANCE_ESCALATED' : 'GRIEVANCE_UPDATED',
      targetEntityType: 'GRIEVANCE_TICKET',
      targetEntityId: ticketId,
      details: { previousStatus: current.status, newStatus: nextStatus, assignedGroId },
      client: db,
    });

    // Phase 89 (A9): Inform the customer when their complaint is acknowledged, resolved, or reopened.
    if (nextStatus !== current.status && current.participant_id) {
      const pRes = await db.query<{ participant_type: string }>(
        `SELECT participant_type FROM participants WHERE id = $1;`,
        [current.participant_id]
      );
      const isLender = String(pRes.rows[0]?.participant_type || '').includes('LENDER');
      const actionUrl = isLender ? '/lender/support' : '/borrower/support';
      const reference = current.ticket_number || `#${ticketId}`;
      if (nextStatus === 'RESOLVED' || nextStatus === 'CLOSED') {
        await notify('GRIEVANCE_RESOLVED', [current.participant_id], { entityKey: `grievance:${ticketId}:resolved:${updatedRes.rows[0].updated_at}`, reference, actionUrl }, db);
      } else if (nextStatus === 'REOPENED') {
        await notify('GRIEVANCE_REOPENED', [current.participant_id], { entityKey: `grievance:${ticketId}:reopened:${updatedRes.rows[0].updated_at}`, reference, actionUrl }, db);
      } else if (current.status === 'SUBMITTED' && (nextStatus === 'ACKNOWLEDGED' || nextStatus === 'IN_INVESTIGATION' || nextStatus === 'ESCALATED_TO_GRO')) {
        await notify('GRIEVANCE_ACKNOWLEDGED', [current.participant_id], { entityKey: `grievance:${ticketId}:acknowledged`, reference, actionUrl }, db);
      }
    }

    return NextResponse.json({ success: true, ticket: updatedRes.rows[0] });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
