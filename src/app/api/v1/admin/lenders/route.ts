// =============================================================================
// Phase 21 Workstream E: Controlled Lender Operations Directory API
// GET /api/v1/admin/lenders -> Paginated lender directory, CA cert status & commitments summary
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_LENDERS');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const search = sp.get('search')?.trim();
    const caStatus = sp.get('caStatus')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '20', 10) || 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [`p.participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER')`];
    const params: any[] = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(p.email ILIKE $${params.length} OR p.id::text ILIKE $${params.length} OR COALESCE(i.full_legal_name, '') ILIKE $${params.length})`
      );
    }
    if (caStatus) {
      params.push(caStatus);
      conditions.push(`COALESCE(lp.ca_cert_verification_status, 'UNVERIFIED') = $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');
    const countRes = await db.query<any>(
      `SELECT COUNT(*)::int AS total
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
       WHERE ${whereClause};`,
      params
    );

    const rowsRes = await db.query<any>(
      `SELECT
         p.id, p.participant_type, p.email, p.status AS participant_status, p.registered_at,
         i.full_legal_name, i.pan_masked,
         COALESCE(lp.declared_outside_p2p_exposure_paise, 0)::bigint AS outside_exposure_paise,
         COALESCE(lp.has_valid_ca_net_worth_cert, FALSE) AS has_valid_ca_cert,
         COALESCE(lp.ca_cert_verification_status, 'UNVERIFIED') AS ca_cert_verification_status,
         (SELECT status FROM customer_onboarding_applications coa WHERE coa.participant_id = p.id ORDER BY coa.created_at DESC LIMIT 1) AS kyc_status,
         (SELECT COALESCE(SUM(commitment_amount_paise), 0)::bigint FROM lender_commitments lc WHERE lc.lender_id = p.id AND lc.status = 'COMMITTED') AS committed_paise,
         (SELECT COUNT(*)::int FROM p2p_loan_agreement_lender_participations part WHERE part.lender_id = p.id) AS participations_count,
         (SELECT COUNT(*)::int FROM compliance_cases cc WHERE cc.participant_id = p.id AND cc.status NOT IN ('CHECKER_APPROVED','CHECKER_REJECTED','CLOSED')) AS compliance_flags_count
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
       WHERE ${whereClause}
       ORDER BY p.registered_at DESC, p.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
      [...params, limit, offset]
    );

    return NextResponse.json({
      success: true,
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      lenders: rowsRes.rows.map((r: any) => ({
        participantId: String(r.id),
        participantType: r.participant_type,
        fullName: r.full_legal_name || `Lender #${r.id}`,
        email: r.email,
        panMasked: r.pan_masked || 'UNVERIFIED',
        participantStatus: r.participant_status,
        kycStatus: r.kyc_status || 'REGISTRATION_STARTED',
        hasValidCaCert: Boolean(r.has_valid_ca_cert),
        caCertVerificationStatus: r.ca_cert_verification_status,
        outsideExposurePaise: String(r.outside_exposure_paise || '0'),
        committedPaise: String(r.committed_paise || '0'),
        participationsCount: Number(r.participations_count || 0),
        complianceFlagsCount: Number(r.compliance_flags_count || 0),
        registeredAt: r.registered_at,
      })),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
