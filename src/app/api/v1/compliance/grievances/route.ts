import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { GrievanceRedressalService, GrievanceCategory } from '@/lib/compliance/grievance';
import { PostgresConnectionManager } from '@/db/client';

export async function GET(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    const db = await PostgresConnectionManager.getClient();

    let query = 'SELECT * FROM grievance_tickets';
    const params: any[] = [];

    if (!auth.isOperations && !auth.isCompliance) {
      // Customer can only view their own tickets
      query += ' WHERE participant_id = $1';
      params.push(Number(auth.userId) || 1);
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
    const auth = RBACGuard.extractAuth(req);
    const body = await req.json();

    const action = body.action || 'SUBMIT';

    if (action === 'RESOLVE') {
      if (!auth.isOperations && !auth.isCompliance) {
        throw new Error("Access Denied: Only Grievance Redressal Officers can resolve complaints.");
      }
      const ticketId = body.ticketId;
      const resolution = body.resolutionSummary;
      const groUserId = Number(body.groUserId) || Number(auth.userId) || 501;

      await GrievanceRedressalService.resolveTicket(ticketId, resolution, groUserId);
      return NextResponse.json({
        success: true,
        message: `Ticket ${ticketId} resolved successfully.`,
      });
    }

    // Default: SUBMIT
    const participantId = Number(body.participantId) || Number(auth.userId) || 1;
    const category = (body.category || 'OTHER') as GrievanceCategory;
    const subject = body.subject || 'Service Inquiry';
    const description = body.description || 'Details regarding inquiry';
    const priority = body.priority || 'NORMAL';

    const ticket = await GrievanceRedressalService.submitTicket({
      participantId,
      category,
      subject,
      description,
      priority,
    });

    return NextResponse.json({
      success: true,
      message: `Grievance ticket created: ${ticket.ticketNumber}`,
      ticket,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 400 });
  }
}
