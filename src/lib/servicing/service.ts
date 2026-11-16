// =============================================================================
// Loan Servicing Lifecycle Service
// Conforms to: Strict State Transitions, Immutable Audit Events & Model A Invariants
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import crypto from 'crypto';

export type ServicingStatus =
  | 'PENDING_ACTIVATION'
  | 'ACTIVE'
  | 'REPAYMENT_IN_PROGRESS'
  | 'OVERDUE'
  | 'DELINQUENT'
  | 'RECOVERY_IN_PROGRESS'
  | 'SETTLED'
  | 'CLOSED'
  | 'CANCELLED'
  | 'ON_HOLD';

export interface ServicingTransitionParams {
  loanId: bigint;
  newStatus: ServicingStatus;
  actorId: string;
  actorRole: string;
  reason: string;
  eventType: string;
  payload?: any;
}

export interface LoanServicingAccountRecord {
  id: string;
  loanId: string;
  accountNumber: string;
  status: ServicingStatus;
  disbursedAt?: string;
  activatedAt?: string;
  currentPrincipalOutstandingPaise: bigint;
  currentInterestOutstandingPaise: bigint;
  totalPrincipalPaidPaise: bigint;
  totalInterestPaidPaise: bigint;
  totalChargesPaidPaise: bigint;
  currentDpd: number;
  dpdBucket: string;
  nextInstallmentDueDate?: string;
  nextInstallmentAmountPaise: bigint;
  closedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export class LoanServicingService {
  // Defined legal transitions map
  private static readonly LEGAL_TRANSITIONS: Record<ServicingStatus, ServicingStatus[]> = {
    PENDING_ACTIVATION: ['ACTIVE', 'CANCELLED'],
    ACTIVE: ['REPAYMENT_IN_PROGRESS', 'OVERDUE', 'SETTLED', 'ON_HOLD', 'CLOSED'],
    REPAYMENT_IN_PROGRESS: ['ACTIVE', 'OVERDUE', 'SETTLED', 'ON_HOLD'],
    OVERDUE: ['ACTIVE', 'DELINQUENT', 'REPAYMENT_IN_PROGRESS', 'SETTLED', 'ON_HOLD'],
    DELINQUENT: ['ACTIVE', 'OVERDUE', 'RECOVERY_IN_PROGRESS', 'REPAYMENT_IN_PROGRESS', 'SETTLED', 'ON_HOLD'],
    RECOVERY_IN_PROGRESS: ['ACTIVE', 'DELINQUENT', 'SETTLED', 'CLOSED', 'ON_HOLD'],
    SETTLED: ['CLOSED', 'ON_HOLD'],
    ON_HOLD: ['ACTIVE', 'OVERDUE', 'DELINQUENT', 'RECOVERY_IN_PROGRESS', 'SETTLED'],
    CLOSED: [], // Terminal
    CANCELLED: [], // Terminal
  };

  /**
   * Activates a loan into servicing upon verified agreement, synthetic disbursal, and schedule finalization
   */
  public static async activateLoanServicing(
    loanId: bigint,
    actorId: string = 'SYSTEM_SERVICING',
    db?: DatabaseClient
  ): Promise<LoanServicingAccountRecord> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Verify Loan exists
    const loanRes = await client.query(
      `SELECT id, borrower_id, principal_amount_paise, interest_rate_bps, tenure_months, monthly_emi_paise, status
       FROM loans WHERE id = $1;`,
      [loanId.toString()]
    );
    if (loanRes.rows.length === 0) {
      throw new Error(`Loan ID '${loanId}' not found.`);
    }
    const loan = loanRes.rows[0];

    // 2. Verify Agreement is FULLY_SIGNED
    const agrRes = await client.query(
      `SELECT id, status, signed_document_hash FROM loan_agreements WHERE loan_id = $1;`,
      [loanId.toString()]
    );
    if (agrRes.rows.length === 0 || agrRes.rows[0].status !== 'FULLY_SIGNED') {
      throw new Error(
        `Cannot activate servicing: Loan agreement for loan '${loanId}' must be FULLY_SIGNED. Current status: ${agrRes.rows[0]?.status || 'NOT_FOUND'}.`
      );
    }

    // 3. Verify Repayment Schedules exist
    const schedRes = await client.query(
      `SELECT due_date, total_installment_paise FROM repayment_schedules
       WHERE loan_id = $1 ORDER BY installment_number ASC LIMIT 1;`,
      [loanId.toString()]
    );
    if (schedRes.rows.length === 0) {
      throw new Error(`Cannot activate servicing: Repayment schedule not generated for loan '${loanId}'.`);
    }

    const firstInstallment = schedRes.rows[0];
    const principalPaise = BigInt(loan.principal_amount_paise);
    const accountNumber = `LDC-SRV-${loanId}-${Date.now().toString().slice(-6)}`;
    const now = new Date().toISOString();

    // 4. Create or Update loan_servicing_accounts
    const insertRes = await client.query(
      `INSERT INTO loan_servicing_accounts (
        loan_id, account_number, status, disbursed_at, activated_at,
        current_principal_outstanding_paise, current_interest_outstanding_paise,
        total_principal_paid_paise, total_interest_paid_paise, total_charges_paid_paise,
        current_dpd, dpd_bucket, next_installment_due_date, next_installment_amount_paise
      ) VALUES ($1, $2, 'ACTIVE', NOW(), NOW(), $3, 0, 0, 0, 0, 0, 'CURRENT', $4, $5)
      ON CONFLICT (loan_id) DO UPDATE SET
        status = 'ACTIVE',
        activated_at = NOW(),
        current_principal_outstanding_paise = EXCLUDED.current_principal_outstanding_paise,
        next_installment_due_date = EXCLUDED.next_installment_due_date,
        next_installment_amount_paise = EXCLUDED.next_installment_amount_paise,
        updated_at = NOW()
      RETURNING *;`,
      [
        loanId.toString(),
        accountNumber,
        principalPaise.toString(),
        firstInstallment.due_date,
        firstInstallment.total_installment_paise,
      ]
    );

    // 5. Update loan status to 'DISBURSED' or 'ACTIVE'
    await client.query(
      `UPDATE loans SET status = 'DISBURSED', updated_at = NOW() WHERE id = $1;`,
      [loanId.toString()]
    );

    // 6. Record Audit Event
    await client.query(
      `INSERT INTO loan_servicing_events (
        loan_id, previous_status, new_status, actor_id, actor_role, reason, event_type, payload_json
      ) VALUES ($1, 'PENDING_ACTIVATION', 'ACTIVE', $2, 'OPERATIONS_MAKER', 'Disbursement and agreement execution verified; servicing activated', 'SERVICING_ACTIVATED', $3);`,
      [
        loanId.toString(),
        actorId,
        JSON.stringify({
          accountNumber,
          sanctionedPrincipalPaise: principalPaise.toString(),
          firstDueDate: firstInstallment.due_date,
          activatedAt: now,
        }),
      ]
    );

    return this.mapRow(insertRes.rows[0]);
  }

