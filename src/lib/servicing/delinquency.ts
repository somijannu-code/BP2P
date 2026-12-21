// =============================================================================
// Deterministic Delinquency Calculation Engine
// Conforms to: Calendar DPD Tracking (IST), Operational Bucket Classification,
//           Strict Curing Invariants & Non-Statutory Internal Risk Tagging
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import { indiaDate } from '@/lib/time/india-date';

export type DpdBucket = 'CURRENT' | 'SMA_0' | 'SMA_1' | 'SMA_2' | 'NPA_PROXY';

export interface BucketMetadata {
  bucket: DpdBucket;
  dpdRange: string;
  categoryType: 'PERFORMING' | 'EARLY_ALERT' | 'DELINQUENT' | 'HIGH_RISK_WATCH';
  regulatoryClassification: string;
  description: string;
}

export const DPD_BUCKET_METADATA: Record<DpdBucket, BucketMetadata> = {
  CURRENT: {
    bucket: 'CURRENT',
    dpdRange: '0 DPD',
    categoryType: 'PERFORMING',
    regulatoryClassification: 'Standard Performing Asset',
    description: 'Contractual installment dues are fully serviced and up to date.',
  },
  SMA_0: {
    bucket: 'SMA_0',
    dpdRange: '1–30 DPD',
    categoryType: 'EARLY_ALERT',
    regulatoryClassification: 'Operational Watch Category (1–30 DPD)',
    description: 'First-stage delinquency monitoring; payment overdue by up to 30 calendar days.',
  },
  SMA_1: {
    bucket: 'SMA_1',
    dpdRange: '31–60 DPD',
    categoryType: 'DELINQUENT',
    regulatoryClassification: 'Operational Delinquent Category (31–60 DPD)',
    description: 'Active delinquency; assigned to formal collections case management.',
  },
  SMA_2: {
    bucket: 'SMA_2',
    dpdRange: '61–90 DPD',
    categoryType: 'DELINQUENT',
    regulatoryClassification: 'Critical Operational Watch Category (61–90 DPD)',
    description: 'Severe delinquency approaching terminal default watch.',
  },
  NPA_PROXY: {
    bucket: 'NPA_PROXY',
    dpdRange: '>90 DPD',
    categoryType: 'HIGH_RISK_WATCH',
    regulatoryClassification: 'Internal Operational Watch (Not Statutory NPA)',
    description:
      'Internal high-risk recovery flag (>90 DPD). Under RBI NBFC-P2P Master Directions, loans are uncollateralized peer contracts held by individual lenders; platform holds zero balance-sheet loan assets.',
  },
};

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

/**
 * Calculates calendar day difference strictly under Indian Standard Time (IST, UTC+05:30)
 * Eliminates hour/time-zone drift and handles month-end and leap years cleanly.
 */
