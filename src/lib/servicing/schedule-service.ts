// =============================================================================
// Repayment Schedule Service
// Phase 26: Immutable Repayment Schedule Generation from Authorized Agreement Terms
//
// Invariants:
//   - Strictly consumes canonical amortization schedule from accepted agreement terms.
//   - Decimal-safe BigInt paise precision.
//   - Idempotent generation (returns existing schedule if already generated).
//   - Initializes servicing cases in STANDARD_SERVICING state.
// =============================================================================

import { emiDueDates, isValidEmiDay } from '@/lib/pricing/servicing-policy';
import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import {
  P2pRepaymentScheduleRecord,
  P2pRepaymentInstallmentRecord,
  RepaymentScheduleStatus,
  RepaymentInstallmentStatus,
  DpdBucket,
} from './types';
import { CanonicalAgreementTerms } from '../agreements/types';
import { validateContractualMaturity, addCalendarMonths } from './date-utils';
import { FinancialExecutionGate } from '../safety/execution-gate';
import { indiaDate } from '@/lib/time/india-date';

export class RepaymentScheduleService {
  /**
   * Execute callback within a database transaction.
   */
  private static async withTransaction<T>(
    operation: (client: DatabaseClient) => Promise<T>,
    externalClient?: DatabaseClient
  ): Promise<T> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    if (client.withTransaction) {
      return client.withTransaction(operation);
    }
    await client.query('BEGIN;');
    try {
      const result = await operation(client);
      await client.query('COMMIT;');
      return result;
    } catch (err) {
      await client.query('ROLLBACK;');
      throw err;
    }
  }

  /**
   * Generate an immutable repayment schedule and its installments from an accepted agreement.
   */
  public static async generateRepaymentSchedule(
    agreementId: bigint,
    actorUserId: bigint,
    actorRole: string = 'OPERATIONS_MAKER',
    externalClient?: DatabaseClient,
    /** Phase 65C: disbursement value date (YYYY-MM-DD). Instalments fall due monthly from this date. */
    options: { anchorDate?: string } = {}
  ): Promise<{
    schedule: P2pRepaymentScheduleRecord;
    installments: P2pRepaymentInstallmentRecord[];
    isExisting: boolean;
  }> {
    return this.withTransaction(async (client) => {
      // 1. Lock and inspect agreement
      const agreementRes = await client.query<any>(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [agreementId.toString()]
      );

      if (agreementRes.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: Loan agreement ID ${agreementId} does not exist.`);
      }

      const agreement = agreementRes.rows[0];

      // Allowable statuses. Phase 65C: DISBURSED is the normal path (schedule fixed at disbursement).
      const validStatuses = ['DISBURSED', 'PRE_DISBURSEMENT_READY', 'ALL_PARTIES_ACCEPTED'];
      if (!validStatuses.includes(agreement.status)) {
        throw new Error(
          `INVALID_AGREEMENT_STATUS: Loan agreement ${agreementId} is in status '${agreement.status}'. Must be in 'DISBURSED', 'PRE_DISBURSEMENT_READY' or 'ALL_PARTIES_ACCEPTED' to generate a repayment schedule.`
        );
      }
      // Phase 65C: a live repayment schedule only ever starts from an actual disbursement.
      if (FinancialExecutionGate.getEnvironment() === 'production' && agreement.status !== 'DISBURSED') {
        throw new Error(
          `SCHEDULE_REQUIRES_DISBURSEMENT: Loan agreement ${agreementId} has not been disbursed; a repayment schedule is created only at disbursement.`
        );
      }
      // Anchor: explicit value date, else the settled disbursement's value date, else (legacy sandbox) the agreement date.
      let anchorDate: string | undefined = options.anchorDate;
      if (!anchorDate) {
        const disb = await client.query<any>(
          `SELECT value_date FROM p2p_disbursements WHERE agreement_id = $1 AND status = 'SETTLED' ORDER BY settled_at DESC LIMIT 1;`,
          [agreementId.toString()]
        );
        const vd = disb.rows[0]?.value_date;
        if (vd) anchorDate = vd instanceof Date ? (indiaDate(vd) as string) : String(vd).slice(0, 10);
      }
      if (anchorDate && !/^\d{4}-\d{2}-\d{2}$/.test(anchorDate)) {
        throw new Error(`INVALID_ANCHOR_DATE: '${anchorDate}' is not a YYYY-MM-DD date.`);
      }

      // 2. Load active agreement version and terms
      const versionRes = await client.query<any>(
        `SELECT * FROM p2p_loan_agreement_versions 
         WHERE agreement_id = $1 AND status = 'ACTIVE' 
         ORDER BY version_number DESC LIMIT 1;`,
        [agreementId.toString()]
      );

      if (versionRes.rows.length === 0) {
        throw new Error(`ACTIVE_VERSION_NOT_FOUND: No active version found for agreement ID ${agreementId}.`);
      }

      const version = versionRes.rows[0];

      // 3. Check if schedule already exists
      const existingScheduleRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_schedules WHERE agreement_id = $1;`,
        [agreementId.toString()]
      );

      if (existingScheduleRes.rows.length > 0) {
        const schedule = this.mapScheduleRow(existingScheduleRes.rows[0]);
        if (schedule.agreement_version_id !== BigInt(version.id)) {
          throw new Error(
            `VERSION_MISMATCH: Repayment schedule ${schedule.id} was generated for agreement version ${schedule.agreement_version_id}, but current active agreement version is ${version.id}. Historical schedule terms cannot be silently rewritten.`
          );
        }
        const installmentsRes = await client.query<any>(
          `SELECT * FROM p2p_repayment_installments WHERE schedule_id = $1 ORDER BY installment_number ASC;`,
          [schedule.id.toString()]
        );
        const installments = installmentsRes.rows.map((row: any) => this.mapInstallmentRow(row));
        return { schedule, installments, isExisting: true };
      }
      const agreementTerms: CanonicalAgreementTerms =
        typeof version.agreement_terms === 'string'
          ? JSON.parse(version.agreement_terms)
          : version.agreement_terms;

      let scheduleLegs = agreementTerms.amortizationSchedule;
      if (!Array.isArray(scheduleLegs) || scheduleLegs.length === 0) {
        throw new Error(
          `AMORTIZATION_SCHEDULE_MISSING: Agreement terms for version ${version.id} contain no amortization schedule legs.`
        );
      }

      // Phase 65C: re-date instalments monthly from the disbursement value date (amounts unchanged).
      // Phase 74: if the borrower chose an EMI day (1–10), instalments fall on that day from the first
      // month at least 15 days after payout — unless that would cross the 36-month statutory cap, in
      // which case the default dating from the value date is kept.
      let preferredEmiDay: number | null = null;
      if (anchorDate) {
        const anchor = anchorDate;
        scheduleLegs = scheduleLegs.map((l: any) => ({ ...l, dueDate: addCalendarMonths(anchor, Number(l.installmentNumber)) }));
        // Guard: before migration 062 the column does not exist; never break schedule creation.
        const hasCol = (await client.query<any>(
          `SELECT COUNT(*)::int AS n FROM information_schema.columns
            WHERE table_name IN ('borrower_loan_requests', 'p2p_repayment_schedules') AND column_name = 'preferred_emi_day';`
        )).rows[0]?.n >= 2;
        const pref = hasCol && agreement.loan_request_id
          ? await client.query<any>(`SELECT preferred_emi_day FROM borrower_loan_requests WHERE id = $1;`, [agreement.loan_request_id])
          : { rows: [] as any[] };
        const day = pref.rows[0]?.preferred_emi_day == null ? null : Number(pref.rows[0].preferred_emi_day);
        if (day !== null && isValidEmiDay(day)) {
          const dates = emiDueDates(anchor, day, scheduleLegs.length);
          if (dates[dates.length - 1] <= addCalendarMonths(anchor, 36)) {
            scheduleLegs = scheduleLegs.map((l: any, i: number) => ({ ...l, dueDate: dates[i] }));
            preferredEmiDay = day;
          }
        }
      }

      // Contractual maturity & calendar due date validation
      const executionDate = anchorDate || (agreementTerms.createdAt
        ? agreementTerms.createdAt.split('T')[0]
        : (agreement.created_at instanceof Date
            ? (indiaDate(agreement.created_at) as string)
            : String(agreement.created_at).split('T')[0]));

      const tenureMonths = agreementTerms.tenureMonths || agreement.tenure_months;

      validateContractualMaturity({
        executionDate,
        tenureMonths,
        frequency: 'MONTHLY',
        preferredEmiDay,
        scheduleLegs: scheduleLegs.map((l) => ({
          installmentNumber: l.installmentNumber,
          dueDate: l.dueDate,
        })),
      });

      const totalPrincipalPaise = BigInt(agreement.principal_amount_paise);
      const totalRepayablePaise = BigInt(agreement.total_repayment_paise);
      const totalInterestPaise = totalRepayablePaise - totalPrincipalPaise;
      const totalInstallments = scheduleLegs.length;

      // 4. Insert p2p_repayment_schedules row
      const insertScheduleRes = await client.query<any>(
        `INSERT INTO p2p_repayment_schedules (
          agreement_id, agreement_version_id, borrower_id,
          total_principal_paise, total_interest_paise, total_repayable_paise,
          total_installments,
          paid_principal_paise, paid_interest_paise, paid_total_paise,
          outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise,
          status, created_by_user_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, 0, 0, 0, $4, $5, $6, 'ACTIVE', $8
        ) RETURNING *;`,
        [
          agreementId.toString(),
          version.id.toString(),
          agreement.borrower_id.toString(),
          totalPrincipalPaise.toString(),
          totalInterestPaise.toString(),
          totalRepayablePaise.toString(),
          totalInstallments,
          actorUserId ? actorUserId.toString() : null,
        ]
      );

      const schedule = this.mapScheduleRow(insertScheduleRes.rows[0]);
      if (preferredEmiDay !== null) {
        await client.query(`UPDATE p2p_repayment_schedules SET preferred_emi_day = $1 WHERE id = $2;`, [preferredEmiDay, schedule.id.toString()]);
      }

      // 5. Insert each installment
      const installments: P2pRepaymentInstallmentRecord[] = [];
      for (const leg of scheduleLegs) {
        const scheduledPrincipal = BigInt(leg.principalComponentPaise);
        const scheduledInterest = BigInt(leg.interestComponentPaise);
        const totalInstallment = BigInt(leg.emiAmountPaise);
        const closingPrincipal = BigInt(leg.closingPrincipalBalancePaise);
        const openingPrincipal = closingPrincipal + scheduledPrincipal;

        const insertInstRes = await client.query<any>(
          `INSERT INTO p2p_repayment_installments (
            schedule_id, agreement_id, installment_number, due_date,
            opening_principal_paise, scheduled_principal_paise, scheduled_interest_paise,
            total_installment_paise, closing_principal_paise,
            paid_principal_paise, paid_interest_paise, paid_total_paise,
            outstanding_principal_paise, outstanding_interest_paise, outstanding_total_paise,
            status, dpd, dpd_bucket
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 0, 0, $6, $7, $8, 'SCHEDULED', 0, 'NOT_DUE'
          ) RETURNING *;`,
          [
            schedule.id.toString(),
            agreementId.toString(),
            leg.installmentNumber,
            leg.dueDate,
            openingPrincipal.toString(),
            scheduledPrincipal.toString(),
            scheduledInterest.toString(),
            totalInstallment.toString(),
            closingPrincipal.toString(),
          ]
        );

        installments.push(this.mapInstallmentRow(insertInstRes.rows[0]));
      }

      // 6. Initialize servicing case
      await client.query(
        `INSERT INTO p2p_servicing_cases (
          agreement_id, borrower_id, current_dpd, dpd_bucket,
          total_overdue_paise, case_status
        ) VALUES (
          $1, $2, 0, 'NOT_DUE', 0, 'STANDARD_SERVICING'
        ) ON CONFLICT (agreement_id) DO NOTHING;`,
        [agreementId.toString(), agreement.borrower_id.toString()]
      );

      // 7. Append audit event
      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES (
          $1, 'SCHEDULE_GENERATED', $2, $3, NULL, 'ACTIVE', $4, $5
        );`,
        [
          agreementId.toString(),
          actorUserId ? actorUserId.toString() : null,
          actorRole,
          `Generated ${totalInstallments}-leg repayment schedule of ${totalRepayablePaise} paise.`,
          JSON.stringify({
            scheduleId: schedule.id.toString(),
            totalPrincipalPaise: totalPrincipalPaise.toString(),
            totalInterestPaise: totalInterestPaise.toString(),
            totalInstallments,
          }),
        ]
      );

      return { schedule, installments, isExisting: false };
    }, externalClient);
  }

  /**
   * Retrieve a schedule and all its installments.
   */
  public static async getRepaymentSchedule(
    agreementId: bigint,
    externalClient?: DatabaseClient
  ): Promise<{
    schedule: P2pRepaymentScheduleRecord | null;
    installments: P2pRepaymentInstallmentRecord[];
  }> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    const scheduleRes = await client.query<any>(
      `SELECT * FROM p2p_repayment_schedules WHERE agreement_id = $1;`,
      [agreementId.toString()]
    );

    if (scheduleRes.rows.length === 0) {
      return { schedule: null, installments: [] };
    }

    const schedule = this.mapScheduleRow(scheduleRes.rows[0]);
    const installmentsRes = await client.query<any>(
      `SELECT * FROM p2p_repayment_installments WHERE schedule_id = $1 ORDER BY installment_number ASC;`,
      [schedule.id.toString()]
    );

    const installments = installmentsRes.rows.map((row: any) => this.mapInstallmentRow(row));
    return { schedule, installments };
  }

  public static mapScheduleRow(row: any): P2pRepaymentScheduleRecord {
    return {
      id: BigInt(row.id),
      schedule_uuid: row.schedule_uuid,
      agreement_id: BigInt(row.agreement_id),
      agreement_version_id: BigInt(row.agreement_version_id),
      borrower_id: BigInt(row.borrower_id),
      total_principal_paise: BigInt(row.total_principal_paise),
      total_interest_paise: BigInt(row.total_interest_paise),
      total_repayable_paise: BigInt(row.total_repayable_paise),
      total_installments: Number(row.total_installments),
      paid_principal_paise: BigInt(row.paid_principal_paise || 0),
      paid_interest_paise: BigInt(row.paid_interest_paise || 0),
      paid_total_paise: BigInt(row.paid_total_paise || 0),
      outstanding_principal_paise: BigInt(row.outstanding_principal_paise),
      outstanding_interest_paise: BigInt(row.outstanding_interest_paise),
      outstanding_total_paise: BigInt(row.outstanding_total_paise),
      status: row.status as RepaymentScheduleStatus,
      created_by_user_id: row.created_by_user_id ? BigInt(row.created_by_user_id) : undefined,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  }

  public static mapInstallmentRow(row: any): P2pRepaymentInstallmentRecord {
    return {
      id: BigInt(row.id),
      installment_uuid: row.installment_uuid,
      schedule_id: BigInt(row.schedule_id),
      agreement_id: BigInt(row.agreement_id),
      installment_number: Number(row.installment_number),
      due_date: typeof row.due_date === 'string' ? row.due_date : (indiaDate(row.due_date) as string),
      opening_principal_paise: BigInt(row.opening_principal_paise),
      scheduled_principal_paise: BigInt(row.scheduled_principal_paise),
      scheduled_interest_paise: BigInt(row.scheduled_interest_paise),
      total_installment_paise: BigInt(row.total_installment_paise),
      closing_principal_paise: BigInt(row.closing_principal_paise),
      paid_principal_paise: BigInt(row.paid_principal_paise || 0),
      paid_interest_paise: BigInt(row.paid_interest_paise || 0),
      paid_total_paise: BigInt(row.paid_total_paise || 0),
      outstanding_principal_paise: BigInt(row.outstanding_principal_paise),
      outstanding_interest_paise: BigInt(row.outstanding_interest_paise),
      outstanding_total_paise: BigInt(row.outstanding_total_paise),
      status: row.status as RepaymentInstallmentStatus,
      dpd: Number(row.dpd || 0),
      dpd_bucket: row.dpd_bucket as DpdBucket,
      last_payment_date: row.last_payment_date
        ? typeof row.last_payment_date === 'string'
          ? row.last_payment_date
          : (indiaDate(row.last_payment_date) as string)
        : undefined,
      ledger_version: Number(row.ledger_version || 1),
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };
  }
}
