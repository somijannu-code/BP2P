// =============================================================================
// Phase 21 Workstream A19: Controlled System Configuration & Gate Inspection API
// GET   /api/v1/admin/config -> Regulatory caps (read-only), execution gates, 6-state provider matrix
// PATCH /api/v1/admin/config -> ADMIN-only: ask for an editable setting to change; a different person approves (Phase 92)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { ProviderStatusService } from '@/lib/infra/provider-status';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';
import { AccessRequests, accessSchemaReady, eligibleApprovers } from '@/lib/staff/access-requests';
import { accessErrorResponse, NO_STORE } from '@/lib/staff/http';
import { isEditableSetting, providerLabel, settingForm, settingInfo, settingLines } from '@/lib/staff/system-settings';
import { staffActor } from '@/lib/staff/tx';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_SYSTEM_CONFIG');
    const db = await PostgresConnectionManager.getClient();

    const [cfgRes, providers] = await Promise.all([
      db.query<any>(`SELECT * FROM platform_system_config ORDER BY category ASC, config_key ASC;`),
      ProviderStatusService.buildProviderMatrix(db),
    ]);

    return NextResponse.json({
      success: true,
      configs: cfgRes.rows,
      settings: cfgRes.rows.map((c: any) => ({
        key: c.config_key,
        ...settingInfo(c.config_key, c.description),
        lines: settingLines(c.config_key, c.config_value),
        form: settingForm(c.config_key, c.config_value),
        canChange: Boolean(c.is_editable) && isEditableSetting(c.config_key),
        updatedAt: c.updated_by_user_id && c.updated_at ? new Date(c.updated_at).toISOString() : null,
      })),
      schemaReady: await accessSchemaReady(db),
      canAsk: AdminRbacService.hasPermission(auth, 'UPDATE_SYSTEM_CONFIG'),
      approvers: await eligibleApprovers(db, 'SYSTEM_SETTING', [auth.authUserId ?? auth.userId], false),
      financialGate: FinancialExecutionGate.getGateStatus(),
      regulatoryGate: RegulatoryExecutionGate.getGateStatus(),
      providers: providers.map((p: any) => ({ ...p, displayName: providerLabel(p.providerKey, p.providerName) })),
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'UPDATE_SYSTEM_CONFIG');

    const body = await req.json().catch(() => ({}));
    const configKey = String(body.configKey || '').trim();
    const configValue = body.configValue;

    if (!configKey || !configValue || typeof configValue !== 'object') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: configKey and configValue object are required.' },
        { status: 400 }
      );
    }

    const request = await AccessRequests.changeSetting(staffActor(req, auth), { key: configKey, value: configValue, reason: body.reason });
    return NextResponse.json({ success: true, pendingApproval: true, request }, { status: 202, headers: NO_STORE });
  } catch (err: any) {
    return /^(ADMIN_RBAC_DENIED|CSRF_)/.test(String(err?.message || '')) ? AdminRbacService.handleError(err) : accessErrorResponse(err);
  }
}
