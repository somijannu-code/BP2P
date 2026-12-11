// =============================================================================
// Phase 21 Workstream G: Underwriting Operations Workspace API
// GET  /api/v1/admin/underwriting -> Submitted loan request queue, FOIR, underwriting assessments
// POST /api/v1/admin/underwriting -> Controlled workflow transitions via BorrowerLoanRequestService
// =============================================================================

import { redactInternal } from '@/lib/http/safe-error';
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { BorrowerLoanRequestService } from '@/lib/loan-request/service';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';

export const dynamic = 'force-dynamic';

function serializeBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  );
}

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_UNDERWRITING_QUEUE');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const status = sp.get('status')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (status) {
      params.push(status);
      conditions.push(`lr.status = $${params.length}`);
    }
    const whereClause = conditions.join(' AND ');

    const [countRes, queueRes, assessmentsRes] = await Promise.all([
      db.query<any>(`SELECT COUNT(*)::int AS total FROM borrower_loan_requests lr WHERE ${whereClause};`, params),
      db.query<any>(
        `SELECT lr.id, lr.reference_number, lr.borrower_id, lr.auth_user_id, lr.requested_amount_paise,
                lr.requested_tenure_months, lr.loan_purpose, lr.status, lr.maker_recommendation,
                lr.maker_user_id, lr.checker_decision, lr.checker_user_id, lr.decision_reason,
                lr.created_at, lr.updated_at,
                bp.employment_type, bp.verified_monthly_income_paise, bp.bureau_score, bp.calculated_foir_bps,
                i.full_legal_name, i.pan_masked
         FROM borrower_loan_requests lr
         LEFT JOIN borrower_profiles bp ON bp.participant_id = lr.borrower_id
         LEFT JOIN identity_records i ON i.participant_id = lr.borrower_id
         WHERE ${whereClause}
         ORDER BY CASE WHEN lr.status IN ('SUBMITTED', 'UNDER_REVIEW', 'MAKER_RECOMMENDED', 'INFO_REQUESTED') THEN 1 ELSE 2 END, lr.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
        [...params, limit, offset]
      ),
      db.query<any>(
        `SELECT id, application_id, policy_version_id, total_verified_monthly_income_paise,
                existing_monthly_debt_obligations_paise, indicative_proposed_monthly_emi_paise,
                dti_ratio_bps, post_loan_dti_ratio_bps, risk_classification, internal_score, score_label, created_at
         FROM underwriting_assessments
         ORDER BY created_at DESC LIMIT 25;`
      ),
    ]);

    return NextResponse.json(
      serializeBigInt({
        success: true,
        underwritingModelNotice:
          'Rule evaluations and internal credit scores reflect automated sandbox policy evaluation, strictly distinct from human underwriting approval and official CIC bureau scores.',
        pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
        queue: queueRes.rows,
        recentAssessments: assessmentsRes.rows,
      })
    );
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'PERFORM_UNDERWRITING_REVIEW');
    const actorId = auth.authUserId || Number(auth.userId);
    const body = await req.json().catch(() => ({}));
    const loanRequestId = String(body.loanRequestId || '').trim();
    const action = String(body.action || '').toUpperCase();
    const notes = String(body.notes || '').trim();
    const reason = String(body.reason || '').trim();

    if (!loanRequestId) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: loanRequestId is required.' },
        { status: 400 }
      );
    }

    if (action === 'START_REVIEW') {
      const updated = await BorrowerLoanRequestService.startOperationsReview(loanRequestId, actorId, auth.role);
      await recordAdminAuditEvent({
        auth,
        actionType: 'UNDERWRITING_REVIEW_STARTED',
        targetEntityType: 'BORROWER_LOAN_REQUEST',
        targetEntityId: loanRequestId,
      });
      return NextResponse.json({ success: true, loanRequest: serializeBigInt(updated) });
    }

    if (action === 'MAKER_RECOMMENDATION') {
      const recommendation = String(body.recommendation || '').toUpperCase();
      if (!['APPROVE_RECOMMENDATION', 'DECLINE_RECOMMENDATION', 'REQUEST_MORE_INFORMATION', 'RETURN_TO_BORROWER'].includes(recommendation)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: Invalid recommendation value.' },
          { status: 400 }
        );
      }
      const updated = await BorrowerLoanRequestService.submitMakerRecommendation({
        loanRequestId,
        makerUserId: actorId,
        makerRole: auth.role,
        recommendation: recommendation as any,
        notes: notes || 'Underwriting review recommendation recorded.',
        requestedItems: body.requestedItems,
        returnReason: reason || undefined,
      });
      await recordAdminAuditEvent({
        auth,
        actionType: 'UNDERWRITING_MAKER_RECOMMENDATION',
        targetEntityType: 'BORROWER_LOAN_REQUEST',
        targetEntityId: loanRequestId,
        details: { recommendation },
      });
      return NextResponse.json({ success: true, loanRequest: serializeBigInt(updated) });
    }

    if (action === 'CHECKER_DECISION') {
      if (!['ADMIN', 'OPERATIONS_CHECKER', 'UNDERWRITER'].includes(auth.role)) {
        return NextResponse.json(
          { success: false, code: 'FORBIDDEN_ADMIN_ACTION', error: `ADMIN_RBAC_DENIED: Role '${auth.role}' cannot issue final underwriting checker decisions.` },
          { status: 403 }
        );
      }
      const decision = String(body.decision || '').toUpperCase();
      if (!['APPROVE_FOR_NEXT_STAGE', 'REJECT'].includes(decision)) {
        return NextResponse.json(
          { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: decision must be APPROVE_FOR_NEXT_STAGE or REJECT.' },
          { status: 400 }
        );
      }
      const updated = await BorrowerLoanRequestService.submitCheckerDecision({
        loanRequestId,
        checkerUserId: actorId,
        checkerRole: auth.role,
        decision: decision as any,
        notes: notes || 'Underwriting checker decision recorded.',
        decisionReason: reason || 'Underwriting evaluation finalized.',
      });
      await recordAdminAuditEvent({
        auth,
        actionType: 'UNDERWRITING_CHECKER_DECISION',
        targetEntityType: 'BORROWER_LOAN_REQUEST',
        targetEntityId: loanRequestId,
        details: { decision },
      });
      return NextResponse.json({ success: true, loanRequest: serializeBigInt(updated) });
    }

    return NextResponse.json(
      { success: false, code: 'INVALID_ACTION', error: 'INVALID_ACTION: Must be START_REVIEW, MAKER_RECOMMENDATION, or CHECKER_DECISION.' },
      { status: 400 }
    );
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (msg.includes('ANTI_SELF_REVIEW_VIOLATION') || msg.includes('DUAL_CONTROL_VIOLATION') || msg.includes('SEGREGATION_OF_DUTIES_VIOLATION')) {
      return NextResponse.json({ success: false, code: 'SEGREGATION_OF_DUTIES_VIOLATION', error: redactInternal(msg) }, { status: 403 });
    }
    return AdminRbacService.handleError(err);
  }
}
