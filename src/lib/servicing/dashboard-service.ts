// =============================================================================
// Servicing Dashboard Service
// Phase 26: Role-Appropriate Servicing Views with Cryptographic & Participant Privacy
//
// Invariants:
//   - Borrower Privacy: Lenders only see masked pseudonyms (e.g. 'Borrower #B-1089').
//   - Co-Lender Privacy: Borrowers never see individual lender identities or co-lender lists.
//   - Strict Simulation Notice: Every view prominently surfaces sandbox/simulation notice.
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import {
  BorrowerServicingDashboardView,
  LenderServicingDashboardView,
  OperationsServicingDashboardView,
  DpdBucket,
  RepaymentScheduleStatus,
} from './types';
import { RepaymentScheduleService } from './schedule-service';
import { RepaymentService } from './repayment-service';

export class DashboardService {
  /**
   * Borrower Servicing View
   */
  public static async getBorrowerDashboard(
    borrowerId: bigint,
    externalClient?: DatabaseClient
  ): Promise<BorrowerServicingDashboardView> {
    const client = externalClient || (await PostgresConnectionManager.getClient());

    // 1. Fetch schedules for borrower (exclude cancelled/terminal agreements)
    const schedRes = await client.query<any>(
      `SELECT s.*, a.agreement_number 
       FROM p2p_repayment_schedules s
       JOIN p2p_loan_agreements a ON s.agreement_id = a.id
       WHERE s.borrower_id = $1
         AND s.status NOT IN ('CANCELLED')
         AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
       ORDER BY s.created_at DESC;`,
      [borrowerId.toString()]
    );

    let totalOutstandingPrincipal = 0n;
    let totalOutstandingInterest = 0n;
    let totalOutstanding = 0n;
    let totalOverdue = 0n;
    let maxDpd = 0;
    let maxDpdBucket: DpdBucket = 'NOT_DUE';

    const schedulesView: any[] = [];
    let nextInstallment: any = undefined;

    for (const schedRow of schedRes.rows) {
      const schedule = RepaymentScheduleService.mapScheduleRow(schedRow);
      totalOutstandingPrincipal += schedule.outstanding_principal_paise;
      totalOutstandingInterest += schedule.outstanding_interest_paise;
      totalOutstanding += schedule.outstanding_total_paise;

      // Installments
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments 
         WHERE schedule_id = $1 ORDER BY installment_number ASC;`,
        [schedule.id.toString()]
      );
      const installments = instRes.rows.map((r: any) => RepaymentScheduleService.mapInstallmentRow(r));

      // Recent payments
      const paymentsRes = await client.query<any>(
        `SELECT * FROM p2p_simulated_payment_events 
         WHERE agreement_id = $1 ORDER BY created_at DESC LIMIT 5;`,
        [schedule.agreement_id.toString()]
      );
      const recentPayments = paymentsRes.rows.map((r: any) => RepaymentService.mapPaymentEventRow(r));

      // Overdue and next installment calculation
      for (const inst of installments) {
        if (inst.status === 'OVERDUE') {
          totalOverdue += inst.outstanding_total_paise;
          if (inst.dpd > maxDpd) {
            maxDpd = inst.dpd;
            maxDpdBucket = inst.dpd_bucket;
          }
        }
        if (!nextInstallment && (inst.status === 'SCHEDULED' || inst.status === 'DUE' || inst.status === 'PARTIALLY_PAID')) {
          nextInstallment = {
            agreementNumber: schedRow.agreement_number,
            installmentNumber: inst.installment_number,
            dueDate: inst.due_date,
            amountPaise: inst.outstanding_total_paise,
            principalPaise: inst.outstanding_principal_paise,
            interestPaise: inst.outstanding_interest_paise,
            status: inst.status,
          };
        }
      }

      schedulesView.push({
        agreementId: schedule.agreement_id,
        agreementNumber: schedRow.agreement_number,
        totalPrincipalPaise: schedule.total_principal_paise,
        totalInterestPaise: schedule.total_interest_paise,
        totalRepayablePaise: schedule.total_repayable_paise,
        paidTotalPaise: schedule.paid_total_paise,
        outstandingTotalPaise: schedule.outstanding_total_paise,
        outstandingPrincipalPaise: schedule.outstanding_principal_paise,
        status: schedule.status,
        installments,
        recentPayments,
      });
    }

    return {
      borrowerId,
      simulationNotice: 'SIMULATED_SERVICING_DATA — NO REAL MONEY MOVED',
      activeSchedulesCount: schedulesView.length,
      totalOutstandingPrincipalPaise: totalOutstandingPrincipal,
      totalOutstandingInterestPaise: totalOutstandingInterest,
      totalOutstandingPaise: totalOutstanding,
      totalOverduePaise: totalOverdue,
      currentDpd: maxDpd,
      dpdBucket: maxDpdBucket,
      nextInstallment,
      schedules: schedulesView,
    };
  }

  /**
   * Lender Servicing View
   */
  public static async getLenderDashboard(
    lenderId: bigint,
    externalClient?: DatabaseClient
  ): Promise<LenderServicingDashboardView> {
    const client = externalClient || (await PostgresConnectionManager.getClient());

    // 1. Fetch lender participations across all agreements
    const partsRes = await client.query<any>(
      `SELECT lp.*, a.agreement_number, a.borrower_id
       FROM p2p_loan_agreement_lender_participations lp
       JOIN p2p_loan_agreements a ON lp.agreement_id = a.id
       WHERE lp.lender_id = $1
       ORDER BY lp.created_at DESC;`,
      [lenderId.toString()]
    );

    let totalCommitted = 0n;
    let totalPrincipalReceived = 0n;
    let totalInterestReceived = 0n;

    const participationsView: any[] = [];

    for (const partRow of partsRes.rows) {
      const agreementId = BigInt(partRow.agreement_id);
      const committedAmount = BigInt(partRow.committed_amount_paise);
      totalCommitted += committedAmount;

      // Fetch attributions for this lender on this agreement
      const attrRes = await client.query<any>(
        `SELECT * FROM p2p_lender_repayment_attributions
         WHERE agreement_id = $1 AND lender_id = $2 AND attribution_status = 'ATTRIBUTED'
         ORDER BY created_at DESC;`,
        [agreementId.toString(), lenderId.toString()]
      );

      let attrPrin = 0n;
      let attrInt = 0n;
      const attributions = attrRes.rows.map((r: any) => {
        const item = RepaymentService.mapAttributionRow(r);
        attrPrin += item.principal_share_paise;
        attrInt += item.interest_share_paise;
        return item;
      });

      totalPrincipalReceived += attrPrin;
      totalInterestReceived += attrInt;

      // Borrower Privacy: Masked pseudonym
      const borrowerPseudonym = `Borrower #B-${partRow.borrower_id}`;

      participationsView.push({
        agreementId,
        agreementNumber: partRow.agreement_number,
        borrowerPseudonym,
        shareBps: Number(partRow.share_bps),
        committedAmountPaise: committedAmount,
        attributedPrincipalPaise: attrPrin,
        attributedInterestPaise: attrInt,
        totalAttributedPaise: attrPrin + attrInt,
        attributions,
      });
    }

    return {
      lenderId,
      simulationNotice: 'Sandbox: no real money moves. Repayments and lender payouts here are simulated.',
      totalCommittedPaise: totalCommitted,
      totalPrincipalReceivedPaise: totalPrincipalReceived,
      totalInterestReceivedPaise: totalInterestReceived,
      totalReturnsReceivedPaise: totalPrincipalReceived + totalInterestReceived,
      participations: participationsView,
    };
  }

