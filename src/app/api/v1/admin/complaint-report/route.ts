// GET  /api/v1/admin/complaint-report?from=YYYY-MM-DD&to=YYYY-MM-DD — Phase 91: the Board's complaints report (RBI
//      P2P Directions 2025, paras 49 and 51). Counts and times only.
// POST /api/v1/admin/complaint-report — { kind: 'FAIR_PRACTICES', from, to, note } or
//      { kind: 'BOARD_REVIEW', from, to, meetingDate, meetingReference, note? }. ADMIN or COMPLIANCE.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { caseErrorResponse, NO_STORE } from '@/lib/cases/http';
import { addBoardNote, buildComplaintReport, listBoardNotes, reportPeriod, REPORT_WRITER_ROLES } from '@/lib/compliance/complaint-report';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE', 'GRO', 'AUDITOR']);
    const period = reportPeriod(req.nextUrl.searchParams.get('from'), req.nextUrl.searchParams.get('to'));
    const db = await PostgresConnectionManager.getClient();
    const [report, notes] = await Promise.all([buildComplaintReport(db, period), listBoardNotes(db, period, staffActor(req, auth).userId)]);
    return NextResponse.json({ success: true, report, notes, canWrite: (REPORT_WRITER_ROLES as readonly string[]).includes(auth.role) && report.schemaReady }, { headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    requireExactRole(auth, ['ADMIN', 'COMPLIANCE']);
    const b = await req.json().catch(() => ({}));
    await addBoardNote({ actor: staffActor(req, auth), kind: String(b?.kind || ''), from: b?.from, to: b?.to, note: b?.note, meetingDate: b?.meetingDate, meetingReference: b?.meetingReference });
    return NextResponse.json({ success: true }, { status: 201, headers: NO_STORE });
  } catch (err) {
    return caseErrorResponse(err);
  }
}
