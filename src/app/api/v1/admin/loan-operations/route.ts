// =============================================================================
// Phase 21 Workstream I: Loan Formation, Agreements & Disbursement Readiness API
// GET /api/v1/admin/loan-operations                -> agreements, each with its lenders' shares
// GET /api/v1/admin/loan-operations?view=readiness -> readiness checks before an agreement
// Phase 95: both are full lists (search, filters, paging, export) on the shared staff list engine.
// =============================================================================

import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { staffLabel } from '@/lib/admin/staff-names';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME, customerJoins } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const AGREEMENTS: ListSpec = {
  meta: LISTS.agreements,
  select: `a.id, a.agreement_uuid, a.agreement_number, a.loan_request_id, lr.reference_number AS loan_request_reference, a.marketplace_listing_id,
           a.borrower_id, ${CUSTOMER_NAME} AS borrower_name, a.principal_amount_paise, a.interest_rate_bps, a.tenure_months,
           a.participating_lenders_count, a.accepted_lenders_count, a.borrower_accepted,
           a.all_parties_accepted, a.is_pre_disbursement_ready, a.status, a.expires_at, a.created_at,
           v.content_hash AS latest_version_hash, v.version_number AS current_version_number`,
  from: `p2p_loan_agreements a
         LEFT JOIN p2p_loan_agreement_versions v ON v.agreement_id = a.id AND v.version_number = a.current_version_number
         LEFT JOIN borrower_loan_requests lr ON lr.id = a.loan_request_id
         ${customerJoins('a.borrower_id')}`,
  search: ['a.agreement_number', 'a.borrower_id', CUSTOMER_NAME, 'lr.reference_number'],
  filters: { status: 'a.status' },
  ids: {
    borrower: 'a.borrower_id',
    lender: (v, { bind }) => `EXISTS (SELECT 1 FROM p2p_loan_agreement_lender_participations lp WHERE lp.agreement_id = a.id AND lp.lender_id = ${bind(v)}::bigint)`,
  },
  date: { sql: 'a.created_at', type: 'timestamp' },
  sorts: { created: 'a.created_at', amount: 'a.principal_amount_paise', number: 'a.agreement_number' },
  tie: 'a.id',
  csv: [
    ['Agreement', (r) => r.agreement_number], ['Borrower number', (r) => r.borrower_id], ['Borrower', (r) => r.borrower_name], ['Loan request', (r) => r.loan_request_reference],
    ['Amount (rupees)', (r) => csvRupees(r.principal_amount_paise)], ['Interest (% a year)', (r) => (Number(r.interest_rate_bps) / 100).toFixed(2)], ['Months', (r) => r.tenure_months],
    ['Borrower accepted', (r) => (r.borrower_accepted ? 'yes' : 'no')], ['Lenders accepted', (r) => r.accepted_lenders_count], ['Lenders', (r) => r.participating_lenders_count],
    ['Ready to pay out', (r) => (r.is_pre_disbursement_ready ? 'yes' : 'no')], ['Status', (r) => r.status], ['Created', (r) => indiaDate(r.created_at)],
    ['Version', (r) => r.current_version_number], ['Document fingerprint (SHA-256)', (r) => r.latest_version_hash],
  ],
};

const READINESS: ListSpec = {
  meta: LISTS.readiness,
  select: `e.id, e.evaluation_uuid, e.marketplace_listing_id, e.loan_request_id, e.borrower_id,
           e.readiness_status, e.requested_principal_paise AS target_principal_paise,
           e.eligible_committed_paise AS committed_principal_paise,
           e.eligible_commitment_count AS commitments_count, e.blockers AS blocker_reasons,
           e.maker_user_id, e.checker_user_id, e.checker_decision, e.snapshot_hash,
           mu.role AS maker_role, mu.display_name AS maker_name, cu.role AS checker_role, cu.display_name AS checker_name,
           e.created_at, e.updated_at, ml.anonymized_borrower_code`,
  from: `loan_formation_readiness_evaluations e
         LEFT JOIN marketplace_listings ml ON ml.id = e.marketplace_listing_id
         LEFT JOIN auth_users mu ON mu.id = e.maker_user_id
         LEFT JOIN auth_users cu ON cu.id = e.checker_user_id`,
  search: ['e.marketplace_listing_id', 'ml.anonymized_borrower_code', 'e.borrower_id'],
  filters: { status: 'e.readiness_status' },
  ids: { borrower: 'e.borrower_id' },
  date: { sql: 'e.created_at', type: 'timestamp' },
  sorts: { checked: 'e.created_at', amount: 'e.requested_principal_paise' },
  tie: 'e.id',
  map: (rows) => rows.map((r) => ({ ...r, maker_label: staffLabel(r.maker_user_id, r.maker_role, undefined, r.maker_name), checker_label: staffLabel(r.checker_user_id, r.checker_role, undefined, r.checker_name) })),
  csv: [
    ['Listing', (r) => r.marketplace_listing_id], ['Listing code', (r) => r.anonymized_borrower_code], ['Borrower number', (r) => r.borrower_id], ['Result', (r) => r.readiness_status],
    ['Loan amount (rupees)', (r) => csvRupees(r.target_principal_paise)], ['Committed (rupees)', (r) => csvRupees(r.committed_principal_paise)], ['Commitments', (r) => r.commitments_count],
    ['Problems', (r) => (Array.isArray(r.blocker_reasons) ? r.blocker_reasons.length : 0)], ['Maker', (r) => r.maker_label], ['Checker', (r) => r.checker_label], ['Checked', (r) => indiaDate(r.created_at)],
  ],
};

const NOTICE = 'Sandbox: each person accepts the agreement on screen and the acceptance is recorded with a fingerprint of the document. This is not a live Aadhaar eSign or e-stamp, and no bank payout is connected.';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_LOAN_OPERATIONS');
    const db = await PostgresConnectionManager.getClient();
    if (req.nextUrl.searchParams.get('view') === 'readiness') {
      return await listResponse({ req, auth, db, spec: READINESS, json: (list) => ({ esignAndEscrowNotice: NOTICE, readinessEvaluations: list.rows }) });
    }
    return await listResponse({
      req, auth, db, spec: AGREEMENTS,
      json: async (list) => {
        // Every lender's share of the agreements on this page.
        const shares = list.rows.length === 0 ? [] : (await db.query<any>(
          `SELECT lp.id, lp.agreement_id, lp.lender_id, ${CUSTOMER_NAME} AS lender_name, lp.committed_amount_paise, lp.share_bps, lp.monthly_emi_share_paise, lp.created_at
             FROM p2p_loan_agreement_lender_participations lp ${customerJoins('lp.lender_id')}
            WHERE lp.agreement_id::text = ANY($1::text[]) ORDER BY lp.agreement_id, lp.id;`,
          [list.rows.map((r) => String(r.id))]
        )).rows;
        return { esignAndEscrowNotice: NOTICE, agreements: list.rows, lenderParticipations: shares };
      },
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
