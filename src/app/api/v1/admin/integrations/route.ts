// =============================================================================
// Integration Admin API Route
// Serves: Financial execution gate status, escrow account balances, eSign stats,
//         repayment collection status, and transactional outbox synchronization state.
// =============================================================================

import { NextResponse } from 'next/server';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { PostgresConnectionManager } from '@/db/client';
import { EscrowReconciliationEngine } from '@/lib/escrow/reconciliation';
import { FineractSyncService } from '@/lib/fineract/sync';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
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

    return NextResponse.json({
      success: true,
      gateStatus,
      escrowAccounts: escrowAccountsRes.rows,
      esignCounts,
      mandateCounts,
      scheduleStats,
      outboxCounts,
      recentReconciliationBatches: batchesRes.rows,
      glMappings: glMappingsRes.rows,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('Error in /api/v1/admin/integrations:', err);
    return NextResponse.json(
      { success: false, error: err.message },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { action } = body;
    const client = await PostgresConnectionManager.getClient();

    if (action === 'RUN_RECONCILIATION') {
      const reconEngine = new EscrowReconciliationEngine(client);
      const today = new Date().toISOString().split('T')[0];
      const summary = await reconEngine.runDailyReconciliation(today);
      return NextResponse.json({ success: true, summary });
    }

    if (action === 'COMPARE_TRIAL_BALANCE') {
      const syncService = new FineractSyncService();
      const report = await syncService.compareTrialBalance(client);
      return NextResponse.json({
        success: true,
        report: {
          ...report,
          totalInternalDebitPaise: report.totalInternalDebitPaise.toString(),
          totalInternalCreditPaise: report.totalInternalCreditPaise.toString(),
          accounts: report.accounts.map((a) => ({
            ...a,
            internalBalancePaise: a.internalBalancePaise.toString(),
            fineractBalancePaise: a.fineractBalancePaise.toString(),
            differencePaise: a.differencePaise.toString(),
          })),
        },
      });
    }

    return NextResponse.json(
      { success: false, error: `Unrecognized action '${action}'` },
      { status: 400 }
    );
  } catch (err: any) {
    console.error('Error handling integration action:', err);
    return NextResponse.json(
      { success: false, error: err.message },
      { status: 500 }
    );
  }
}
