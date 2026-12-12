// =============================================================================
// Bankscart Borrower Loan Offers & Marketplace Readiness API Route
// GET /api/v1/borrower/offers
// Phase 19: Borrower Portal Modernization
// Discovers approved loan requests, committed lender allocations & agreement readiness
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { BorrowerAuthHelper } from '@/lib/borrower/borrower-auth';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await BorrowerAuthHelper.resolveBorrower(req);
    const db = await PostgresConnectionManager.getClient();

    // 1. Fetch loan requests and readiness evaluations
    const requestsRes = await db.query<any>(
      `SELECT r.id, r.reference_number, r.requested_amount_paise, r.requested_tenure_months,
              r.loan_purpose, r.status, r.created_at, r.updated_at,
              e.aggregation_state, e.eligible_committed_paise,
              e.commitment_progress_bps, e.eligible_lender_count,
              ml.id AS listing_id, ml.status AS listing_status, ml.anonymized_borrower_code,
              ml.target_principal_paise, ml.funded_principal_paise,
              (SELECT COUNT(*)::int FROM lender_commitments c WHERE c.marketplace_listing_id = ml.id AND c.status = 'COMMITTED') AS listing_lender_count
       FROM borrower_loan_requests r
       LEFT JOIN loan_formation_readiness_evaluations e ON e.loan_request_id = r.id
       LEFT JOIN marketplace_listings ml ON ml.loan_request_id = r.id
       WHERE (r.borrower_id = $1 OR r.auth_user_id = $2)
       ORDER BY r.created_at DESC;`,
      [ctx.borrowerId.toString(), ctx.authUserId.toString()]
    );

    // 2. Fetch published or draft agreements
    const agRes = await db.query<any>(
      `SELECT a.id, a.agreement_number, a.status, a.created_at,
              a.loan_request_id, r.reference_number as loan_request_ref
       FROM p2p_loan_agreements a
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE a.borrower_id = $1
       ORDER BY a.created_at DESC;`,
      [ctx.borrowerId.toString()]
    );

    const offers = requestsRes.rows.map((r) => {
      const matchingAgreement = agRes.rows.find((a) => a.loan_request_id?.toString() === r.id?.toString());
      // Before a formation evaluation exists, progress comes from the live listing itself.
      const listingTarget = r.target_principal_paise ? Number(r.target_principal_paise) : 0;
      const listingFunded = r.funded_principal_paise ? Number(r.funded_principal_paise) : 0;
      const progressBps = r.commitment_progress_bps
        ? Number(r.commitment_progress_bps)
        : listingTarget > 0
        ? Math.floor((listingFunded * 10000) / listingTarget)
        : 0;
      const progressPercent = Math.min(100, Math.floor(progressBps / 100));

      return {
        loanRequestId: r.id.toString(),
        referenceNumber: r.reference_number,
        requestedAmountPaise: r.requested_amount_paise.toString(),
        requestedTenureMonths: r.requested_tenure_months,
        purpose: r.loan_purpose,
        requestStatus: r.status,
        listingReference: r.anonymized_borrower_code || null,
        listingStatus: r.listing_status || null,
        fundingProgressPercent: progressPercent,
        committedAmountPaise: r.eligible_committed_paise
          ? r.eligible_committed_paise.toString()
          : r.funded_principal_paise
          ? r.funded_principal_paise.toString()
          : '0',
        lenderCount: r.eligible_lender_count || r.listing_lender_count || 0,
        formationReady: r.aggregation_state === 'ALL_COMMITMENTS_SATISFIED' || r.aggregation_state === 'FORMATION_READY',
        readinessStatus: r.aggregation_state || 'COLLECTING_COMMITMENTS',
        agreement: matchingAgreement
          ? {
              id: matchingAgreement.id.toString(),
              agreementNumber: matchingAgreement.agreement_number,
              status: matchingAgreement.status,
            }
          : null,
      };
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        offers,
        modelAEnforced: true,
        regulatoryNotice:
          'Model A Manual Marketplace Enforced: Explicit individual lender commitments with zero automated lender matching, zero fund pooling, and zero balance-sheet guarantees.',
      })
    );
  } catch (err: any) {
    return BorrowerAuthHelper.handleError(err);
  }
}
