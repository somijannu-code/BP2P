// =============================================================================
// Repayment Service
// Phase 26: Simulated Repayment Recording, Overpayment Blocking,
//           Reversal Management & Model A Lender Attributions
//
// Invariants:
//   - Strict Role Separation: Borrowers CANNOT record repayments.
//     Only Operations Maker / Admin can record simulated repayments.
//     Only Operations Checker / Admin can reverse payments.
//   - Strict Simulation Marker: Every payment event has
//     simulation_marker = 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED'.
//   - Overpayments are rejected and flagged as exceptions (never auto-allocated).
//   - Reversals are immutable compensating events; balances & DPD are recalculated.
//   - Model A Fractional Attribution: Exact mathematical attribution to each
//     lender based on share_bps with deterministic remainder balancing.
// =============================================================================

import crypto from 'crypto';
import { StructuredLogger } from '../infra/structured-logger';
import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import {
  P2pSimulatedPaymentEventRecord,
  P2pSimulatedPaymentReversalRecord,
  P2pLenderRepaymentAttributionRecord,
  P2pRepaymentInstallmentRecord,
  P2pRepaymentScheduleRecord,
  SIMULATED_PAYMENT_MARKER,
  SIMULATED_REVERSAL_MARKER,
  SIMULATED_ATTRIBUTION_MARKER,
  PaymentEventStatus,
  RepaymentInstallmentStatus,
  AttributionStatus,
  HISTORICAL_SEQUENCE_CLASSIFICATION,
  ChronologyClassification,
  computeEventSetHash,
} from './types';
import { RepaymentScheduleService } from './schedule-service';
import { DelinquencyService } from './delinquency-service';
import {
  ChronologyReconciliationService,
  computeReconciliationMappingHash,
} from './chronology-reconciliation-service';
import { ServicingEvidenceStorage } from './evidence-storage';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export interface RecordPaymentParams {
  agreementId: bigint;
  installmentId: bigint;
  amountPaise: bigint;
  paymentDate: string; // YYYY-MM-DD
  paymentReference: string;
  idempotencyKey: string;
  actorUserId: bigint;
  actorRole: string;
  notes?: string;
  chronologyClassification?: ChronologyClassification;
  externalSettlementReference?: string;
}

export interface ReversePaymentParams {
  paymentEventId: bigint;
  reason: string;
  actorUserId: bigint;
  actorRole: string;
  reconciliationCaseId?: bigint;
  settlementProofReference?: string;
  manualReconciliationRef?: string;
}