  /**
   * Transitions loan servicing status enforcing legal state machine and audit trail
   */
  public static async transitionStatus(
    paramsOrLoanId: ServicingTransitionParams | bigint | number,
    newStatusOrDb?: ServicingStatus | DatabaseClient,
    reason?: string,
    actorId: string = 'SYSTEM_SERVICING',
    eventType: string = 'STATUS_TRANSITION',
    db?: DatabaseClient
  ): Promise<LoanServicingAccountRecord> {
    let params: ServicingTransitionParams;
    let client: DatabaseClient;

    if (typeof paramsOrLoanId === 'object' && 'newStatus' in paramsOrLoanId) {
      params = paramsOrLoanId;
      client = (newStatusOrDb as DatabaseClient) || (await PostgresConnectionManager.getClient());
    } else {
      params = {
        loanId: BigInt(paramsOrLoanId),
        newStatus: newStatusOrDb as ServicingStatus,
        reason: reason || 'Status transition',
        actorId: actorId || 'SYSTEM_SERVICING',
        actorRole: 'SERVICING_ENGINE',
        eventType: eventType || 'STATUS_TRANSITION'
      };
      client = db || (await PostgresConnectionManager.getClient());
    }

    // 1. Fetch current status
    const accRes = await client.query(
      `SELECT * FROM loan_servicing_accounts WHERE loan_id = $1;`,
      [params.loanId.toString()]
    );
    if (accRes.rows.length === 0) {
      throw new Error(`Loan servicing account for loan '${params.loanId}' does not exist.`);
    }

    const currentAcc = accRes.rows[0];
    const previousStatus = currentAcc.status as ServicingStatus;

    if (previousStatus === params.newStatus) {
      return this.mapRow(currentAcc); // Idempotent no-op
    }

    // 2. Validate Legal Transition
    const allowed = this.LEGAL_TRANSITIONS[previousStatus] || [];
    if (!allowed.includes(params.newStatus)) {
      throw new Error(
        `Invalid servicing transition: Cannot transition loan servicing from '${previousStatus}' to '${params.newStatus}'. Allowed transitions: [${allowed.join(', ')}].`
      );
    }

    // 3. Execute Update
    const updateRes = await client.query(
      `UPDATE loan_servicing_accounts
       SET status = $1::varchar,
           closed_at = CASE WHEN $1::varchar = 'CLOSED' THEN NOW() ELSE closed_at END,
           updated_at = NOW()
       WHERE loan_id = $2
       RETURNING *;`,
      [params.newStatus, params.loanId.toString()]
    );

    // 4. Record Audit Event
    await client.query(
      `INSERT INTO loan_servicing_events (
        loan_id, previous_status, new_status, actor_id, actor_role, reason, event_type, payload_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
      [
        params.loanId.toString(),
        previousStatus,
        params.newStatus,
        params.actorId,
        params.actorRole || 'SERVICING_ENGINE',
        params.reason,
        params.eventType,
        JSON.stringify(params.payload || {}),
      ]
    );

    return this.mapRow(updateRes.rows[0]);
  }

  /**
   * Retrieves servicing account by loan ID
   */
  public static async getServicingAccount(
    loanId: bigint | number,
    optionsOrDb?: DatabaseClient | { client?: any }
  ): Promise<LoanServicingAccountRecord | null> {
    const client = (optionsOrDb && 'query' in optionsOrDb) 
      ? optionsOrDb 
      : (optionsOrDb as any)?.client || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT * FROM loan_servicing_accounts WHERE loan_id = $1;`,
      [loanId.toString()]
    );
    if (res.rows.length === 0) return null;
    return this.mapRow(res.rows[0]);
  }

