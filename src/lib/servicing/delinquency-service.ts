// =============================================================================
// Delinquency Tracking & Fair-Practices Servicing Service
// Phase 26: Model A Operational Overdue Ageing, DPD Buckets & Servicing Cases
//
// Invariants:
//   - Operational DPD computation strictly preserves internal servicing classification.
//   - Fair Practices Code (FPC) Invariant: Zero external communications (no SMS, calls,
//     threats, or legal notices). Internal servicing case notes & follow-ups only.
//   - Eight Ageing Buckets:
//       NOT_DUE, DUE_TODAY, OVERDUE_1_7_DAYS, OVERDUE_8_30_DAYS,
//       OVERDUE_31_60_DAYS, OVERDUE_61_90_DAYS, OVERDUE_90_PLUS_DAYS, SETTLED
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import { istBusinessDate } from './date-utils';
import {
  DpdBucket,
  ServicingCaseStatus,
  ServicingActionType,
  P2pServicingCaseRecord,
  P2pServicingNoteRecord,
  isStatutoryNpaThresholdExceeded,
} from './types';
import { indiaDate } from '@/lib/time/india-date';

export class DelinquencyService {
  /**
   * Helper for transaction execution.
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
   * Calculate difference in days between two ISO date strings (YYYY-MM-DD).
   */
  public static calculateDaysDifference(dueDateStr: string, asOfDateStr: string): number {
    const due = new Date(dueDateStr + 'T00:00:00Z');
    const asOf = new Date(asOfDateStr + 'T00:00:00Z');
    const diffMs = asOf.getTime() - due.getTime();
    return Math.floor(diffMs / (1000 * 60 * 60 * 24));
  }

  /**
   * Check whether an overdue duration exceeds the statutory NPA threshold pursuant to
   * RBI Master Direction – NBFC-P2P Directions, 2025, Chapter I, Paragraph 7(3).
   * Statutory Rule: Overdue for MORE THAN 90 days (> 90 DPD, i.e., 91 days or more).
   */
  public static isStatutoryNpaThresholdExceeded(dpd: number): boolean {
    return isStatutoryNpaThresholdExceeded(dpd);
  }

  /**
   * Classify DPD into standardized operational ageing bucket.
   * Statutory Boundary Note:
   *   Pursuant to RBI Master Direction – NBFC-P2P Directions, 2025 (Notification RBI/DOR/2025-26/370)
   *   Paragraph 7(3), an asset is classified as NPA only when overdue for MORE THAN 90 days (> 90 days).
   *   Exactly 90 days overdue (dpd = 90) remains in OVERDUE_61_90_DAYS and does NOT exceed the statutory threshold.
   *   Only when dpd >= 91 does it transition to OVERDUE_90_PLUS_DAYS.
   */
  public static classifyDpdBucket(dpd: number, isPaid: boolean, isDueToday: boolean): DpdBucket {
    if (isPaid) return 'SETTLED';
    if (isDueToday) return 'DUE_TODAY';
    if (dpd <= 0) return 'NOT_DUE';
    if (dpd <= 7) return 'OVERDUE_1_7_DAYS';
    if (dpd <= 30) return 'OVERDUE_8_30_DAYS';
    if (dpd <= 60) return 'OVERDUE_31_60_DAYS';
    if (dpd <= 90) return 'OVERDUE_61_90_DAYS';
    return 'OVERDUE_90_PLUS_DAYS';
  }

