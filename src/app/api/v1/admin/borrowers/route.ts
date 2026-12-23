// =============================================================================
// Phase 21 Workstream D: Controlled Borrower Operations Directory API
// GET /api/v1/admin/borrowers -> Search, filter & server-side paginate borrowers (masked PII)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_BORROWERS');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const search = sp.get('search')?.trim();
    const status = sp.get('status')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '20', 10) || 20));
    const offset = (page - 1) * limit;

    const conditions: string[] = [`p.participant_type = 'BORROWER'`];
    const params: any[] = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(p.email ILIKE $${params.length} OR p.id::text ILIKE $${params.length} OR COALESCE(i.full_legal_name, '') ILIKE $${params.length} OR COALESCE(i.pan_masked, '') ILIKE $${params.length})`
      );
    }
    if (status) {
      params.push(status);
      conditions.push(`p.status = $${params.length}`);
    }

    const whereClause = conditions.join(' AND ');
    const countRes = await db.query<any>(
      `SELECT COUNT(*)::int AS total
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       WHERE ${whereClause};`,
      params
    );

    const rowsRes = await db.query<any>(
      `SELECT
         p.id, p.status AS participant_status, p.email, p.mobile_number, p.registered_at,
         i.full_legal_name, i.pan_masked, i.aadhaar_masked,
         bp.employment_type, bp.verified_monthly_income_paise, bp.declared_monthly_income_paise, bp.bureau_score, bp.calculated_foir_bps,
         (SELECT status FROM customer_onboarding_applications coa WHERE coa.participant_id = p.id ORDER BY coa.created_at DESC LIMIT 1) AS kyc_status,
         (SELECT COUNT(*)::int FROM borrower_loan_requests lr WHERE lr.borrower_id = p.id) AS loan_requests_count,
         (SELECT COUNT(*)::int FROM grievance_tickets gt WHERE gt.participant_id = p.id AND gt.status NOT IN ('RESOLVED','CLOSED')) AS open_grievances_count
       FROM participants p
       LEFT JOIN identity_records i ON i.participant_id = p.id
       LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id
       WHERE ${whereClause}
       ORDER BY p.registered_at DESC, p.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
      [...params, limit, offset]
    );

    const maskMobile = (m?: string | null) =>
      m && m.length >= 4 ? `XXXXXX${m.slice(-4)}` : 'XXXXXX****';

    return NextResponse.json({
      success: true,
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      borrowers: rowsRes.rows.map((r: any) => ({
        participantId: String(r.id),
        fullName: r.full_legal_name || `Borrower #${r.id}`,
        email: r.email,
        mobileMasked: maskMobile(r.mobile_number),
        panMasked: r.pan_masked || 'UNVERIFIED',
        aadhaarMasked: r.aadhaar_masked || 'XXXX-XXXX-****',
        participantStatus: r.participant_status,
        kycStatus: r.kyc_status || 'REGISTRATION_STARTED',
        employmentType: r.employment_type || null,
        verifiedMonthlyIncomePaise: r.verified_monthly_income_paise ? String(r.verified_monthly_income_paise) : '0',
        declaredMonthlyIncomePaise: r.declared_monthly_income_paise ? String(r.declared_monthly_income_paise) : null,
        bureauScore: r.bureau_score || null,
        foirBps: r.calculated_foir_bps || null,
        loanRequestsCount: Number(r.loan_requests_count || 0),
        openGrievancesCount: Number(r.open_grievances_count || 0),
        registeredAt: r.registered_at,
      })),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
