// =============================================================================
// Integration Admin API Route
// Phase 13.2 Section 11:
//   - Enforces verified session revocation via RBACGuard.extractAuthVerified(req)
//   - Returns authoritative 6-state Provider Connectivity Matrix:
//       CONNECTED_AND_VERIFIED | CONNECTED_NOT_VERIFIED | NOT_CONFIGURED |
//       DEGRADED | SIMULATED | NOT_TESTED
//   - Never exposes credentials, passwords, or API secrets
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { PostgresConnectionManager } from '@/db/client';
import { EscrowReconService } from '@/lib/reconciliation/escrow-recon-service';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { FineractSyncService } from '@/lib/fineract/sync';
import { RBACGuard } from '@/lib/auth/rbac';
import { ProviderStatusService } from '@/lib/infra/provider-status';
import { dataResidencyReport } from '@/lib/infra/data-residency';
import { authErrorResponse, requireExactRole, resolveActorUserId } from '@/lib/auth/route-auth';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export const dynamic = 'force-dynamic';

function serializeBigInts(obj: any): any {
  if (obj === null || obj === undefined) return obj;
  if (typeof obj === 'bigint') return obj.toString();
  if (Array.isArray(obj)) return obj.map(serializeBigInts);
  if (typeof obj === 'object') {
    const res: any = {};
    for (const [k, v] of Object.entries(obj)) {
      res[k] = serializeBigInts(v);
    }
    return res;
  }
  return obj;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS', 'COMPLIANCE']);

    const client = await PostgresConnectionManager.getClient();

    // 1. Central Financial Execution Gate Status
    const gateStatus = FinancialExecutionGate.getGateStatus();

    // 2. Escrow Accounts Status
    const escrowAccountsRes = await client.query(
      `SELECT * FROM escrow_provider_accounts ORDER BY id ASC;`
    );

    // 3. eSign Agreements Stats
    const esignStatsRes = await client.query(
      `SELECT status, count(*) as count FROM loan_agreements GROUP BY status;`
    );
    const esignCounts: Record<string, number> = {};
    for (const row of esignStatsRes.rows) {
      esignCounts[row.status] = parseInt(row.count, 10);
    }

    // 4. Repayment Mandates & Collections Stats
    const mandateStatsRes = await client.query(
      `SELECT status, count(*) as count FROM collection_mandates GROUP BY status;`
    );
    const mandateCounts: Record<string, number> = {};
    for (const row of mandateStatsRes.rows) {
      mandateCounts[row.status] = parseInt(row.count, 10);
    }

    const scheduleStatsRes = await client.query(
      `SELECT status, count(*) as count, COALESCE(SUM(total_installment_paise), 0) as total_paise
       FROM repayment_schedules GROUP BY status;`
    );
    const scheduleStats = scheduleStatsRes.rows.map((r: any) => ({
      status: r.status,
      count: parseInt(r.count, 10),
      totalPaise: r.total_paise.toString(),
    }));

    // 5. Transactional Outbox & Fineract Sync Stats
    const outboxStatsRes = await client.query(
      `SELECT status, count(*) as count FROM transactional_outbox GROUP BY status;`
    );
    const outboxCounts: Record<string, number> = {};
    for (const row of outboxStatsRes.rows) {
      outboxCounts[row.status] = parseInt(row.count, 10);
    }

    // 6. Recent reconciliation runs (Phase 65H engine; the legacy batch engine was retired)
    const batchesRes = await client.query(
      `SELECT id, run_uuid, escrow_account_id, business_date, run_number, status, matched_count, exception_count, created_at
         FROM escrow_recon_runs ORDER BY id DESC LIMIT 3;`
    );

    // 7. Fineract GL Mappings
    const glMappingsRes = await client.query(
      `SELECT * FROM fineract_gl_mappings ORDER BY app_account_code ASC;`
    );

    // 8. Authoritative 6-State Provider Connectivity & Telemetry Matrix (Section 11)
    const providers = await ProviderStatusService.buildProviderMatrix(client);
    const providerMatrix: Record<string, string> = {};
    for (const p of providers) {
      providerMatrix[p.providerKey] = p.status;
    }

    return NextResponse.json(
      serializeBigInts({
        success: true,
        gateStatus,
        providers,
        providerMatrix,
        escrowAccounts: escrowAccountsRes.rows,
        esignCounts,
        mandateCounts,
        scheduleStats,
        outboxCounts,
        recentReconciliationBatches: batchesRes.rows,
        glMappings: glMappingsRes.rows,
        // Phase 86: region names only (RBI P2P Directions 2025 para 22(10)) — never hosts or URLs.
        dataResidency: dataResidencyReport(),
        timestamp: new Date().toISOString(),
      })
    );
  } catch (err: any) {
    // Role refusals from requireExactRole keep their 401/403 (they used to fall through to a 500).
    const denied = authErrorResponse(err);
    if (denied) return denied;
    if (err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') || err.message?.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(err);
    }
    StructuredLogger.error('Error in /api/v1/admin/integrations GET', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load integration metrics.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, ['ADMIN', 'OPERATIONS']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const body = await req.json();
    const { action } = body;
    const client = await PostgresConnectionManager.getClient();

    if (action === 'RUN_RECONCILIATION') {
      // Reconciles every active escrow account for today's Indian business date with the Phase 65H
      // engine (per account, pay-ins / collections / transfers matched by direction + UTR + amount).
      // Exceptions are resolved maker-checker under /api/v1/operations/reconciliation.
      const actor = resolveActorUserId(auth);
      const today = istBusinessDate();
      const accounts = (await client.query(`SELECT id FROM escrow_provider_accounts WHERE is_active = TRUE ORDER BY id;`)).rows;
      const runs: any[] = [];
      for (const a of accounts) {
        runs.push(await EscrowReconService.run({ escrowAccountId: String(a.id), businessDate: today, actorUserId: actor, actorRole: auth.role }));
      }
      const matchedCount = runs.reduce((n, r) => n + Number(r.matched_count), 0);
      const unmatchedCount = runs.reduce((n, r) => n + Number(r.exception_count), 0);
      const summary = {
        reconciliationDate: today,
        status: unmatchedCount === 0 ? 'MATCHED' : 'EXCEPTIONS',
        matchedCount,
        unmatchedCount,
        runs: runs.map((r) => ({ id: String(r.id), escrowAccountId: String(r.escrow_account_id), runNumber: r.run_number, status: r.status })),
      };
      return NextResponse.json(serializeBigInts({ success: true, summary }));
    }

    if (action === 'COMPARE_TRIAL_BALANCE') {
      const syncService = new FineractSyncService();
      const report = await syncService.compareTrialBalance(client);
      return NextResponse.json(
        serializeBigInts({
          success: true,
          report,
        })
      );
    }

    return NextResponse.json(
      { success: false, error: `Unrecognized action '${action}'` },
      { status: 400 }
    );
  } catch (err: any) {
    const denied = authErrorResponse(err);
    if (denied) return denied;
    if (
      err.message?.includes('Authentication Required') ||
      err.message?.includes('EMAIL_VERIFICATION_REQUIRED') ||
      err.message?.includes('Unauthorized') ||
      err.message?.includes('CSRF_')
    ) {
      return RBACGuard.handleAuthError(err);
    }
    StructuredLogger.error('Error handling integration action', err);
    return NextResponse.json(
      { success: false, error: 'Failed to execute integration action.' },
      { status: 500 }
    );
  }
}
