// =============================================================================
// Phase 93: Audit-logged, masked operational CSV exports for staff.
// GET /api/v1/admin/exports/[kind] — the one address that serves staff CSV files.
// Phase 95: every staff list exports here, with the filters, order and masking of its screen.
// Security:
//   - Strict per-kind role check here, and again in the list's own route
//   - Masked identifiers only (PAN/Aadhaar/mobile); never passwords, tokens, or secrets
//   - Formula-injection neutralization (=, +, -, @, tab, CR prefixed with single quote)
//   - Bounded row limit (max 5,000 rows), stated in the file and on the screen when it is reached
//   - Every export writes an immutable ADMIN_CSV_EXPORT_DOWNLOADED audit event
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService, AdminPermission } from '@/lib/admin/admin-rbac';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { COMPLAINT_SQL } from '@/lib/compliance/complaints';
import { RBACGuard, type UserRole } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { formatIndiaDate } from '@/lib/ui/format';
import { GET as auditLogs } from '../../audit-logs/route';
import { GET as borrowers } from '../../borrowers/route';
import { GET as documents } from '../../documents/route';
import { GET as identityChecks } from '../../kyc/route';
import { GET as lenders } from '../../lenders/route';
import { GET as loanOperations } from '../../loan-operations/route';
import { GET as marketplace } from '../../marketplace-oversight/route';
import { GET as outbox } from '../../outbox/route';
import { GET as repayments } from '../../servicing/route';
import { GET as tasks } from '../../tasks/route';
import { GET as underwriting } from '../../underwriting/route';
import { GET as disbursementDesk } from '../../../operations/disbursement-desk/route';
import { GET as overdueCases } from '../../../servicing/cases/route';

export const dynamic = 'force-dynamic';

type Kind = { permission?: AdminPermission; roles?: UserRole[]; view?: string; list: (req: NextRequest) => Promise<NextResponse> };
const OPS: UserRole[] = ['ADMIN', 'OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER'];

/** Each kind carries the rule of its list's route (a test compares the two for every role). */
const KINDS: Record<string, Kind> = {
  [LISTS.borrowers.key]: { permission: 'VIEW_BORROWERS', list: borrowers },
  [LISTS.lenders.key]: { permission: 'VIEW_LENDERS', list: lenders },
  [LISTS.grievances.key]: { permission: 'VIEW_GRIEVANCES', list: grievances },
  [LISTS.audit.key]: { permission: 'VIEW_AUDIT_LOGS', list: auditLogs },
  [LISTS.kyc.key]: { permission: 'VIEW_KYC_QUEUE', list: identityChecks },
  [LISTS.documents.key]: { permission: 'VIEW_DOCUMENT_VAULT', list: documents },
  [LISTS.underwriting.key]: { permission: 'VIEW_UNDERWRITING_QUEUE', list: underwriting },
  [LISTS.tasks.key]: { roles: OPS, list: tasks },
  [LISTS.listings.key]: { permission: 'VIEW_MARKETPLACE_OVERSIGHT', list: marketplace },
  [LISTS.commitments.key]: { permission: 'VIEW_MARKETPLACE_OVERSIGHT', view: 'commitments', list: marketplace },
  [LISTS.agreements.key]: { permission: 'VIEW_LOAN_OPERATIONS', list: loanOperations },
  [LISTS.readiness.key]: { permission: 'VIEW_LOAN_OPERATIONS', view: 'readiness', list: loanOperations },
  [LISTS.desk.key]: { roles: [...OPS, 'COMPLIANCE', 'AUDITOR', 'FINANCE_OPERATOR'], list: disbursementDesk },
  [LISTS.schedules.key]: { permission: 'VIEW_SERVICING_OVERSIGHT', list: repayments },
  [LISTS.installments.key]: { permission: 'VIEW_SERVICING_OVERSIGHT', view: 'installments', list: repayments },
  [LISTS.overdue.key]: { roles: OPS, list: overdueCases },
  [LISTS.outbox.key]: { roles: ['ADMIN', 'COMPLIANCE'], list: outbox },
};

const at = (v: unknown) => formatIndiaDate(v as string, { withTime: true });
const GRIEVANCES: ListSpec = {
  meta: LISTS.grievances,
  select: 'gt.*',
  from: 'grievance_tickets gt',
  search: ['gt.ticket_number', 'gt.subject', 'gt.participant_id', '(SELECT i.full_legal_name FROM identity_records i WHERE i.participant_id = gt.participant_id LIMIT 1)'],
  filters: { status: 'gt.status', priority: 'gt.priority',
    open: () => COMPLAINT_SQL.OPEN, overdue: () => `(${COMPLAINT_SQL.PAST}) OR (${COMPLAINT_SQL.ACK})`, mine: (_v, { bind, viewerUserId }) => `gt.gro_assigned_user_id = ${bind(viewerUserId)}::bigint`,
  },
  ids: { customer: 'gt.participant_id' },
  date: { sql: 'gt.created_at', type: 'timestamp' },
  sorts: { raised: 'gt.created_at' },
  tie: 'gt.id',
  csv: [
    ['Complaint', (r) => r.ticket_number], ['Customer number', (r) => r.participant_id], ['Category', (r) => r.category], ['Priority', (r) => r.priority], ['Status', (r) => r.status], ['Subject', (r) => r.subject],
    ['Acknowledge by', (r) => at(r.acknowledgment_due_at)], ['Resolve by', (r) => at(r.resolution_due_at)], ['Resolved', (r) => at(r.resolved_at)], ['Raised', (r) => at(r.created_at)],
  ],
};
async function grievances(req: NextRequest): Promise<NextResponse> {
  const auth = await AdminRbacService.authorize(req, 'VIEW_GRIEVANCES');
  return listResponse({ req, auth, db: await PostgresConnectionManager.getClient(), spec: GRIEVANCES, json: () => ({}) });
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kind: string }> }
) {
  const params = await context.params;
  try {
    const name = String(params.kind || '').trim().toLowerCase();
    const kind = Object.prototype.hasOwnProperty.call(KINDS, name) ? KINDS[name] : undefined;
    if (!kind) {
      return NextResponse.json(
        { success: false, code: 'INVALID_EXPORT_KIND', error: `Supported exports: ${Object.keys(KINDS).join(', ')}.` },
        { status: 400 }
      );
    }
    if (kind.permission) await AdminRbacService.authorize(req, kind.permission);
    else requireExactRole(await RBACGuard.extractAuthVerified(req), kind.roles || []);
    if (kind.view) req.nextUrl.searchParams.set('view', kind.view);
    return await kind.list(req);
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
