// Phase 90: everything staff need to decide one loan request, in one read. Read only.
import type { DatabaseClient } from '@/db/client';
import { IncomeCheckService, reviewDocuments } from '@/lib/income/income-check-service';
import { INCOME_CHECK_VALID_DAYS, incomeStateJson, loadIncomeException, loadIncomeState } from '@/lib/income/income-state';
import { UnderwritingService } from './service';
import { plainRecommendation, plainRules } from './rule-plain';

const iso = (v: unknown) => (v ? new Date(v as any).toISOString() : null);
const paise = (v: unknown) => (v === null || v === undefined ? null : String(v));

export async function loadUnderwritingRequest(db: DatabaseClient, requestId: string, viewer: { userId: number; canSeeDocuments: boolean }) {
  const lr = (await db.query(
    `SELECT lr.*, COALESCE(lr.borrower_id, u.participant_id) AS participant_id,
            COALESCE(NULLIF(i.full_legal_name, ''), NULLIF(btrim(concat_ws(' ', cp.first_name, cp.middle_name, cp.last_name)), '')) AS full_name,
            i.pan_masked, mk.display_name AS maker_name, ck.display_name AS checker_name,
            (SELECT status FROM customer_onboarding_applications o WHERE o.participant_id = COALESCE(lr.borrower_id, u.participant_id) ORDER BY o.created_at DESC LIMIT 1) AS kyc_status
       FROM borrower_loan_requests lr
       JOIN auth_users u ON u.id = lr.auth_user_id
       LEFT JOIN LATERAL (SELECT full_legal_name, pan_masked FROM identity_records x WHERE x.participant_id = COALESCE(lr.borrower_id, u.participant_id) ORDER BY x.id DESC LIMIT 1) i ON TRUE
       LEFT JOIN customer_profiles cp ON cp.participant_id = COALESCE(lr.borrower_id, u.participant_id)
       LEFT JOIN auth_users mk ON mk.id = lr.maker_user_id
       LEFT JOIN auth_users ck ON ck.id = lr.checker_user_id
      WHERE lr.id = $1;`, [requestId])).rows[0];
  if (!lr) return null;
  const authUserId = Number(lr.auth_user_id);
  const participantId = lr.participant_id ? String(lr.participant_id) : null;

  const [profile, income, checks, exception, assessments, events, docs] = await Promise.all([
    UnderwritingService.getFinancialProfile(authUserId, db),
    loadIncomeState(db, participantId),
    participantId ? IncomeCheckService.history(db, participantId) : Promise.resolve([]),
    loadIncomeException(db, requestId),
    db.query(
      `SELECT * FROM underwriting_assessments WHERE id = $1 OR ($1::uuid IS NULL AND auth_user_id = $2 AND is_latest = TRUE) ORDER BY created_at DESC LIMIT 1;`,
      [lr.underwriting_assessment_id || null, authUserId]),
    db.query(
      `SELECT e.id, e.event_type, e.actor_role, e.notes, e.created_at, a.display_name FROM loan_request_lifecycle_events e
         LEFT JOIN auth_users a ON a.id = e.actor_user_id WHERE e.loan_request_id = $1 ORDER BY e.created_at DESC LIMIT 100;`, [requestId]),
    viewer.canSeeDocuments && participantId ? reviewDocuments(db, viewer.userId, participantId) : Promise.resolve([]),
  ]);
  const a = assessments.rows[0];
  const json = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v ?? []);

  return {
    request: {
      id: String(lr.id), reference: lr.reference_number, status: String(lr.status), amountPaise: String(lr.requested_amount_paise), tenureMonths: Number(lr.requested_tenure_months),
      purpose: lr.loan_purpose, description: lr.loan_description || null, preferredEmiDay: lr.preferred_emi_day ?? null, submittedAt: iso(lr.submitted_at), createdAt: iso(lr.created_at),
      borrowerReply: lr.information_provided_response || null,
      maker: lr.maker_user_id ? { userId: Number(lr.maker_user_id), name: lr.maker_name || null, recommendation: lr.maker_recommendation, note: lr.maker_notes, at: iso(lr.maker_submitted_at) } : null,
      checker: lr.checker_user_id ? { userId: Number(lr.checker_user_id), name: lr.checker_name || null, decision: lr.checker_decision, note: lr.checker_notes, at: iso(lr.checker_decided_at) } : null,
      incomeException: exception ? { reason: exception.reason, on: exception.on, declaredPaise: paise(exception.declaredPaise) } : null,
      isOwn: authUserId === viewer.userId,
    },
    borrower: {
      participantId, name: lr.full_name || null, panMasked: lr.pan_masked || null, kycStatus: lr.kyc_status || null,
      work: profile?.employmentType ?? null, employer: profile?.employerName ?? null, monthsAtWork: profile?.employmentDurationMonths ?? null,
      householdCostsPaise: profile ? String(profile.monthlyHouseholdExpensesPaise + profile.monthlyRentOrMortgagePaise + profile.monthlyOtherExpensesPaise) : null,
      dependents: profile?.dependentsCount ?? null,
    },
    income: { ...(incomeStateJson(income) ?? { schemaReady: true, declaredPaise: null, verified: false, verifiedPaise: null, outOfDate: null, outOfDateText: null, check: null }), checks, validDays: INCOME_CHECK_VALID_DAYS },
    documentsHidden: !viewer.canSeeDocuments,
    documents: docs,
    emis: {
      loans: (profile?.liabilities ?? []).map((l) => ({ id: l.id ?? null, lender: l.lenderName, type: l.liabilityType, monthlyEmiPaise: String(l.monthlyEmiPaise), outstandingPaise: String(l.outstandingPrincipalPaise), monthsLeft: l.remainingTenureMonths })),
      existingMonthlyPaise: paise(a?.existing_monthly_debt_obligations_paise), thisLoanMonthlyPaise: paise(a?.indicative_proposed_monthly_emi_paise),
      burdenNowBps: a ? Number(a.dti_ratio_bps) : null, burdenAfterBps: a ? Number(a.post_loan_dti_ratio_bps) : null,
      leftAfterPaise: paise(a?.post_loan_disposable_income_paise),
    },
    policyCheck: a
      ? {
          result: plainRecommendation(a.recommendation), code: a.recommendation, score: a.internal_score === null ? null : Number(a.internal_score), ranAt: iso(a.created_at), version: Number(a.assessment_version),
          usedCheckedIncome: BigInt(a.total_verified_monthly_income_paise) > 0n, rules: plainRules(json(a.rule_results)),
        }
      : null,
    history: events.rows.map((e) => ({ id: String(e.id), type: e.event_type, role: e.actor_role, name: e.display_name || null, note: e.notes || null, at: iso(e.created_at) })),
  };
}
