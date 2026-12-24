// Phase 95: GET /api/v1/servicing/cases — every loan that is behind on repayments, with who is following it up, the last
// contact, the latest promise and the next step. Search, filters ("my cases", broken promises, follow-ups due), paging
// and export. Same roles as the "Overdue loan cases" screen.
import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME, customerJoins } from '@/lib/admin/lists/sql';
import { staffLabel } from '@/lib/admin/staff-names';
import { followUpErrorResponse } from '@/lib/servicing/follow-up-http';
import { followUpsReady, followUpStaff, OVERDUE_CASE_SQL, promiseStateSql } from '@/lib/servicing/follow-ups';
import { CONTACT_CHANNELS, CONTACT_OUTCOMES } from '@/lib/servicing/follow-up-policy';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

function overdueList(ready: boolean, viewerUserId: number): ListSpec {
  // Before migration 082 there is no contact log: the same columns are read as empty.
  const today = `'${istBusinessDate()}'`;
  const log = ready
    ? `LEFT JOIN LATERAL (SELECT c.id, c.contacted_at, c.channel, c.outcome, c.next_action_date FROM p2p_collection_contacts c WHERE c.case_id = sc.id ORDER BY c.contacted_at DESC, c.id DESC LIMIT 1) lc ON TRUE
       LEFT JOIN LATERAL (SELECT c.promise_amount_paise, c.promise_date, ${promiseStateSql(today)} AS state FROM p2p_collection_contacts c WHERE c.case_id = sc.id AND c.promise_date IS NOT NULL ORDER BY c.contacted_at DESC, c.id DESC LIMIT 1) lp ON TRUE`
    : `LEFT JOIN (SELECT NULL::bigint AS id, NULL::timestamptz AS contacted_at, NULL::text AS channel, NULL::text AS outcome, NULL::date AS next_action_date) lc ON FALSE
       LEFT JOIN (SELECT NULL::bigint AS promise_amount_paise, NULL::date AS promise_date, NULL::text AS state) lp ON FALSE`;
  const next: Record<string, string> = { DUE: `lc.next_action_date <= ${today}::date`, NEVER_CONTACTED: 'lc.id IS NULL', BROKEN: `lp.state = 'BROKEN'`, OPEN: `lp.state = 'OPEN'` };
  return {
    meta: LISTS.overdue,
    select: `sc.id, sc.agreement_id, a.agreement_number, sc.borrower_id, ${CUSTOMER_NAME} AS borrower_name, sc.current_dpd, sc.dpd_bucket, sc.total_overdue_paise,
             sc.oldest_unpaid_due_date, sc.case_status, sc.assigned_to_user_id, au.role AS assigned_role, au.display_name AS assigned_name,
             lc.contacted_at, lc.channel, lc.outcome, lc.next_action_date, lp.promise_amount_paise, lp.promise_date, lp.state AS promise_state`,
    from: `p2p_servicing_cases sc JOIN p2p_loan_agreements a ON a.id = sc.agreement_id ${customerJoins('sc.borrower_id')}
           LEFT JOIN auth_users au ON au.id = sc.assigned_to_user_id ${log}`,
    where: OVERDUE_CASE_SQL,
    search: ['a.agreement_number', 'sc.borrower_id', CUSTOMER_NAME],
    filters: {
      late: 'sc.dpd_bucket', caseStatus: 'sc.case_status',
      who: (v, { bind }) => (v === 'ME' ? `sc.assigned_to_user_id = ${bind(viewerUserId)}::bigint` : 'sc.assigned_to_user_id IS NULL'),
      next: (v) => next[v] || 'FALSE',
    },
    ids: { borrower: 'sc.borrower_id' },
    date: { sql: 'sc.oldest_unpaid_due_date', type: 'date' },
    sorts: { late: 'sc.current_dpd', amount: 'sc.total_overdue_paise', nextAction: 'lc.next_action_date' },
    tie: 'sc.id',
    map: (rows) => rows.map((r) => ({
      id: String(r.id), agreementId: String(r.agreement_id), agreementNumber: r.agreement_number, borrowerId: String(r.borrower_id), borrowerName: r.borrower_name,
      dpd: Number(r.current_dpd), dpdBucket: r.dpd_bucket, overduePaise: String(r.total_overdue_paise), oldestUnpaid: indiaDate(r.oldest_unpaid_due_date), caseStatus: r.case_status,
      assignedTo: r.assigned_to_user_id === null ? null : { userId: String(r.assigned_to_user_id), label: staffLabel(r.assigned_to_user_id, r.assigned_role, viewerUserId, r.assigned_name) },
      lastContact: r.contacted_at ? { at: r.contacted_at, channel: CONTACT_CHANNELS[r.channel as keyof typeof CONTACT_CHANNELS], outcome: CONTACT_OUTCOMES[r.outcome as keyof typeof CONTACT_OUTCOMES] } : null,
      promise: r.promise_date ? { amountPaise: String(r.promise_amount_paise), date: indiaDate(r.promise_date), state: r.promise_state } : null,
      nextActionDate: indiaDate(r.next_action_date),
    })),
    csv: [
      ['Agreement', (r) => r.agreementNumber], ['Borrower number', (r) => r.borrowerId], ['Borrower', (r) => r.borrowerName], ['Days late', (r) => r.dpd], ['Overdue (rupees)', (r) => csvRupees(r.overduePaise)],
      ['Oldest unpaid', (r) => r.oldestUnpaid], ['Case', (r) => r.caseStatus], ['Assigned to', (r) => r.assignedTo?.label], ['Last contact', (r) => indiaDate(r.lastContact?.at)], ['Outcome', (r) => r.lastContact?.outcome],
      ['Promised (rupees)', (r) => csvRupees(r.promise?.amountPaise)], ['Promised by', (r) => r.promise?.date], ['Promise', (r) => r.promise?.state], ['Next action', (r) => r.nextActionDate],
    ],
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER']);
    const viewer = resolveActorUserId(auth);
    const db = await PostgresConnectionManager.getClient();
    const ready = await followUpsReady(db);
    return await listResponse({
      req, auth, db, spec: overdueList(ready, viewer),
      json: async (list) => ({ cases: list.rows, followUpsReady: ready, viewerUserId: String(viewer), staff: await followUpStaff(db, viewer) }),
    });
  } catch (err) {
    return followUpErrorResponse(err);
  }
}
