import { NextRequest, NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { PostgresConnectionManager } from '@/db/client';
import { loadIncomeStates, type IncomeState } from '@/lib/income/income-state';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const LIST: ListSpec = {
  meta: LISTS.tasks,
  select: `mrt.id, mrt.application_id, mrt.assigned_to, mrt.status,
           mrt.credit_analyst_notes AS maker_notes, mrt.manager_override_notes AS checker_notes,
           mrt.created_at, mrt.resolved_at,
           la.requested_amount_paise, la.requested_tenure_months, la.loan_purpose, la.borrower_id,
           ue.total_credit_score AS score, ue.assigned_risk_grade AS risk_grade, ue.decision AS recommendation,
           ue.adverse_reasons, ue.knockout_codes AS triggered_knockouts,
           bp.calculated_foir_bps, bp.bureau_score, bp.employment_type`,
  from: `manual_review_tasks mrt
         JOIN loan_applications la ON mrt.application_id = la.id
         LEFT JOIN LATERAL (SELECT * FROM underwriting_evaluations x WHERE x.application_id = la.id ORDER BY (x.id = mrt.evaluation_id) DESC, x.id DESC LIMIT 1) ue ON TRUE
         LEFT JOIN borrower_profiles bp ON la.borrower_id = bp.participant_id`,
  search: ['mrt.id', 'mrt.application_id', 'la.borrower_id'],
  // Open: still waiting for a decision. Done: decided.
  filters: { status: 'mrt.status', state: (v) => (v === 'DONE' ? 'mrt.resolved_at IS NOT NULL' : 'mrt.resolved_at IS NULL') },
  ids: { borrower: 'la.borrower_id' },
  date: { sql: 'mrt.created_at', type: 'timestamp' },
  sorts: { waiting: '(mrt.resolved_at IS NOT NULL)', raised: 'mrt.created_at', amount: 'la.requested_amount_paise' },
  thenBy: 'mrt.created_at DESC',
  tie: 'mrt.id',
  map: async (rows, { db }) => {
    const incomes = await loadIncomeStates(db, rows.map((r) => r.borrower_id));
    return rows.map((r) => toTask(r, incomes.get(String(r.borrower_id))));
  },
  csv: [
    ['Task', (r) => r.id], ['Application', (r) => r.applicationId], ['Borrower number', (r) => r.borrowerId], ['Amount (rupees)', (r) => csvRupees(r.requestedAmountPaise)],
    ['Months', (r) => r.tenureMonths], ['Purpose', (r) => r.purpose], ['Score', (r) => r.score], ['Grade', (r) => r.riskGrade], ['Engine suggestion', (r) => r.recommendation],
    ['Status', (r) => r.status], ['Raised', (r) => indiaDate(r.createdAt)], ['Decided', (r) => indiaDate(r.resolvedAt)],
  ],
};

function toTask(r: any, income?: IncomeState) {
  const incomePaise = income?.verifiedPaise ?? income?.declaredPaise ?? null;
  return {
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
    monthlyIncomePaise: incomePaise === null ? null : incomePaise.toString(),
    monthlyIncome: incomePaise === null ? null : Number(incomePaise) / 100,
    incomeChecked: Boolean(income?.verified),
    foirPercentage: r.calculated_foir_bps ? r.calculated_foir_bps / 100 : null,
    bureauScore: r.bureau_score,
    employmentType: r.employment_type,
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const db = await PostgresConnectionManager.getClient();
    return await listResponse({ req, auth, db, spec: LIST, json: (list) => ({ tasks: list.rows }) });
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(err);
    }
    return NextResponse.json({ success: false, error: redactInternal(err.message), tasks: [] }, { status: 500 });
  }
}
