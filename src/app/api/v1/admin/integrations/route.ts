// =============================================================================
// Integration Admin API Route
// Serves: Financial execution gate status, escrow account balances, eSign stats,
//         repayment collection status, and transactional outbox synchronization state.
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { PostgresConnectionManager } from '@/db/client';
import { EscrowReconciliationEngine } from '@/lib/escrow/reconciliation';
import { FineractSyncService } from '@/lib/fineract/sync';
import { RBACGuard } from '@/lib/auth/rbac';
import { RedisService } from '@/lib/infra/redis';
import { OidcProviderAdapter } from '@/lib/auth/oidc-adapter';
import { NotificationProviderService } from '@/lib/notifications/provider';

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
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireRole(auth, ['ADMIN', 'OPERATIONS', 'COMPLIANCE']);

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

    // 6. Recent Reconciliation Batches
    const batchesRes = await client.query(
      `SELECT * FROM escrow_reconciliation_batches ORDER BY id DESC LIMIT 3;`
    );

    // 7. Fineract GL Mappings
    const glMappingsRes = await client.query(
      `SELECT * FROM fineract_gl_mappings ORDER BY app_account_code ASC;`
    );

    // 8. Truthful Deployment & Provider Connectivity Matrix
    const redisHealth = await RedisService.checkHealth();
    const oidcStatus = OidcProviderAdapter.getStatus();
    const fineractStatus = await new FineractSyncService().verifyLiveConnectivity();
    const notificationStatus = NotificationProviderService.getProviderStatus();

    return NextResponse.json(serializeBigInts({
      success: true,
      gateStatus,
      providerMatrix: {
        database: client.engineType === 'standalone_postgresql' ? 'REAL_AND_VERIFIED' : 'SIMULATED_PGLITE',
        redis: redisHealth.mode,
        oidcIdp: oidcStatus.status,
        fineract: fineractStatus.status,
        escrowTrustee: 'SIMULATED',
        notifications: notificationStatus,
      },
      escrowAccounts: escrowAccountsRes.rows,
      esignCounts,
      mandateCounts,
      scheduleStats,
      outboxCounts,
      recentReconciliationBatches: batchesRes.rows,
      glMappings: glMappingsRes.rows,
      timestamp: new Date().toISOString(),
    }));
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') || err.message?.includes('Unauthorized')) {
      return RBACGuard.handleAuthError(err);
    }
    console.error('Error in /api/v1/admin/integrations:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to load integration metrics.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = RBACGuard.extractAuth(req);
    RBACGuard.requireRole(auth, ['ADMIN', 'OPERATIONS']);
    RBACGuard.requireCsrfForCookieMutation(req, auth);

    const body = await req.json();
    const { action } = body;
    const client = await PostgresConnectionManager.getClient();

    if (action === 'RUN_RECONCILIATION') {
      const reconEngine = new EscrowReconciliationEngine(client);
      const today = new Date().toISOString().split('T')[0];
      const summary = await reconEngine.runDailyReconciliation(today);
      return NextResponse.json(serializeBigInts({ success: true, summary }));
    }

    if (action === 'COMPARE_TRIAL_BALANCE') {
      const syncService = new FineractSyncService();
      const report = await syncService.compareTrialBalance(client);
      return NextResponse.json(serializeBigInts({
        success: true,
        report,
      }));
    }

    return NextResponse.json(
      { success: false, error: `Unrecognized action '${action}'` },
      { status: 400 }
    );
  } catch (err: any) {
    if (err.message?.includes('Authentication Required') || err.message?.includes('Unauthorized') || err.message?.includes('CSRF_')) {
      return RBACGuard.handleAuthError(err);
    }
    console.error('Error handling integration action:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to execute integration action.' },
      { status: 500 }
    );
  }
}