  /**
   * Evaluate delinquency across all active schedules and installments as of a given date.
   */
  public static async evaluateDelinquency(
    asOfDate?: string,
    externalClient?: DatabaseClient,
    /** Phase 85: limit the run to one agreement (staff re-check of a single loan; sandbox what-if dates). */
    scope?: { agreementId?: string | number | bigint }
  ): Promise<{
    evaluatedDate: string;
    totalInstallmentsUpdated: number;
    totalCasesUpdated: number;
    bucketCounts: Record<DpdBucket, number>;
  }> {
    // Phase 64: default to the Indian business date (the UTC date lags by a day before 05:30 IST).
    const evaluationDate = asOfDate || istBusinessDate();
    const scopeAgreementId = scope?.agreementId === undefined || scope?.agreementId === null ? null : String(scope.agreementId);
    if (scopeAgreementId !== null && !/^\d+$/.test(scopeAgreementId)) {
      throw new Error('INVALID_AGREEMENT: agreementId must be a number.');
    }

    return this.withTransaction(async (client) => {
      // 0. Neutralize servicing cases for all terminal agreements (prevent ghost delinquency)
      await client.query(
        `UPDATE p2p_servicing_cases sc
         SET current_dpd = 0,
             dpd_bucket = 'NOT_DUE',
             total_overdue_paise = 0,
             oldest_unpaid_due_date = NULL,
             case_status = 'CLOSED',
             updated_at = CURRENT_TIMESTAMP
         FROM p2p_loan_agreements a
         WHERE sc.agreement_id = a.id
           AND a.status IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
           AND (sc.current_dpd > 0 OR sc.total_overdue_paise > 0 OR sc.case_status != 'CLOSED')
           AND ($1::bigint IS NULL OR sc.agreement_id = $1::bigint);`,
        [scopeAgreementId]
      );

      // 1. Fetch all installments from active schedules of non-terminal agreements
      const instRes = await client.query<any>(
        `SELECT i.*, s.status as schedule_status
         FROM p2p_repayment_installments i
         JOIN p2p_repayment_schedules s ON i.schedule_id = s.id
         JOIN p2p_loan_agreements a ON i.agreement_id = a.id
         WHERE s.status = 'ACTIVE'
           AND a.status NOT IN ('CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED')
           AND i.status NOT IN ('CANCELLED')
           AND ($1::bigint IS NULL OR i.agreement_id = $1::bigint)
         ORDER BY i.agreement_id, i.installment_number;`,
        [scopeAgreementId]
      );

      const bucketCounts: Record<DpdBucket, number> = {
        NOT_DUE: 0,
        DUE_TODAY: 0,
        OVERDUE_1_7_DAYS: 0,
        OVERDUE_8_30_DAYS: 0,
        OVERDUE_31_60_DAYS: 0,
        OVERDUE_61_90_DAYS: 0,
        OVERDUE_90_PLUS_DAYS: 0,
        SETTLED: 0,
      };

      const agreementOverdues: Map<
        bigint,
        {
          maxDpd: number;
          maxDpdBucket: DpdBucket;
          totalOverduePaise: bigint;
          oldestUnpaidDate?: string;
          hasOverdue: boolean;
        }
      > = new Map();

      let totalInstallmentsUpdated = 0;

      for (const row of instRes.rows) {
        const instId = BigInt(row.id);
        const agreementId = BigInt(row.agreement_id);
        const outstandingTotal = BigInt(row.outstanding_total_paise);
        const dueDate = indiaDate(row.due_date) as string;

        let dpd = 0;
        let bucket: DpdBucket = 'NOT_DUE';
        let newStatus = row.status;

        if (outstandingTotal === 0n || row.status === 'PAID') {
          dpd = 0;
          bucket = 'SETTLED';
          newStatus = 'PAID';
        } else {
          const daysDiff = this.calculateDaysDifference(dueDate, evaluationDate);
          if (daysDiff < 0) {
            dpd = 0;
            bucket = 'NOT_DUE';
            newStatus = row.paid_total_paise > 0 ? 'PARTIALLY_PAID' : 'SCHEDULED';
          } else if (daysDiff === 0) {
            dpd = 0;
            bucket = 'DUE_TODAY';
            newStatus = row.paid_total_paise > 0 ? 'PARTIALLY_PAID' : 'DUE';
          } else {
            // Overdue
            dpd = daysDiff;
            bucket = this.classifyDpdBucket(dpd, false, false);
            newStatus = 'OVERDUE';
          }
        }

        bucketCounts[bucket]++;

        // Track per agreement
        let agreementTracker = agreementOverdues.get(agreementId);
        if (!agreementTracker) {
          agreementTracker = {
            maxDpd: 0,
            maxDpdBucket: 'NOT_DUE',
            totalOverduePaise: 0n,
            hasOverdue: false,
          };
          agreementOverdues.set(agreementId, agreementTracker);
        }

        if (dpd > 0 && outstandingTotal > 0n) {
          agreementTracker.hasOverdue = true;
          agreementTracker.totalOverduePaise += outstandingTotal;
          if (dpd > agreementTracker.maxDpd) {
            agreementTracker.maxDpd = dpd;
            agreementTracker.maxDpdBucket = bucket;
          }
          if (!agreementTracker.oldestUnpaidDate || dueDate < agreementTracker.oldestUnpaidDate) {
            agreementTracker.oldestUnpaidDate = dueDate;
          }
        }

        // Update installment row if changed
        if (row.dpd !== dpd || row.dpd_bucket !== bucket || row.status !== newStatus) {
          await client.query(
            `UPDATE p2p_repayment_installments SET
              dpd = $1,
              dpd_bucket = $2,
              status = $3,
              ledger_version = ledger_version + 1,
              updated_at = CURRENT_TIMESTAMP
             WHERE id = $4;`,
            [dpd, bucket, newStatus, instId.toString()]
          );
          totalInstallmentsUpdated++;
        }
      }

      // 2. Update servicing cases for each agreement
      let totalCasesUpdated = 0;
      for (const [agreementId, tracker] of agreementOverdues.entries()) {
        let caseStatus: ServicingCaseStatus = 'STANDARD_SERVICING';
        if (tracker.maxDpd > 90) {
          caseStatus = 'ESCALATED';
        } else if (tracker.maxDpd >= 31) {
          caseStatus = 'DELINQUENT_ACTIVE';
        } else if (tracker.maxDpd >= 1) {
          caseStatus = 'WATCHLIST';
        }

        const updateCaseRes = await client.query(
          `UPDATE p2p_servicing_cases SET
            current_dpd = $1,
            dpd_bucket = $2,
            total_overdue_paise = $3,
            oldest_unpaid_due_date = $4,
            case_status = $5,
            updated_at = CURRENT_TIMESTAMP
           WHERE agreement_id = $6;`,
          [
            tracker.maxDpd,
            tracker.maxDpdBucket,
            tracker.totalOverduePaise.toString(),
            tracker.oldestUnpaidDate || null,
            caseStatus,
            agreementId.toString(),
          ]
        );

        // Operational overdue > 90 DPD is strictly an operational ageing bucket (OVERDUE_90_PLUS_DAYS)
        // and internal servicing escalation (case_status = 'ESCALATED').
        // Schedule status strictly remains 'ACTIVE' while contractually in servicing.
        // Statutory Non-Performing Asset (NPA) classification and default under RBI IRACP / NBFC-SBR
        // norms require formal Board policy and CIC reporting, which is UNIMPLEMENTED in sandbox.

        totalCasesUpdated++;
      }

      return {
        evaluatedDate: evaluationDate,
        totalInstallmentsUpdated,
        totalCasesUpdated,
        bucketCounts,
      };
    }, externalClient);
  }

