// =============================================================================
// Phase 93: Audit-logged, masked operational CSV exports for staff.
// GET /api/v1/admin/exports/[kind] where kind ∈ borrowers | lenders | grievances | audit-logs
// Security:
//   - Strict per-kind RBAC permission check
//   - Masked identifiers only (PAN/Aadhaar/mobile); never passwords, tokens, or secrets
//   - Formula-injection neutralization (=, +, -, @, tab, CR prefixed with single quote)
//   - Bounded row limit (max 5,000 rows)
//   - Every export writes an immutable ADMIN_CSV_EXPORT_DOWNLOADED audit event
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService, AdminPermission } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { maskIndianMobile } from '@/lib/validation/indian-mobile';

export const dynamic = 'force-dynamic';

const MAX_EXPORT_ROWS = 5000;

function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function buildCsv(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(',')),
  ].join('\r\n') + '\r\n';
}

const KIND_PERMISSION: Record<string, AdminPermission> = {
  borrowers: 'VIEW_BORROWERS',
  lenders: 'VIEW_LENDERS',
  grievances: 'VIEW_GRIEVANCES',
  'audit-logs': 'VIEW_AUDIT_LOGS',
};

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kind: string }> }
) {
  const params = await context.params;
  try {
    const kind = String(params.kind || '').trim().toLowerCase();
    const perm = KIND_PERMISSION[kind];
    if (!perm) {
      return NextResponse.json(
        { success: false, code: 'INVALID_EXPORT_KIND', error: 'Supported exports: borrowers, lenders, grievances, audit-logs.' },
        { status: 400 }
      );
    }

    const auth = await AdminRbacService.authorize(req, perm);
    const db = await PostgresConnectionManager.getClient();

    let csv = '';
    let rowCount = 0;

    if (kind === 'borrowers') {
      const r = await db.query<any>(
        `SELECT p.id, p.status, p.email, p.mobile_number, p.registered_at,
                i.pan_masked, i.aadhaar_masked,
                bp.employment_type, bp.declared_monthly_income_paise, bp.verified_monthly_income_paise, bp.bureau_score
         FROM participants p
         LEFT JOIN identity_records i ON i.participant_id = p.id
         LEFT JOIN borrower_profiles bp ON bp.participant_id = p.id
         WHERE p.participant_type = 'BORROWER'
         ORDER BY p.id ASC
         LIMIT $1;`,
        [MAX_EXPORT_ROWS]
      );
      rowCount = r.rows.length;
      csv = buildCsv(
        ['participant_id', 'status', 'email', 'mobile_masked', 'pan_masked', 'aadhaar_masked', 'employment_type', 'declared_income_paise', 'verified_income_paise', 'bureau_score', 'registered_at'],
        r.rows.map((x: any) => [
          x.id, x.status, x.email, maskIndianMobile(x.mobile_number),
          x.pan_masked || '', x.aadhaar_masked || '', x.employment_type || '',
          x.declared_monthly_income_paise ?? '', x.verified_monthly_income_paise ?? '',
          x.bureau_score ?? '', x.registered_at ? new Date(x.registered_at).toISOString() : '',
        ])
      );
    } else if (kind === 'lenders') {
      const r = await db.query<any>(
        `SELECT p.id, p.participant_type, p.status, p.email, p.mobile_number, p.registered_at,
                i.pan_masked, lp.ca_cert_verification_status, lp.active_platform_investments_paise,
                lp.declared_outside_p2p_exposure_paise, lp.risk_tolerance_profile
         FROM participants p
         LEFT JOIN identity_records i ON i.participant_id = p.id
         LEFT JOIN lender_profiles lp ON lp.participant_id = p.id
         WHERE p.participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER')
         ORDER BY p.id ASC
         LIMIT $1;`,
        [MAX_EXPORT_ROWS]
      );
      rowCount = r.rows.length;
      csv = buildCsv(
        ['participant_id', 'type', 'status', 'email', 'mobile_masked', 'pan_masked', 'ca_cert_status', 'active_investments_paise', 'outside_exposure_paise', 'risk_profile', 'registered_at'],
        r.rows.map((x: any) => [
          x.id, x.participant_type, x.status, x.email, maskIndianMobile(x.mobile_number),
          x.pan_masked || '', x.ca_cert_verification_status || '',
          x.active_platform_investments_paise ?? 0, x.declared_outside_p2p_exposure_paise ?? 0,
          x.risk_tolerance_profile || '', x.registered_at ? new Date(x.registered_at).toISOString() : '',
        ])
      );
    } else if (kind === 'grievances') {
      const r = await db.query<any>(
        `SELECT ticket_number, participant_id, category, priority, status, subject,
                acknowledgment_due_at, resolution_due_at, resolved_at, created_at
         FROM grievance_tickets
         ORDER BY created_at DESC
         LIMIT $1;`,
        [MAX_EXPORT_ROWS]
      );
      rowCount = r.rows.length;
      csv = buildCsv(
        ['ticket_number', 'participant_id', 'category', 'priority', 'status', 'subject', 'ack_due_at', 'resolution_due_at', 'resolved_at', 'created_at'],
        r.rows.map((x: any) => [
          x.ticket_number, x.participant_id, x.category, x.priority, x.status, x.subject,
          x.acknowledgment_due_at ? new Date(x.acknowledgment_due_at).toISOString() : '',
          x.resolution_due_at ? new Date(x.resolution_due_at).toISOString() : '',
          x.resolved_at ? new Date(x.resolved_at).toISOString() : '',
          x.created_at ? new Date(x.created_at).toISOString() : '',
        ])
      );
    } else if (kind === 'audit-logs') {
      const r = await db.query<any>(
        `SELECT id, event_type, actor_role, outcome, created_at
         FROM auth_audit_events
         ORDER BY created_at DESC, id DESC
         LIMIT $1;`,
        [MAX_EXPORT_ROWS]
      );
      rowCount = r.rows.length;
      csv = buildCsv(
        ['id', 'event_type', 'actor_role', 'outcome', 'created_at'],
        r.rows.map((x: any) => [
          x.id, x.event_type, x.actor_role || '', x.outcome,
          x.created_at ? new Date(x.created_at).toISOString() : '',
        ])
      );
    }

    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_CSV_EXPORT_DOWNLOADED',
      targetEntityType: 'EXPORT_REGISTER',
      targetEntityId: kind,
      details: { rowCount },
      client: db,
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="bankscart-${kind}-${dateStamp}.csv"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