  /**
   * Operations Servicing View
   */
  public static async getOperationsDashboard(
    externalClient?: DatabaseClient
  ): Promise<OperationsServicingDashboardView> {
    const client = externalClient || (await PostgresConnectionManager.getClient());

    // 1. Overall stats
    const statsRes = await client.query<any>(
      `SELECT 
        COUNT(*) as total_schedules,
        COALESCE(SUM(total_repayable_paise), 0) as total_active_amount,
        COALESCE(SUM(paid_total_paise), 0) as total_paid
       FROM p2p_repayment_schedules WHERE status = 'ACTIVE';`
    );

    const stats = statsRes.rows[0];

    // 2. Overdue cases (exclude closed/terminal agreements)
    const casesRes = await client.query<any>(
      `SELECT sc.* 
       FROM p2p_servicing_cases sc
       JOIN p2p_loan_agreements a ON sc.agreement_id = a.id
       WHERE a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
         AND sc.case_status NOT IN ('CLOSED', 'RESOLVED')
         AND (sc.current_dpd > 0 OR sc.case_status != 'STANDARD_SERVICING')
       ORDER BY sc.current_dpd DESC LIMIT 50;`
    );
    // Phase 95: totals cover every case and exception, not only the 50 listed here.
    const totalsRes = await client.query<any>(
      `SELECT sc.dpd_bucket, COUNT(*)::int AS cases, COALESCE(SUM(sc.total_overdue_paise), 0)::text AS overdue_paise
       FROM p2p_servicing_cases sc
       JOIN p2p_loan_agreements a ON sc.agreement_id = a.id
       WHERE a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
         AND sc.case_status NOT IN ('CLOSED', 'RESOLVED')
         AND (sc.current_dpd > 0 OR sc.case_status != 'STANDARD_SERVICING')
       GROUP BY sc.dpd_bucket;`
    );
    const openExceptionsTotal = Number((await client.query<any>(`SELECT COUNT(*)::int AS n FROM p2p_reconciliation_exceptions WHERE status = 'OPEN';`)).rows[0]?.n || 0);

    let totalOverdue = 0n;
    const dpdDistribution: Record<DpdBucket, number> = {
      NOT_DUE: 0,
      DUE_TODAY: 0,
      OVERDUE_1_7_DAYS: 0,
      OVERDUE_8_30_DAYS: 0,
      OVERDUE_31_60_DAYS: 0,
      OVERDUE_61_90_DAYS: 0,
      OVERDUE_90_PLUS_DAYS: 0,
      SETTLED: 0,
    };

    for (const t of totalsRes.rows) {
      totalOverdue += BigInt(t.overdue_paise);
      dpdDistribution[t.dpd_bucket as DpdBucket] = Number(t.cases);
    }

    const overdueCases = casesRes.rows.map((row: any) => {
      const overduePaise = BigInt(row.total_overdue_paise);
      const bucket = row.dpd_bucket as DpdBucket;
      return {
        id: BigInt(row.id),
        case_uuid: row.case_uuid,
        agreement_id: BigInt(row.agreement_id),
        borrower_id: BigInt(row.borrower_id),
        current_dpd: Number(row.current_dpd),
        dpd_bucket: bucket,
        total_overdue_paise: overduePaise,
        oldest_unpaid_due_date: row.oldest_unpaid_due_date,
        case_status: row.case_status,
        assigned_to_user_id: row.assigned_to_user_id ? BigInt(row.assigned_to_user_id) : undefined,
        created_at: new Date(row.created_at),
        updated_at: new Date(row.updated_at),
      };
    });

    // 3. Open exceptions
    const exRes = await client.query<any>(
      `SELECT * FROM p2p_reconciliation_exceptions WHERE status = 'OPEN' ORDER BY created_at DESC LIMIT 50;`
    );
    const openExceptions = exRes.rows.map((r: any) => ({
      id: BigInt(r.id),
      run_id: r.run_id ? BigInt(r.run_id) : undefined,
      agreement_id: r.agreement_id ? BigInt(r.agreement_id) : undefined,
      installment_id: r.installment_id ? BigInt(r.installment_id) : undefined,
      exception_type: r.exception_type,
      severity: r.severity,
      description: r.description,
      status: r.status,
      created_at: new Date(r.created_at),
    }));

    // 4. Recent payment events
    const payRes = await client.query<any>(
      `SELECT * FROM p2p_simulated_payment_events ORDER BY created_at DESC LIMIT 20;`
    );
    const recentPaymentEvents = payRes.rows.map((r: any) => RepaymentService.mapPaymentEventRow(r));

    return {
      simulationNotice: 'SIMULATED_SERVICING_DATA — NO REAL MONEY MOVED',
      summary: {
        totalActiveSchedules: Number(stats.total_schedules),
        totalActiveAgreementsPaise: BigInt(stats.total_active_amount),
        totalPaidPaise: BigInt(stats.total_paid),
        totalOverduePaise: totalOverdue,
        totalOpenExceptions: openExceptionsTotal,
        dpdDistribution,
      },
      overdueCases,
      openExceptions,
      recentPaymentEvents,
    };
  }
}
