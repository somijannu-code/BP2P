// =============================================================================
// Reconciliation & Exception Management Service
// Phase 26: Mathematical Invariant Auditing, Negative Balance Detection & Attribution Integrity
//
// Invariants Checked:
//   1. Schedule Principal Integrity: sum(installment.scheduled_principal) === schedule.total_principal
//   2. Schedule Interest Integrity: sum(installment.scheduled_interest) === schedule.total_interest
//   3. Installment Arithmetic: outstanding === scheduled - paid for all components
//   4. Negative Balance Check: zero negative balances allowed across any balance field
//   5. Overpayment Check: zero paid amounts exceeding scheduled installment totals
//   6. Attribution Integrity: sum(attributions) === payment_event.amount_paise for every RECORDED event
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '../../db/client';
import {
  P2pReconciliationRunRecord,
  P2pReconciliationExceptionRecord,
  ReconciliationExceptionType,
  ExceptionSeverity,
} from './types';

export interface ReconciliationExceptionInput {
  agreementId?: bigint;
  installmentId?: bigint;
  exceptionType: ReconciliationExceptionType;
  severity: ExceptionSeverity;
  description: string;
}

export class ReconciliationService {
  /**
   * Run a comprehensive reconciliation scan across all P2P repayment schedules.
   */
  public static async runReconciliation(
    actorUserId: bigint,
    externalClient?: DatabaseClient
  ): Promise<{
    run: P2pReconciliationRunRecord;
    exceptions: P2pReconciliationExceptionRecord[];
  }> {
    const client = externalClient || (await PostgresConnectionManager.getClient());

    // 1. Fetch all schedules
    const schedRes = await client.query<any>(`SELECT * FROM p2p_repayment_schedules ORDER BY id ASC;`);
    const schedules = schedRes.rows;

    let totalInstallmentsChecked = 0;
    const detectedExceptions: ReconciliationExceptionInput[] = [];

    for (const sched of schedules) {
      const schedId = BigInt(sched.id);
      const agreementId = BigInt(sched.agreement_id);
      const totalPrincipal = BigInt(sched.total_principal_paise);
      const totalInterest = BigInt(sched.total_interest_paise);
      const totalRepayable = BigInt(sched.total_repayable_paise);

      // Check negative schedule balances
      if (
        BigInt(sched.paid_principal_paise) < 0n ||
        BigInt(sched.paid_interest_paise) < 0n ||
        BigInt(sched.outstanding_principal_paise) < 0n ||
        BigInt(sched.outstanding_interest_paise) < 0n
      ) {
        detectedExceptions.push({
          agreementId,
          exceptionType: 'NEGATIVE_BALANCE',
          severity: 'CRITICAL',
          description: `Schedule ID ${schedId} has negative balance values.`,
        });
      }

      // Fetch installments for schedule
      const instRes = await client.query<any>(
        `SELECT * FROM p2p_repayment_installments WHERE schedule_id = $1 ORDER BY installment_number ASC;`,
        [schedId.toString()]
      );
      const installments = instRes.rows;
      totalInstallmentsChecked += installments.length;

      let sumScheduledPrincipal = 0n;
      let sumScheduledInterest = 0n;
      let sumPaidPrincipal = 0n;
      let sumPaidInterest = 0n;
      let sumPaidTotal = 0n;

      for (const inst of installments) {
        const instId = BigInt(inst.id);
        const scheduledPrin = BigInt(inst.scheduled_principal_paise);
        const scheduledInt = BigInt(inst.scheduled_interest_paise);
        const totalInst = BigInt(inst.total_installment_paise);
        const paidPrin = BigInt(inst.paid_principal_paise);
        const paidInt = BigInt(inst.paid_interest_paise);
        const paidTotal = BigInt(inst.paid_total_paise);
        const outPrin = BigInt(inst.outstanding_principal_paise);
        const outInt = BigInt(inst.outstanding_interest_paise);
        const outTotal = BigInt(inst.outstanding_total_paise);

        sumScheduledPrincipal += scheduledPrin;
        sumScheduledInterest += scheduledInt;
        sumPaidPrincipal += paidPrin;
        sumPaidInterest += paidInt;
        sumPaidTotal += paidTotal;

        // Negative check
        if (paidPrin < 0n || paidInt < 0n || outPrin < 0n || outInt < 0n) {
          detectedExceptions.push({
            agreementId,
            installmentId: instId,
            exceptionType: 'NEGATIVE_BALANCE',
            severity: 'CRITICAL',
            description: `Installment ID ${instId} (#${inst.installment_number}) has negative balances.`,
          });
        }

        // Overpayment check
        if (paidTotal > totalInst || paidPrin > scheduledPrin || paidInt > scheduledInt) {
          detectedExceptions.push({
            agreementId,
            installmentId: instId,
            exceptionType: 'OVERPAYMENT_ATTEMPTED',
            severity: 'HIGH',
            description: `Installment ID ${instId} (#${inst.installment_number}) has paid amount (${paidTotal}) exceeding total (${totalInst}).`,
          });
        }

        // Arithmetic check
        if (outPrin !== scheduledPrin - paidPrin) {
          detectedExceptions.push({
            agreementId,
            installmentId: instId,
            exceptionType: 'PRINCIPAL_DISCREPANCY',
            severity: 'HIGH',
            description: `Installment ID ${instId} principal arithmetic mismatch: outstanding (${outPrin}) != scheduled (${scheduledPrin}) - paid (${paidPrin}).`,
          });
        }
        if (outInt !== scheduledInt - paidInt) {
          detectedExceptions.push({
            agreementId,
            installmentId: instId,
            exceptionType: 'INTEREST_DISCREPANCY',
            severity: 'HIGH',
            description: `Installment ID ${instId} interest arithmetic mismatch: outstanding (${outInt}) != scheduled (${scheduledInt}) - paid (${paidInt}).`,
          });
        }
        if (outTotal !== totalInst - paidTotal) {
          detectedExceptions.push({
            agreementId,
            installmentId: instId,
            exceptionType: 'PRINCIPAL_DISCREPANCY',
            severity: 'HIGH',
            description: `Installment ID ${instId} total arithmetic mismatch: outstanding (${outTotal}) != total (${totalInst}) - paid (${paidTotal}).`,
          });
        }
      }

      // Compare static sums to schedule totals
      if (sumScheduledPrincipal !== totalPrincipal) {
        detectedExceptions.push({
          agreementId,
          exceptionType: 'PRINCIPAL_DISCREPANCY',
          severity: 'CRITICAL',
          description: `Sum of installment principals (${sumScheduledPrincipal}) does not equal schedule total principal (${totalPrincipal}).`,
        });
      }

      if (sumScheduledInterest !== totalInterest) {
        detectedExceptions.push({
          agreementId,
          exceptionType: 'INTEREST_DISCREPANCY',
          severity: 'CRITICAL',
          description: `Sum of installment interest (${sumScheduledInterest}) does not equal schedule total interest (${totalInterest}).`,
        });
      }

      // Compare dynamic paid sums to schedule paid totals
      const schedPaidPrin = BigInt(sched.paid_principal_paise);
      const schedPaidInt = BigInt(sched.paid_interest_paise);
      const schedPaidTotal = BigInt(sched.paid_total_paise);

      if (sumPaidPrincipal !== schedPaidPrin) {
        detectedExceptions.push({
          agreementId,
          exceptionType: 'PRINCIPAL_DISCREPANCY',
          severity: 'CRITICAL',
          description: `Sum of installment paid principals (${sumPaidPrincipal}) does not equal schedule paid principal (${schedPaidPrin}).`,
        });
      }

      if (sumPaidInterest !== schedPaidInt) {
        detectedExceptions.push({
          agreementId,
          exceptionType: 'INTEREST_DISCREPANCY',
          severity: 'CRITICAL',
          description: `Sum of installment paid interest (${sumPaidInterest}) does not equal schedule paid interest (${schedPaidInt}).`,
        });
      }

      if (sumPaidTotal !== schedPaidTotal) {
        detectedExceptions.push({
          agreementId,
          exceptionType: 'PRINCIPAL_DISCREPANCY',
          severity: 'CRITICAL',
          description: `Sum of installment paid total (${sumPaidTotal}) does not equal schedule paid total (${schedPaidTotal}).`,
        });
      }
    }

    // 2. Check Payment Event vs Attribution Totals & Components
    const eventsRes = await client.query<any>(
      `SELECT * FROM p2p_simulated_payment_events WHERE status = 'RECORDED' ORDER BY id ASC;`
    );

    for (const evt of eventsRes.rows) {
      const evtId = BigInt(evt.id);
      const eventAmount = BigInt(evt.amount_paise);
      const eventPrin = BigInt(evt.principal_component_paise);
      const eventInt = BigInt(evt.interest_component_paise);

      const attrRes = await client.query<any>(
        `SELECT COALESCE(SUM(total_attributed_paise), 0) as sum_total,
                COALESCE(SUM(principal_share_paise), 0) as sum_prin,
                COALESCE(SUM(interest_share_paise), 0) as sum_int,
                COUNT(*) as count
         FROM p2p_lender_repayment_attributions
         WHERE payment_event_id = $1 AND attribution_status = 'ATTRIBUTED';`,
        [evtId.toString()]
      );

      const sumAttributed = BigInt(attrRes.rows[0].sum_total);
      const sumPrinAttributed = BigInt(attrRes.rows[0].sum_prin);
      const sumIntAttributed = BigInt(attrRes.rows[0].sum_int);
      const countAttributed = Number(attrRes.rows[0].count);

      if (countAttributed === 0) {
        detectedExceptions.push({
          agreementId: BigInt(evt.agreement_id),
          installmentId: BigInt(evt.installment_id),
          exceptionType: 'ORPHAN_PAYMENT',
          severity: 'HIGH',
          description: `Payment event ID ${evtId} has no active lender attributions.`,
        });
      } else if (sumAttributed !== eventAmount) {
        detectedExceptions.push({
          agreementId: BigInt(evt.agreement_id),
          installmentId: BigInt(evt.installment_id),
          exceptionType: 'ATTRIBUTION_MISMATCH',
          severity: 'CRITICAL',
          description: `Payment event ID ${evtId} amount (${eventAmount}) does not match sum of lender attributions (${sumAttributed}).`,
        });
      } else if (sumPrinAttributed !== eventPrin) {
        detectedExceptions.push({
          agreementId: BigInt(evt.agreement_id),
          installmentId: BigInt(evt.installment_id),
          exceptionType: 'ATTRIBUTION_MISMATCH',
          severity: 'HIGH',
          description: `Payment event ID ${evtId} principal component (${eventPrin}) does not match sum of lender principal shares (${sumPrinAttributed}).`,
        });
      } else if (sumIntAttributed !== eventInt) {
        detectedExceptions.push({
          agreementId: BigInt(evt.agreement_id),
          installmentId: BigInt(evt.installment_id),
          exceptionType: 'ATTRIBUTION_MISMATCH',
          severity: 'HIGH',
          description: `Payment event ID ${evtId} interest component (${eventInt}) does not match sum of lender interest shares (${sumIntAttributed}).`,
        });
      }
    }

    // 3. Check for Orphaned Active Attributions on REVERSED Payment Events
    const orphanedReversedAttrRes = await client.query<any>(
      `SELECT a.id, a.payment_event_id, a.agreement_id, a.installment_id
       FROM p2p_lender_repayment_attributions a
       JOIN p2p_simulated_payment_events e ON a.payment_event_id = e.id
       WHERE e.status = 'REVERSED' AND a.attribution_status = 'ATTRIBUTED';`
    );
    for (const orphan of orphanedReversedAttrRes.rows) {
      detectedExceptions.push({
        agreementId: BigInt(orphan.agreement_id),
        installmentId: BigInt(orphan.installment_id),
        exceptionType: 'ATTRIBUTION_MISMATCH',
        severity: 'CRITICAL',
        description: `Attribution ID ${orphan.id} is still marked ATTRIBUTED despite payment event ID ${orphan.payment_event_id} being REVERSED.`,
      });
    }

    // 3. Insert reconciliation run
    const insertRunRes = await client.query<any>(
      `INSERT INTO p2p_reconciliation_runs (
        run_by_user_id, total_schedules_checked, total_installments_checked,
        total_exceptions_found, run_summary
      ) VALUES (
        $1, $2, $3, $4, $5
      ) RETURNING *;`,
      [
        actorUserId.toString(),
        schedules.length,
        totalInstallmentsChecked,
        detectedExceptions.length,
        JSON.stringify({
          scannedAt: new Date().toISOString(),
          schedulesChecked: schedules.length,
          installmentsChecked: totalInstallmentsChecked,
          exceptionsFound: detectedExceptions.length,
        }),
      ]
    );

    const runRow = insertRunRes.rows[0];
    const run: P2pReconciliationRunRecord = {
      id: BigInt(runRow.id),
      run_uuid: runRow.run_uuid,
      run_by_user_id: BigInt(runRow.run_by_user_id),
      total_schedules_checked: Number(runRow.total_schedules_checked),
      total_installments_checked: Number(runRow.total_installments_checked),
      total_exceptions_found: Number(runRow.total_exceptions_found),
      run_summary: runRow.run_summary,
      created_at: new Date(runRow.created_at),
    };

    // 4. Insert reconciliation exceptions
    const savedExceptions: P2pReconciliationExceptionRecord[] = [];
    for (const ex of detectedExceptions) {
      const insertExRes = await client.query<any>(
        `INSERT INTO p2p_reconciliation_exceptions (
          run_id, agreement_id, installment_id, exception_type,
          severity, description, status
        ) VALUES (
          $1, $2, $3, $4, $5, $6, 'OPEN'
        ) RETURNING *;`,
        [
          run.id.toString(),
          ex.agreementId ? ex.agreementId.toString() : null,
          ex.installmentId ? ex.installmentId.toString() : null,
          ex.exceptionType,
          ex.severity,
          ex.description,
        ]
      );

      const r = insertExRes.rows[0];
      savedExceptions.push({
        id: BigInt(r.id),
        run_id: r.run_id ? BigInt(r.run_id) : undefined,
        agreement_id: r.agreement_id ? BigInt(r.agreement_id) : undefined,
        installment_id: r.installment_id ? BigInt(r.installment_id) : undefined,
        exception_type: r.exception_type,
        severity: r.severity,
        description: r.description,
        status: r.status,
        created_at: new Date(r.created_at),
      });
    }

    return { run, exceptions: savedExceptions };
  }
}
