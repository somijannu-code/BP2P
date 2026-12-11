import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);

    const db = await PostgresConnectionManager.getClient();
    const query = `
      SELECT 
        mrt.id,
        mrt.application_id,
        mrt.assigned_to,
        mrt.status,
        mrt.credit_analyst_notes AS maker_notes,
        mrt.manager_override_notes AS checker_notes,
        mrt.created_at,
        mrt.resolved_at,
        la.requested_amount_paise,
        la.requested_tenure_months,
        la.loan_purpose,
        la.borrower_id,
        ue.total_credit_score AS score,
        ue.assigned_risk_grade AS risk_grade,
        ue.decision AS recommendation,
        ue.adverse_reasons,
        ue.knockout_codes AS triggered_knockouts,
        bp.verified_monthly_income_paise,
        bp.calculated_foir_bps,
        bp.bureau_score,
        bp.employment_type
      FROM manual_review_tasks mrt
      JOIN loan_applications la ON mrt.application_id = la.id
      LEFT JOIN underwriting_evaluations ue ON la.id = ue.application_id
      LEFT JOIN borrower_profiles bp ON la.borrower_id = bp.participant_id
      ORDER BY mrt.created_at DESC
      LIMIT 100;
    `;
    const res = await db.query(query);
    const tasks = res.rows.map((r: any) => ({
      id: r.id.toString(),
      applicationId: r.application_id.toString(),
      borrowerId: r.borrower_id.toString(),
      assignedTo: r.assigned_to,
      status: r.status,
      makerNotes: r.maker_notes,
      checkerNotes: r.checker_notes,
      createdAt: r.created_at,
      resolvedAt: r.resolved_at,
      requestedAmountPaise: r.requested_amount_paise ? r.requested_amount_paise.toString() : '0',
      requestedAmount: r.requested_amount_paise ? Number(r.requested_amount_paise) / 100 : 0,
      tenureMonths: r.requested_tenure_months,
      purpose: r.loan_purpose,
      score: r.score,
      riskGrade: r.risk_grade,
      recommendation: r.recommendation,
      adverseReasons: r.adverse_reasons,
      triggeredKnockouts: r.triggered_knockouts,
      dimensionScores: null,
      monthlyIncome: r.verified_monthly_income_paise ? Number(r.verified_monthly_income_paise) / 100 : 0,
      foirPercentage: r.calculated_foir_bps ? r.calculated_foir_bps / 100 : 0,
      bureauScore: r.bureau_score,
      employmentType: r.employment_type,
    }));

    return NextResponse.json({ success: true, tasks });
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message), tasks: [] }, { status: 500 });
  }
}
