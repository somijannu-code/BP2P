// =============================================================================
// Phase 21 Workstream D: Controlled Borrower Operations Directory API
// GET /api/v1/admin/borrowers -> Search, filter, sort, page and export borrowers (masked PII)
// Phase 95: built on the shared staff list engine (src/lib/admin/lists).
// =============================================================================

import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { loadIncomeStates } from '@/lib/income/income-state';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, maskMobile, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME, customerJoins, kycStateFilter, latestKyc } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const REQUESTS = `(SELECT COUNT(*)::int FROM borrower_loan_requests lr WHERE lr.borrower_id = p.id)`;

const LIST: ListSpec = {
  meta: LISTS.borrowers,
  select: `p.id, p.status AS participant_status, p.email, p.mobile_number, p.registered_at,
           ${CUSTOMER_NAME} AS full_name, i.pan_masked, i.aadhaar_masked,
           bp.employment_type, bp.bureau_score, bp.calculated_foir_bps, k.status AS kyc_status,
           ${REQUESTS} AS loan_requests_count,
           (SELECT COUNT(*)::int FROM grievance_tickets gt WHERE gt.participant_id = p.id AND gt.status NOT IN ('RESOLVED','CLOSED')) AS open_grievances_count`,
  from: `participants p ${customerJoins('p.id')} LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id ${latestKyc()}`,
  where: `p.participant_type = 'BORROWER'`,
  search: ['p.email', 'p.id', CUSTOMER_NAME, 'i.pan_masked'],
  filters: { status: 'p.status', kyc: kycStateFilter },
  date: { sql: 'p.registered_at', type: 'timestamp' },
  sorts: { joined: 'p.registered_at', name: `lower(${CUSTOMER_NAME})`, requests: REQUESTS },
  tie: 'p.id',
  map: async (rows, { db }) => {
    const incomes = await loadIncomeStates(db, rows.map((r) => r.id));
    return rows.map((r) => ({
      participantId: String(r.id),
      fullName: r.full_name || `Borrower #${r.id}`,
      email: r.email,
      mobileMasked: maskMobile(r.mobile_number) || 'Not given',
      panMasked: r.pan_masked || 'UNVERIFIED',
      aadhaarMasked: r.aadhaar_masked || 'XXXX-XXXX-****',
      participantStatus: r.participant_status,
      kycStatus: r.kyc_status || 'REGISTRATION_STARTED',
      employmentType: r.employment_type || null,
      verifiedMonthlyIncomePaise: incomes.get(String(r.id))?.verifiedPaise?.toString() ?? '0',
      declaredMonthlyIncomePaise: incomes.get(String(r.id))?.declaredPaise?.toString() ?? null,
      bureauScore: r.bureau_score || null,
      foirBps: r.calculated_foir_bps || null,
      loanRequestsCount: Number(r.loan_requests_count || 0),
      openGrievancesCount: Number(r.open_grievances_count || 0),
      registeredAt: r.registered_at,
    }));
  },
  csv: [
    ['Customer number', (r) => r.participantId], ['Name', (r) => r.fullName], ['Email', (r) => r.email], ['Mobile (masked)', (r) => r.mobileMasked],
    ['PAN (masked)', (r) => r.panMasked], ['Account', (r) => r.participantStatus], ['Identity check', (r) => r.kycStatus],
    ['Checked monthly income (rupees)', (r) => (r.verifiedMonthlyIncomePaise === '0' ? '' : csvRupees(r.verifiedMonthlyIncomePaise))],
    ['Declared monthly income (rupees)', (r) => csvRupees(r.declaredMonthlyIncomePaise)],
    ['Loan requests', (r) => r.loanRequestsCount], ['Open complaints', (r) => r.openGrievancesCount], ['Joined', (r) => indiaDate(r.registeredAt)],
  ],
};

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_BORROWERS');
    const db = await PostgresConnectionManager.getClient();
    return await listResponse({ req, auth, db, spec: LIST, json: (list) => ({ borrowers: list.rows }) });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
