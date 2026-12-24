import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { followUpsReady, OVERDUE_CASE_SQL, promiseStateSql } from '@/lib/servicing/follow-ups';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { RBACGuard } from '@/lib/auth/rbac';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { requireExactRole } from '@/lib/auth/route-auth';
import { AdminRbacService } from '@/lib/admin/admin-rbac';

export const dynamic = 'force-dynamic';

/** Overdue loans, instalments, follow-ups and promises on the current loan book (counts and amounts only). */
async function currentOverdue(db: DatabaseClient) {
  const today = istBusinessDate();
  const [buckets, installments, promises] = await Promise.all([
    db.query<any>(
      `SELECT sc.dpd_bucket, COUNT(*)::int AS loans, COALESCE(SUM(sc.total_overdue_paise), 0)::text AS overdue_paise, COALESCE(SUM(s.outstanding_principal_paise), 0)::text AS principal_paise,
              COUNT(*) FILTER (WHERE sc.assigned_to_user_id IS NULL)::int AS unassigned
         FROM p2p_servicing_cases sc JOIN p2p_loan_agreements a ON a.id = sc.agreement_id LEFT JOIN p2p_repayment_schedules s ON s.agreement_id = sc.agreement_id
        WHERE ${OVERDUE_CASE_SQL} GROUP BY sc.dpd_bucket;`),
    db.query<any>(
      `SELECT COUNT(*) FILTER (WHERE n.due_date < $1::date)::int AS overdue, COUNT(*) FILTER (WHERE n.due_date = $1::date)::int AS due_today
         FROM p2p_repayment_installments n JOIN p2p_repayment_schedules s ON s.id = n.schedule_id AND s.status = 'ACTIVE'
        WHERE n.status NOT IN ('PAID', 'WAIVED', 'CANCELLED') AND n.outstanding_total_paise > 0 AND n.due_date <= $1::date;`, [today]),
    (await followUpsReady(db))
      ? db.query<any>(
          `SELECT x.state, COUNT(*)::int AS n FROM (SELECT DISTINCT ON (c.case_id) c.case_id, ${promiseStateSql('$1')} AS state FROM p2p_collection_contacts c
             WHERE c.promise_date IS NOT NULL ORDER BY c.case_id, c.contacted_at DESC, c.id DESC) x GROUP BY x.state;`, [today]).then((r) => r.rows)
      : Promise.resolve(null),
  ]);
  return {
    loans: buckets.rows.reduce((n: number, r: any) => n + r.loans, 0),
    unassigned: buckets.rows.reduce((n: number, r: any) => n + r.unassigned, 0),
    overduePaise: buckets.rows.reduce((n: bigint, r: any) => n + BigInt(r.overdue_paise), 0n).toString(),
    installmentsOverdue: Number(installments.rows[0]?.overdue || 0), installmentsDueToday: Number(installments.rows[0]?.due_today || 0),
    /** Null until migration 082 is applied. */
    promises: promises && Object.fromEntries(['OPEN', 'BROKEN', 'KEPT'].map((k) => [k, Number(promises.find((p: any) => p.state === k)?.n || 0)])),
    buckets: buckets.rows.map((r: any) => ({ bucket: r.dpd_bucket, loans: r.loans, overduePaise: r.overdue_paise, principalPaise: r.principal_paise })),
  };
}

