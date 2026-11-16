// =============================================================================
// Deterministic Delinquency Calculation Engine
// Conforms to: Daily DPD Tracking, Operational Bucket Classification & Idempotent History
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';

export type DpdBucket = 'CURRENT' | 'SMA_0' | 'SMA_1' | 'SMA_2' | 'NPA_PROXY';

export interface LoanDelinquencyAssessment {
  loanId: string;
  currentDpd: number;
  dpdBucket: DpdBucket;
  overdueInstallmentsCount: number;
  overduePrincipalPaise: bigint;
  overdueInterestPaise: bigint;
  totalOverduePaise: bigint;
  oldestUnpaidDueDate?: string;
  asOfDate: string;
}

export class DelinquencyService {
  /**
   * Evaluates the operational DPD bucket based on calculated days past due
   */
  public static classifyDpdBucket(dpd: number): DpdBucket {
    if (dpd <= 0) return 'CURRENT';
    if (dpd <= 30) return 'SMA_0';
    if (dpd <= 60) return 'SMA_1';
    if (dpd <= 90) return 'SMA_2';
    return 'NPA_PROXY';
  }

  /**
   * Recalculates delinquency for a single loan as of a specific calendar date
   */
  public static async calculateLoanDelinquency(
    loanId: bigint,
    asOfDate?: Date,
    db?: DatabaseClient
  ): Promise<LoanDelinquencyAssessment> {
    const client = db || (await PostgresConnectionManager.getClient());
    const referenceDate = asOfDate || new Date();
    const asOfDateStr = referenceDate.toISOString().split('T')[0];

    // 1. Fetch all unpaid installments due on or before referenceDate
    const unpaidRes = await client.query(
      `SELECT id, installment_number, due_date, principal_due_paise, interest_due_paise,
              principal_paid_paise, interest_paid_paise, total_installment_paise, status
       FROM repayment_schedules
       WHERE loan_id = $1 AND status != 'PAID' AND due_date <= $2
       ORDER BY due_date ASC;`,
      [loanId.toString(), asOfDateStr]
    );

    let maxDpd = 0;
    let overduePrincipal = 0n;
    let overdueInterest = 0n;
    let oldestDueDate: string | undefined = undefined;

    for (const inst of unpaidRes.rows) {
      const dueDate = new Date(inst.due_date);
      const diffMs = referenceDate.getTime() - dueDate.getTime();
      const dpd = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));

      if (dpd > maxDpd) {
        maxDpd = dpd;
      }

      if (!oldestDueDate) {
        oldestDueDate = typeof inst.due_date === 'string' ? inst.due_date.split('T')[0] : inst.due_date.toISOString().split('T')[0];
      }

      const pDue = BigInt(inst.principal_due_paise);
      const pPaid = BigInt(inst.principal_paid_paise || 0);
      const iDue = BigInt(inst.interest_due_paise);
      const iPaid = BigInt(inst.interest_paid_paise || 0);

      overduePrincipal += pDue > pPaid ? pDue - pPaid : 0n;
      overdueInterest += iDue > iPaid ? iDue - iPaid : 0n;

