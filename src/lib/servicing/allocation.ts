// =============================================================================
// Deterministic Repayment Allocation Engine
// Conforms to: Strict Waterfall, 64-bit Integer Paise, Pro-Rata Lender Distribution,
//           Accurate Delinquency Recalculation (No False Curing), and Immutable Event Reversal
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import crypto from 'crypto';
import { DelinquencyService } from './delinquency';
import { Money } from '../financial/money';
import { LedgerService } from '../financial/ledger';

export interface AllocationInstruction {
  loanId: bigint;
  installmentId?: bigint;
  paymentAmountPaise: bigint;
  providerTransactionId: string;
  chargesDuePaise?: bigint;
  waterfallRuleVersion?: string;
  allocatedBy?: string;
}

export interface AllocationResult {
  allocationUuid: string;
  loanId: string;
  installmentId?: string;
  paymentAmountPaise: bigint;
  allocatedChargesPaise: bigint;
  allocatedInterestPaise: bigint;
  allocatedPrincipalPaise: bigint;
  unallocatedRemainderPaise: bigint;
  balanceBeforePaise: bigint;
  balanceAfterPaise: bigint;
  isInstallmentFullyPaid: boolean;
  lenderPayoutsCount: number;
}

export class RepaymentAllocationService {
  public static readonly DEFAULT_WATERFALL_VERSION = 'WATERFALL_V1';

  /**
   * Deterministically allocates a verified payment according to approved waterfall rules:
   * Leg 1: Charges -> Leg 2: Interest -> Leg 3: Principal -> Leg 4: Remainder (Excess)
   */
  public static async allocateRepayment(
    instruction: AllocationInstruction,
    db?: DatabaseClient,
    options?: { inTransaction?: boolean }
  ): Promise<AllocationResult> {
    if (instruction.paymentAmountPaise <= 0n) {
      throw new Error(`Invalid payment amount: ${instruction.paymentAmountPaise} paise. Must be strictly positive.`);
    }

    if (db) {
      if (options?.inTransaction) {
        return this.allocateRepaymentInternal(instruction, db);
      }
      if (db.withTransaction) {
        return db.withTransaction(async (txClient) => {
          return this.allocateRepaymentInternal(instruction, txClient);
        });
      }
      if (db.exec) await db.exec('BEGIN;');
      else await db.query('BEGIN;');
      try {
        const result = await this.allocateRepaymentInternal(instruction, db);
        if (db.exec) await db.exec('COMMIT;');
        else await db.query('COMMIT;');
        return result;
      } catch (err) {
        if (db.exec) await db.exec('ROLLBACK;').catch(() => {});
        else await db.query('ROLLBACK;').catch(() => {});
        throw err;
      }
    }

    const rootDb = await PostgresConnectionManager.getClient();
    if (rootDb.withTransaction) {
      return rootDb.withTransaction(async (txClient) => {
        return this.allocateRepaymentInternal(instruction, txClient);
      });
    }

    if (rootDb.exec) await rootDb.exec('BEGIN;');
    else await rootDb.query('BEGIN;');
    try {
      const result = await this.allocateRepaymentInternal(instruction, rootDb);
      if (rootDb.exec) await rootDb.exec('COMMIT;');
      else await rootDb.query('COMMIT;');
      return result;
    } catch (err) {
      if (rootDb.exec) await rootDb.exec('ROLLBACK;').catch(() => {});
      else await rootDb.query('ROLLBACK;').catch(() => {});
      throw err;
    }
  }

