// =============================================================================
// Bankscart Single Investment Details API Route
// GET /api/v1/lender/investments/[id] -> Detailed view of a loan participation
// Phase 20: Lender Portal Modernization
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

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }) {
  const params = await context.params;
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();

    const paramId = params.id;

    // Fetch participation record belonging strictly to this lender (anti-IDOR)
    const partRes = await db.query<any>(
      `SELECT lp.id as participation_id, lp.agreement_id, lp.commitment_id,
              lp.committed_amount_paise, lp.share_bps, lp.monthly_emi_share_paise,
              lp.created_at as participation_date,
              a.agreement_number, a.status as agreement_status,
              a.principal_amount_paise, a.interest_rate_bps, a.tenure_months,
              a.monthly_emi_paise, a.total_repayment_paise,
              a.borrower_id,
              r.loan_purpose, r.reference_number as loan_request_ref,
              sc.current_dpd, COALESCE(sc.dpd_bucket, 'NOT_DUE') as dpd_bucket
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
       JOIN borrower_loan_requests r ON a.loan_request_id = r.id
       LEFT JOIN p2p_servicing_cases sc ON sc.agreement_id = a.id
       WHERE (lp.id::text = $1 OR a.id::text = $1)
         AND lp.lender_id = $2
       LIMIT 1;`,
      [paramId, ctx.lenderId.toString()]
    );

    if (partRes.rows.length === 0) {
      return NextResponse.json(
        { success: false, code: 'INVESTMENT_NOT_FOUND', error: 'Investment participation not found or access restricted.' },
        { status: 404 }
      );
    }

    const row = partRes.rows[0];
    const agreementId = BigInt(row.agreement_id);

    // Fetch repayment installments schedule
    const instRes = await db.query<any>(
      `SELECT i.id, i.installment_number, i.due_date, i.total_installment_paise,
              i.scheduled_principal_paise as principal_component_paise,
              i.scheduled_interest_paise as interest_component_paise,
              i.status as installment_status,
              i.last_payment_date as paid_at,
              COALESCE(ra.principal_share_paise, 0) as lender_principal_share,
              COALESCE(ra.interest_share_paise, 0) as lender_interest_share,
              COALESCE(ra.total_attributed_paise, 0) as lender_total_share,
              ra.attribution_status
       FROM p2p_repayment_installments i
       LEFT JOIN p2p_lender_repayment_attributions ra 
              ON ra.installment_id = i.id AND ra.lender_id = $2
       WHERE i.agreement_id = $1
       ORDER BY i.installment_number ASC;`,
      [agreementId.toString(), ctx.lenderId.toString()]
    );

    // Sum totals
    let totalPrincipalRecovered = 0n;
    let totalInterestEarned = 0n;
    for (const inst of instRes.rows) {
      if (inst.attribution_status === 'ATTRIBUTED') {
        totalPrincipalRecovered += BigInt(inst.lender_principal_share);
        totalInterestEarned += BigInt(inst.lender_interest_share);
      }
    }

    const committed = BigInt(row.committed_amount_paise);
    const outstanding = committed > totalPrincipalRecovered ? committed - totalPrincipalRecovered : 0n;

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        investment: {
          id: row.participation_id.toString(),
          agreementId: row.agreement_id.toString(),
          agreementNumber: row.agreement_number,
          loanRequestRef: row.loan_request_ref,
          borrowerCode: `Borrower #B-${row.borrower_id.toString().slice(-4).padStart(4, '0')}`,
          loanPurpose: row.loan_purpose,
          committedAmountPaise: committed.toString(),
          shareBps: row.share_bps,
          interestRateBps: row.interest_rate_bps,
          tenureMonths: row.tenure_months,
          monthlyEmiSharePaise: row.monthly_emi_share_paise.toString(),
          principalRecoveredPaise: totalPrincipalRecovered.toString(),
          interestEarnedPaise: totalInterestEarned.toString(),
          outstandingPrincipalPaise: outstanding.toString(),
          agreementStatus: row.agreement_status,
          currentDpd: row.current_dpd || 0,
          dpdBucket: row.dpd_bucket,
          participationDate: row.participation_date,
          schedule: instRes.rows,
        },
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