  /**
   * Add a fair-practices servicing note to a servicing case.
   */
  public static async addServicingNote(
    params: {
      caseId: bigint;
      agreementId: bigint;
      authorUserId: bigint;
      authorRole: string;
      actionType: ServicingActionType;
      notes: string;
      followUpDate?: string;
    },
    externalClient?: DatabaseClient
  ): Promise<P2pServicingNoteRecord> {
    if (!params.notes || params.notes.trim().length < 3) {
      throw new Error('INVALID_NOTE: Substantive servicing notes are required.');
    }

    const client = externalClient || (await PostgresConnectionManager.getClient());

    // Validate that servicing case exists and belongs to agreementId
    const caseCheck = await client.query<any>(
      `SELECT id, agreement_id FROM p2p_servicing_cases WHERE id = $1;`,
      [params.caseId.toString()]
    );
    if (caseCheck.rows.length === 0) {
      throw new Error(`SERVICING_CASE_NOT_FOUND: Servicing case ${params.caseId} does not exist.`);
    }
    if (BigInt(caseCheck.rows[0].agreement_id) !== params.agreementId) {
      throw new Error(
        `SERVICING_CASE_MISMATCH: Servicing case ${params.caseId} belongs to agreement ${caseCheck.rows[0].agreement_id}, not ${params.agreementId}.`
      );
    }

    const insertRes = await client.query<any>(
      `INSERT INTO p2p_servicing_notes (
        case_id, agreement_id, author_user_id, author_role,
        action_type, notes, follow_up_date
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7
      ) RETURNING *;`,
      [
        params.caseId.toString(),
        params.agreementId.toString(),
        params.authorUserId.toString(),
        params.authorRole,
        params.actionType,
        params.notes,
        params.followUpDate || null,
      ]
    );

    const row = insertRes.rows[0];
    return {
      id: BigInt(row.id),
      case_id: BigInt(row.case_id),
      agreement_id: BigInt(row.agreement_id),
      author_user_id: BigInt(row.author_user_id),
      author_role: row.author_role,
      action_type: row.action_type as ServicingActionType,
      notes: row.notes,
      follow_up_date: row.follow_up_date
        ? typeof row.follow_up_date === 'string'
          ? row.follow_up_date
          : (indiaDate(row.follow_up_date) as string)
        : undefined,
      created_at: new Date(row.created_at),
    };
  }

