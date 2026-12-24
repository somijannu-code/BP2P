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
import { loadIncomeStates } from '@/lib/income/income-state';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

// Maker and checker write their own reason; the server never substitutes a canned note.
const MIN_REVIEW_NOTE = 10;
function missingReviewNote(notes: string) {
  return notes.length < MIN_REVIEW_NOTE
    ? NextResponse.json(
        { success: false, code: 'VALIDATION_ERROR', error: `VALIDATION_ERROR: Write the reason for your decision in your own words (at least ${MIN_REVIEW_NOTE} characters).` },
        { status: 400 }
      )
    : null;
}

function serializeBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  );
}

const LIST: ListSpec = {
  meta: LISTS.underwriting,
  select: `lr.id, lr.reference_number, lr.borrower_id, lr.auth_user_id, lr.requested_amount_paise,
           lr.requested_tenure_months, lr.loan_purpose, lr.status, lr.maker_recommendation,
           lr.maker_user_id, lr.checker_decision, lr.checker_user_id, lr.decision_reason,
           lr.created_at, lr.updated_at,
           COALESCE(lr.borrower_id, u.participant_id) AS borrower_participant_id,
           bp.employment_type, bp.bureau_score,
           COALESCE(ua.post_loan_dti_ratio_bps, bp.calculated_foir_bps) AS calculated_foir_bps,
           ua.recommendation AS assessment_recommendation, ua.risk_classification,
           COALESCE(NULLIF(i.full_legal_name, ''),
                    NULLIF(btrim(concat_ws(' ', cp.first_name, cp.middle_name, cp.last_name)), '')) AS full_legal_name,
           i.pan_masked`,
  from: `borrower_loan_requests lr
         LEFT JOIN auth_users u ON u.id = lr.auth_user_id
         LEFT JOIN borrower_profiles bp ON bp.participant_id = COALESCE(lr.borrower_id, u.participant_id)
         LEFT JOIN underwriting_assessments ua ON ua.id = lr.underwriting_assessment_id
         LEFT JOIN identity_records i ON i.participant_id = COALESCE(lr.borrower_id, u.participant_id)
         LEFT JOIN customer_profiles cp ON cp.participant_id = COALESCE(lr.borrower_id, u.participant_id)`,
  search: ['lr.reference_number', 'lr.id', 'COALESCE(lr.borrower_id, u.participant_id)', CUSTOMER_NAME, 'lr.loan_purpose'],
  filters: { status: 'lr.status' },
  ids: { borrower: 'COALESCE(lr.borrower_id, u.participant_id)' },
  date: { sql: 'lr.created_at', type: 'timestamp' },
  sorts: {
    waiting: `CASE WHEN lr.status IN ('SUBMITTED', 'RESUBMITTED', 'UNDER_OPERATIONS_REVIEW') THEN 1
                   WHEN lr.status IN ('ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER') THEN 2 ELSE 3 END`,
    created: 'lr.created_at', amount: 'lr.requested_amount_paise',
  },
  thenBy: 'lr.created_at DESC',
  tie: 'lr.id',
  map: async (rows, { db }) => {
    const incomes = await loadIncomeStates(db, rows.map((r) => r.borrower_participant_id));
    return rows.map((r) => {
      const s = incomes.get(String(r.borrower_participant_id));
      return { ...r, income: { checked: Boolean(s?.verified), amountPaise: (s?.verifiedPaise ?? s?.declaredPaise ?? null)?.toString() ?? null } };
    });
  },
  csv: [
    ['Reference', (r) => r.reference_number], ['Borrower number', (r) => r.borrower_participant_id], ['Borrower', (r) => r.full_legal_name], ['PAN (masked)', (r) => r.pan_masked],
    ['Amount (rupees)', (r) => csvRupees(r.requested_amount_paise)], ['Months', (r) => r.requested_tenure_months], ['Purpose', (r) => r.loan_purpose],
    ['Monthly income (rupees)', (r) => csvRupees(r.income.amountPaise)], ['Income', (r) => (r.income.checked ? 'Checked by staff' : r.income.amountPaise ? 'Declared, not checked' : 'Not given')],
    ['Policy check', (r) => r.assessment_recommendation], ['Status', (r) => r.status], ['Created', (r) => indiaDate(r.created_at)],
  ],
};

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_UNDERWRITING_QUEUE');
    const db = await PostgresConnectionManager.getClient();
    return await listResponse({
      req, auth, db, spec: LIST,
      json: async (list) => ({
        underwritingModelNotice:
          'Rule evaluations and internal credit scores reflect automated sandbox policy evaluation, strictly distinct from human underwriting approval and official CIC bureau scores.',
        queue: list.rows,
      }),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

async function canPerformReview(req: NextRequest): Promise<boolean> {
  try {
    await AdminRbacService.authorize(req, 'PERFORM_UNDERWRITING_REVIEW', { isMutation: false });
    return true;
  } catch {
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '').toUpperCase();
    // The checker decision has its own permission (held by OPERATIONS_CHECKER); starting a review
    // and the maker recommendation need PERFORM_UNDERWRITING_REVIEW.
    const auth = await AdminRbacService.authorize(
      req,
      action === 'CHECKER_DECISION' && !(await canPerformReview(req)) ? 'DECIDE_UNDERWRITING_CHECKER' : 'PERFORM_UNDERWRITING_REVIEW'
    );
    const actorId = auth.authUserId || Number(auth.userId);
    const loanRequestId = String(body.loanRequestId || '').trim();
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
      const makerNoteError = missingReviewNote(notes);
      if (makerNoteError) return makerNoteError;
      const updated = await BorrowerLoanRequestService.submitMakerRecommendation({
        loanRequestId,
        makerUserId: actorId,
        makerRole: auth.role,
        recommendation: recommendation as any,
        notes,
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
      const checkerNoteError = missingReviewNote(notes);
      if (checkerNoteError) return checkerNoteError;
      const updated = await BorrowerLoanRequestService.submitCheckerDecision({
        loanRequestId,
        checkerUserId: actorId,
        checkerRole: auth.role,
        decision: decision as any,
        notes,
        decisionReason: reason || notes,
        incomeExceptionReason: String(body.incomeExceptionReason || '').trim() || undefined,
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
    if (msg.startsWith('INCOME_NOT_CHECKED:')) {
      return NextResponse.json({ success: false, code: 'INCOME_NOT_CHECKED', error: redactInternal(msg.replace(/^INCOME_NOT_CHECKED:\s*/, '')) }, { status: 409 });
    }
    if (msg.includes('ANTI_SELF_REVIEW_VIOLATION') || msg.includes('DUAL_CONTROL_VIOLATION') || msg.includes('SEGREGATION_OF_DUTIES_VIOLATION')) {
      return NextResponse.json({ success: false, code: 'SEGREGATION_OF_DUTIES_VIOLATION', error: redactInternal(msg) }, { status: 403 });
    }
    return AdminRbacService.handleError(err);
  }
}
