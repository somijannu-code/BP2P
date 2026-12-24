// =============================================================================
// Phase 21 Workstream L: Centralized Compliance Centre API
// GET  /api/v1/admin/compliance-centre -> Register, CA cases, DPDP, AML sources, Blockers
// POST /api/v1/admin/compliance-centre -> Create compliance task / formally approve task
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { reviewNoteText, missingReviewNoteResponse } from '@/lib/http/review-note';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { dataResidencyReport } from '@/lib/infra/data-residency';
import { BcpRegisterService, BCP_DRILL_MAX_AGE_DAYS } from '@/lib/bcp/register-exports';
import { complianceAttention } from '@/lib/compliance/attention';
import { ProviderStatusService } from '@/lib/infra/provider-status';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_COMPLIANCE_CENTRE');
    const db = await PostgresConnectionManager.getClient();

    const [tasksRes, caRes, dpdpRes, amlRes, govRes, providers, bcp, attention] = await Promise.all([
      db.query<any>(
        `SELECT t.*, u.email AS owner_email
         FROM compliance_task_register t
         LEFT JOIN auth_users u ON u.id = t.owner_auth_user_id
         ORDER BY CASE t.status WHEN 'BLOCKED' THEN 1 WHEN 'OPEN' THEN 2 WHEN 'IN_PROGRESS' THEN 3 WHEN 'PENDING_APPROVAL' THEN 4 ELSE 5 END, t.due_date ASC;`
      ),
      db.query<any>(
        `SELECT id, case_uuid, lender_id, ca_membership_number, ca_udin, ca_certified_net_worth_paise,
                maker_user_id, checker_user_id, status, decision_reason, created_at
         FROM ca_certification_verification_cases
         ORDER BY created_at DESC LIMIT 25;`
      ),
      db.query<any>(
        `SELECT provision_section, provision_title, commencement_status, platform_implementation_status, scheduled_commencement_date
         FROM dpdp_commencement_register ORDER BY scheduled_commencement_date ASC;`
      ),
      db.query<any>(
        `SELECT source_code, issuing_authority, version_tag, refresh_status, last_refreshed_at
         FROM aml_screening_sources ORDER BY source_code ASC;`
      ),
      db.query<any>(`SELECT config_status, ombudsman_eligible, ombudsman_scheme_notes FROM grievance_governance_config WHERE id = 1;`),
      ProviderStatusService.buildProviderMatrix(db),
      BcpRegisterService.freshness(db),
      complianceAttention(db, auth.role),
    ]);

    return NextResponse.json({
      success: true,
      complianceBoundaryNotice:
        'Application task status and system alerts do NOT constitute formal legal sign-off or RBI Certificate of Registration (CoR).',
      tasks: tasksRes.rows,
      caCertificationCases: caRes.rows,
      dpdpRegister: dpdpRes.rows,
      amlSources: amlRes.rows,
      grievanceGovernance: govRes.rows[0] || { config_status: 'PENDING_BOARD_APPOINTMENT' },
      financialGate: FinancialExecutionGate.getGateStatus(),
      regulatoryGate: RegulatoryExecutionGate.getGateStatus(),
      productionBlockers: providers.filter((p) => p.status !== 'CONNECTED_AND_VERIFIED'),
      attention,
      // Phase 87: two operational controls with regulatory weight (region names and dates only).
      controls: {
        dataResidency: dataResidencyReport(),
        businessContinuity: { ...bcp, maxAgeDays: BCP_DRILL_MAX_AGE_DAYS },
      },
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || 'CREATE').toUpperCase();

    if (action === 'APPROVE') {
      const auth = await AdminRbacService.authorize(req, 'APPROVE_COMPLIANCE_TASK');
      const db = await PostgresConnectionManager.getClient();
      const taskId = Number(body.taskId);
      const actorId = auth.authUserId || Number(auth.userId);

      const curRes = await db.query<any>(`SELECT * FROM compliance_task_register WHERE id = $1;`, [taskId]);
      if (curRes.rows.length === 0) {
        return NextResponse.json({ success: false, error: 'NOT_FOUND: Compliance task not found.' }, { status: 404 });
      }
      const task = curRes.rows[0];
      if (task.created_by_user_id && Number(task.created_by_user_id) === Number(actorId)) {
        return NextResponse.json(
          { success: false, code: 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED', error: 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED: Creator cannot formally approve their own compliance task.' },
          { status: 403 }
        );
      }
      // The approver records what they checked; it is kept in the audit record.
      const approvalNote = reviewNoteText(body.notes);
      const noteError = missingReviewNoteResponse(approvalNote, 'what evidence you checked');
      if (noteError) return noteError;

      const upd = await db.query<any>(
        `UPDATE compliance_task_register
         SET status = 'COMPLETED',
             formal_approval_status = 'FORMALLY_APPROVED',
             approved_by_user_id = $1,
             approved_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2
         RETURNING *;`,
        [actorId, taskId]
      );

      await recordAdminAuditEvent({
        auth,
        actionType: 'COMPLIANCE_TASK_APPROVED',
        targetEntityType: 'COMPLIANCE_TASK',
        targetEntityId: String(taskId),
        details: { title: task.title, evidenceSummary: task.evidence_summary, approvalNote },
        client: db,
      });

      return NextResponse.json({ success: true, task: upd.rows[0] });
    }

    const auth = await AdminRbacService.authorize(req, 'MANAGE_COMPLIANCE_TASKS');
    const db = await PostgresConnectionManager.getClient();
    const actorId = auth.authUserId || Number(auth.userId);

    const title = String(body.title || '').trim();
    const category = String(body.category || 'REGULATORY_GOVERNANCE').trim();
    const regulatoryReference = String(body.regulatoryReference || '').trim();
    const assignedRole = String(body.assignedRole || 'COMPLIANCE').trim();
    const dueDate = String(body.dueDate || '').trim();
    const evidenceSummary = String(body.evidenceSummary || '').trim();
    const evidenceUri = body.evidenceUri ? String(body.evidenceUri).trim() : null;

    if (!title || !dueDate) {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: title and dueDate are required.' },
        { status: 400 }
      );
    }

    const ins = await db.query<any>(
      `INSERT INTO compliance_task_register (
         title, category, regulatory_reference, owner_auth_user_id, assigned_role,
         status, due_date, evidence_uri, evidence_summary, is_system_alert,
         formal_approval_status, created_by_user_id
       ) VALUES ($1, $2, $3, $4, $5, 'OPEN', $6::date, $7, $8, FALSE, 'PENDING_COMPLIANCE_APPROVAL', $9)
       RETURNING *;`,
      [title, category, regulatoryReference || null, actorId, assignedRole, dueDate, evidenceUri, evidenceSummary || null, actorId]
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'COMPLIANCE_TASK_CREATED',
      targetEntityType: 'COMPLIANCE_TASK',
      targetEntityId: String(ins.rows[0].id),
      details: { title, category, dueDate },
      client: db,
    });

    return NextResponse.json({ success: true, task: ins.rows[0] }, { status: 201 });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
