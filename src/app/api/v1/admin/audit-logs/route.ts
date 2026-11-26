// =============================================================================
// Phase 21 Workstream M: Read-Only Audit & Evidence Centre API
// GET /api/v1/admin/audit-logs -> Paginated, filtered, masked audit trail viewer
// PUT/PATCH/DELETE/POST explicitly disallowed (405 Method Not Allowed) + DB trigger immutable
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { sanitizeAuditDetails } from '@/lib/admin/audit-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_AUDIT_LOGS');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const actorId = sp.get('actorId')?.trim();
    const role = sp.get('role')?.trim();
    const entityType = sp.get('entityType')?.trim();
    const entityId = sp.get('entityId')?.trim();
    const action = sp.get('action')?.trim();
    const correlationId = sp.get('correlationId')?.trim();
    const dateFrom = sp.get('dateFrom')?.trim();
    const dateTo = sp.get('dateTo')?.trim();
    const source = sp.get('source') === 'auth' ? 'auth' : 'platform';
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    if (source === 'auth') {
      const conditions: string[] = ['1=1'];
      const params: any[] = [];
      if (actorId && !isNaN(Number(actorId))) {
        params.push(Number(actorId));
        conditions.push(`auth_user_id = $${params.length}`);
      }
      if (role) {
        params.push(role);
        conditions.push(`actor_role = $${params.length}`);
      }
      if (action) {
        params.push(`%${action}%`);
        conditions.push(`event_type ILIKE $${params.length}`);
      }
      if (dateFrom) {
        params.push(dateFrom);
        conditions.push(`created_at >= $${params.length}::timestamptz`);
      }
      if (dateTo) {
        params.push(dateTo);
        conditions.push(`created_at <= $${params.length}::timestamptz`);
      }
      const where = conditions.join(' AND ');
      const countRes = await db.query<any>(`SELECT COUNT(*)::int AS total FROM auth_audit_events WHERE ${where};`, params);
      const rowsRes = await db.query<any>(
        `SELECT id, event_type AS action_type, auth_user_id AS actor_id, actor_role,
                'AUTH_SESSION' AS target_entity_type, COALESCE(session_id, '-') AS target_entity_id,
                outcome, details_json AS details, created_at
         FROM auth_audit_events
         WHERE ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
        [...params, limit, offset]
      );

      return NextResponse.json({
        success: true,
        source: 'auth_audit_events',
        pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
        logs: rowsRes.rows.map((r: any) => ({
          ...r,
          details: sanitizeAuditDetails(r.details),
        })),
      });
    }

    const conditions: string[] = ['1=1'];
    const params: any[] = [];

    if (actorId && !isNaN(Number(actorId))) {
      params.push(Number(actorId));
      conditions.push(`actor_id = $${params.length}`);
    }
    if (role) {
      params.push(role);
      conditions.push(`actor_role = $${params.length}`);
    }
    if (entityType) {
      params.push(entityType);
      conditions.push(`target_entity_type = $${params.length}`);
    }
    if (entityId) {
      params.push(`%${entityId}%`);
      conditions.push(`target_entity_id ILIKE $${params.length}`);
    }
    if (action) {
      params.push(`%${action}%`);
      conditions.push(`action_type ILIKE $${params.length}`);
    }
    if (correlationId) {
      params.push(`%${correlationId}%`);
      conditions.push(`details::text ILIKE $${params.length}`);
    }
    if (dateFrom) {
      params.push(dateFrom);
      conditions.push(`created_at >= $${params.length}::timestamptz`);
    }
    if (dateTo) {
      params.push(dateTo);
      conditions.push(`created_at <= $${params.length}::timestamptz`);
    }

    const whereClause = conditions.join(' AND ');
    const countRes = await db.query<any>(
      `SELECT COUNT(*)::int AS total FROM audit_events WHERE ${whereClause};`,
      params
    );
    const listRes = await db.query<any>(
      `SELECT id, actor_id, actor_role, action_type, target_entity_type,
              target_entity_id, previous_state_hash, new_state_hash, details, created_at
       FROM audit_events
       WHERE ${whereClause}
       ORDER BY created_at DESC, id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
      [...params, limit, offset]
    );

    return NextResponse.json({
      success: true,
      source: 'audit_events',
      immutabilityNotice: 'Audit logs are strictly read-only in UI/API and append-only at PostgreSQL trigger level (trg_audit_events_immutability).',
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      logs: listRes.rows.map((r: any) => ({
        ...r,
        details: sanitizeAuditDetails(r.details),
      })),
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
