// =============================================================================
// Phase 21 Workstream C: Executive Operations Dashboard API
// GET /api/v1/admin/overview -> Real SQL & canonical service counts with documented formulas
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { auditVisibleTo } from '@/lib/compliance/restricted-audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_EXECUTIVE_OVERVIEW');
    const db = await PostgresConnectionManager.getClient();

    const [
      participantsRes,
      kycPendingRes,
      underwritingPendingRes,
      listingsRes,
      commitmentsRes,
      readinessRes,
      agreementsRes,
      repaymentRes,
      grievanceRes,
      complianceRes,
      highRiskAuditRes,
    ] = await Promise.all([
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE participant_type = 'BORROWER')::int AS total_borrowers,
          COUNT(*) FILTER (WHERE participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER'))::int AS total_lenders
        FROM participants;
      `),
      db.query<any>(`
        SELECT
          (SELECT COUNT(*)::int FROM verification_cases WHERE status IN ('PENDING', 'SUBMITTED', 'PROCESSING', 'MANUAL_REVIEW', 'FAILED')) AS pending_verif_cases,
          (SELECT COUNT(*)::int FROM customer_onboarding_applications WHERE status IN ('KYC_PENDING', 'KYC_IN_PROGRESS', 'KYC_REVIEW_REQUIRED', 'EDD_PENDING', 'EDD_IN_PROGRESS')) AS pending_onboarding_apps;
      `),
      db.query<any>(`
        SELECT COUNT(*)::int AS pending_underwriting
        FROM borrower_loan_requests
        WHERE status IN ('SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED');
      `),
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active_listings,
          COUNT(*) FILTER (WHERE status = 'PENDING_LISTING_REVIEW')::int AS pending_listings,
          COUNT(*) FILTER (WHERE status = 'FULLY_FUNDED')::int AS fully_funded_listings,
          COALESCE(SUM(funded_principal_paise) FILTER (WHERE status IN ('ACTIVE', 'FULLY_FUNDED')), 0)::bigint AS total_funded_paise,
          COALESCE(SUM(remaining_principal_paise) FILTER (WHERE status = 'ACTIVE'), 0)::bigint AS total_remaining_paise
        FROM marketplace_listings;
      `),
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'PENDING_CONFIRMATION')::int AS pending_commitments,
          COUNT(*) FILTER (WHERE status = 'COMMITTED')::int AS confirmed_commitments,
          COALESCE(SUM(commitment_amount_paise) FILTER (WHERE status = 'PENDING_CONFIRMATION'), 0)::bigint AS pending_commitments_paise,
          COALESCE(SUM(commitment_amount_paise) FILTER (WHERE status = 'COMMITTED'), 0)::bigint AS confirmed_commitments_paise
        FROM lender_commitments;
      `),
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE readiness_status IN ('EVALUATING', 'FORMATION_BLOCKED') OR (readiness_status = 'FORMATION_READY' AND checker_decision IS NULL))::int AS pending_formation_readiness,
          COUNT(*) FILTER (WHERE readiness_status = 'FORMATION_READY' AND checker_decision = 'APPROVED')::int AS ready_for_agreement
        FROM loan_formation_readiness_evaluations;
      `),
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY'))::int AS active_or_ready_loans,
          COUNT(*) FILTER (WHERE status IN ('AGREEMENT_DRAFT', 'AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'))::int AS pending_agreements
        FROM p2p_loan_agreements;
      `),
      db.query<any>(`
        SELECT
          COALESCE(SUM(total_installment_paise) FILTER (WHERE status IN ('DUE', 'PARTIALLY_PAID') AND due_date >= CURRENT_DATE), 0)::bigint AS repayment_due_paise,
          COALESCE(SUM(outstanding_total_paise) FILTER (WHERE status = 'OVERDUE' OR (due_date < CURRENT_DATE AND status NOT IN ('PAID', 'SETTLED', 'CANCELLED'))), 0)::bigint AS overdue_repayments_paise,
          COUNT(*) FILTER (WHERE status = 'OVERDUE' OR (due_date < CURRENT_DATE AND status NOT IN ('PAID', 'SETTLED', 'CANCELLED')))::int AS overdue_installments_count
        FROM p2p_repayment_installments;
      `),
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION', 'REOPENED', 'ESCALATED_TO_GRO', 'ESCALATED_OMBUDSMAN', 'ESCALATED_TO_OMBUDSMAN'))::int AS open_grievances,
          COUNT(*) FILTER (WHERE status NOT IN ('RESOLVED', 'CLOSED') AND resolution_due_at < CURRENT_TIMESTAMP)::int AS breached_sla_grievances
        FROM grievance_tickets;
      `),
      db.query<any>(`
        SELECT
          COUNT(*) FILTER (WHERE status IN ('OPEN', 'IN_PROGRESS', 'PENDING_APPROVAL', 'BLOCKED'))::int AS pending_compliance_tasks,
          COUNT(*) FILTER (WHERE status = 'BLOCKED' OR formal_approval_status = 'PRODUCTION_BLOCKED')::int AS blocked_compliance_tasks
        FROM compliance_task_register;
      `),
      db.query<any>(`
        SELECT id, actor_id, actor_role, action_type, target_entity_type, target_entity_id, details, created_at
        FROM audit_events
        WHERE ${auditVisibleTo(auth.role)}
        ORDER BY created_at DESC
        LIMIT 8;
      `),
    ]);

    const pRow = participantsRes.rows[0] || {};
    const kycRow = kycPendingRes.rows[0] || {};
    const uwRow = underwritingPendingRes.rows[0] || {};
    const mktRow = listingsRes.rows[0] || {};
    const cmtRow = commitmentsRes.rows[0] || {};
    const rdyRow = readinessRes.rows[0] || {};
    const agrRow = agreementsRes.rows[0] || {};
    const repRow = repaymentRes.rows[0] || {};
    const grvRow = grievanceRes.rows[0] || {};
    const cmpRow = complianceRes.rows[0] || {};

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      environment: 'LOCAL_SANDBOX_PRE_REGISTRATION',
      actor: { role: auth.role, authUserId: auth.authUserId || auth.userId },
      metrics: {
        totalBorrowers: Number(pRow.total_borrowers || 0),
        totalLenders: Number(pRow.total_lenders || 0),
        pendingKycCases: Number(kycRow.pending_verif_cases || 0),
        pendingOnboardingKyc: Number(kycRow.pending_onboarding_apps || 0),
        pendingUnderwritingCases: Number(uwRow.pending_underwriting || 0),
        activeMarketplaceListings: Number(mktRow.active_listings || 0),
        pendingMarketplaceReviews: Number(mktRow.pending_listings || 0),
        fullyFundedListings: Number(mktRow.fully_funded_listings || 0),
        marketplaceFundedPaise: String(mktRow.total_funded_paise || '0'),
        marketplaceRemainingPaise: String(mktRow.total_remaining_paise || '0'),
        pendingLenderCommitments: Number(cmtRow.pending_commitments || 0),
        confirmedLenderCommitments: Number(cmtRow.confirmed_commitments || 0),
        pendingCommitmentsPaise: String(cmtRow.pending_commitments_paise || '0'),
        confirmedCommitmentsPaise: String(cmtRow.confirmed_commitments_paise || '0'),
        pendingFormationReadiness: Number(rdyRow.pending_formation_readiness || 0),
        readyForAgreementFormation: Number(rdyRow.ready_for_agreement || 0),
        activeLoansCount: Number(agrRow.active_or_ready_loans || 0),
        pendingAgreementsCount: Number(agrRow.pending_agreements || 0),
        repaymentDuePaise: String(repRow.repayment_due_paise || '0'),
        overdueRepaymentsPaise: String(repRow.overdue_repayments_paise || '0'),
        overdueInstallmentsCount: Number(repRow.overdue_installments_count || 0),
        openGrievances: Number(grvRow.open_grievances || 0),
        breachedSlaGrievances: Number(grvRow.breached_sla_grievances || 0),
        pendingComplianceTasks: Number(cmpRow.pending_compliance_tasks || 0),
        blockedComplianceTasks: Number(cmpRow.blocked_compliance_tasks || 0),
      },
      metricDefinitions: {
        totalBorrowers: "COUNT(participants) WHERE participant_type = 'BORROWER'",
        totalLenders: "COUNT(participants) WHERE participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER')",
        pendingKycCases: "COUNT(verification_cases) WHERE status IN ('PENDING','SUBMITTED','PROCESSING','MANUAL_REVIEW','FAILED')",
        pendingUnderwritingCases: "COUNT(borrower_loan_requests) WHERE status IN ('SUBMITTED','UNDER_REVIEW','INFO_REQUESTED')",
        activeMarketplaceListings: "COUNT(marketplace_listings) WHERE status = 'ACTIVE'",
        pendingLenderCommitments: "COUNT(lender_commitments) WHERE status = 'PENDING_CONFIRMATION' (excluded from realized)",
        activeLoansCount: "COUNT(p2p_loan_agreements) WHERE status IN ('ALL_PARTIES_ACCEPTED','PRE_DISBURSEMENT_READY') (sandbox pre-disbursement readiness; live escrow NOT_INTEGRATED)",
        repaymentDuePaise: "SUM(total_installment_paise) WHERE status IN ('DUE','PARTIALLY_PAID') AND due_date >= CURRENT_DATE (integer paise)",
        overdueRepaymentsPaise: "SUM(outstanding_total_paise) over overdue p2p_repayment_installments (integer paise)",
      },
      recentAuditEvents: highRiskAuditRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