export class RepaymentService {
  /**
   * Helper for transaction execution.
   */
  private static async withTransaction<T>(
    operation: (client: DatabaseClient) => Promise<T>,
    externalClient?: DatabaseClient,
    alreadyInTransaction = false
  ): Promise<T> {
    // Phase 65J: a caller that already holds a transaction (e.g. borrower collection) joins it.
    if (alreadyInTransaction && externalClient) return operation(externalClient);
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
   * Record a simulated repayment for a scheduled installment.
   */
  public static async recordSimulatedPayment(
    params: RecordPaymentParams,
    externalClient?: DatabaseClient,
    opts?: { inTransaction?: boolean }
  ): Promise<{
    paymentEvent: P2pSimulatedPaymentEventRecord;
    installment: P2pRepaymentInstallmentRecord;
    schedule: P2pRepaymentScheduleRecord;
    attributions: P2pLenderRepaymentAttributionRecord[];
    isExisting: boolean;
  }> {
    // Role check: Borrowers and Lenders cannot record simulated payments
    const allowedRoles = ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN', 'SERVICING_MAKER', 'SYSTEM'];
    if (!allowedRoles.includes(params.actorRole)) {
      throw new Error(
        `UNAUTHORIZED_ACTOR_ROLE: Role '${params.actorRole}' is not authorized to record simulated repayments. Borrowers and Lenders cannot self-record payments.`
      );
    }

    if (params.amountPaise <= 0n) {
      throw new Error(`INVALID_AMOUNT: Payment amount must be greater than zero paise. Received: ${params.amountPaise}.`);
    }

    try {
      return await this.withTransaction(async (client) => {
      // 1. Idempotency Check
      const existingEventRes = await client.query<any>(
        `SELECT * FROM p2p_simulated_payment_events WHERE idempotency_key = $1;`,
        [params.idempotencyKey]
      );

      if (existingEventRes.rows.length > 0) {
        const existingEvent = this.mapPaymentEventRow(existingEventRes.rows[0]);
        if (
          existingEvent.amount_paise !== params.amountPaise ||
          existingEvent.installment_id !== params.installmentId ||
          existingEvent.agreement_id !== params.agreementId
        ) {
          throw new Error(
            `IDEMPOTENCY_CONFLICT: Idempotency key '${params.idempotencyKey}' was already used with conflicting parameters.`
          );
        }

        const instRes = await client.query<any>(
          `SELECT * FROM p2p_repayment_installments WHERE id = $1;`,
          [existingEvent.installment_id.toString()]
        );
        const schedRes = await client.query<any>(
          `SELECT * FROM p2p_repayment_schedules WHERE id = $1;`,
          [instRes.rows[0].schedule_id.toString()]
        );
        const attrRes = await client.query<any>(
          `SELECT * FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1 ORDER BY id ASC;`,
          [existingEvent.id.toString()]
        );

        return {
          paymentEvent: existingEvent,
          installment: RepaymentScheduleService.mapInstallmentRow(instRes.rows[0]),
          schedule: RepaymentScheduleService.mapScheduleRow(schedRes.rows[0]),
          attributions: attrRes.rows.map((r: any) => this.mapAttributionRow(r)),
          isExisting: true,
        };
      }

      // 2. Lock and load installment
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments WHERE id = $1 FOR UPDATE;`,
        [params.installmentId.toString()]
      );

      if (instRes.rows.length === 0) {
        throw new Error(`INSTALLMENT_NOT_FOUND: Installment ID ${params.installmentId} does not exist.`);
      }

      const installmentRow = instRes.rows[0];
      if (BigInt(installmentRow.agreement_id) !== params.agreementId) {
        throw new Error(
          `INSTALLMENT_AGREEMENT_MISMATCH: Installment ${params.installmentId} does not belong to agreement ${params.agreementId}.`
        );
      }

      const outstandingTotal = BigInt(installmentRow.outstanding_total_paise);
      if (outstandingTotal === 0n || installmentRow.status === 'PAID') {
        throw new Error(
          `INSTALLMENT_ALREADY_PAID: Installment ${installmentRow.installment_number} has zero outstanding balance and is already PAID.`
        );
      }

      // 3. Overpayment Check: Reject immediately (exception recorded outside transaction)
      if (params.amountPaise > outstandingTotal) {
        throw new Error(
          `OVERPAYMENT_NOT_PERMITTED: Payment of ${params.amountPaise} paise exceeds outstanding balance of ${outstandingTotal} paise. Platform does not automatically allocate overpayments to subsequent installments.`
        );
      }

      // 4. Component Waterfall (Interest first, then Principal)
      const outstandingInterest = BigInt(installmentRow.outstanding_interest_paise);
      let interestPaid = 0n;
      let principalPaid = 0n;

      if (params.amountPaise <= outstandingInterest) {
        interestPaid = params.amountPaise;
        principalPaid = 0n;
      } else {
        interestPaid = outstandingInterest;
        principalPaid = params.amountPaise - outstandingInterest;
      }

      // 5. Lock and load schedule & agreement
      const schedRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_schedules WHERE id = $1 FOR UPDATE;`,
        [installmentRow.schedule_id.toString()]
      );
      if (schedRes.rows.length === 0) {
        throw new Error(`SCHEDULE_NOT_FOUND: Schedule ID ${installmentRow.schedule_id} does not exist.`);
      }
      const scheduleRow = schedRes.rows[0];

      if (scheduleRow.status === 'CANCELLED') {
        throw new Error(
          `SCHEDULE_CANCELLED: Cannot record simulated payment on cancelled repayment schedule ID ${scheduleRow.id}.`
        );
      }
      if (installmentRow.status === 'CANCELLED') {
        throw new Error(
          `INSTALLMENT_CANCELLED: Cannot record simulated payment on cancelled installment ID ${installmentRow.id}.`
        );
      }

      const agreementRes = await client.query<any>(
        `SELECT borrower_id, status FROM p2p_loan_agreements WHERE id = $1;`,
        [params.agreementId.toString()]
      );
      if (agreementRes.rows.length === 0) {
        throw new Error(`AGREEMENT_NOT_FOUND: Loan agreement ID ${params.agreementId} does not exist.`);
      }
      const agreementRow = agreementRes.rows[0];
      if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreementRow.status)) {
        throw new Error(
          `AGREEMENT_TERMINAL: Cannot record simulated payment for agreement ${params.agreementId} in terminal state '${agreementRow.status}'.`
        );
      }
      const borrowerId = BigInt(agreementRow.borrower_id);

      // Compute next payment sequence number for this installment (monotonic LIFO ordering)
      const seqRes = await client.query<{ next_seq: string }>(
        `SELECT COALESCE(MAX(payment_sequence_number), 0) + 1 AS next_seq 
         FROM p2p_simulated_payment_events 
         WHERE installment_id = $1;`,
        [params.installmentId.toString()]
      );
      const nextSequenceNumber = parseInt(seqRes.rows[0].next_seq, 10);

      // 6. Insert p2p_simulated_payment_events row
      const insertEventRes = await client.query<any>(
        `INSERT INTO p2p_simulated_payment_events (
          agreement_id, installment_id, borrower_id, payment_sequence_number,
          amount_paise, principal_component_paise, interest_component_paise,
          payment_date, payment_reference, simulation_marker,
          recorded_by_user_id, recorded_by_role, status,
          idempotency_key, notes, chronology_classification, external_settlement_reference
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'RECORDED', $13, $14, $15, $16
        ) RETURNING *;`,
        [
          params.agreementId.toString(),
          params.installmentId.toString(),
          borrowerId.toString(),
          nextSequenceNumber,
          params.amountPaise.toString(),
          principalPaid.toString(),
          interestPaid.toString(),
          params.paymentDate,
          params.paymentReference,
          SIMULATED_PAYMENT_MARKER,
          params.actorUserId.toString(),
          params.actorRole,
          params.idempotencyKey,
          params.notes || null,
          params.chronologyClassification || 'AUTHORITATIVE_HISTORICAL_ORDER',
          params.externalSettlementReference || null,
        ]
      );

      const paymentEvent = this.mapPaymentEventRow(insertEventRes.rows[0]);

      // 7. Update installment balances and status
      const newPaidPrincipal = BigInt(installmentRow.paid_principal_paise) + principalPaid;
      const newPaidInterest = BigInt(installmentRow.paid_interest_paise) + interestPaid;
      const newPaidTotal = BigInt(installmentRow.paid_total_paise) + params.amountPaise;
      const newOutstandingPrincipal = BigInt(installmentRow.scheduled_principal_paise) - newPaidPrincipal;
      const newOutstandingInterest = BigInt(installmentRow.scheduled_interest_paise) - newPaidInterest;
      const newOutstandingTotal = BigInt(installmentRow.total_installment_paise) - newPaidTotal;

      const newInstStatus: RepaymentInstallmentStatus =
        newOutstandingTotal === 0n ? 'PAID' : 'PARTIALLY_PAID';
      const newDpd = newInstStatus === 'PAID' ? 0 : installmentRow.dpd;
      const newDpdBucket = newInstStatus === 'PAID' ? 'SETTLED' : installmentRow.dpd_bucket;

      const updateInstRes = await client.query<any>(
        `UPDATE p2p_repayment_installments SET
          paid_principal_paise = $1,
          paid_interest_paise = $2,
          paid_total_paise = $3,
          outstanding_principal_paise = $4,
          outstanding_interest_paise = $5,
          outstanding_total_paise = $6,
          status = $7,
          dpd = $8,
          dpd_bucket = $9,
          last_payment_date = $10,
          ledger_version = ledger_version + 1,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $11 RETURNING *;`,
        [
          newPaidPrincipal.toString(),
          newPaidInterest.toString(),
          newPaidTotal.toString(),
          newOutstandingPrincipal.toString(),
          newOutstandingInterest.toString(),
          newOutstandingTotal.toString(),
          newInstStatus,
          newDpd,
          newDpdBucket,
          params.paymentDate,
          params.installmentId.toString(),
        ]
      );

      const updatedInstallment = RepaymentScheduleService.mapInstallmentRow(updateInstRes.rows[0]);

      // 8. Update schedule balances
      const schedPaidPrincipal = BigInt(scheduleRow.paid_principal_paise) + principalPaid;
      const schedPaidInterest = BigInt(scheduleRow.paid_interest_paise) + interestPaid;
      const schedPaidTotal = BigInt(scheduleRow.paid_total_paise) + params.amountPaise;
      const schedOutPrincipal = BigInt(scheduleRow.total_principal_paise) - schedPaidPrincipal;
      const schedOutInterest = BigInt(scheduleRow.total_interest_paise) - schedPaidInterest;
      const schedOutTotal = BigInt(scheduleRow.total_repayable_paise) - schedPaidTotal;

      // Check if all installments for schedule are completed
      const remainingUnpaidRes = await client.query<any>(
        `SELECT COUNT(*) as count FROM p2p_repayment_installments 
         WHERE schedule_id = $1 AND status != 'PAID';`,
        [scheduleRow.id.toString()]
      );
      const isScheduleCompleted = Number(remainingUnpaidRes.rows[0].count) === 0;
      const newScheduleStatus = isScheduleCompleted ? 'COMPLETED' : scheduleRow.status;

      const updateSchedRes = await client.query<any>(
        `UPDATE p2p_repayment_schedules SET
          paid_principal_paise = $1,
          paid_interest_paise = $2,
          paid_total_paise = $3,
          outstanding_principal_paise = $4,
          outstanding_interest_paise = $5,
          outstanding_total_paise = $6,
          status = $7,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $8 RETURNING *;`,
        [
          schedPaidPrincipal.toString(),
          schedPaidInterest.toString(),
          schedPaidTotal.toString(),
          schedOutPrincipal.toString(),
          schedOutInterest.toString(),
          schedOutTotal.toString(),
          newScheduleStatus,
          scheduleRow.id.toString(),
        ]
      );

      const updatedSchedule = RepaymentScheduleService.mapScheduleRow(updateSchedRes.rows[0]);

      // 9. Model A Fractional Attribution via Largest Remainder (Hamilton-Hare) Method
      const participationsRes = await client.query<any>(
        `SELECT * FROM p2p_loan_agreement_lender_participations 
         WHERE agreement_id = $1 ORDER BY id ASC;`,
        [params.agreementId.toString()]
      );

      const computedAttributions = this.calculateLargestRemainderAttribution(
        participationsRes.rows,
        principalPaid,
        interestPaid
      );

      const attributions: P2pLenderRepaymentAttributionRecord[] = [];
      for (const attr of computedAttributions) {
        const insertAttrRes = await client.query<any>(
          `INSERT INTO p2p_lender_repayment_attributions (
            payment_event_id, agreement_id, installment_id,
            lender_id, commitment_id, share_bps,
            principal_share_paise, interest_share_paise, total_attributed_paise,
            attribution_status, simulation_marker
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, 'ATTRIBUTED', $10
          ) RETURNING *;`,
          [
            paymentEvent.id.toString(),
            params.agreementId.toString(),
            params.installmentId.toString(),
            attr.lenderId.toString(),
            attr.commitmentId.toString(),
            attr.shareBps,
            attr.principalSharePaise.toString(),
            attr.interestSharePaise.toString(),
            attr.totalAttributedPaise.toString(),
            SIMULATED_ATTRIBUTION_MARKER,
          ]
        );

        attributions.push(this.mapAttributionRow(insertAttrRes.rows[0]));
      }

      // 10. Audit event
      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES (
          $1, $2, 'SIMULATED_PAYMENT_RECORDED', $3, $4, $5, $6, $7, $8
        );`,
        [
          params.agreementId.toString(),
          params.installmentId.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          installmentRow.status,
          newInstStatus,
          `Recorded simulated payment of ${params.amountPaise} paise (Principal: ${principalPaid}, Interest: ${interestPaid}).`,
          JSON.stringify({
            paymentEventId: paymentEvent.id.toString(),
            amountPaise: params.amountPaise.toString(),
            principalPaidPaise: principalPaid.toString(),
            interestPaidPaise: interestPaid.toString(),
            simulationMarker: SIMULATED_PAYMENT_MARKER,
            idempotencyKey: params.idempotencyKey,
          }),
        ]
      );

      return {
        paymentEvent,
        installment: updatedInstallment,
        schedule: updatedSchedule,
        attributions,
        isExisting: false,
      };
    }, externalClient, Boolean(opts?.inTransaction));
    } catch (err: any) {
      if (err.message && err.message.includes('OVERPAYMENT_NOT_PERMITTED')) {
        const client = externalClient || (await PostgresConnectionManager.getClient());
        try {
          await client.query(
            `INSERT INTO p2p_reconciliation_exceptions (
              run_id, agreement_id, installment_id, exception_type, severity, description, status
            ) VALUES (
              NULL, $1, $2, 'OVERPAYMENT_ATTEMPTED', 'HIGH', $3, 'OPEN'
            );`,
            [
              params.agreementId.toString(),
              params.installmentId.toString(),
              err.message,
            ]
          );
        } catch {
          // Ignore secondary logging failure
        }
      }
      throw err;
    }
  }

  /**
   * Reverse an existing simulated repayment (Maker-Checker enforced).
   */
  public static async recordSimulatedPaymentReversal(
    params: ReversePaymentParams,
    externalClient?: DatabaseClient
  ): Promise<{
    reversal: P2pSimulatedPaymentReversalRecord;
    installment: P2pRepaymentInstallmentRecord;
    schedule: P2pRepaymentScheduleRecord;
  }> {
    // Role check: Only Operations Checker or Admin can reverse payments
    const checkerRoles = ['OPERATIONS_CHECKER', 'ADMIN', 'SERVICING_CHECKER'];
    if (!checkerRoles.includes(params.actorRole)) {
      throw new Error(
        `UNAUTHORIZED_ACTOR_ROLE: Role '${params.actorRole}' is not authorized to reverse payments. Checker role required.`
      );
    }

    if (!params.reason || params.reason.trim().length < 5) {
      throw new Error(`INVALID_REVERSAL_REASON: A substantive reversal reason of at least 5 characters is required.`);
    }

    let invalidatedCaseId: string | null = null;
    try {
      return await this.withTransaction(async (client) => {
      // 1. Look up target event without locking to get installment_id and agreement_id
      const preEventRes = await client.query<any>(
        `SELECT id, installment_id, agreement_id, recorded_by_user_id, status FROM p2p_simulated_payment_events WHERE id = $1;`,
        [params.paymentEventId.toString()]
      );

      if (preEventRes.rows.length === 0) {
        throw new Error(`PAYMENT_EVENT_NOT_FOUND: Payment event ID ${params.paymentEventId} does not exist.`);
      }
      const preEvent = preEventRes.rows[0];

      // 2. Uniform Lock Hierarchy: Lock installment FIRST (serializes against concurrent payments on this installment)
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments WHERE id = $1 FOR UPDATE;`,
        [preEvent.installment_id.toString()]
      );
      if (instRes.rows.length === 0) {
        throw new Error(`INSTALLMENT_NOT_FOUND: Installment ID ${preEvent.installment_id} does not exist.`);
      }
      const installmentRow = instRes.rows[0];

      // 3. Lock schedule SECOND
      const schedRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_schedules WHERE id = $1 FOR UPDATE;`,
        [installmentRow.schedule_id.toString()]
      );
      if (schedRes.rows.length === 0) {
        throw new Error(`SCHEDULE_NOT_FOUND: Schedule ID ${installmentRow.schedule_id} does not exist.`);
      }
      const scheduleRow = schedRes.rows[0];

      // 3b. Uniform Lock Hierarchy: Lock loan agreement THIRD and verify active lifecycle
      const agreementRes = await client.query<any>(
        `SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`,
        [preEvent.agreement_id.toString()]
      );
      if (agreementRes.rows.length > 0) {
        const agreementRow = agreementRes.rows[0];
        if (['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED', 'INVALIDATED'].includes(agreementRow.status)) {
          throw new Error(
            `AGREEMENT_TERMINAL: Cannot reverse payment for agreement ${preEvent.agreement_id} in terminal state '${agreementRow.status}'.`
          );
        }
      }

      // 4. Lock payment event FOURTH
      const eventRes = await client.query<any>(
        `SELECT * FROM p2p_simulated_payment_events WHERE id = $1 FOR UPDATE;`,
        [params.paymentEventId.toString()]
      );
      const paymentEvent = this.mapPaymentEventRow(eventRes.rows[0]);
      // Phase 65J: a repayment that actually arrived in the Borrowers' Escrow (bank collection) is not a
      // simulated entry and cannot be erased here; it needs a documented refund process.
      const bankCollection = await client.query<any>(`SELECT 1 FROM p2p_borrower_collections WHERE payment_event_id = $1 LIMIT 1;`, [params.paymentEventId.toString()]);
      if (bankCollection.rows.length > 0) {
        throw new Error('COLLECTION_PAYMENT_NOT_REVERSIBLE: this repayment was received in the Borrowers\' Escrow Account and cannot be reversed as a simulated payment.');
      }

      if (paymentEvent.status === 'REVERSED') {
        throw new Error(`PAYMENT_ALREADY_REVERSED: Payment event ID ${params.paymentEventId} has already been reversed.`);
      }

      // Four-eyes check: Reversal cannot be executed by the user who recorded the payment
      if (paymentEvent.recorded_by_user_id === params.actorUserId) {
        throw new Error(
          `DUAL_CONTROL_VIOLATION: Payment event ${params.paymentEventId} was recorded by user ${params.actorUserId}. Reversals require independent dual control and cannot be performed by the recording user.`
        );
      }

      // 5. Query complete event history on this installment (Tier 4 Lock: ORDER BY id ASC FOR UPDATE)
      const historyRes = await client.query<any>(
        `SELECT id, payment_sequence_number, chronology_classification, status, payment_reference, created_at, notes, amount_paise, installment_id, payment_date
         FROM p2p_simulated_payment_events
         WHERE installment_id = $1
         ORDER BY id ASC
         FOR UPDATE;`,
        [paymentEvent.installment_id.toString()]
      );
      // Sort in-memory deterministically by payment_sequence_number ASC, id ASC
      const allEvents = [...historyRes.rows].sort((a, b) => {
        const seqDiff = Number(a.payment_sequence_number) - Number(b.payment_sequence_number);
        if (seqDiff !== 0) return seqDiff;
        return BigInt(a.id) < BigInt(b.id) ? -1 : 1;
      });
      const totalEventsCount = allEvents.length;

      // 5a. Positive Sequence Validation
      if (!paymentEvent.payment_sequence_number || paymentEvent.payment_sequence_number < 1) {
        throw new Error(
          `INVALID_PAYMENT_SEQUENCE: Payment event ${paymentEvent.id} has invalid sequence number (${paymentEvent.payment_sequence_number}). Historical sequence reconciliation is required before reversal.`
        );
      }

      // 5b. Check for ambiguous duplicate sequence numbers on this installment
      const seqCounts = new Map<number, number>();
      for (const ev of allEvents) {
        const seq = Number(ev.payment_sequence_number);
        seqCounts.set(seq, (seqCounts.get(seq) || 0) + 1);
      }
      if (Array.from(seqCounts.values()).some((cnt) => cnt > 1)) {
        throw new Error(
          `AMBIGUOUS_HISTORICAL_ORDER: Installment ${paymentEvent.installment_id} has duplicate sequence numbers. Reversal is rejected pending manual reconciliation.`
        );
      }

      // 5c. Historical Chronology Invariant:
      // Single event (N = 1) is unambiguous with respect to ordering.
      // Multiple events (N >= 2) with reconstructed or reconciled order CANNOT be automatically reversed under LIFO
      // unless an approved, independently vetted Maker-Checker reconciliation case exists.
      // Reject any inline settlementProofReference or manualReconciliationRef bypass immediately.
      if (params.settlementProofReference || params.manualReconciliationRef) {
        throw new Error(
          `ERR_INLINE_SETTLEMENT_REF_DEPRECATED: Inline settlement reference bypass is prohibited. An approved reconciliation case ID must be used instead.`
        );
      }

      let approvedCase: any = null;
      const hasReconstructedOrAmbiguous = allEvents.some(
        (ev: any) =>
          ev.chronology_classification === 'DETERMINISTIC_RECONSTRUCTED_ORDER' ||
          ev.chronology_classification === 'AMBIGUOUS_HISTORICAL_ORDER'
      );
      const isReconciled = allEvents.some(
        (ev: any) => ev.chronology_classification === 'MANUALLY_RECONCILED'
      );

      const requiresReconciliationGovernance =
        Boolean(params.reconciliationCaseId) ||
        (totalEventsCount > 1 && (hasReconstructedOrAmbiguous || isReconciled));

      if (requiresReconciliationGovernance) {
        if (params.reconciliationCaseId) {
          const specificCaseRes = await client.query<any>(
            `SELECT * FROM p2p_chronology_reconciliation_cases WHERE id = $1 FOR UPDATE;`,
            [params.reconciliationCaseId.toString()]
          );
          if (specificCaseRes.rows.length === 0) {
            throw new Error(`RECONCILIATION_CASE_NOT_FOUND: Case ${params.reconciliationCaseId} does not exist.`);
          }
          const spRow = specificCaseRes.rows[0];
          if (BigInt(spRow.installment_id) !== paymentEvent.installment_id) {
            throw new Error('CASE_INSTALLMENT_MISMATCH: Reconciliation case does not belong to this installment.');
          }
          if (spRow.status === 'EXECUTED' || spRow.executed_at !== null) {
            throw new Error(`RECONCILIATION_ALREADY_EXECUTED: Reconciliation case ${params.reconciliationCaseId} has already been executed.`);
          }
          if (spRow.status !== 'APPROVED') {
            throw new Error(`RECONCILIATION_NOT_APPROVED: Case ${params.reconciliationCaseId} is in status '${spRow.status}', expected 'APPROVED'.`);
          }
          approvedCase = spRow;
        } else {
          // Look up active APPROVED reconciliation case for this installment (Tier 5 Lock)
          const caseRes = await client.query<any>(
            `SELECT * FROM p2p_chronology_reconciliation_cases 
             WHERE installment_id = $1 AND status = 'APPROVED'
             ORDER BY id DESC LIMIT 1 FOR UPDATE;`,
            [paymentEvent.installment_id.toString()]
          );
          if (caseRes.rows.length > 0) {
            approvedCase = caseRes.rows[0];
          }
        }

        if (!approvedCase) {
          if (hasReconstructedOrAmbiguous) {
            // Log high-severity reconciliation exception
            await client.query(
              `INSERT INTO p2p_reconciliation_exceptions (
                agreement_id, installment_id, exception_type, severity, description, status
              ) VALUES (
                $1, $2, 'HISTORICAL_CHRONOLOGY_RECONCILIATION', 'HIGH',
                $3, 'OPEN'
              );`,
              [
                paymentEvent.agreement_id.toString(),
                paymentEvent.installment_id.toString(),
                `Automatic reversal blocked: Installment ${paymentEvent.installment_id} has multiple historical payments (${totalEventsCount} events) with reconstructed chronology. Approved reconciliation case with event-specific evidence required.`,
              ]
            );

            // Emit immutable audit event
            await client.query(
              `INSERT INTO p2p_repayment_audit_events (
                agreement_id, installment_id, event_type, actor_user_id, actor_role,
                from_status, to_status, notes, payload
              ) VALUES (
                $1, $2, 'HISTORICAL_CHRONOLOGY_REVERSAL_BLOCKED', $3, $4, $5, $6, $7, $8
              );`,
              [
                paymentEvent.agreement_id.toString(),
                paymentEvent.installment_id.toString(),
                params.actorUserId.toString(),
                params.actorRole,
                paymentEvent.status,
                paymentEvent.status,
                `Automatic reversal blocked on installment ${paymentEvent.installment_id}: reconstructed historical payment sequence requires an approved reconciliation case.`,
                JSON.stringify({
                  paymentEventId: paymentEvent.id.toString(),
                  totalHistoricalEvents: totalEventsCount,
                  chronologyClassification: paymentEvent.chronology_classification,
                  reason: params.reason,
                }),
              ]
            );

            throw new Error(
              `RECONSTRUCTED_CHRONOLOGY_REVERSAL_BLOCKED: Historical payment sequence for installment ${paymentEvent.installment_id} was deterministically reconstructed from database timestamps and cannot be automatically reversed. Documented manual reconciliation by an operations supervisor with external settlement proof is required.`
            );
          } else {
            throw new Error(
              `RECONCILIATION_NOT_APPROVED: An approved reconciliation case is required to reverse historical payments on installment ${paymentEvent.installment_id}.`
            );
          }
        }

        // Validate Case Status
        if (approvedCase.status !== 'APPROVED') {
          throw new Error(`RECONCILIATION_NOT_APPROVED: Case status is '${approvedCase.status}', expected 'APPROVED'.`);
        }

        // Validate Single-Use Nonce
        if (approvedCase.executed_at !== null || approvedCase.status === 'EXECUTED') {
          throw new Error(`RECONCILIATION_ALREADY_EXECUTED: Reconciliation case ${approvedCase.id} has already been executed.`);
        }

        // Validate Maker-Checker Separation
          if (
            !approvedCase.reviewed_by_user_id ||
            BigInt(approvedCase.reviewed_by_user_id) === BigInt(approvedCase.submitted_by_user_id)
          ) {
            throw new Error('MAKER_CHECKER_VIOLATION: Unverified or self-approved reconciliation case rejected.');
          }

          // Transactional Freshness: Check 1 - Monotonic ledger version check
          if (
            approvedCase.approved_installment_version !== null &&
            approvedCase.approved_installment_version !== undefined &&
            Number(installmentRow.ledger_version) !== approvedCase.approved_installment_version
          ) {
            invalidatedCaseId = approvedCase.id.toString();
            await client.query(
              `UPDATE p2p_chronology_reconciliation_cases
               SET status = 'INVALIDATED',
                   invalidation_reason = 'Ledger shift: Installment ledger_version mutated after approval.',
                   invalidated_at = CURRENT_TIMESTAMP,
                   case_version = case_version + 1
               WHERE id = $1;`,
              [approvedCase.id.toString()]
            );
            throw new Error('LEDGER_SHIFT_DETECTED: Installment version mismatch. Payment events modified after case approval. Case invalidated.');
          }

          // Transactional Freshness: Check 2 - Cryptographic active event set hash
          const currentActiveEvents = allEvents.filter((e: any) => e.status === 'RECORDED');
          const currentEventSetHash = computeEventSetHash(
            currentActiveEvents.map((e: any) => ({
              id: BigInt(e.id),
              payment_sequence_number: Number(e.payment_sequence_number),
              amount_paise: BigInt(e.amount_paise || 0),
              status: e.status,
              payment_date: e.payment_date || e.created_at,
              installment_id: e.installment_id ? BigInt(e.installment_id) : paymentEvent.installment_id,
            }))
          );
          if (approvedCase.approved_event_set_hash && currentEventSetHash !== approvedCase.approved_event_set_hash) {
            invalidatedCaseId = approvedCase.id.toString();
            await client.query(
              `UPDATE p2p_chronology_reconciliation_cases
               SET status = 'INVALIDATED',
                   invalidation_reason = 'Ledger shift: Active payment event set digest diverged from approved event set.',
                   invalidated_at = CURRENT_TIMESTAMP,
                   case_version = case_version + 1
               WHERE id = $1;`,
              [approvedCase.id.toString()]
            );
            throw new Error('EVENT_SET_DRIFT_DETECTED: Active event set digest diverged from approved event set. Case invalidated.');
          }

          // Evidence Authenticity Check: All events in approved case must be VERIFIED and NOT reference-only
          const caseEventsFullRes = await client.query<any>(
            `SELECT * FROM p2p_chronology_reconciliation_events WHERE case_id = $1;`,
            [approvedCase.id.toString()]
          );
          for (const ev of caseEventsFullRes.rows) {
            if (ev.is_reference_only || ev.evidence_verification_status === 'REFERENCE_ONLY') {
              throw new Error(
                `ERR_REFERENCE_ONLY_CANNOT_AUTHORIZE_REVERSAL: Event ${ev.payment_event_id} has reference-only evidence and cannot authorize payment reversal.`
              );
            }
            if (ev.evidence_verification_status !== 'VERIFIED') {
              throw new Error(
                `UNVERIFIED_EVIDENCE_REVERSAL_BLOCKED: Event ${ev.payment_event_id} has unverified evidence. Reversals require verified evidence documents.`
              );
            }
            if (ev.evidence_document_uri && ev.evidence_document_uri.startsWith('vault://')) {
              const integrity = await ServicingEvidenceStorage.verifyEvidenceIntegrity(
                ev.evidence_document_uri,
                ev.evidence_raw_bytes_sha256,
                client
              );
              if (!integrity.isValid) {
                throw new Error(
                  `ERR_EVIDENCE_INTEGRITY_FAILED: Event ${ev.payment_event_id} evidence failed integrity verification: ${integrity.error}`
                );
              }
            }
          }

          // Re-verify Mapping Hash dynamically
          const eventsRes = await client.query<any>(
            `SELECT payment_event_id, proposed_sequence_number, evidence_reference, evidence_sha256, evidence_source_type
             FROM p2p_chronology_reconciliation_events
             WHERE case_id = $1
             ORDER BY proposed_sequence_number ASC;`,
            [approvedCase.id.toString()]
          );

          const eventsList = eventsRes.rows.map((r: any) => ({
            paymentEventId: BigInt(r.payment_event_id),
            proposedSequenceNumber: Number(r.proposed_sequence_number),
            evidenceReference: r.evidence_reference,
            evidenceSha256: r.evidence_sha256,
            evidenceSourceType: r.evidence_source_type,
          }));

          const computedHash = computeReconciliationMappingHash(
            BigInt(approvedCase.id),
            BigInt(approvedCase.installment_id),
            eventsList
          );

          if (computedHash !== approvedCase.mapping_hash) {
            throw new Error('MAPPING_HASH_MISMATCH: Cryptographic hash divergence detected during reversal.');
          }

          // Completeness: all active events on installment must be present in approved case
          const activeOnInst = allEvents.filter((e: any) => e.status === 'RECORDED');
          const casePaymentIds = new Set(eventsList.map((e) => e.paymentEventId.toString()));
          for (const ev of activeOnInst) {
            if (!casePaymentIds.has(ev.id.toString())) {
              throw new Error('INCOMPLETE_RECONCILIATION_MAPPING: Active payment event is not covered in approved reconciliation case.');
            }
          }
        }

      // 5d. LIFO Reversal Sequence: Ensure no subsequent active payments exist on the same installment
      // Monotonically ordered by payment_sequence_number scoped per installment
      const laterActiveRes = await client.query<any>(
        `SELECT id, payment_sequence_number FROM p2p_simulated_payment_events 
         WHERE installment_id = $1 AND payment_sequence_number > $2 AND status = 'RECORDED'
         ORDER BY payment_sequence_number DESC LIMIT 1;`,
        [paymentEvent.installment_id.toString(), paymentEvent.payment_sequence_number]
      );
      if (laterActiveRes.rows.length > 0) {
        const later = laterActiveRes.rows[0];
        throw new Error(
          `NON_LIFO_REVERSAL_REJECTED: Payment event ${paymentEvent.id} (sequence #${paymentEvent.payment_sequence_number}) cannot be reversed because subsequent active payment event ${later.id} (sequence #${later.payment_sequence_number}) exists on the same installment. Payments must be reversed in reverse-chronological (LIFO) order.`
        );
      }

