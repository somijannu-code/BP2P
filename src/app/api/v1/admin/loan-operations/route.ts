// =============================================================================
// Phase 21 Workstream I: Loan Formation, Agreements & Disbursement Readiness API
// GET /api/v1/admin/loan-operations -> Formation readiness, lender allocations & agreement status
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_LOAN_OPERATIONS');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const status = sp.get('status')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const agrConditions: string[] = ['1=1'];
    const agrParams: any[] = [];
    if (status) {
      agrParams.push(status);
      agrConditions.push(`a.status = $${agrParams.length}`);
    }
    const whereClause = agrConditions.join(' AND ');

    const [readinessRes, countRes, agreementsRes, participationsRes] = await Promise.all([
      db.query<any>(
        `SELECT e.id, e.evaluation_uuid, e.marketplace_listing_id, e.loan_request_id, e.borrower_id,
                e.readiness_status, e.requested_principal_paise AS target_principal_paise,
                e.eligible_committed_paise AS committed_principal_paise,
                e.eligible_commitment_count AS commitments_count, e.blockers AS blocker_reasons,
                e.maker_user_id, e.checker_user_id, e.snapshot_hash,
                mu.role AS maker_role, mu.display_name AS maker_name,
                e.created_at, e.updated_at,
                ml.anonymized_borrower_code
         FROM loan_formation_readiness_evaluations e
         LEFT JOIN marketplace_listings ml ON ml.id = e.marketplace_listing_id
         LEFT JOIN auth_users mu ON mu.id = e.maker_user_id
         ORDER BY e.created_at DESC
         LIMIT 50;`
      ),
      db.query<any>(`SELECT COUNT(*)::int AS total FROM p2p_loan_agreements a WHERE ${whereClause};`, agrParams),
      db.query<any>(
        `SELECT a.id, a.agreement_uuid, a.agreement_number, a.loan_request_id, a.marketplace_listing_id,
                a.borrower_id, a.principal_amount_paise, a.interest_rate_bps, a.tenure_months,
                a.participating_lenders_count, a.accepted_lenders_count, a.borrower_accepted,
                a.all_parties_accepted, a.is_pre_disbursement_ready, a.status, a.expires_at, a.created_at,
                v.content_hash AS latest_version_hash, v.version_number AS current_version_number
         FROM p2p_loan_agreements a
         LEFT JOIN p2p_loan_agreement_versions v ON v.agreement_id = a.id AND v.version_number = a.current_version_number
         WHERE ${whereClause}
         ORDER BY a.created_at DESC
         LIMIT $${agrParams.length + 1} OFFSET $${agrParams.length + 2};`,
        [...agrParams, limit, offset]
      ),
      db.query<any>(
        `SELECT lp.id, lp.agreement_id, lp.lender_id, lp.committed_amount_paise, lp.share_bps,
                lp.monthly_emi_share_paise, lp.created_at
         FROM p2p_loan_agreement_lender_participations lp
         ORDER BY lp.created_at DESC
         LIMIT 100;`
      ),
    ]);

    return NextResponse.json({
      success: true,
      esignAndEscrowNotice:
        'SANDBOX PRE-DISBURSEMENT MODE: Agreement signing uses sandbox affirmative cryptographic acceptance (NOT live Aadhaar eSign / eStamp). Live bank disbursement remains NOT_INTEGRATED.',
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      readinessEvaluations: readinessRes.rows,
      agreements: agreementsRes.rows,
      lenderParticipations: participationsRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
