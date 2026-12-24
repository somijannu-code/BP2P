// =============================================================================
// Phase 21 Workstream M: Read-Only Audit & Evidence Centre API
// GET /api/v1/admin/audit-logs -> Paginated, filtered, masked audit trail viewer
// PUT/PATCH/DELETE/POST explicitly disallowed (405 Method Not Allowed) + DB trigger immutable
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { auditVisibleTo } from '@/lib/compliance/restricted-audit';
import { sanitizeAuditDetails } from '@/lib/admin/audit-logger';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, searchTrace, type ListSpec } from '@/lib/admin/lists/query';
import { formatIndiaDate } from '@/lib/ui/format';

export const dynamic = 'force-dynamic';

const textFilter = (sql: string) => (v: string, bind: (x: unknown) => string) => `${sql} ILIKE ${bind(`%${v.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)}::text`;
/** Extra filters callers of this API already use (exact record type, part of a record number, action or correlation id, exact times). */
const EXTRA: Record<string, (v: string, bind: (x: unknown) => string) => string> = {
  entityType: (v, bind) => `e.target_entity_type = ${bind(v)}::text`,
  entityId: textFilter('e.target_entity_id'),
  action: textFilter('e.action_type'),
  correlationId: textFilter('e.details::text'),
  dateFrom: (v, bind) => `e.created_at >= ${bind(v)}::timestamptz`,
  dateTo: (v, bind) => `e.created_at <= ${bind(v)}::timestamptz`,
};

const COLUMNS: ListSpec['csv'] = [
  ['Time (India)', (r) => formatIndiaDate(r.created_at, { withTime: true })], ['Done by (role)', (r) => r.actor_role], ['Sign-in number', (r) => r.actor_id],
  ['Action', (r) => r.action_type], ['Record type', (r) => r.target_entity_type], ['Record', (r) => r.target_entity_id], ['Outcome', (r) => r.outcome],
  ['Details (identifiers removed)', (r) => JSON.stringify(r.details ?? {})],
];
const redacted = (rows: any[]) => rows.map((r) => ({ ...r, details: sanitizeAuditDetails(r.details) }));

/** Both logs as one shape (alias e), so the same filters, order and redaction apply. Suspicious-activity events: ADMIN and COMPLIANCE only, in the file too. */
function auditSpec(source: 'platform' | 'auth', sp: URLSearchParams, role: string): ListSpec {
  return {
    meta: LISTS.audit,
    select: 'e.*',
    from: source === 'auth'
      ? `(SELECT id, event_type AS action_type, auth_user_id AS actor_id, COALESCE(actor_role, '') AS actor_role, 'AUTH_SESSION' AS target_entity_type,
                 COALESCE(session_id, '-') AS target_entity_id, outcome, details_json AS details, created_at FROM auth_audit_events) e`
      : `(SELECT id, actor_id, actor_role, action_type, target_entity_type, target_entity_id, previous_state_hash, new_state_hash, details, created_at FROM audit_events WHERE ${auditVisibleTo(role)}) e`,
    search: ['e.action_type', 'e.target_entity_type', 'e.target_entity_id'],
    searchSql: (text, { bind }) => {
      // "Loan request" finds LOAN_REQUEST: people type words, the log stores codes.
      const p = bind(`%${text.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\s+/g, '%')}%`);
      return `(e.action_type ILIKE ${p}::text OR e.target_entity_type ILIKE ${p}::text OR e.target_entity_id ILIKE ${p}::text)`;
    },
    // The log itself is chosen above; `source` always matches here so the other filters can sit beside it.
    filters: { source: () => 'TRUE', role: 'e.actor_role' },
    ids: { actorId: 'e.actor_id' },
    extra: ({ bind }) => Object.entries(EXTRA).filter(([k]) => sp.get(k)?.trim()).map(([k, sql]) => sql(sp.get(k)!.trim().slice(0, 100), bind)),
    extraFilters: Object.fromEntries(Object.keys(EXTRA).filter((k) => sp.get(k)?.trim()).map((k) => {
      const v = sp.get(k)!.trim().slice(0, 100);
      // Typed text could be somebody's details, so only a trace of it is kept.
      return [k, ['entityId', 'action', 'correlationId'].includes(k) ? JSON.stringify(searchTrace(v)) : v];
    })),
    date: { sql: 'e.created_at', type: 'timestamp' },
    sorts: { recorded: 'e.created_at' },
    tie: 'e.id',
    map: redacted,
    csv: COLUMNS,
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_AUDIT_LOGS');
    const db = await PostgresConnectionManager.getClient();
    const sp = req.nextUrl.searchParams;
    if (sp.get('source') === 'platform') sp.delete('source');
    for (const k of ['dateFrom', 'dateTo']) {
      const raw = sp.get(k)?.trim();
      const at = raw ? new Date(raw) : null;
      if (at && !Number.isNaN(at.getTime()) && at.getUTCFullYear() >= 1900 && at.getUTCFullYear() <= 9999) sp.set(k, at.toISOString());
      else if (raw) {
        return NextResponse.json({ success: false, code: 'INVALID_FILTER', error: 'Enter real dates.' }, { status: 400 });
      }
    }
    const source = sp.get('source') === 'auth' ? 'auth' : 'platform';
    return await listResponse({
      req, auth, db, spec: auditSpec(source, sp, auth.role),
      json: (list) => ({
        source: source === 'auth' ? 'auth_audit_events' : 'audit_events',
        immutabilityNotice: 'Audit logs are strictly read-only in UI/API and append-only at PostgreSQL trigger level (trg_audit_events_immutability).',
        logs: list.rows,
      }),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST() {
  return NextResponse.json(
    { success: false, code: 'AUDIT_LOG_IMMUTABLE', error: 'Direct audit log modification via API is strictly prohibited.' },
    { status: 405 }
  );
}
export async function PUT() {
  return POST();
}
export async function PATCH() {
  return POST();
}
export async function DELETE() {
  return POST();
}