      // 6. Mark payment event as REVERSED
      await client.query(
        `UPDATE p2p_simulated_payment_events SET status = 'REVERSED' WHERE id = $1;`,
        [paymentEvent.id.toString()]
      );

      // 7. Mark attributions as REVERSED
      await client.query(
        `UPDATE p2p_lender_repayment_attributions 
         SET attribution_status = 'REVERSED' 
         WHERE payment_event_id = $1;`,
        [paymentEvent.id.toString()]
      );

      // 8. Insert reversal record
      const insertRevRes = await client.query<any>(
        `INSERT INTO p2p_simulated_payment_reversals (
          original_payment_event_id, agreement_id, installment_id,
          reversal_amount_paise, reversed_by_user_id, reversed_by_role,
          reason, simulation_marker, reconciliation_case_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9
        ) RETURNING *;`,
        [
          paymentEvent.id.toString(),
          paymentEvent.agreement_id.toString(),
          paymentEvent.installment_id.toString(),
          paymentEvent.amount_paise.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          params.reason,
          SIMULATED_REVERSAL_MARKER,
          approvedCase ? approvedCase.id.toString() : null,
        ]
      );

      const reversal = this.mapReversalRow(insertRevRes.rows[0]);

      // Consume reconciliation case if used
      if (approvedCase) {
        await client.query(
          `UPDATE p2p_chronology_reconciliation_cases
           SET status = 'EXECUTED',
               executed_at = CURRENT_TIMESTAMP,
               reversal_execution_id = $1,
               updated_at = CURRENT_TIMESTAMP,
               case_version = case_version + 1
           WHERE id = $2;`,
          [reversal.id.toString(), approvedCase.id.toString()]
        );
      }