  /**
   * Retrieves servicing events history for a loan
   */
  public static async getServicingHistory(
    loanId: bigint | number,
    optionsOrDb?: DatabaseClient | { client?: any }
  ): Promise<any[]> {
    const client = (optionsOrDb && 'query' in optionsOrDb) 
      ? optionsOrDb 
      : (optionsOrDb as any)?.client || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT * FROM loan_servicing_events WHERE loan_id = $1 ORDER BY id ASC;`,
      [loanId.toString()]
    );
    return res.rows;
  }

  private static mapRow(row: any): LoanServicingAccountRecord {
    return {
      id: row.id.toString(),
      loanId: row.loan_id.toString(),
      accountNumber: row.account_number,
      status: row.status as ServicingStatus,
      disbursedAt: row.disbursed_at?.toISOString?.() || row.disbursed_at,
      activatedAt: row.activated_at?.toISOString?.() || row.activated_at,
      currentPrincipalOutstandingPaise: BigInt(row.current_principal_outstanding_paise || '0'),
      currentInterestOutstandingPaise: BigInt(row.current_interest_outstanding_paise || '0'),
      totalPrincipalPaidPaise: BigInt(row.total_principal_paid_paise || '0'),
      totalInterestPaidPaise: BigInt(row.total_interest_paid_paise || '0'),
      totalChargesPaidPaise: BigInt(row.total_charges_paid_paise || '0'),
      currentDpd: row.current_dpd,
      dpdBucket: row.dpd_bucket,
      nextInstallmentDueDate: row.next_installment_due_date ? String(row.next_installment_due_date).split('T')[0] : undefined,
      nextInstallmentAmountPaise: BigInt(row.next_installment_amount_paise || '0'),
      closedAt: row.closed_at?.toISOString?.() || row.closed_at,
      createdAt: row.created_at?.toISOString?.() || row.created_at,
      updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
    };
  }
}
