// =============================================================================
// Phase 21 Workstream J: Repayment Servicing & Delinquency Oversight API
// GET /api/v1/admin/servicing                   -> canonical DashboardService totals + loans being repaid
// GET /api/v1/admin/servicing?view=installments -> every instalment of every loan
// Phase 95: both are full lists (search, filters, paging, export) on the shared staff list engine.
// =============================================================================

import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { DashboardService } from '@/lib/servicing/dashboard-service';
import { authErrorResponse } from '@/lib/auth/route-auth';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME, customerJoins } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const SCHEDULES: ListSpec = {
  meta: LISTS.schedules,
  select: `s.id, s.agreement_id, a.agreement_number, s.borrower_id, ${CUSTOMER_NAME} AS borrower_name, s.total_principal_paise,
           s.total_interest_paise, s.total_repayable_paise, s.paid_total_paise,
           s.outstanding_principal_paise, s.outstanding_total_paise, s.status, s.created_at`,
  from: `p2p_repayment_schedules s JOIN p2p_loan_agreements a ON a.id = s.agreement_id ${customerJoins('s.borrower_id')}`,
  search: ['a.agreement_number', 's.borrower_id', CUSTOMER_NAME],
  filters: { status: 's.status' },
  ids: { borrower: 's.borrower_id' },
  date: { sql: 's.created_at', type: 'timestamp' },
  sorts: { started: 's.created_at', outstanding: 's.outstanding_total_paise', principal: 's.total_principal_paise' },
  tie: 's.id',
  csv: [
    ['Agreement', (r) => r.agreement_number], ['Borrower number', (r) => r.borrower_id], ['Borrower', (r) => r.borrower_name], ['Loan amount (rupees)', (r) => csvRupees(r.total_principal_paise)],
    ['Total to repay (rupees)', (r) => csvRupees(r.total_repayable_paise)], ['Paid (rupees)', (r) => csvRupees(r.paid_total_paise)], ['Still to pay (rupees)', (r) => csvRupees(r.outstanding_total_paise)],
    ['Principal still to pay (rupees)', (r) => csvRupees(r.outstanding_principal_paise)], ['Status', (r) => r.status], ['Started', (r) => indiaDate(r.created_at)],
  ],
};

const INSTALLMENTS: ListSpec = {
  meta: LISTS.installments,
  select: `n.id, n.schedule_id, n.agreement_id, a.agreement_number, a.borrower_id, ${CUSTOMER_NAME} AS borrower_name, n.installment_number, n.due_date,
           n.scheduled_principal_paise, n.scheduled_interest_paise, n.total_installment_paise,
           n.paid_total_paise, n.outstanding_total_paise, n.status, n.dpd, n.dpd_bucket, n.last_payment_date`,
  from: `p2p_repayment_installments n JOIN p2p_loan_agreements a ON a.id = n.agreement_id ${customerJoins('a.borrower_id')}`,
  search: ['a.agreement_number', 'a.borrower_id', CUSTOMER_NAME],
  filters: { status: 'n.status', late: 'n.dpd_bucket' },
  ids: { borrower: 'a.borrower_id', agreement: 'n.agreement_id' },
  date: { sql: 'n.due_date', type: 'date' },
  sorts: { due: 'n.due_date', late: 'n.dpd', outstanding: 'n.outstanding_total_paise' },
  thenBy: 'n.due_date DESC',
  tie: 'n.id',
  map: (rows) => rows.map((r) => ({ ...r, due_date: indiaDate(r.due_date), last_payment_date: indiaDate(r.last_payment_date) })),
  csv: [
    ['Agreement', (r) => r.agreement_number], ['Borrower number', (r) => r.borrower_id], ['Borrower', (r) => r.borrower_name], ['Instalment', (r) => r.installment_number], ['Due', (r) => r.due_date],
    ['Amount (rupees)', (r) => csvRupees(r.total_installment_paise)], ['Principal (rupees)', (r) => csvRupees(r.scheduled_principal_paise)], ['Interest (rupees)', (r) => csvRupees(r.scheduled_interest_paise)],
    ['Paid (rupees)', (r) => csvRupees(r.paid_total_paise)], ['Still to pay (rupees)', (r) => csvRupees(r.outstanding_total_paise)], ['Status', (r) => r.status], ['Days late', (r) => r.dpd], ['Last payment', (r) => r.last_payment_date],
  ],
};

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_SERVICING_OVERSIGHT');
    const db = await PostgresConnectionManager.getClient();
    const installments = req.nextUrl.searchParams.get('view') === 'installments';
    return await listResponse({
      req, auth, db, spec: installments ? INSTALLMENTS : SCHEDULES,
      json: async (list) => ({
        actorRole: auth.role,
        settlementTruthfulness: {
          simulatedEventsOnly: true,
          actualBankSettlementsCount: 0,
          escrowRailStatus: 'NOT_INTEGRATED',
        },
        dashboard: await DashboardService.getOperationsDashboard(db),
        [installments ? 'installments' : 'schedules']: list.rows,
      }),
    });
  } catch (err: any) {
    {
      const denied = authErrorResponse(err);
      if (denied) return denied;
    }
    return AdminRbacService.handleError(err);
  }
}
