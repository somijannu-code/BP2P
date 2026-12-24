// GET /api/v1/operations/disbursement-desk — agreements ready to fund or already disbursed, with
// funding call, disbursement and next step (Phase 65F). Read-only; operations, compliance and audit.
// Phase 95: a full list (search, filter by next step, paging, export) on the shared staff list engine.
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { DESK_FROM, DESK_SELECT, DESK_STAGE_SQL, DESK_WHERE, mapDeskRows } from '@/lib/disbursement/desk';
import { disbursementErrorResponse } from '@/lib/disbursement/http';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';

export const dynamic = 'force-dynamic';

const deskList = (viewerUserId: number): ListSpec => ({
  meta: LISTS.desk,
  select: DESK_SELECT,
  from: DESK_FROM,
  where: DESK_WHERE,
  search: ['a.agreement_number', 'a.borrower_id'],
  filters: { stage: (v, { bind }) => `${DESK_STAGE_SQL} = ${bind(v)}::text` },
  date: { sql: 'a.updated_at', type: 'timestamp' },
  sorts: { waiting: `(a.status = 'DISBURSED')`, changed: 'a.updated_at', amount: 'a.principal_amount_paise' },
  thenBy: 'a.updated_at DESC',
  tie: 'a.id',
  map: (rows) => mapDeskRows(rows, viewerUserId),
  csv: [
    ['Agreement', (r) => r.agreementNumber], ['Borrower number', (r) => r.borrowerId], ['Next step', (r) => r.stage], ['Principal (rupees)', (r) => csvRupees(r.principalPaise)], ['Fee (rupees)', (r) => csvRupees(r.feePaise)],
    ['Lenders', (r) => r.lenders], ['Lenders paid', (r) => r.fundingCall?.paid], ['Pay by', (r) => r.fundingCall?.payByDate], ['Must clear by', (r) => r.fundingCall?.mustClearBy],
    ['Disbursement', (r) => r.disbursement?.status], ['Net paid out (rupees)', (r) => csvRupees(r.disbursement?.netPaise)], ['Value date', (r) => r.disbursement?.valueDate], ['UTR', (r) => r.disbursement?.utr],
    ['Requested by', (r) => r.disbursement?.makerLabel], ['Approved by', (r) => r.disbursement?.checkerLabel],
  ],
});

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'OPERATIONS', 'ADMIN', 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR']); // read-only for FINANCE_OPERATOR
    const db = await PostgresConnectionManager.getClient();
    return await listResponse({ req, auth, db, spec: deskList(resolveActorUserId(auth)), json: (list) => ({ viewerRole: auth.role, rows: list.rows }) });
  } catch (err) {
    return disbursementErrorResponse(err);
  }
}