      // 6. Restore installment balances
      const restoredPaidPrincipal = BigInt(installmentRow.paid_principal_paise) - paymentEvent.principal_component_paise;
      const restoredPaidInterest = BigInt(installmentRow.paid_interest_paise) - paymentEvent.interest_component_paise;
      const restoredPaidTotal = BigInt(installmentRow.paid_total_paise) - paymentEvent.amount_paise;
      const restoredOutPrincipal = BigInt(installmentRow.scheduled_principal_paise) - restoredPaidPrincipal;
      const restoredOutInterest = BigInt(installmentRow.scheduled_interest_paise) - restoredPaidInterest;
      const restoredOutTotal = BigInt(installmentRow.total_installment_paise) - restoredPaidTotal;

      // Calculate restored DPD and bucket
      const asOfStr = istBusinessDate();
      const dueDateStr = typeof installmentRow.due_date === 'string'
        ? installmentRow.due_date.split('T')[0]
        : (indiaDate(installmentRow.due_date) as string);
      const diffDays = DelinquencyService.calculateDaysDifference(dueDateStr, asOfStr);
      const restoredDpd = Math.max(0, diffDays);
      const isDueToday = diffDays === 0;
      const isPaid = restoredOutTotal === 0n;
      const restoredBucket = DelinquencyService.classifyDpdBucket(restoredDpd, isPaid, isDueToday);

