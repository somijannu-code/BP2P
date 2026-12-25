// =============================================================================
// Complaints register for staff (Phase 21; reworked in Phase 91).
// GET   /api/v1/admin/grievances?search&status&category&open=1&overdue=1&mine=1&sort=newest&page&limit
//       The list, most urgent first (nearest one-month limit), with counts. Permission VIEW_GRIEVANCES.
// PATCH /api/v1/admin/grievances { ticketId, status, resolutionSummary?, noteText? (staff only), reopenReason? (the customer sees it), assignToSelf? }
//       Moves a complaint on. MANAGE_GRIEVANCES (ESCALATE_GRIEVANCE to escalate). The customer is told.
// Messages, notes and assignment are at [id].
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { listComplaints, moveComplaint, sendComplaintNotice } from '@/lib/compliance/complaints';
import { ID_NUMBER_HINT, looksLikeIdNumber, MAX_SEARCH_LENGTH } from '@/lib/admin/lists/meta';
import { inTx, staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_GRIEVANCES');
    const db = await PostgresConnectionManager.getClient();
    const sp = req.nextUrl.searchParams;
    const int = (k: string, d: number) => Math.max(1, parseInt(sp.get(k) || String(d), 10) || d);
    const search = (sp.get('search') || '').trim().replace(/\s+/g, ' ');
    if (search.length > MAX_SEARCH_LENGTH) throw new Error(`INVALID_INPUT: Search text can be at most ${MAX_SEARCH_LENGTH} characters.`);
    if (search && looksLikeIdNumber(search)) throw new Error(`INVALID_INPUT: ${ID_NUMBER_HINT}`);
    const [list, gov] = await Promise.all([
      listComplaints(db, staffActor(req, auth).userId, {
        search: search || undefined, status: sp.get('status')?.trim() || undefined,
        category: sp.get('category')?.trim() || undefined,
        open: sp.get('open') === '1', overdue: sp.get('overdue') === '1', mine: sp.get('mine') === '1', newestFirst: sp.get('sort') === 'newest',
        page: int('page', 1), limit: Math.min(100, int('limit', 25)),
      }),
      db.query<any>(`SELECT config_status, designation, ombudsman_eligible, ombudsman_scheme_notes FROM grievance_governance_config WHERE id = 1;`),
    ]);
    return NextResponse.json({
      success: true,
      slaPolicy: {
        internalAcknowledgementTargetHours: 48,
        statutoryMaximumResolutionDays: 30,
        regulatoryReference: 'RBI NBFC-P2P Directions 2025 Paragraphs 51 & 53',
      },
      governanceConfig: gov.rows[0] || { config_status: 'PENDING_BOARD_APPOINTMENT' },
      ...list,
    }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const to = String(body.status || '').trim();
    const auth = await AdminRbacService.authorize(req, to.includes('ESCALATED') ? 'ESCALATE_GRIEVANCE' : 'MANAGE_GRIEVANCES');
    const ticketId = String(body.ticketId || '').trim();
    if (!ticketId) throw new Error('INVALID_INPUT: Choose a complaint.');
    // The officer writes the actual resolution for the customer (10+ characters); no canned text.
    if (to === 'RESOLVED' && String(body.resolutionSummary || '').trim().length < 10) {
      throw new Error('INVALID_INPUT: Write how the complaint was resolved, in your own words (at least 10 characters).');
    }
    const actor = { ...staffActor(req, auth), role: auth.role };
    const r = await inTx((tx) => moveComplaint(tx, {
      ticketId, to: to || undefined, actor, assignToSelf: Boolean(body.assignToSelf),
      resolutionSummary: body.resolutionSummary !== undefined ? String(body.resolutionSummary) : undefined,
      note: body.noteText !== undefined ? String(body.noteText) : undefined,
      reopenReason: body.reopenReason !== undefined ? String(body.reopenReason) : undefined,
    }));
    await sendComplaintNotice(await PostgresConnectionManager.getClient(), r.notice);
    return NextResponse.json({ success: true, ticket: r.ticket }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
