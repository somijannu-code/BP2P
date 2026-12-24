// Phase 91: one complaint for staff.
// GET  — the complaint, its dates and who it can be assigned to. VIEW_GRIEVANCES.
// POST — { action: 'NOTE', note } | { action: 'ASSIGN', userId }. MANAGE_GRIEVANCES. The customer never sees either.
//        Messages, replies and files: /api/v1/compliance/grievances/[id]/messages and /attachments.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { addComplaintNote, assignComplaint, complaintHandlers, complaintsReady, customerTicket } from '@/lib/compliance/complaints';
import { complaintDeadline } from '@/lib/compliance/complaint-deadlines';
import { inTx, staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await AdminRbacService.authorize(req, 'VIEW_GRIEVANCES');
    const { userId } = staffActor(req, auth);
    const db = await PostgresConnectionManager.getClient();
    const t = (await db.query<any>(`SELECT * FROM grievance_tickets WHERE id::text = $1;`, [id])).rows[0];
    if (!t) throw new Error('NOT_FOUND: Complaint not found.');
    const canManage = AdminRbacService.hasPermission(auth, 'MANAGE_GRIEVANCES');
    return NextResponse.json({
      success: true,
      schemaReady: await complaintsReady(db),
      ticket: { ...customerTicket(t), assignedTo: t.gro_assigned_user_id ? String(t.gro_assigned_user_id) : null, deadline: complaintDeadline(t) },
      handlers: canManage ? await complaintHandlers(db, userId) : [],
      canManage,
    }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await AdminRbacService.authorize(req, 'MANAGE_GRIEVANCES');
    const actor = { ...staffActor(req, auth), role: auth.role };
    const fields = await req.json().catch(() => ({}));
    if (fields.action === 'NOTE') await inTx((tx) => addComplaintNote(tx, { ticketId: id, note: String(fields.note || ''), actor }));
    else if (fields.action === 'ASSIGN') await inTx((tx) => assignComplaint(tx, { ticketId: id, toUserId: String(fields.userId || ''), actor }));
    else throw new Error('VALIDATION_ERROR: Unknown action.');
    return NextResponse.json({ success: true }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
