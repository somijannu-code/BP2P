// =============================================================================
// Phase 21 Workstream H: Model A Marketplace & Commitment Oversight API
// GET /api/v1/admin/marketplace-oversight                  -> listings
// GET /api/v1/admin/marketplace-oversight?view=commitments -> individual lender commitments
// Read-only supervision (strictly Model A: zero auto-matching or pooling)
// Phase 95: both are full lists (search, filters, paging, export) on the shared staff list engine.
// =============================================================================

import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME, customerJoins } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const percent = (bps: unknown) => (bps === null || bps === undefined ? '' : (Number(bps) / 100).toFixed(2));

const LISTINGS: ListSpec = {
  meta: LISTS.listings,
  select: `ml.id, ml.listing_uuid, ml.loan_request_id, lr.reference_number AS loan_request_reference, ml.borrower_id, ml.anonymized_borrower_code,
           ml.risk_grade, ml.purpose_category, ml.target_principal_paise, ml.funded_principal_paise,
           ml.remaining_principal_paise, ml.interest_rate_bps, ml.apr_bps, ml.tenure_months,
           ml.status, ml.published_at, ml.expires_at, ml.withdrawn_reason, ml.rejection_reason, ml.created_at,
           (SELECT COUNT(*)::int FROM lender_commitments c WHERE c.marketplace_listing_id = ml.id AND c.status = 'COMMITTED') AS confirmed_lenders_count,
           (SELECT COUNT(*)::int FROM lender_commitments c WHERE c.marketplace_listing_id = ml.id AND c.status = 'PENDING_CONFIRMATION') AS pending_lenders_count`,
  from: `marketplace_listings ml LEFT JOIN borrower_loan_requests lr ON lr.id = ml.loan_request_id`,
  search: ['ml.id', 'ml.anonymized_borrower_code', 'lr.reference_number', 'ml.purpose_category'],
  filters: { status: 'ml.status', grade: 'ml.risk_grade' },
  ids: { borrower: 'COALESCE(ml.borrower_id, lr.borrower_id)' },
  date: { sql: 'ml.created_at', type: 'timestamp' },
  sorts: { created: 'ml.created_at', amount: 'ml.target_principal_paise', remaining: 'ml.remaining_principal_paise', closes: 'ml.expires_at' },
  tie: 'ml.id',
  csv: [
    ['Listing', (r) => r.id], ['Code', (r) => r.anonymized_borrower_code], ['Loan request', (r) => r.loan_request_reference], ['Status', (r) => r.status], ['Risk grade', (r) => r.risk_grade],
    ['Loan amount (rupees)', (r) => csvRupees(r.target_principal_paise)], ['Funded (rupees)', (r) => csvRupees(r.funded_principal_paise)], ['Still to fund (rupees)', (r) => csvRupees(r.remaining_principal_paise)],
    ['Interest (% a year)', (r) => percent(r.interest_rate_bps)], ['APR (%)', (r) => percent(r.apr_bps)], ['Months', (r) => r.tenure_months],
    ['Lenders confirmed', (r) => r.confirmed_lenders_count], ['Lenders waiting to confirm', (r) => r.pending_lenders_count],
    ['Created', (r) => indiaDate(r.created_at)], ['Closes', (r) => indiaDate(r.expires_at)],
  ],
};

const COMMITMENTS: ListSpec = {
  meta: LISTS.commitments,
  select: `lc.id, lc.commitment_uuid, lc.lender_id, ${CUSTOMER_NAME} AS lender_name, lc.marketplace_listing_id,
           lc.commitment_amount_paise, lc.status, lc.consent_hash, lc.committed_at, lc.created_at,
           ml.anonymized_borrower_code, ml.borrower_id, ml.status AS listing_status`,
  from: `lender_commitments lc JOIN marketplace_listings ml ON ml.id = lc.marketplace_listing_id ${customerJoins('lc.lender_id')}`,
  search: ['lc.lender_id', 'lc.marketplace_listing_id', 'ml.anonymized_borrower_code', 'lc.commitment_uuid', CUSTOMER_NAME],
  filters: { status: 'lc.status' },
  ids: { lender: 'lc.lender_id', listing: 'lc.marketplace_listing_id' },
  date: { sql: 'lc.created_at', type: 'timestamp' },
  sorts: { made: 'lc.created_at', amount: 'lc.commitment_amount_paise' },
  tie: 'lc.id',
  csv: [
    ['Commitment', (r) => r.commitment_uuid], ['Lender number', (r) => r.lender_id], ['Lender', (r) => r.lender_name], ['Listing', (r) => r.marketplace_listing_id], ['Listing code', (r) => r.anonymized_borrower_code],
    ['Amount (rupees)', (r) => csvRupees(r.commitment_amount_paise)], ['Status', (r) => r.status], ['Consent record', (r) => r.consent_hash],
    ['Made', (r) => indiaDate(r.created_at)], ['Confirmed', (r) => indiaDate(r.committed_at)],
  ],
};

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_MARKETPLACE_OVERSIGHT');
    const db = await PostgresConnectionManager.getClient();
    const commitments = req.nextUrl.searchParams.get('view') === 'commitments';
    return await listResponse({
      req, auth, db, spec: commitments ? COMMITMENTS : LISTINGS,
      json: (list) => ({
        operatingModel: 'MODEL_A_MANUAL_MARKETPLACE_EXPLICIT_LENDER_SELECTION',
        [commitments ? 'commitments' : 'listings']: list.rows,
      }),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
