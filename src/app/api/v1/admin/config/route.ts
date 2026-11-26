// =============================================================================
// Phase 21 Workstream A19: Controlled System Configuration & Gate Inspection API
// GET   /api/v1/admin/config -> Regulatory caps (read-only), execution gates, 6-state provider matrix
// PATCH /api/v1/admin/config -> ADMIN-only update of explicitly editable sandbox config keys
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { ProviderStatusService } from '@/lib/infra/provider-status';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    await AdminRbacService.authorize(req, 'VIEW_SYSTEM_CONFIG');
    const db = await PostgresConnectionManager.getClient();

    const [cfgRes, providers] = await Promise.all([
      db.query<any>(`SELECT * FROM platform_system_config ORDER BY category ASC, config_key ASC;`),
      ProviderStatusService.buildProviderMatrix(db),
    ]);

    return NextResponse.json({
      success: true,
      configs: cfgRes.rows,
      financialGate: FinancialExecutionGate.getGateStatus(),
      regulatoryGate: RegulatoryExecutionGate.getGateStatus(),
      providers,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'UPDATE_SYSTEM_CONFIG');
    const db = await PostgresConnectionManager.getClient();

    const body = await req.json().catch(() => ({}));
    const configKey = String(body.configKey || '').trim();
    const configValue = body.configValue;

    if (!configKey || !configValue || typeof configValue !== 'object') {
      return NextResponse.json(
        { success: false, code: 'INVALID_INPUT', error: 'INVALID_INPUT: configKey and configValue object are required.' },
        { status: 400 }
      );
    }

    const curRes = await db.query<any>(`SELECT * FROM platform_system_config WHERE config_key = $1;`, [configKey]);
    if (curRes.rows.length === 0) {
      return NextResponse.json({ success: false, error: 'NOT_FOUND: Configuration key not found.' }, { status: 404 });
    }
    const existing = curRes.rows[0];
    if (!existing.is_editable) {
      return NextResponse.json(
        {
          success: false,
          code: 'IMMUTABLE_REGULATORY_CONFIG',
          error: `FORBIDDEN: '${configKey}' is locked against runtime edits to preserve RBI NBFC-P2P Directions & Model A compliance.`,
        },
        { status: 403 }
      );
    }

    const actorId = auth.authUserId || Number(auth.userId);
    const upd = await db.query<any>(
      `UPDATE platform_system_config
       SET config_value = $1::jsonb, updated_by_user_id = $2, updated_at = CURRENT_TIMESTAMP
       WHERE config_key = $3
       RETURNING *;`,
      [JSON.stringify(configValue), actorId, configKey]
    );

    await recordAdminAuditEvent({
      auth,
      actionType: 'SYSTEM_CONFIG_UPDATED',
      targetEntityType: 'SYSTEM_CONFIG',
      targetEntityId: configKey,
      details: { previousValue: existing.config_value, newValue: configValue },
      client: db,
    });

    return NextResponse.json({ success: true, config: upd.rows[0] });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
