// =============================================================================
// Bankscart Lender Investments Collection API Route
// GET /api/v1/lender/investments -> List active loan participations for authenticated lender
// Phase 20: Lender Portal Modernization
// Model A: Individual lender attribution & borrower privacy preserved
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();

    // Query all loan agreement participations for this authenticated lender
    const res = await db.query<any>(
      `SELECT lp.id as participation_id, lp.agreement_id, lp.commitment_id,
              lp.committed_amount_paise, lp.share_bps, lp.monthly_emi_share_paise,
              lp.created_at as participation_date,
              a.agreement_number, a.status as agreement_status,
              a.principal_amount_paise, a.interest_rate_bps, a.tenure_months,
              a.borrower_id,
              r.loan_purpose, r.reference_number as loan_request_ref,
              sc.current_dpd, COALESCE(sc.dpd_bucket, 'NOT_DUE') as dpd_bucket
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       LEFT JOIN p2p_servicing_cases sc ON sc.agreement_id = a.id
       WHERE lp.lender_id = $1
       ORDER BY lp.created_at DESC;`,
      [ctx.lenderId.toString()]
    );

    // Fetch recovery attributions for each participation
    const investments = [];
    for (const row of res.rows) {
      const attrRes = await db.query<any>(
        `SELECT COALESCE(SUM(principal_share_paise), 0) as total_principal_recovered_paise,
                COALESCE(SUM(interest_share_paise), 0) as total_interest_earned_paise
         FROM p2p_lender_repayment_attributions
         WHERE agreement_id = $1 AND lender_id = $2 AND attribution_status = 'ATTRIBUTED';`,
        [row.agreement_id.toString(), ctx.lenderId.toString()]
      );

      const principalRecovered = BigInt(attrRes.rows[0]?.total_principal_recovered_paise || 0);
      const interestEarned = BigInt(attrRes.rows[0]?.total_interest_earned_paise || 0);
      const committed = BigInt(row.committed_amount_paise);
      const outstanding = committed > principalRecovered ? committed - principalRecovered : 0n;

      investments.push({
        id: row.participation_id.toString(),
        agreementId: row.agreement_id.toString(),
        agreementNumber: row.agreement_number,
        loanRequestRef: row.loan_request_ref,
        borrowerCode: `Borrower #B-${row.borrower_id.toString().slice(-4).padStart(4, '0')}`,
        loanPurpose: row.loan_purpose || 'Personal / General Purpose',
        committedAmountPaise: committed.toString(),
        shareBps: row.share_bps,
        interestRateBps: row.interest_rate_bps,
        tenureMonths: row.tenure_months,
        monthlyEmiSharePaise: row.monthly_emi_share_paise.toString(),
        principalRecoveredPaise: principalRecovered.toString(),
        interestEarnedPaise: interestEarned.toString(),
        outstandingPrincipalPaise: outstanding.toString(),
        agreementStatus: row.agreement_status,
        currentDpd: row.current_dpd || 0,
        dpdBucket: row.dpd_bucket,
        participationDate: row.participation_date,
      });
    }

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        count: investments.length,
        investments,
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