      // Update schedule status to OVERDUE if dpd > 0
      if (dpd > 0 && inst.status !== 'OVERDUE') {
        await client.query(
          `UPDATE repayment_schedules SET status = 'OVERDUE' WHERE id = $1;`,
          [inst.id]
        );
      }
    }

    const totalOverdue = overduePrincipal + overdueInterest;
    const bucket = this.classifyDpdBucket(maxDpd);

    // 2. Persist Idempotent Delinquency History Snapshot
    await client.query(
      `INSERT INTO delinquency_history (
        loan_id, recalculated_date, dpd, dpd_bucket,
        overdue_principal_paise, overdue_interest_paise, total_overdue_paise,
        oldest_unpaid_due_date
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (loan_id, recalculated_date) DO UPDATE SET
        dpd = EXCLUDED.dpd,
        dpd_bucket = EXCLUDED.dpd_bucket,
        overdue_principal_paise = EXCLUDED.overdue_principal_paise,
        overdue_interest_paise = EXCLUDED.overdue_interest_paise,
        total_overdue_paise = EXCLUDED.total_overdue_paise,
        oldest_unpaid_due_date = EXCLUDED.oldest_unpaid_due_date;`,
      [
        loanId.toString(),
        asOfDateStr,
        maxDpd,
        bucket,
        overduePrincipal.toString(),
        overdueInterest.toString(),
        totalOverdue.toString(),
        oldestDueDate || null,
      ]
    );

    // 3. Update loan_servicing_accounts status accordingly
    const accRes = await client.query(
      `SELECT status FROM loan_servicing_accounts WHERE loan_id = $1;`,
      [loanId.toString()]
    );
    if (accRes.rows.length > 0) {
      const currentStatus = accRes.rows[0].status;
      let newStatus = currentStatus;

      if (maxDpd > 30 && currentStatus !== 'CLOSED' && currentStatus !== 'SETTLED') {
        newStatus = 'DELINQUENT';
      } else if (maxDpd > 0 && currentStatus === 'ACTIVE') {
        newStatus = 'OVERDUE';
      } else if (maxDpd === 0 && currentStatus === 'OVERDUE') {
        newStatus = 'ACTIVE'; // Cured
      }

      await client.query(
        `UPDATE loan_servicing_accounts
         SET current_dpd = $1,
             dpd_bucket = $2,
             status = $3,
             updated_at = NOW()
         WHERE loan_id = $4;`,
        [maxDpd, bucket, newStatus, loanId.toString()]
      );
    }

    // 4. Update legacy delinquency_cases table from migration 003 for cross-compatibility
    await client.query(
      `INSERT INTO delinquency_cases (
        loan_id, current_dpd, classification, total_overdue_paise, updated_at
      ) VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (loan_id) DO UPDATE SET
        current_dpd = EXCLUDED.current_dpd,
        classification = EXCLUDED.classification,
        total_overdue_paise = EXCLUDED.total_overdue_paise,
        updated_at = NOW();`,
      [
        loanId.toString(),
        maxDpd,
        bucket === 'NPA_PROXY' ? 'NPA' : bucket,
        totalOverdue.toString(),
      ]
    );

    return {
      loanId: loanId.toString(),
      currentDpd: maxDpd,
      dpdBucket: bucket,
      overdueInstallmentsCount: unpaidRes.rows.length,
      overduePrincipalPaise: overduePrincipal,
      overdueInterestPaise: overdueInterest,
      totalOverduePaise: totalOverdue,
      oldestUnpaidDueDate: oldestDueDate,
      asOfDate: asOfDateStr,
    };
  }

  /**
   * Recalculates delinquency across all active servicing accounts (Daily EOD Job)
   */
  public static async runDailyDelinquencyBatch(
    asOfDate?: Date,
    db?: DatabaseClient
  ): Promise<{ evaluatedLoansCount: number; delinquentLoansCount: number; totalOverduePaise: bigint }> {
    const client = db || (await PostgresConnectionManager.getClient());
    const loansRes = await client.query(
      `SELECT loan_id FROM loan_servicing_accounts WHERE status NOT IN ('CLOSED', 'CANCELLED', 'SETTLED');`
    );

    let evaluated = 0;
    let delinquent = 0;
    let totalOverdue = 0n;

    for (const row of loansRes.rows) {
      const assessment = await this.calculateLoanDelinquency(BigInt(row.loan_id), asOfDate, client);
      evaluated++;
      if (assessment.currentDpd > 0) {
        delinquent++;
        totalOverdue += assessment.totalOverduePaise;
      }
    }

    return {
      evaluatedLoansCount: evaluated,
      delinquentLoansCount: delinquent,
      totalOverduePaise: totalOverdue,
    };
  }

  /**
   * Returns aggregate delinquency distribution across operational DPD buckets
   */
  public static async getPortfolioDelinquencyDistribution(db?: DatabaseClient) {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT dpd_bucket, count(*) as loan_count,
              COALESCE(SUM(current_principal_outstanding_paise), 0) as total_principal_paise
       FROM loan_servicing_accounts
       WHERE status NOT IN ('CLOSED', 'CANCELLED')
       GROUP BY dpd_bucket ORDER BY dpd_bucket ASC;`
    );

    return res.rows.map((r: any) => ({
      dpdBucket: r.dpd_bucket as DpdBucket,
      loanCount: parseInt(r.loan_count, 10),
      totalPrincipalPaise: BigInt(r.total_principal_paise),
    }));
  }
}