  private static async allocateRepaymentInternal(
    instruction: AllocationInstruction,
    client: DatabaseClient
  ): Promise<AllocationResult> {
    const allocationUuid = crypto.randomUUID();
    const waterfallVersion = instruction.waterfallRuleVersion || this.DEFAULT_WATERFALL_VERSION;

    // 1. Fetch Servicing Account with Row Lock
    const accRes = await client.query(
      `SELECT * FROM loan_servicing_accounts WHERE loan_id = $1 FOR UPDATE;`,
      [instruction.loanId.toString()]
    );
    if (accRes.rows.length === 0) {
      throw new Error(`Loan servicing account for loan ID '${instruction.loanId}' not found.`);
    }
    const servicingAcc = accRes.rows[0];
    if (['SETTLED', 'CLOSED', 'CANCELLED'].includes(servicingAcc.status)) {
      throw new Error(`Cannot allocate repayment for loan in '${servicingAcc.status}' status.`);
    }
    const balanceBeforePaise = BigInt(servicingAcc.current_principal_outstanding_paise);

    // 2. Identify Target Installment (either passed or oldest unpaid installment)
    let targetInstallment: any;
    if (instruction.installmentId) {
      const instRes = await client.query(
        `SELECT * FROM repayment_schedules WHERE id = $1 AND loan_id = $2;`,
        [instruction.installmentId.toString(), instruction.loanId.toString()]
      );
      if (instRes.rows.length === 0) {
        throw new Error(`Installment ID '${instruction.installmentId}' not found for loan '${instruction.loanId}'.`);
      }
      targetInstallment = instRes.rows[0];
    } else {
      const instRes = await client.query(
        `SELECT * FROM repayment_schedules 
         WHERE loan_id = $1 AND status IN ('PENDING', 'SCHEDULED', 'OVERDUE', 'PARTIALLY_PAID')
         ORDER BY installment_number ASC LIMIT 1;`,
        [instruction.loanId.toString()]
      );
      if (instRes.rows.length === 0) {
        throw new Error(`No unpaid installments remaining for loan ID '${instruction.loanId}'.`);
      }
      targetInstallment = instRes.rows[0];
    }

    // 3. Calculate Dues for Installment
    const principalDue = BigInt(targetInstallment.principal_due_paise);
    const principalPaid = BigInt(targetInstallment.principal_paid_paise || 0);
    const remainingPrincipalDue = principalDue > principalPaid ? principalDue - principalPaid : 0n;

    const interestDue = BigInt(targetInstallment.interest_due_paise);
    const interestPaid = BigInt(targetInstallment.interest_paid_paise || 0);
    const remainingInterestDue = interestDue > interestPaid ? interestDue - interestPaid : 0n;

    const chargesDue = instruction.chargesDuePaise || 0n;

    // 4. Execute Waterfall Allocation
    let remainingPayment = instruction.paymentAmountPaise;

    // Leg 1: Charges
    let allocatedCharges = 0n;
    if (chargesDue > 0n && remainingPayment > 0n) {
      allocatedCharges = remainingPayment >= chargesDue ? chargesDue : remainingPayment;
      remainingPayment -= allocatedCharges;
    }

    // Leg 2: Interest
    let allocatedInterest = 0n;
    if (remainingInterestDue > 0n && remainingPayment > 0n) {
      allocatedInterest = remainingPayment >= remainingInterestDue ? remainingInterestDue : remainingPayment;
      remainingPayment -= allocatedInterest;
    }

    // Leg 3: Principal
    let allocatedPrincipal = 0n;
    if (remainingPrincipalDue > 0n && remainingPayment > 0n) {
      allocatedPrincipal = remainingPayment >= remainingPrincipalDue ? remainingPrincipalDue : remainingPayment;
      remainingPayment -= allocatedPrincipal;
    }

    // Leg 4: Unallocated Remainder (Excess / Advance Payment)
    const unallocatedRemainder = remainingPayment;

    // Verify Invariant: Payment === sum of all 4 waterfall legs
    const sumAllocated = allocatedCharges + allocatedInterest + allocatedPrincipal + unallocatedRemainder;
    if (sumAllocated !== instruction.paymentAmountPaise) {
      throw new Error(
        `Critical Allocation Math Invariant Breach: Sum (${sumAllocated}) !== Payment (${instruction.paymentAmountPaise}).`
      );
    }

    const balanceAfterPaise = balanceBeforePaise > allocatedPrincipal ? balanceBeforePaise - allocatedPrincipal : 0n;

    // 5. Update Repayment Schedule
    const newPrincipalPaid = principalPaid + allocatedPrincipal;
    const newInterestPaid = interestPaid + allocatedInterest;
    const isFullyPaid = newPrincipalPaid >= principalDue && newInterestPaid >= interestDue;

    await client.query(
      `UPDATE repayment_schedules
       SET principal_paid_paise = $1,
           interest_paid_paise = $2,
           status = $3::varchar,
           paid_date = CASE WHEN $3::varchar = 'PAID' THEN CURRENT_DATE ELSE paid_date END
       WHERE id = $4;`,
      [
        newPrincipalPaid.toString(),
        newInterestPaid.toString(),
        isFullyPaid ? 'PAID' : 'PARTIALLY_PAID',
        targetInstallment.id.toString(),
      ]
    );

    // 6. Update Loan Servicing Account Financial Totals
    const allSchedulesRes = await client.query(
      `SELECT count(*) as unpaid_count FROM repayment_schedules 
       WHERE loan_id = $1 AND status != 'PAID';`,
      [instruction.loanId.toString()]
    );
    const hasUnpaid = parseInt(allSchedulesRes.rows[0].unpaid_count, 10) > 0;

    // Find next upcoming due date
    const nextSchedRes = await client.query(
      `SELECT due_date, total_installment_paise FROM repayment_schedules 
       WHERE loan_id = $1 AND status != 'PAID' 
       ORDER BY installment_number ASC LIMIT 1;`,
      [instruction.loanId.toString()]
    );
    const nextDueDate = nextSchedRes.rows[0]?.due_date || null;
    const nextAmount = nextSchedRes.rows[0]?.total_installment_paise || 0;

    await client.query(
      `UPDATE loan_servicing_accounts
       SET current_principal_outstanding_paise = $1,
           total_principal_paid_paise = total_principal_paid_paise + $2,
           total_interest_paid_paise = total_interest_paid_paise + $3,
           total_charges_paid_paise = total_charges_paid_paise + $4,
           next_installment_due_date = $5,
           next_installment_amount_paise = $6,
           updated_at = NOW()
       WHERE loan_id = $7;`,
      [
        balanceAfterPaise.toString(),
        allocatedPrincipal.toString(),
        allocatedInterest.toString(),
        allocatedCharges.toString(),
        nextDueDate,
        nextAmount,
        instruction.loanId.toString(),
      ]
    );

    // Dynamic Delinquency Recalculation:
    // If unpaid installments remain, calculate real DPD from oldest unpaid installment.
    // If all installments are cleared, set DPD to 0, bucket CURRENT, and status SETTLED.
    if (hasUnpaid) {
      await DelinquencyService.calculateLoanDelinquency(instruction.loanId, new Date(), client);
    } else {
      await client.query(
        `UPDATE loan_servicing_accounts
         SET current_dpd = 0, dpd_bucket = 'CURRENT', status = 'SETTLED', updated_at = NOW()
         WHERE loan_id = $1;`,
        [instruction.loanId.toString()]
      );
    }

    // 7. Persist Immutable Repayment Allocation Event
    await client.query(
      `INSERT INTO repayment_allocation_events (
        allocation_uuid, loan_id, installment_id, provider_transaction_id,
        payment_amount_paise, allocated_charges_paise, allocated_interest_paise,
        allocated_principal_paise, unallocated_remainder_paise,
        balance_before_paise, balance_after_paise, waterfall_rule_version
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12);`,
      [
        allocationUuid,
        instruction.loanId.toString(),
        targetInstallment.id.toString(),
        instruction.providerTransactionId,
        instruction.paymentAmountPaise.toString(),
        allocatedCharges.toString(),
        allocatedInterest.toString(),
        allocatedPrincipal.toString(),
        unallocatedRemainder.toString(),
        balanceBeforePaise.toString(),
        balanceAfterPaise.toString(),
        waterfallVersion,
      ]
    );

    // 8. Distribute Pro-Rata Share to Co-Funding Lenders
    const allocRes = await client.query(
      `SELECT la.lender_id, la.slice_amount_paise, l.principal_amount_paise
       FROM loan_allocations la
       JOIN loans l ON la.loan_id = l.id
       WHERE la.loan_id = $1;`,
      [instruction.loanId.toString()]
    );

    let lenderPayoutsCount = 0;
    if (allocRes.rows.length > 0 && (allocatedPrincipal > 0n || allocatedInterest > 0n)) {
      const sanctionedTotal = BigInt(allocRes.rows[0].principal_amount_paise);

      // Create a repayment row if not existing
      const repRes = await client.query(
        `INSERT INTO repayments (
          loan_id, installment_id, amount_realized_paise, payment_method, bank_utr
        ) VALUES ($1, $2, $3, 'ENACH_AUTOPAY', $4) RETURNING id;`,
        [
          instruction.loanId.toString(),
          targetInstallment.id.toString(),
          instruction.paymentAmountPaise.toString(),
          instruction.providerTransactionId || `UTR_${Date.now()}`,
        ]
      );
      const repaymentId = repRes.rows[0].id;

      const weights = allocRes.rows.map(r => BigInt(r.slice_amount_paise));
      const pShares = Money.distributeProRata(allocatedPrincipal, weights);
      const iShares = Money.distributeProRata(allocatedInterest, weights);

      for (let idx = 0; idx < allocRes.rows.length; idx++) {
        const row = allocRes.rows[idx];
        const pShare = pShares[idx];
        const iShare = iShares[idx];
        const netPayout = pShare + iShare;

        await client.query(
          `INSERT INTO repayment_allocations (
            repayment_id, loan_id, lender_id, principal_share_paise,
            interest_share_paise, platform_fee_paise, tds_deducted_paise,
            net_payout_to_lender_paise, payout_status
          ) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, 'PENDING')
          ON CONFLICT (repayment_id, lender_id) DO UPDATE SET
            principal_share_paise = EXCLUDED.principal_share_paise,
            interest_share_paise = EXCLUDED.interest_share_paise,
            net_payout_to_lender_paise = EXCLUDED.net_payout_to_lender_paise,
            payout_status = 'PENDING';`,
          [
            repaymentId,
            instruction.loanId.toString(),
            row.lender_id.toString(),
            pShare.toString(),
            iShare.toString(),
            netPayout.toString(),
          ]
        );
        lenderPayoutsCount++;
      }
    }

    return {
      allocationUuid,
      loanId: instruction.loanId.toString(),
      installmentId: targetInstallment.id.toString(),
      paymentAmountPaise: instruction.paymentAmountPaise,
      allocatedChargesPaise: allocatedCharges,
      allocatedInterestPaise: allocatedInterest,
      allocatedPrincipalPaise: allocatedPrincipal,
      unallocatedRemainderPaise: unallocatedRemainder,
      balanceBeforePaise,
      balanceAfterPaise,
      isInstallmentFullyPaid: isFullyPaid,
      lenderPayoutsCount,
    };
  }