export async function GET(request: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(request);
    // Read-only figures: operations roles, plus every role allowed to see overdue & collections
    // (COLLECTIONS, COMPLIANCE, AUDITOR via VIEW_DELINQUENCY_COLLECTIONS).
    if (!AdminRbacService.hasPermission(auth, 'VIEW_DELINQUENCY_COLLECTIONS')) {
      requireExactRole(auth, ['OPERATIONS', 'OPERATIONS_MAKER', 'OPERATIONS_CHECKER', 'ADMIN', 'SYSTEM']);
    }

    const db = await PostgresConnectionManager.getClient();

    // 1. Active Servicing Loans
    const activeServicingRes = await db.query(
      `SELECT COUNT(*) as cnt FROM loan_servicing_accounts WHERE status IN ('ACTIVE', 'REPAYMENT_IN_PROGRESS', 'OVERDUE', 'DELINQUENT');`
    );

    // 2. Installments Due Today
    const dueTodayRes = await db.query(
      `SELECT COUNT(*) as cnt FROM repayment_schedules WHERE due_date = CURRENT_DATE AND status != 'PAID';`
    );

    // 3. Overdue Installments
    const overdueRes = await db.query(
      `SELECT COUNT(*) as cnt, COALESCE(SUM(principal_due_paise + interest_due_paise - principal_paid_paise - interest_paid_paise), 0) as total_overdue_paise
       FROM repayment_schedules WHERE due_date < CURRENT_DATE AND status != 'PAID';`
    );

    // 4. Pending Payment Verification
    let pendingPayments = 0;
    try {
      const collReqRes = await db.query(`SELECT COUNT(*) as cnt FROM collection_requests WHERE status = 'PENDING';`);
      pendingPayments = Number(collReqRes.rows[0]?.cnt || 0);
    } catch {
      // Table may not have records
    }

    // 5. Failed Collection Requests
    let failedCollections = 0;
    try {
      const collFailRes = await db.query(`SELECT COUNT(*) as cnt FROM collection_requests WHERE status = 'FAILED';`);
      failedCollections = Number(collFailRes.rows[0]?.cnt || 0);
    } catch {
      // Table may not have records
    }

    // 6. Open Collection Cases
    const openCasesRes = await db.query(
      `SELECT COUNT(*) as cnt FROM collection_cases WHERE status NOT IN ('RESOLVED', 'CLOSED');`
    );

    // 7. Active Promise-to-Pay Commitments
    const ptpRes = await db.query(
      `SELECT COUNT(*) as cnt FROM promise_to_pay_records WHERE status = 'PENDING';`
    );

    // 8. Reconciliation Exceptions (Open)
    const reconExcRes = await db.query(
      `SELECT COUNT(*) as cnt FROM servicing_reconciliation_exceptions WHERE status = 'OPEN';`
    );

    // 9. Pending Settlement Quotes
    const settlementRes = await db.query(
      `SELECT COUNT(*) as cnt FROM loan_settlement_quotes WHERE is_accepted = FALSE AND valid_until >= CURRENT_DATE;`
    );

    // 10. Issued NOC Certificates
    const nocRes = await db.query(
      `SELECT COUNT(*) as cnt FROM loan_closure_records;`
    );

    // 11. Transactional Outbox Lag
    const outboxRes = await db.query(
      `SELECT COUNT(*) as cnt FROM transactional_outbox WHERE status = 'PENDING';`
    );

    // 12. Delinquency Distribution across Buckets
    const delinqRes = await db.query(
      `SELECT dpd_bucket, COUNT(*) as cnt, COALESCE(SUM(current_principal_outstanding_paise), 0) as total_principal_paise
       FROM loan_servicing_accounts
       WHERE status NOT IN ('CLOSED', 'CANCELLED')
       GROUP BY dpd_bucket ORDER BY dpd_bucket ASC;`
    );

    // 13. Phase 95: the current, agreement-based loan book. The figures above read the retired loan tables.
    const current = await currentOverdue(db);

    const gateStatus = FinancialExecutionGate.getGateStatus();

    const data = {
      activeServicingLoans: Number(activeServicingRes.rows[0]?.cnt || 0),
      installmentsDueToday: Number(dueTodayRes.rows[0]?.cnt || 0),
      overdueInstallments: Number(overdueRes.rows[0]?.cnt || 0),
      totalOverduePaise: overdueRes.rows[0]?.total_overdue_paise ? overdueRes.rows[0].total_overdue_paise.toString() : '0',
      pendingPaymentVerification: pendingPayments,
      failedCollectionRequests: failedCollections,
      openCollectionCases: Number(openCasesRes.rows[0]?.cnt || 0),
      activePromisesToPay: Number(ptpRes.rows[0]?.cnt || 0),
      reconciliationExceptions: Number(reconExcRes.rows[0]?.cnt || 0),
      pendingSettlementQuotes: Number(settlementRes.rows[0]?.cnt || 0),
      issuedNocCertificates: Number(nocRes.rows[0]?.cnt || 0),
      fineractOutboxLag: Number(outboxRes.rows[0]?.cnt || 0),
      delinquencyBuckets: delinqRes.rows.map((r: any) => ({
        bucket: r.dpd_bucket,
        count: Number(r.cnt),
        principalPaise: r.total_principal_paise.toString(),
      })),
      safetyGates: gateStatus,
      current,
    };

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      data,
    });
  } catch (error: any) {
    return RBACGuard.handleAuthError(error);
  }
}
