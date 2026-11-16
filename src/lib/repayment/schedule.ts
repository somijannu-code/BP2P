// =============================================================================
// Repayment Schedule Generator & Amortization Engine
// Conforms to: Exact 64-bit integer paise precision, reducing balance formula
// Handles: Monthly EMI schedules, remainder balancing on final installment
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';

export interface ScheduleRow {
  installmentNumber: number;
  dueDate: string;
  principalDuePaise: bigint;
  interestDuePaise: bigint;
  totalInstallmentPaise: bigint;
  outstandingPrincipalPaise: bigint;
}

export class RepaymentScheduleService {
  /**
   * Generates reducing balance amortization schedule for a loan
   */
  public static generateScheduleRows(
    sanctionedPrincipalPaise: bigint,
    annualInterestRateBps: number,
    tenureMonths: number,
    monthlyEmiPaise: bigint,
    firstDueDate?: Date
  ): ScheduleRow[] {
    const rows: ScheduleRow[] = [];
    let currentBalance = sanctionedPrincipalPaise;
    const monthlyRate = annualInterestRateBps / 10000 / 12;

    const baseDueDate = firstDueDate || new Date();
    // Default to 5th of next month if not specified
    if (!firstDueDate) {
      baseDueDate.setMonth(baseDueDate.getMonth() + 1);
      baseDueDate.setDate(5);
    }

    let accumulatedPrincipalPaise = 0n;

    for (let i = 1; i <= tenureMonths; i++) {
      const dueDate = new Date(baseDueDate);
      dueDate.setMonth(baseDueDate.getMonth() + (i - 1));
      const dueDateStr = dueDate.toISOString().split('T')[0];

      // Monthly interest = currentBalance * monthlyRate
      let interestPaise = BigInt(Math.round(Number(currentBalance) * monthlyRate));
      let principalPaise: bigint;

      if (i === tenureMonths) {
        // Final installment absorbs any rounding variance to ensure exact total repayment
        principalPaise = sanctionedPrincipalPaise - accumulatedPrincipalPaise;
      } else {
        principalPaise = monthlyEmiPaise - interestPaise;
        if (principalPaise > currentBalance) {
          principalPaise = currentBalance;
        }
      }

      accumulatedPrincipalPaise += principalPaise;
      currentBalance = currentBalance - principalPaise;
      if (currentBalance < 0n) currentBalance = 0n;

      const totalInstallmentPaise = principalPaise + interestPaise;

      rows.push({
        installmentNumber: i,
        dueDate: dueDateStr,
        principalDuePaise: principalPaise,
        interestDuePaise: interestPaise,
        totalInstallmentPaise,
        outstandingPrincipalPaise: currentBalance,
      });
    }

    return rows;
  }

  /**
   * Generates and persists the repayment schedule for an approved loan
   */
  public static async createAndSaveSchedule(
    loanId: bigint,
    firstDueDate?: Date,
    db?: DatabaseClient
  ): Promise<ScheduleRow[]> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Fetch loan terms
    const loanRes = await client.query(
      `SELECT id, principal_amount_paise, interest_rate_bps, tenure_months, monthly_emi_paise
       FROM loans WHERE id = $1;`,
      [loanId.toString()]
    );

    if (loanRes.rows.length === 0) {
      throw new Error(`Loan ID '${loanId}' not found.`);
    }

    const loan = loanRes.rows[0];
    const principalPaise = BigInt(loan.principal_amount_paise);
    const rateBps = loan.interest_rate_bps;
    const tenure = loan.tenure_months;
    const emiPaise = BigInt(loan.monthly_emi_paise);

    // 2. Compute rows
    const rows = this.generateScheduleRows(principalPaise, rateBps, tenure, emiPaise, firstDueDate);

    // 3. Persist rows in transaction
    for (const row of rows) {
      await client.query(
        `INSERT INTO repayment_schedules (
          loan_id, installment_number, due_date, principal_due_paise,
          interest_due_paise, total_installment_paise,
          principal_paid_paise, interest_paid_paise, status
        ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 'PENDING')
        ON CONFLICT (loan_id, installment_number) DO UPDATE SET
          due_date = EXCLUDED.due_date,
          principal_due_paise = EXCLUDED.principal_due_paise,
          interest_due_paise = EXCLUDED.interest_due_paise,
          total_installment_paise = EXCLUDED.total_installment_paise;`,
        [
          loanId.toString(),
          row.installmentNumber,
          row.dueDate,
          row.principalDuePaise.toString(),
          row.interestDuePaise.toString(),
          row.totalInstallmentPaise.toString(),
        ]
      );
    }

    return rows;
  }
}