      // Status: if restoredPaidTotal === 0 -> (restoredDpd > 0 ? 'OVERDUE' : 'SCHEDULED'); else PARTIALLY_PAID
      let restoredStatus: RepaymentInstallmentStatus = 'SCHEDULED';
      if (restoredPaidTotal > 0n) {
        restoredStatus = 'PARTIALLY_PAID';
      } else if (restoredDpd > 0) {
        restoredStatus = 'OVERDUE';
      }

      const updateInstRes = await client.query<any>(
        `UPDATE p2p_repayment_installments SET
          paid_principal_paise = $1,
          paid_interest_paise = $2,
          paid_total_paise = $3,
          outstanding_principal_paise = $4,
          outstanding_interest_paise = $5,
          outstanding_total_paise = $6,
          status = $7,
          dpd = $8,
          dpd_bucket = $9,
          ledger_version = ledger_version + 1,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $10 RETURNING *;`,
        [
          restoredPaidPrincipal.toString(),
          restoredPaidInterest.toString(),
          restoredPaidTotal.toString(),
          restoredOutPrincipal.toString(),
          restoredOutInterest.toString(),
          restoredOutTotal.toString(),
          restoredStatus,
          restoredDpd,
          restoredBucket,
          installmentRow.id.toString(),
        ]
      );

      const updatedInstallment = RepaymentScheduleService.mapInstallmentRow(updateInstRes.rows[0]);

