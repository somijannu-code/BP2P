// =============================================================================
// Phase 21 Workstream J: Repayment Servicing & Delinquency Oversight API
// GET /api/v1/admin/servicing -> Canonical DashboardService + paginated schedules, installments & DPD cases
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { DashboardService } from '@/lib/servicing/dashboard-service';
import { authErrorResponse } from '@/lib/auth/route-auth';

export const dynamic = 'force-dynamic';

function serializeBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, v) => (typeof v === 'bigint' ? v.toString() : v))
  );
}

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_SERVICING_OVERSIGHT');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const [opsDashboard, schedulesRes, installmentsRes, countRes] = await Promise.all([
      DashboardService.getOperationsDashboard(db),
      db.query<any>(
        `SELECT s.id, s.agreement_id, a.agreement_number, s.borrower_id, s.total_principal_paise,
                s.total_interest_paise, s.total_repayable_paise, s.paid_total_paise,
                s.outstanding_principal_paise, s.outstanding_total_paise, s.status, s.created_at
         FROM p2p_repayment_schedules s
         JOIN p2p_loan_agreements a ON a.id = s.agreement_id
         ORDER BY s.created_at DESC
         LIMIT $1 OFFSET $2;`,
        [limit, offset]
      ),
      db.query<any>(
        `SELECT i.id, i.schedule_id, i.agreement_id, i.installment_number, i.due_date,
                i.scheduled_principal_paise, i.scheduled_interest_paise, i.total_installment_paise,
                i.paid_total_paise, i.outstanding_total_paise, i.status, i.dpd, i.dpd_bucket
         FROM p2p_repayment_installments i
         ORDER BY i.due_date DESC, i.installment_number DESC
         LIMIT 50;`
      ),
      db.query<any>(`SELECT COUNT(*)::int AS total FROM p2p_repayment_schedules;`),
    ]);

    return NextResponse.json(
      serializeBigInt({
        success: true,
        actorRole: auth.role,
        settlementTruthfulness: {
          simulatedEventsOnly: true,
          actualBankSettlementsCount: 0,
          escrowRailStatus: 'NOT_INTEGRATED',
        },
        pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
        dashboard: opsDashboard,
        schedules: schedulesRes.rows,
        recentInstallments: installmentsRes.rows,
      })
    );
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    return AdminRbacService.handleError(err);
  }
}
