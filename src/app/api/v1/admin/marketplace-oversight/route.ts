// =============================================================================
// Phase 21 Workstream H: Model A Marketplace & Commitment Oversight API
// GET /api/v1/admin/marketplace-oversight -> Listings + individual lender commitments
// Read-only supervision (strictly Model A: zero auto-matching or pooling)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_MARKETPLACE_OVERSIGHT');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const status = sp.get('status')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (status) {
      params.push(status);
      conditions.push(`ml.status = $${params.length}`);
    }
    const whereClause = conditions.join(' AND ');

    const [countRes, listingsRes, commitmentsRes] = await Promise.all([
      db.query<any>(`SELECT COUNT(*)::int AS total FROM marketplace_listings ml WHERE ${whereClause};`, params),
      db.query<any>(
        `SELECT ml.id, ml.listing_uuid, ml.loan_request_id, ml.borrower_id, ml.anonymized_borrower_code,
                ml.risk_grade, ml.purpose_category, ml.target_principal_paise, ml.funded_principal_paise,
                ml.remaining_principal_paise, ml.interest_rate_bps, ml.apr_bps, ml.tenure_months,
                ml.status, ml.published_at, ml.expires_at, ml.withdrawn_reason, ml.rejection_reason,
                (SELECT COUNT(*)::int FROM lender_commitments c WHERE c.marketplace_listing_id = ml.id AND c.status = 'COMMITTED') AS confirmed_lenders_count,
                (SELECT COUNT(*)::int FROM lender_commitments c WHERE c.marketplace_listing_id = ml.id AND c.status = 'PENDING_CONFIRMATION') AS pending_lenders_count
         FROM marketplace_listings ml
         WHERE ${whereClause}
         ORDER BY ml.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
        [...params, limit, offset]
      ),
      db.query<any>(
        `SELECT lc.id, lc.commitment_uuid, lc.lender_id, lc.marketplace_listing_id,
                lc.commitment_amount_paise, lc.status, lc.consent_hash, lc.committed_at, lc.created_at,
                ml.anonymized_borrower_code, ml.borrower_id, ml.status AS listing_status
         FROM lender_commitments lc
         JOIN marketplace_listings ml ON ml.id = lc.marketplace_listing_id
         ORDER BY lc.created_at DESC
         LIMIT 50;`
      ),
    ]);

    return NextResponse.json({
      success: true,
      operatingModel: 'MODEL_A_MANUAL_MARKETPLACE_EXPLICIT_LENDER_SELECTION',
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      listings: listingsRes.rows,
      commitments: commitmentsRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