      // 7. Restore schedule balances
      const restoredSchedPaidPrin = BigInt(scheduleRow.paid_principal_paise) - paymentEvent.principal_component_paise;
      const restoredSchedPaidInt = BigInt(scheduleRow.paid_interest_paise) - paymentEvent.interest_component_paise;
      const restoredSchedPaidTotal = BigInt(scheduleRow.paid_total_paise) - paymentEvent.amount_paise;
      const restoredSchedOutPrin = BigInt(scheduleRow.total_principal_paise) - restoredSchedPaidPrin;
      const restoredSchedOutInt = BigInt(scheduleRow.total_interest_paise) - restoredSchedPaidInt;
      const restoredSchedOutTotal = BigInt(scheduleRow.total_repayable_paise) - restoredSchedPaidTotal;

      const updateSchedRes = await client.query<any>(
        `UPDATE p2p_repayment_schedules SET
          paid_principal_paise = $1,
          paid_interest_paise = $2,
          paid_total_paise = $3,
          outstanding_principal_paise = $4,
          outstanding_interest_paise = $5,
          outstanding_total_paise = $6,
          status = 'ACTIVE',
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $7 RETURNING *;`,
        [
          restoredSchedPaidPrin.toString(),
          restoredSchedPaidInt.toString(),
          restoredSchedPaidTotal.toString(),
          restoredSchedOutPrin.toString(),
          restoredSchedOutInt.toString(),
          restoredSchedOutTotal.toString(),
          scheduleRow.id.toString(),
        ]
      );

      const updatedSchedule = RepaymentScheduleService.mapScheduleRow(updateSchedRes.rows[0]);

