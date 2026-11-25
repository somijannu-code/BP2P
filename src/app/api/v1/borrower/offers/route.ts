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

    // 1. Fetch loan requests that are approved or listed on marketplace
    const requestsRes = await db.query<any>(
      `SELECT r.id, r.reference_number, r.requested_amount_paise, r.requested_tenure_months,
              r.loan_purpose, r.status, r.created_at, r.updated_at,
              l.id as listing_id, l.listing_reference, l.funded_amount_paise, l.status as listing_status,
              l.min_interest_rate_bps, l.max_interest_rate_bps,
              e.readiness_status, e.is_formation_ready, e.eligible_committed_paise,
              e.commitment_progress_bps, e.eligible_lender_count
       FROM borrower_loan_requests r
       LEFT JOIN marketplace_listings l ON l.loan_request_id = r.id
       LEFT JOIN loan_formation_readiness_evaluations e ON e.loan_request_id = r.id
       WHERE r.borrower_id = $1
         AND r.status IN ('APPROVED_FOR_NEXT_STAGE', 'SUBMITTED', 'UNDERWRITING_REVIEW')
       ORDER BY r.created_at DESC;`,
      [ctx.borrowerId.toString()]
    );

    // 2. Fetch published or draft agreements
    const agRes = await db.query<any>(
      `SELECT a.id, a.agreement_number, a.status, a.contractual_maturity_date, a.created_at,
              a.loan_request_id, r.reference_number as loan_request_ref
       FROM p2p_loan_agreements a
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       WHERE a.borrower_id = $1
       ORDER BY a.created_at DESC;`,
      [ctx.borrowerId.toString()]
    );

    const offers = requestsRes.rows.map((r) => {
      const matchingAgreement = agRes.rows.find((a) => a.loan_request_id?.toString() === r.id?.toString());
      const progressBps = r.commitment_progress_bps ? Number(r.commitment_progress_bps) : 0;
      const progressPercent = Math.min(100, Math.round(progressBps / 100));

      return {
        loanRequestId: r.id.toString(),
        referenceNumber: r.reference_number,
        requestedAmountPaise: r.requested_amount_paise.toString(),
        requestedTenureMonths: r.requested_tenure_months,
        purpose: r.loan_purpose,
        requestStatus: r.status,
        listingReference: r.listing_reference || null,
        fundingProgressPercent: progressPercent,
        committedAmountPaise: r.eligible_committed_paise ? r.eligible_committed_paise.toString() : '0',
        lenderCount: r.eligible_lender_count || 0,
        formationReady: Boolean(r.is_formation_ready),
        readinessStatus: r.readiness_status || 'COLLECTING_COMMITMENTS',
        agreement: matchingAgreement
          ? {
              id: matchingAgreement.id.toString(),
              agreementNumber: matchingAgreement.agreement_number,
              status: matchingAgreement.status,
              contractualMaturityDate: matchingAgreement.contractual_maturity_date,
            }
          : null,
      };
    });

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        offers,
      })
    );
  } catch (err: any) {
    return BorrowerAuthHelper.handleError(err);
  }
}
