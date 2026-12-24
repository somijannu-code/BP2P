// Phase 95: GET /api/v1/admin/customers/[id]/activity — what happened on one customer's account, newest first: what the
// customer did, what staff did to their records, and their sign-ins. Read from the two audit logs, so it is open only to
// roles that may read the audit log. Shows who, what and when; the recorded details stay on the audit log screen.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { staffLabel } from '@/lib/admin/staff-names';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';

export const dynamic = 'force-dynamic';

const activityOf = (participantId: string, signInId: string | null, viewerId: number): ListSpec => ({
  meta: LISTS.activity,
  select: 'e.id, e.log, e.action_type, e.actor_id, e.actor_role, e.target_entity_type, e.target_entity_id, e.outcome, e.created_at, au.display_name',
  from: `(
    SELECT 'platform' AS log, a.id, a.action_type, a.actor_id, a.actor_role, a.target_entity_type, a.target_entity_id, NULL::text AS outcome, a.created_at, a.details ->> 'participantId' AS about FROM audit_events a
    UNION ALL
    SELECT 'auth', s.id, s.event_type, s.auth_user_id, COALESCE(s.actor_role, ''), 'AUTH_SESSION', '', s.outcome, s.created_at, NULL FROM auth_audit_events s
  ) e LEFT JOIN auth_users au ON au.id = e.actor_id AND au.role NOT IN ('BORROWER', 'LENDER')`,
  search: ['e.action_type'],
  // Done by the customer, or done to a record that belongs to them.
  extra: ({ bind }) => {
    const pid = bind(participantId);
    const uid = bind(signInId);
    return [`(
      e.actor_id = ${uid}::bigint
      OR e.about = ${pid}::text
      OR (e.log = 'platform' AND e.target_entity_type IN ('BORROWER', 'LENDER', 'PARTICIPANT') AND e.target_entity_id = ${pid}::text)
      OR (e.target_entity_type = 'AUTH_USER' AND e.target_entity_id = ${uid}::text)
      OR (e.target_entity_type = 'BORROWER_LOAN_REQUEST' AND e.target_entity_id IN (SELECT lr.id::text FROM borrower_loan_requests lr WHERE lr.borrower_id = ${pid}::bigint OR lr.auth_user_id = ${uid}::bigint))
      OR (e.target_entity_type = 'VERIFICATION_CASE' AND e.target_entity_id IN (SELECT vc.id::text FROM verification_cases vc WHERE vc.participant_id = ${pid}::bigint))
      OR (e.target_entity_type = 'CA_VERIFICATION_CASE' AND e.target_entity_id IN (SELECT cc.id::text FROM ca_certification_verification_cases cc WHERE cc.lender_id = ${pid}::bigint))
      OR (e.target_entity_type = 'GRIEVANCE_TICKET' AND e.target_entity_id IN (SELECT g.id::text FROM grievance_tickets g WHERE g.participant_id = ${pid}::bigint))
      OR (e.target_entity_type = 'P2P_SERVICING_CASE' AND e.target_entity_id IN (SELECT sc.id::text FROM p2p_servicing_cases sc WHERE sc.borrower_id = ${pid}::bigint))
    )`];
  },
  filters: {},
  date: { sql: 'e.created_at', type: 'timestamp' },
  sorts: { recorded: 'e.created_at' },
  thenBy: 'e.log',
  tie: 'e.id',
  map: (rows) => rows.map((r) => ({
    id: `${r.log}-${r.id}`, action: r.action_type, recordType: r.target_entity_type, record: r.target_entity_id, outcome: r.outcome, at: r.created_at,
    by: r.actor_id === null ? 'The platform' : String(r.actor_id) === signInId ? 'The customer' : staffLabel(r.actor_id, r.actor_role, viewerId, r.display_name),
  })),
});

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_AUDIT_LOGS');
    const { id } = await context.params;
    const db = await PostgresConnectionManager.getClient();
    const found = /^\d{1,18}$/.test(id)
      ? (await db.query<any>(`SELECT p.id, u.id AS sign_in_id FROM participants p LEFT JOIN auth_users u ON u.participant_id = p.id WHERE p.id = $1::bigint;`, [id])).rows[0]
      : null;
    if (!found) return NextResponse.json({ success: false, code: 'CUSTOMER_NOT_FOUND', error: 'No customer has this number.' }, { status: 404 });
    return await listResponse({
      req, auth, db, spec: activityOf(id, found.sign_in_id ? String(found.sign_in_id) : null, auth.authUserId || Number(auth.userId)),
      json: (list) => ({ events: list.rows }),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
