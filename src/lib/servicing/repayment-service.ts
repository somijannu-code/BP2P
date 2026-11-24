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
} from './types';
import { RepaymentScheduleService } from './schedule-service';
import { DelinquencyService } from './delinquency-service';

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
}

export interface ReversePaymentParams {
  paymentEventId: bigint;
  reason: string;
  actorUserId: bigint;
  actorRole: string;
}

export class RepaymentService {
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
   * Record a simulated repayment for a scheduled installment.
   */
  public static async recordSimulatedPayment(
    params: RecordPaymentParams,
    externalClient?: DatabaseClient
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
      const scheduleRow = schedRes.rows[0];

      const agreementRes = await client.query<any>(
        `SELECT borrower_id FROM p2p_loan_agreements WHERE id = $1;`,
        [params.agreementId.toString()]
      );
      const borrowerId = BigInt(agreementRes.rows[0].borrower_id);

      // 6. Insert p2p_simulated_payment_events row
      const insertEventRes = await client.query<any>(
        `INSERT INTO p2p_simulated_payment_events (
          agreement_id, installment_id, borrower_id,
          amount_paise, principal_component_paise, interest_component_paise,
          payment_date, payment_reference, simulation_marker,
          recorded_by_user_id, recorded_by_role, status,
          idempotency_key, notes
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'RECORDED', $12, $13
        ) RETURNING *;`,
        [
          params.agreementId.toString(),
          params.installmentId.toString(),
          borrowerId.toString(),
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

      // 9. Model A Fractional Attribution to Participating Lenders
      const participationsRes = await client.query<any>(
        `SELECT * FROM p2p_loan_agreement_lender_participations 
         WHERE agreement_id = $1 ORDER BY id ASC;`,
        [params.agreementId.toString()]
      );

      const attributions: P2pLenderRepaymentAttributionRecord[] = [];
      const parts = participationsRes.rows;
      let allocatedPrincipal = 0n;
      let allocatedInterest = 0n;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;
        const shareBps = Number(part.share_bps);

        let lenderPrinShare: bigint;
        let lenderIntShare: bigint;

        if (isLast) {
          lenderPrinShare = principalPaid - allocatedPrincipal;
          lenderIntShare = interestPaid - allocatedInterest;
        } else {
          lenderPrinShare = (principalPaid * BigInt(shareBps)) / 10000n;
          lenderIntShare = (interestPaid * BigInt(shareBps)) / 10000n;
          allocatedPrincipal += lenderPrinShare;
          allocatedInterest += lenderIntShare;
        }

        const totalAttributed = lenderPrinShare + lenderIntShare;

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
            part.lender_id.toString(),
            part.commitment_id.toString(),
            shareBps,
            lenderPrinShare.toString(),
            lenderIntShare.toString(),
            totalAttributed.toString(),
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
    }, externalClient);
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

    return this.withTransaction(async (client) => {
      // 1. Lock and load payment event
      const eventRes = await client.query<any>(
        `SELECT * FROM p2p_simulated_payment_events WHERE id = $1 FOR UPDATE;`,
        [params.paymentEventId.toString()]
      );

      if (eventRes.rows.length === 0) {
        throw new Error(`PAYMENT_EVENT_NOT_FOUND: Payment event ID ${params.paymentEventId} does not exist.`);
      }

      const paymentEvent = this.mapPaymentEventRow(eventRes.rows[0]);
      if (paymentEvent.status === 'REVERSED') {
        throw new Error(`PAYMENT_ALREADY_REVERSED: Payment event ID ${params.paymentEventId} has already been reversed.`);
      }

      // Four-eyes check: Reversal cannot be executed by the user who recorded the payment
      if (paymentEvent.recorded_by_user_id === params.actorUserId) {
        throw new Error(
          `DUAL_CONTROL_VIOLATION: Payment event ${params.paymentEventId} was recorded by user ${params.actorUserId}. Reversals require independent dual control and cannot be performed by the recording user.`
        );
      }

      // 2. Lock installment and schedule
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments WHERE id = $1 FOR UPDATE;`,
        [paymentEvent.installment_id.toString()]
      );
      const installmentRow = instRes.rows[0];

      const schedRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_schedules WHERE id = $1 FOR UPDATE;`,
        [installmentRow.schedule_id.toString()]
      );
      const scheduleRow = schedRes.rows[0];

      // 3. Mark payment event as REVERSED
      await client.query(
        `UPDATE p2p_simulated_payment_events SET status = 'REVERSED' WHERE id = $1;`,
        [paymentEvent.id.toString()]
      );

      // 4. Mark attributions as REVERSED
      await client.query(
        `UPDATE p2p_lender_repayment_attributions 
         SET attribution_status = 'REVERSED' 
         WHERE payment_event_id = $1;`,
        [paymentEvent.id.toString()]
      );

      // 5. Insert reversal record
      const insertRevRes = await client.query<any>(
        `INSERT INTO p2p_simulated_payment_reversals (
          original_payment_event_id, agreement_id, installment_id,
          reversal_amount_paise, reversed_by_user_id, reversed_by_role,
          reason, simulation_marker
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8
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
        ]
      );

      const reversal = this.mapReversalRow(insertRevRes.rows[0]);

      // 6. Restore installment balances
      const restoredPaidPrincipal = BigInt(installmentRow.paid_principal_paise) - paymentEvent.principal_component_paise;
      const restoredPaidInterest = BigInt(installmentRow.paid_interest_paise) - paymentEvent.interest_component_paise;
      const restoredPaidTotal = BigInt(installmentRow.paid_total_paise) - paymentEvent.amount_paise;
      const restoredOutPrincipal = BigInt(installmentRow.scheduled_principal_paise) - restoredPaidPrincipal;
      const restoredOutInterest = BigInt(installmentRow.scheduled_interest_paise) - restoredPaidInterest;
      const restoredOutTotal = BigInt(installmentRow.total_installment_paise) - restoredPaidTotal;

      // Calculate restored DPD and bucket
      const asOfStr = new Date().toISOString().split('T')[0];
      const dueDateStr = typeof installmentRow.due_date === 'string'
        ? installmentRow.due_date.split('T')[0]
        : new Date(installmentRow.due_date).toISOString().split('T')[0];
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
  }

  public static mapPaymentEventRow(row: any): P2pSimulatedPaymentEventRecord {
    return {
      id: BigInt(row.id),
      event_uuid: row.event_uuid,
      agreement_id: BigInt(row.agreement_id),
      installment_id: BigInt(row.installment_id),
      borrower_id: BigInt(row.borrower_id),
      amount_paise: BigInt(row.amount_paise),
      principal_component_paise: BigInt(row.principal_component_paise),
      interest_component_paise: BigInt(row.interest_component_paise),
      payment_date: typeof row.payment_date === 'string' ? row.payment_date : row.payment_date.toISOString().split('T')[0],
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
      created_at: new Date(row.created_at),
    };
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