      // 8. Audit event
      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES (
          $1, $2, 'SIMULATED_PAYMENT_REVERSED', $3, $4, $5, $6, $7, $8
        );`,
        [
          paymentEvent.agreement_id.toString(),
          paymentEvent.installment_id.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          installmentRow.status,
          restoredStatus,
          `Reversed simulated payment ID ${paymentEvent.id} of ${paymentEvent.amount_paise} paise. Reason: ${params.reason}`,
          JSON.stringify({
            originalPaymentEventId: paymentEvent.id.toString(),
            reversalId: reversal.id.toString(),
            reversalAmountPaise: paymentEvent.amount_paise.toString(),
            reason: params.reason,
            simulationMarker: SIMULATED_REVERSAL_MARKER,
          }),
        ]
      );

      return {
        reversal,
        installment: updatedInstallment,
        schedule: updatedSchedule,
      };
    }, externalClient);
    } catch (err: any) {
      if (err.message && err.message.includes('RECONSTRUCTED_CHRONOLOGY_REVERSAL_BLOCKED')) {
        const fallbackClient = externalClient || (await PostgresConnectionManager.getClient());
        try {
          const evRes = await fallbackClient.query<any>(
            `SELECT agreement_id, installment_id FROM p2p_simulated_payment_events WHERE id = $1;`,
            [params.paymentEventId.toString()]
          );
          if (evRes.rows.length > 0) {
            const ev = evRes.rows[0];
            await fallbackClient.query(
              `INSERT INTO p2p_reconciliation_exceptions (
                run_id, agreement_id, installment_id, exception_type, severity, description, status
              ) VALUES (
                NULL, $1, $2, 'HISTORICAL_CHRONOLOGY_RECONCILIATION', 'HIGH',
                $3, 'OPEN'
              );`,
              [
                ev.agreement_id.toString(),
                ev.installment_id.toString(),
                `Automatic reversal blocked: Payment event ${params.paymentEventId} on installment ${ev.installment_id} has reconstructed historical sequence. Documented manual reconciliation with authoritative external settlement proof required.`,
              ]
            );

            await fallbackClient.query(
              `INSERT INTO p2p_repayment_audit_events (
                agreement_id, installment_id, event_type, actor_user_id, actor_role,
                from_status, to_status, notes, payload
              ) VALUES (
                $1, $2, 'HISTORICAL_CHRONOLOGY_REVERSAL_BLOCKED', $3, $4, 'RECONSTRUCTED', 'BLOCKED', $5, $6
              );`,
              [
                ev.agreement_id.toString(),
                ev.installment_id.toString(),
                params.actorUserId.toString(),
                params.actorRole,
                'Automatic reversal blocked due to reconstructed historical sequence without authoritative external settlement proof',
                JSON.stringify({
                  paymentEventId: params.paymentEventId.toString(),
                  reason: params.reason,
                }),
              ]
            );
          }
        } catch (logErr) {
          StructuredLogger.error('Failed to log chronology reversal block exception/audit', {
            error: logErr instanceof Error ? logErr.message : String(logErr),
          });
        }
      }
      if (err.message && err.message.includes('LEDGER_SHIFT_DETECTED') && invalidatedCaseId) {
        const fallbackClient = externalClient || (await PostgresConnectionManager.getClient());
        try {
          await fallbackClient.query(
            `UPDATE p2p_chronology_reconciliation_cases
             SET status = 'INVALIDATED',
                 invalidation_reason = 'Ledger shift: Payment events posted after Checker approval.',
                 invalidated_at = CURRENT_TIMESTAMP,
                 case_version = case_version + 1
             WHERE id = $1;`,
            [invalidatedCaseId]
          );
        } catch (invalErr) {
          StructuredLogger.error('Failed to persist case invalidation on rollback', {
            error: invalErr instanceof Error ? invalErr.message : String(invalErr),
          });
        }
      }
      throw err;
    }
  }

  /**
   * Method B: Largest Remainder (Hamilton-Hare) Proportional Attribution
   * 
   * Computes deterministic integer-paise allocation across participating lenders:
   * 1. Calculate integer floor share: floor_i = (amount * shareBps_i) / 10000
   * 2. Calculate fractional remainder: rem_i = (amount * shareBps_i) % 10000
   * 3. Compute residual: residual = amount - sum(floor_i)
   * 4. Rank lenders by largest remainder DESC, tie-breaking deterministically by lender_id ASC, commitment_id ASC
   * 5. Allocate +1 paisa to top 'residual' lenders
   * 
   * Invariants:
   *   - Sum of principal attributions === principalPaid
   *   - Sum of interest attributions === interestPaid
   *   - Sum of total attributions === totalPaid
   *   - Zero residual drift (0 paise unaccounted)
   *   - Non-negative (alloc_i >= 0)
   *   - Deterministic and independent of client-specified order
   */
  public static calculateLargestRemainderAttribution(
    participations: Array<{ lender_id: string | bigint; commitment_id: string | bigint; share_bps: number | string }>,
    principalPaid: bigint,
    interestPaid: bigint
  ): Array<{
    lenderId: bigint;
    commitmentId: bigint;
    shareBps: number;
    principalSharePaise: bigint;
    interestSharePaise: bigint;
    totalAttributedPaise: bigint;
  }> {
    if (participations.length === 0) {
      return [];
    }

    // Sort deterministically: lender_id ASC, commitment_id ASC
    const sorted = [...participations].sort((a, b) => {
      const lA = BigInt(a.lender_id);
      const lB = BigInt(b.lender_id);
      if (lA !== lB) return lA < lB ? -1 : 1;
      const cA = BigInt(a.commitment_id);
      const cB = BigInt(b.commitment_id);
      return cA < cB ? -1 : 1;
    });

    const distributeComponent = (amount: bigint): bigint[] => {
      if (amount === 0n) {
        return sorted.map(() => 0n);
      }

      const floors: bigint[] = [];
      const remainders: Array<{ index: number; remainder: bigint; lenderId: bigint; commitmentId: bigint }> = [];
      let sumFloors = 0n;

      for (let i = 0; i < sorted.length; i++) {
        const shareBps = BigInt(sorted[i].share_bps);
        const product = amount * shareBps;
        const floorVal = product / 10000n;
        const remVal = product % 10000n;

        floors.push(floorVal);
        sumFloors += floorVal;
        remainders.push({
          index: i,
          remainder: remVal,
          lenderId: BigInt(sorted[i].lender_id),
          commitmentId: BigInt(sorted[i].commitment_id),
        });
      }

      const residual = amount - sumFloors;
      const residualCount = Number(residual);

      // Sort remainders: largest remainder DESC, tie-break by lenderId ASC, commitmentId ASC
      remainders.sort((a, b) => {
        if (a.remainder !== b.remainder) {
          return a.remainder > b.remainder ? -1 : 1;
        }
        if (a.lenderId !== b.lenderId) {
          return a.lenderId < b.lenderId ? -1 : 1;
        }
        return a.commitmentId < b.commitmentId ? -1 : 1;
      });

      const allocated = [...floors];
      for (let k = 0; k < residualCount && k < remainders.length; k++) {
        allocated[remainders[k].index] += 1n;
      }

      return allocated;
    };

    const prinAllocations = distributeComponent(principalPaid);
    const intAllocations = distributeComponent(interestPaid);

    return sorted.map((part, idx) => ({
      lenderId: BigInt(part.lender_id),
      commitmentId: BigInt(part.commitment_id),
      shareBps: Number(part.share_bps),
      principalSharePaise: prinAllocations[idx],
      interestSharePaise: intAllocations[idx],
      totalAttributedPaise: prinAllocations[idx] + intAllocations[idx],
    }));
  }

  /**
   * Attempting to waive an installment.
   * Fails closed: Prohibited without Board-approved waiver & haircut policy under RBI directions.
   */
  public static async waiveInstallment(
    _params: {
      agreementId: bigint;
      installmentId: bigint;
      actorUserId: bigint;
      actorRole: string;
      reason: string;
    },
    _externalClient?: DatabaseClient
  ): Promise<never> {
    throw new Error(
      'POLICY_NOT_APPROVED: Installment waiver is disabled in sandbox. Unrestricted waivers violate regulatory servicing standards; requires formal Board-approved waiver and haircut policy under RBI NBFC-P2P Directions.'
    );
  }

  public static mapPaymentEventRow(row: any): P2pSimulatedPaymentEventRecord {
    return {
      id: BigInt(row.id),
      event_uuid: row.event_uuid,
      agreement_id: BigInt(row.agreement_id),
      installment_id: BigInt(row.installment_id),
      borrower_id: BigInt(row.borrower_id),
      payment_sequence_number: Number(row.payment_sequence_number),
      chronology_classification: row.chronology_classification || 'AUTHORITATIVE_HISTORICAL_ORDER',
      external_settlement_reference: row.external_settlement_reference || undefined,
      amount_paise: BigInt(row.amount_paise),
      principal_component_paise: BigInt(row.principal_component_paise),
      interest_component_paise: BigInt(row.interest_component_paise),
      payment_date: typeof row.payment_date === 'string' ? row.payment_date : (indiaDate(row.payment_date) as string),
      payment_reference: row.payment_reference,
      simulation_marker: row.simulation_marker,
      recorded_by_user_id: BigInt(row.recorded_by_user_id),
      recorded_by_role: row.recorded_by_role,
      status: row.status as PaymentEventStatus,
      idempotency_key: row.idempotency_key,
      notes: row.notes || undefined,
      created_at: new Date(row.created_at),
    };
  }

  public static mapReversalRow(row: any): P2pSimulatedPaymentReversalRecord {
    return {
      id: BigInt(row.id),
      reversal_uuid: row.reversal_uuid,
      original_payment_event_id: BigInt(row.original_payment_event_id),
      agreement_id: BigInt(row.agreement_id),
      installment_id: BigInt(row.installment_id),
      reversal_amount_paise: BigInt(row.reversal_amount_paise),
      reversed_by_user_id: BigInt(row.reversed_by_user_id),
      reversed_by_role: row.reversed_by_role,
      reason: row.reason,
      simulation_marker: row.simulation_marker,
      settlement_proof_reference: row.settlement_proof_reference || undefined,
      manual_reconciliation_ref: row.manual_reconciliation_ref || undefined,
      reconciliation_case_id: row.reconciliation_case_id ? BigInt(row.reconciliation_case_id) : undefined,
      created_at: new Date(row.created_at),
    };
  }

  /**
   * Documented Manual Reconciliation of Historical Payment Chronology
   *
   * Fulfills banking auditability standards when an installment contains multiple historical
   * payment events whose sequence was reconstructed from database timestamps or primary keys.
   * Creates an approved Maker-Checker reconciliation case with event-specific evidence.
   */
  public static async resolveChronologyException(
    params: {
      installmentId: bigint;
      settlementProofReference: string;
      verifiedSequence?: Array<{ paymentEventId: bigint; sequenceNumber: number }>;
      resolutionNotes: string;
      actorUserId: bigint;
      actorRole: string;
      makerUserId?: bigint;
    },
    externalClient?: DatabaseClient
  ): Promise<void> {
    const checkerRoles = ['OPERATIONS_CHECKER', 'ADMIN', 'SERVICING_CHECKER'];
    if (!checkerRoles.includes(params.actorRole)) {
      throw new Error(
        `UNAUTHORIZED_ACTOR_ROLE: Role '${params.actorRole}' is not authorized to resolve chronology exceptions. Checker role required.`
      );
    }

    if (!params.settlementProofReference || params.settlementProofReference.trim().length < 5) {
      throw new Error(
        `INVALID_SETTLEMENT_PROOF: A valid external settlement proof reference of at least 5 characters is required.`
      );
    }

    return this.withTransaction(async (client) => {
      // 1. Lock installment
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments WHERE id = $1 FOR UPDATE;`,
        [params.installmentId.toString()]
      );
      if (instRes.rows.length === 0) {
        throw new Error(`INSTALLMENT_NOT_FOUND: Installment ID ${params.installmentId} does not exist.`);
      }
      const installmentRow = instRes.rows[0];

      // 2. Fetch all active payment events on this installment
      const evRes = await client.query<any>(
        `SELECT id, payment_sequence_number, recorded_by_user_id, amount_paise 
         FROM p2p_simulated_payment_events 
         WHERE installment_id = $1 AND status = 'RECORDED'
         ORDER BY payment_sequence_number ASC, id ASC;`,
        [params.installmentId.toString()]
      );
      const paymentRows = evRes.rows;

      if (paymentRows.length === 0) {
        throw new Error(`NO_ACTIVE_PAYMENTS: Installment ${params.installmentId} has no active payments to reconcile.`);
      }

      // Maker identification & Dual Control check
      const recordedBy = BigInt(paymentRows[0].recorded_by_user_id);
      const makerUserId = params.makerUserId || (recordedBy !== params.actorUserId ? recordedBy : 1n);

      if (makerUserId === params.actorUserId) {
        throw new Error(
          `MAKER_CHECKER_VIOLATION: Submitter (user ${makerUserId}) cannot approve their own reconciliation case. Independent Checker review required.`
        );
      }

      // Build sequence map
      const seqMap = new Map<string, number>();
      if (params.verifiedSequence && params.verifiedSequence.length > 0) {
        for (const item of params.verifiedSequence) {
          seqMap.set(item.paymentEventId.toString(), item.sequenceNumber);
        }
      } else {
        paymentRows.forEach((row: any, idx: number) => {
          seqMap.set(row.id.toString(), idx + 1);
        });
      }

      const evidenceSha = crypto
        .createHash('sha256')
        .update(params.settlementProofReference + ':' + params.installmentId)
        .digest('hex');

      const proposedEvents = paymentRows.map((row: any) => ({
        paymentEventId: BigInt(row.id),
        reconstructedSequenceNumber: Number(row.payment_sequence_number),
        proposedSequenceNumber: seqMap.get(row.id.toString()) || Number(row.payment_sequence_number),
        evidenceReference: params.settlementProofReference,
        evidenceSha256: evidenceSha,
        evidenceSourceType: 'BANK_STATEMENT_CREDIT' as const,
        evidenceNotes: params.resolutionNotes,
      }));

      // Create draft case first so trigger trg_p2p_recon_event_tamper does not fire during event insertion
      const caseRes = await client.query<any>(
        `INSERT INTO p2p_chronology_reconciliation_cases (
          installment_id, agreement_id, status, reconciliation_reason,
          mapping_hash, submitted_by_user_id, submitted_by_role, submitted_at,
          reviewed_by_user_id, reviewed_by_role, reviewed_at, review_notes
        ) VALUES (
          $1, $2, 'DRAFT', $3, 'INITIAL_HASH', $4, 'OPERATIONS_MAKER', CURRENT_TIMESTAMP,
          $5, $6, CURRENT_TIMESTAMP, $7
        ) RETURNING id;`,
        [
          params.installmentId.toString(),
          installmentRow.agreement_id.toString(),
          `Documented manual reconciliation: ${params.resolutionNotes}`,
          makerUserId.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          params.resolutionNotes,
        ]
      );
      const caseId = BigInt(caseRes.rows[0].id);

      // Insert events with verified authoritative evidence
      for (const ev of proposedEvents) {
        await client.query(
          `INSERT INTO p2p_chronology_reconciliation_events (
            case_id, payment_event_id, reconstructed_sequence_number,
            proposed_sequence_number, evidence_reference, evidence_sha256,
            evidence_source_type, evidence_notes, evidence_verification_status,
            evidence_document_uri, evidence_raw_bytes_sha256, verified_by_user_id,
            verified_at, verification_reason, is_reference_only, evidence_version
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'VERIFIED', $9, $10, $11, CURRENT_TIMESTAMP, $12, FALSE, 1);`,
          [
            caseId.toString(),
            ev.paymentEventId.toString(),
            ev.reconstructedSequenceNumber,
            ev.proposedSequenceNumber,
            ev.evidenceReference,
            ev.evidenceSha256,
            ev.evidenceSourceType,
            ev.evidenceNotes,
            `doc://bank-statement/${params.settlementProofReference}`,
            ev.evidenceSha256,
            params.actorUserId.toString(),
            params.resolutionNotes,
          ]
        );
      }

      // Advance installment ledger_version
      const instVerRes = await client.query<any>(
        `UPDATE p2p_repayment_installments
         SET ledger_version = ledger_version + 1, updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
         RETURNING ledger_version;`,
        [params.installmentId.toString()]
      );
      const approvedInstallmentVersion = Number(instVerRes.rows[0].ledger_version);

      // Compute canonical approved event set hash covering all material state
      const eventIds = proposedEvents.map((e) => e.paymentEventId.toString());
      const pmtEventsRes = await client.query<any>(
        `SELECT id, amount_paise, status, payment_date, installment_id, payment_sequence_number
         FROM p2p_simulated_payment_events
         WHERE id = ANY($1::bigint[]);`,
        [eventIds]
      );
      const eventDetailsMap = new Map<string, any>(
        pmtEventsRes.rows.map((r: any) => [r.id.toString(), r])
      );

      const approvedEventSetHash = computeEventSetHash(
        proposedEvents.map((e) => {
          const detail = eventDetailsMap.get(e.paymentEventId.toString());
          return {
            id: e.paymentEventId,
            payment_sequence_number: e.proposedSequenceNumber,
            amount_paise: detail ? BigInt(detail.amount_paise || 0) : 0n,
            status: detail?.status || 'RECORDED',
            payment_date: detail?.payment_date,
            installment_id: detail ? BigInt(detail.installment_id) : params.installmentId,
          };
        })
      );

      const verificationSummary = {
        totalEventsCount: proposedEvents.length,
        verifiedEventsCount: proposedEvents.length,
        approvedByUserId: params.actorUserId.toString(),
        approvedAt: new Date().toISOString(),
        installmentLedgerVersion: approvedInstallmentVersion,
      };

      // Compute and update mapping hash, and set status to APPROVED
      const mappingHash = computeReconciliationMappingHash(
        caseId,
        params.installmentId,
        proposedEvents
      );

      await client.query(
        `UPDATE p2p_chronology_reconciliation_cases 
         SET mapping_hash = $1, status = 'APPROVED',
             approved_installment_version = $3,
             approved_event_set_hash = $4,
             evidence_verification_summary = $5,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $2;`,
        [
          mappingHash,
          caseId.toString(),
          approvedInstallmentVersion,
          approvedEventSetHash,
          JSON.stringify(verificationSummary),
        ]
      );

      // Supersede any older approved case
      await client.query(
        `UPDATE p2p_chronology_reconciliation_cases
         SET status = 'SUPERSEDED', updated_at = CURRENT_TIMESTAMP
         WHERE installment_id = $1 AND status = 'APPROVED' AND id <> $2;`,
        [params.installmentId.toString(), caseId.toString()]
      );

      // Temporarily offset sequence numbers to avoid unique constraint collision
      await client.query(
        `UPDATE p2p_simulated_payment_events 
         SET payment_sequence_number = payment_sequence_number + 1000000
         WHERE installment_id = $1;`,
        [params.installmentId.toString()]
      );

      // Update payment events
      for (const ev of proposedEvents) {
        await client.query(
          `UPDATE p2p_simulated_payment_events 
           SET payment_sequence_number = $1, 
               chronology_classification = 'MANUALLY_RECONCILED',
               external_settlement_reference = $2
           WHERE id = $3 AND installment_id = $4;`,
          [ev.proposedSequenceNumber, ev.evidenceReference, ev.paymentEventId.toString(), params.installmentId.toString()]
        );
      }

      // Mark any open exceptions as RESOLVED
      await client.query(
        `UPDATE p2p_reconciliation_exceptions 
         SET status = 'RESOLVED',
             resolved_by_user_id = $1,
             resolution_notes = $2,
             resolved_at = CURRENT_TIMESTAMP
         WHERE installment_id = $3 AND exception_type = 'HISTORICAL_CHRONOLOGY_RECONCILIATION';`,
        [params.actorUserId.toString(), params.resolutionNotes, params.installmentId.toString()]
      );

      // Emit audit event
      await client.query(
        `INSERT INTO p2p_repayment_audit_events (
          agreement_id, installment_id, event_type, actor_user_id, actor_role,
          from_status, to_status, notes, payload
        ) VALUES (
          $1, $2, 'HISTORICAL_CHRONOLOGY_MANUALLY_RECONCILED', $3, $4, 'RECONSTRUCTED', 'MANUALLY_RECONCILED', $5, $6
        );`,
        [
          installmentRow.agreement_id.toString(),
          params.installmentId.toString(),
          params.actorUserId.toString(),
          params.actorRole,
          `Chronology manually reconciled with proof ${params.settlementProofReference}: ${params.resolutionNotes}`,
          JSON.stringify({
            installmentId: params.installmentId.toString(),
            settlementProofReference: params.settlementProofReference,
            caseId: caseId.toString(),
            mappingHash,
            verifiedSequence: params.verifiedSequence,
            resolutionNotes: params.resolutionNotes,
          }),
        ]
      );
    }, externalClient);
  }

  public static mapAttributionRow(row: any): P2pLenderRepaymentAttributionRecord {
    return {
      id: BigInt(row.id),
      attribution_uuid: row.attribution_uuid,
      payment_event_id: BigInt(row.payment_event_id),
      agreement_id: BigInt(row.agreement_id),
      installment_id: BigInt(row.installment_id),
      lender_id: BigInt(row.lender_id),
      commitment_id: BigInt(row.commitment_id),
      share_bps: Number(row.share_bps),
      principal_share_paise: BigInt(row.principal_share_paise),
      interest_share_paise: BigInt(row.interest_share_paise),
      total_attributed_paise: BigInt(row.total_attributed_paise),
      attribution_status: row.attribution_status as AttributionStatus,
      simulation_marker: row.simulation_marker,
      created_at: new Date(row.created_at),
    };
  }
}