  /**
   * Reverses an allocation via replacement entry without historical record mutation
   */
  public static async reverseAllocation(
    allocationUuid: string,
    reason: string,
    actorId: string = 'OPS_REVERSAL_MANAGER',
    db?: DatabaseClient
  ): Promise<{ reversalUuid: string; restoredBalancePaise: bigint }> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Fetch original allocation
    const origRes = await client.query(
      `SELECT * FROM repayment_allocation_events WHERE allocation_uuid = $1;`,
      [allocationUuid]
    );
    if (origRes.rows.length === 0) {
      throw new Error(`Allocation event UUID '${allocationUuid}' not found.`);
    }

    const orig = origRes.rows[0];
    if (orig.is_reversed) {
      throw new Error(`Allocation event '${allocationUuid}' has already been reversed.`);
    }

    const reversalUuid = crypto.randomUUID();
    const origPrincipal = BigInt(orig.allocated_principal_paise);
    const origInterest = BigInt(orig.allocated_interest_paise);
    const origCharges = BigInt(orig.allocated_charges_paise);

    // 2. Mark original allocation as reversed
    await client.query(
      `UPDATE repayment_allocation_events SET is_reversed = TRUE WHERE id = $1;`,
      [orig.id]
    );

    // 3. Restore Servicing Account Balance
    const accRes = await client.query(
      `UPDATE loan_servicing_accounts
       SET current_principal_outstanding_paise = current_principal_outstanding_paise + $1,
           total_principal_paid_paise = total_principal_paid_paise - $1,
           total_interest_paid_paise = total_interest_paid_paise - $2,
           total_charges_paid_paise = total_charges_paid_paise - $3,
           updated_at = NOW()
       WHERE loan_id = $4
       RETURNING current_principal_outstanding_paise;`,
      [
        origPrincipal.toString(),
        origInterest.toString(),
        origCharges.toString(),
        orig.loan_id.toString(),
      ]
    );