  /**
   * Retrieve servicing case for an agreement.
   */
  public static async getServicingCase(
    agreementId: bigint,
    externalClient?: DatabaseClient
  ): Promise<{
    caseRecord: P2pServicingCaseRecord | null;
    notes: P2pServicingNoteRecord[];
  }> {
    const client = externalClient || (await PostgresConnectionManager.getClient());
    const caseRes = await client.query<any>(
      `SELECT * FROM p2p_servicing_cases WHERE agreement_id = $1;`,
      [agreementId.toString()]
    );

    if (caseRes.rows.length === 0) {
      return { caseRecord: null, notes: [] };
    }

    const row = caseRes.rows[0];
    const caseRecord: P2pServicingCaseRecord = {
      id: BigInt(row.id),
      case_uuid: row.case_uuid,
      agreement_id: BigInt(row.agreement_id),
      borrower_id: BigInt(row.borrower_id),
      current_dpd: Number(row.current_dpd),
      dpd_bucket: row.dpd_bucket as DpdBucket,
      total_overdue_paise: BigInt(row.total_overdue_paise),
      oldest_unpaid_due_date: row.oldest_unpaid_due_date
        ? typeof row.oldest_unpaid_due_date === 'string'
          ? row.oldest_unpaid_due_date
          : (indiaDate(row.oldest_unpaid_due_date) as string)
        : undefined,
      case_status: row.case_status as ServicingCaseStatus,
      assigned_to_user_id: row.assigned_to_user_id ? BigInt(row.assigned_to_user_id) : undefined,
      created_at: new Date(row.created_at),
      updated_at: new Date(row.updated_at),
    };

    const notesRes = await client.query<any>(
      `SELECT * FROM p2p_servicing_notes WHERE case_id = $1 ORDER BY created_at DESC;`,
      [caseRecord.id.toString()]
    );

    const notes: P2pServicingNoteRecord[] = notesRes.rows.map((n: any) => ({
      id: BigInt(n.id),
      case_id: BigInt(n.case_id),
      agreement_id: BigInt(n.agreement_id),
      author_user_id: BigInt(n.author_user_id),
      author_role: n.author_role,
      action_type: n.action_type as ServicingActionType,
      notes: n.notes,
      follow_up_date: n.follow_up_date
        ? typeof n.follow_up_date === 'string'
          ? n.follow_up_date
          : (indiaDate(n.follow_up_date) as string)
        : undefined,
      created_at: new Date(n.created_at),
    }));

    return { caseRecord, notes };
  }
}
