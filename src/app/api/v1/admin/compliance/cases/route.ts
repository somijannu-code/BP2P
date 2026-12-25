import { NextRequest, NextResponse } from 'next/server';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
import { RBACGuard } from '@/lib/auth/rbac';
import { PostgresConnectionManager } from '@/db/client';
import { inTx } from '@/lib/staff/tx';
import { assertMayActOnCase, MakerCheckerEngine, refuseSanctionsHere, seesSanctionsCases } from '@/lib/compliance/maker-checker';
import { maskIndianMobile } from '@/lib/validation/indian-mobile';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    if (!auth.isOperations && !auth.isCompliance) {
      throw new Error("Access Denied: Compliance queue is restricted to authorized personnel.");
    }

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get('status');
    const priorityFilter = searchParams.get('priority');

    const db = await PostgresConnectionManager.getClient();

    let query = `
      SELECT 
        c.*,
        p.mobile_number,
        p.email,
        p.participant_type
      FROM compliance_cases c
      JOIN participants p ON c.participant_id = p.id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (!seesSanctionsCases(auth.role)) query += ` AND c.case_type <> 'SANCTIONS_POTENTIAL_MATCH'`;

    if (statusFilter) {
      params.push(statusFilter);
      query += ` AND c.status = $${params.length}`;
    }
    if (priorityFilter) {
      params.push(priorityFilter);
      query += ` AND c.priority = $${params.length}`;
    }

    query += ` ORDER BY CASE c.priority WHEN 'CRITICAL' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END, c.created_at DESC LIMIT 500;`;

    const res = await db.query(query, params);
    const maskedCases = res.rows.map((row: any) => ({
      ...row,
      mobile_number: maskIndianMobile(row.mobile_number),
    }));

    return NextResponse.json({
      success: true,
      count: maskedCases.length,
      cases: maskedCases,
    });
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    RBACGuard.requireAuthenticated(auth);
    RBACGuard.requireCsrfForCookieMutation(req, auth);
    if (!auth.isOperations && !auth.isCompliance) {
      throw new Error("Access Denied: Compliance actions restricted to compliance personnel.");
    }

    const body = await req.json();
    const action = body.action; // 'ASSIGN' | 'RECOMMEND'
    const caseId = body.caseId;
    await assertMayActOnCase(await PostgresConnectionManager.getClient(), caseId, auth.role);
    // Security: Always derive acting staff identity from verified session, never trust body.makerUserId
    const sessionActorId = auth.authUserId || Number(auth.userId);
    if (!sessionActorId || isNaN(sessionActorId)) {
      throw new Error('Authentication Required: Verified staff identity missing.');
    }
    const assigneeUserId = action === 'ASSIGN' && body.assigneeUserId ? Number(body.assigneeUserId) : sessionActorId;

    if (action === 'ASSIGN') {
      await MakerCheckerEngine.assignCase(caseId, assigneeUserId);
      return NextResponse.json({
        success: true,
        message: `Case ${caseId} assigned to staff user ${assigneeUserId}.`,
      });
    }

    if (action === 'RECOMMEND') {
      await refuseSanctionsHere(await PostgresConnectionManager.getClient(), caseId);
      const recommendation = body.recommendation; // 'APPROVE' | 'REJECT' | 'REQUEST_MORE_DOCS'
      const notes = reviewNoteText(body.notes);
      const noteError = missingReviewNoteResponse(notes);
      if (noteError) return noteError;
      await inTx((tx) => MakerCheckerEngine.submitMakerRecommendation(caseId, sessionActorId, recommendation, notes, tx));
      return NextResponse.json({
        success: true,
        message: `Maker recommendation '${recommendation}' submitted for case ${caseId}.`,
      });
    }

    return NextResponse.json({ success: false, error: `Invalid action: ${action}` }, { status: 400 });
  } catch (err: any) {
    const changed = /^(CASE_CHANGED|USE_RESCREENING): (.*)$/.exec(String(err?.message || ''));
    if (changed) return NextResponse.json({ success: false, code: changed[1], error: changed[2] }, { status: 409 });
    return RBACGuard.handleAuthError(err);
  }
}