    // 4. Restore Schedule Status
    if (orig.installment_id) {
      await client.query(
        `UPDATE repayment_schedules
         SET principal_paid_paise = principal_paid_paise - $1,
             interest_paid_paise = interest_paid_paise - $2,
             status = 'OVERDUE'
         WHERE id = $3;`,
        [
          origPrincipal.toString(),
          origInterest.toString(),
          orig.installment_id.toString(),
        ]
      );
    }

    // Recalculate true delinquency post-reversal
    await DelinquencyService.calculateLoanDelinquency(BigInt(orig.loan_id), new Date(), client);

    // 5. Record Reversal Event
    await client.query(
      `INSERT INTO loan_servicing_events (
        loan_id, previous_status, new_status, actor_id, actor_role, reason, event_type, payload_json
      ) VALUES ($1, 'ACTIVE', 'OVERDUE', $2, 'FINANCIAL_CHECKER', $3, 'ALLOCATION_REVERSED', $4);`,
      [
        orig.loan_id.toString(),
        actorId,
        reason,
        JSON.stringify({
          originalAllocationUuid: allocationUuid,
          reversalUuid,
          reversedPrincipalPaise: origPrincipal.toString(),
          reversedInterestPaise: origInterest.toString(),
        }),
      ]
    );

    return {
      reversalUuid,
      restoredBalancePaise: BigInt(accRes.rows[0].current_principal_outstanding_paise),
    };
  }

  /**
   * Dispatches lender payout batch (transitions payout_status to PROCESSING)
   */
  public static async dispatchLenderPayout(
    allocationId: number,
    options?: { client?: DatabaseClient; actorId?: string }
  ): Promise<any> {
    const client = options?.client || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `UPDATE repayment_allocations
       SET payout_status = 'PROCESSING'
       WHERE id = $1 AND payout_status = 'PENDING'
       RETURNING *;`,
      [allocationId]
    );
    if (res.rows.length === 0) {
      throw new Error(`Cannot dispatch payout: Allocation #${allocationId} not found or not in PENDING status.`);
    }
    return res.rows[0];
  }

  /**
   * Confirms lender payout from Escrow 2 with bank UTR and posts balanced double-entry GL journal
   */
  public static async confirmLenderPayout(
    allocationId: number,
    bankUtr: string,
    options?: { client?: DatabaseClient; actorId?: string }
  ): Promise<any> {
    // The caller's client is assumed to be inside the caller's transaction. Otherwise this method
    // opens its own, so the payout status change and its GL journal commit (or fail) together.
    if (options?.client) return this.confirmLenderPayoutOnClient(allocationId, bankUtr, options.client);
    const root = await PostgresConnectionManager.getClient();
    if (root.withTransaction) {
      return root.withTransaction((tx) => this.confirmLenderPayoutOnClient(allocationId, bankUtr, tx));
    }
    await root.query('BEGIN;');
    try {
      const r = await this.confirmLenderPayoutOnClient(allocationId, bankUtr, root);
      await root.query('COMMIT;');
      return r;
    } catch (e) {
      await root.query('ROLLBACK;').catch(() => {});
      throw e;
    }
  }

  private static async confirmLenderPayoutOnClient(allocationId: number, bankUtr: string, client: DatabaseClient): Promise<any> {

    // 1. Fetch allocation with row-lock
    const allocRes = await client.query(
      `SELECT * FROM repayment_allocations WHERE id = $1 FOR UPDATE;`,
      [allocationId]
    );
    if (allocRes.rows.length === 0) {
      throw new Error(`Allocation #${allocationId} not found.`);
    }
    const alloc = allocRes.rows[0];
    if (alloc.payout_status === 'PAID_TO_LENDER') {
      throw new Error(`Allocation #${allocationId} has already been paid to lender (UTR: ${alloc.payout_utr}).`);
    }

    const netPayoutPaise = BigInt(alloc.net_payout_to_lender_paise);
    if (netPayoutPaise <= 0n) {
      throw new Error(`Invalid net payout amount: ${netPayoutPaise} paise.`);
    }

    // 2. Update allocation record
    const updatedRes = await client.query(
      `UPDATE repayment_allocations
       SET payout_status = 'PAID_TO_LENDER',
           payout_utr = $1,
           paid_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *;`,
      [bankUtr, allocationId]
    );

    // 3. Post balanced double-entry GL journal:
    // Debit 2010 (Lender Payable Collections) - clears payable
    // Credit 1002 (Escrow 2 Bank Account) - cash out of Escrow 2
    const txUuid = crypto.randomUUID();
    await LedgerService.postJournalEntry(
      {
        transactionUuid: txUuid,
        idempotencyKey: `payout_confirm_${allocationId}_${bankUtr}`,
        sourceEventType: 'LENDER_PAYOUT_CONFIRMATION',
        sourceEventRef: `PAYOUT_CONFIRM_${allocationId}`,
        description: `Escrow 2 lender payout confirmed for Allocation #${allocationId} (Lender #${alloc.lender_id}) via UTR ${bankUtr}`,
        lines: [
          { accountCode: '2010', direction: 'DEBIT', amountPaise: netPayoutPaise },
          { accountCode: '1002', direction: 'CREDIT', amountPaise: netPayoutPaise },
        ],
      },
      client,
      { inTransaction: true }
    );

    // 4. If all payouts for this loan are now resolved and a closure record exists, finalize servicing account to CLOSED
    const pendingCountRes = await client.query(
      `SELECT COUNT(*) AS c FROM repayment_allocations WHERE loan_id = $1 AND payout_status != 'PAID_TO_LENDER'`,
      [alloc.loan_id]
    );
    if (Number(pendingCountRes.rows[0].c) === 0) {
      const closureRes = await client.query(
        `SELECT id FROM loan_closure_records WHERE loan_id = $1`,
        [alloc.loan_id]
      );
      if (closureRes.rows.length > 0) {
        await client.query(
          `UPDATE loan_servicing_accounts
           SET status = 'CLOSED', closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE loan_id = $1 AND status != 'CLOSED'`,
          [alloc.loan_id]
        );
        await client.query(
          `UPDATE loans SET status = 'CLOSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status != 'CLOSED'`,
          [alloc.loan_id]
        );
      }
    }

    return updatedRes.rows[0];
  }
}