export function calculateCalendarDpdIst(dueDateInput: Date | string, referenceDateInput?: Date | string): number {
  const toIstDateTuple = (input: Date | string): [number, number, number] => {
    if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
      const [y, m, d] = input.split('-').map(Number);
      return [y, m, d];
    }
    const d = typeof input === 'string' ? new Date(input) : input;
    // Offset by +05:30 (330 minutes)
    const istMs = d.getTime() + 330 * 60 * 1000;
    const istDate = new Date(istMs);
    const dateStr = istDate.toISOString().split('T')[0];
    const [y, m, day] = dateStr.split('-').map(Number);
    return [y, m, day];
  };

  const [ry, rm, rd] = toIstDateTuple(referenceDateInput || new Date());
  const [dy, dm, dd] = toIstDateTuple(dueDateInput);

  const refUtc = Date.UTC(ry, rm - 1, rd);
  const dueUtc = Date.UTC(dy, dm - 1, dd);

  const diffDays = Math.floor((refUtc - dueUtc) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export class DelinquencyService {
  /**
   * Evaluates the operational DPD bucket based on calculated days past due.
   * Explicitly notes that NPA_PROXY is an internal monitoring metric.
   */
  public static classifyDpdBucket(dpd: number): DpdBucket {
    if (dpd <= 0) return 'CURRENT';
    if (dpd <= 30) return 'SMA_0';
    if (dpd <= 60) return 'SMA_1';
    if (dpd <= 90) return 'SMA_2';
    return 'NPA_PROXY';
  }

  /**
   * Recalculates delinquency for a single loan as of a specific calendar date in IST.
   * Invariants:
   * 1. DPD is derived from the oldest unpaid contractual installment due on or before asOfDate.
   * 2. If an installment is PARTIALLY_PAID, it remains unpaid and retains its original DPD.
   * 3. An account is cured (0 DPD, CURRENT) ONLY when all overdue installments are fully cleared.
   */
  public static async calculateLoanDelinquency(
    loanId: bigint,
    asOfDate?: Date,
    db?: DatabaseClient
  ): Promise<LoanDelinquencyAssessment> {
    const client = db || (await PostgresConnectionManager.getClient());
    const referenceDate = asOfDate || new Date();
    const asOfDateStr = referenceDate.toISOString().split('T')[0];

    // 1. Fetch all unpaid or partially paid installments due on or before referenceDate
    const unpaidRes = await client.query(
      `SELECT id, installment_number, due_date, principal_due_paise, interest_due_paise,
              principal_paid_paise, interest_paid_paise, total_installment_paise, status
       FROM repayment_schedules
       WHERE loan_id = $1 AND status != 'PAID' AND due_date <= $2
       ORDER BY due_date ASC, installment_number ASC;`,
      [loanId.toString(), asOfDateStr]
    );

    let maxDpd = 0;
    let overduePrincipal = 0n;
    let overdueInterest = 0n;
    let oldestDueDate: string | undefined = undefined;

    for (const inst of unpaidRes.rows) {
      const dpd = calculateCalendarDpdIst(inst.due_date, referenceDate);

      if (dpd > maxDpd) {
        maxDpd = dpd;
      }

      if (!oldestDueDate) {
        oldestDueDate =
          typeof inst.due_date === 'string'
            ? inst.due_date.split('T')[0]
            : (indiaDate(inst.due_date) as string);
      }

      const pDue = BigInt(inst.principal_due_paise);
      const pPaid = BigInt(inst.principal_paid_paise || 0);
      const iDue = BigInt(inst.interest_due_paise);
      const iPaid = BigInt(inst.interest_paid_paise || 0);

      overduePrincipal += pDue > pPaid ? pDue - pPaid : 0n;
      overdueInterest += iDue > iPaid ? iDue - iPaid : 0n;

      // Update schedule status to OVERDUE if dpd > 0 and not marked PARTIALLY_PAID
      if (dpd > 0 && inst.status !== 'OVERDUE' && inst.status !== 'PARTIALLY_PAID') {
        await client.query(`UPDATE repayment_schedules SET status = 'OVERDUE' WHERE id = $1;`, [inst.id]);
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
    const accRes = await client.query(`SELECT status FROM loan_servicing_accounts WHERE loan_id = $1;`, [
      loanId.toString(),
    ]);
    if (accRes.rows.length > 0) {
      const currentStatus = accRes.rows[0].status;
      let newStatus = currentStatus;

      if (maxDpd > 30 && currentStatus !== 'CLOSED' && currentStatus !== 'SETTLED') {
        newStatus = 'DELINQUENT';
      } else if (maxDpd > 0 && (currentStatus === 'ACTIVE' || currentStatus === 'REPAYMENT_IN_PROGRESS')) {
        newStatus = 'OVERDUE';
      } else if (maxDpd === 0 && (currentStatus === 'OVERDUE' || currentStatus === 'DELINQUENT')) {
        newStatus = 'ACTIVE'; // Verified full cure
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
      [loanId.toString(), maxDpd, bucket === 'NPA_PROXY' ? 'NPA' : bucket, totalOverdue.toString()]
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