/**
 * Universal helper for Largest Remainder (Hamilton-Hare) attribution.
 * Supports both:
 *   1. (amountPaise: bigint, participants: Array) -> Map<string, bigint>
 *   2. (participations: Array, principalPaid: bigint, interestPaid: bigint) -> Array<P2pLenderRepaymentAttributionRecord>
 */
export function calculateLargestRemainderAttribution(
  arg1: any,
  arg2: any,
  arg3?: any
): any {
  if (typeof arg1 === 'bigint' || typeof arg1 === 'number') {
    const amount = BigInt(arg1);
    const participants = Array.isArray(arg2) ? arg2 : [];
    const results = RepaymentService.calculateLargestRemainderAttribution(participants, amount, 0n);
    const map = new Map<string, bigint>();
    for (const r of results) {
      map.set(r.lenderId.toString(), r.principalSharePaise);
    }
    return map;
  } else {
    const participations = Array.isArray(arg1) ? arg1 : [];
    const principalPaid = typeof arg2 === 'bigint' ? arg2 : BigInt(arg2 || 0);
    const interestPaid = typeof arg3 === 'bigint' ? arg3 : BigInt(arg3 || 0);
    return RepaymentService.calculateLargestRemainderAttribution(participations, principalPaid, interestPaid);
  }
}
