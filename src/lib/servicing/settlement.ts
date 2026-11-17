// =============================================================================
// Deterministic Loan Settlement & Closure Engine
// Conforms to: Strict Zero-Balance Invariant, Early Payoff Payoff Quotes,
//           Document Integrity Hash Validation & Truthful Sandbox NOC Labelling
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import crypto from 'crypto';
import { LoanServicingService } from './service';
import { RepaymentAllocationService } from './allocation';

export interface SettlementQuote {
  id: number;
  quote_uuid: string;
  loan_id: number;
  valid_until: string;
  principal_balance_paise: bigint;
  interest_accrued_paise: bigint;
  prepayment_waiver_paise: bigint;
  total_settlement_paise: bigint;
  is_accepted: boolean;
  created_at: string;
}

export interface LoanClosureRecord {
  id: number;
  loan_id: number;
  closure_type: 'NORMAL_MATURITY' | 'EARLY_SETTLEMENT' | 'RESTRUCTURED' | 'WRITE_OFF';
  closed_by_user_id: string;
  final_ledger_reconciled: boolean;
  certificate_hash: string;
  noc_document_json: any;
  issued_at: string;
}

export class LoanSettlementService {
  /**
   * Generates a deterministic settlement payoff quote for a borrower.
   */
  public static async generateSettlementQuote(
    loanId: number,
    waiverPaise: bigint = 0n,
    validityDays: number = 7,
    options?: { client?: any }
  ): Promise<SettlementQuote> {
    const db = options?.client || (await PostgresConnectionManager.getClient());

    // 1. Get servicing account
    const servicingAccount = await LoanServicingService.getServicingAccount(loanId, { client: db });
    if (!servicingAccount) {
      throw new Error(`Servicing account for loan ${loanId} not found`);
    }

    if (['CLOSED', 'CANCELLED'].includes(servicingAccount.status)) {
      throw new Error(`Cannot generate settlement quote for loan in ${servicingAccount.status} status`);
    }

    // 2. Compute principal outstanding and unpaid interest from repayment schedules
    const schedRes = await db.query(
      `SELECT
         COALESCE(SUM(principal_due_paise - principal_paid_paise), 0) as remaining_principal,
         COALESCE(SUM(interest_due_paise - interest_paid_paise), 0) as remaining_interest
       FROM repayment_schedules
       WHERE loan_id = $1 AND status != 'PAID'`,
      [loanId]
    );

    const remainingPrincipal = BigInt(schedRes.rows[0].remaining_principal || 0);
    const remainingInterest = BigInt(schedRes.rows[0].remaining_interest || 0);

    // Invariant: Prepayment waiver cannot exceed accrued interest
    let effectiveWaiver = waiverPaise;
    if (effectiveWaiver > remainingInterest) {
      effectiveWaiver = remainingInterest;
    }

    const totalSettlementPaise = remainingPrincipal + remainingInterest - effectiveWaiver;
    if (totalSettlementPaise <= 0n) {
      throw new Error('Settlement total must be strictly positive');
    }

    // Valid until date (default 7 days)
    const validUntilDate = new Date();
    validUntilDate.setDate(validUntilDate.getDate() + validityDays);
    const validUntilStr = validUntilDate.toISOString().split('T')[0];

    const quoteUuid = crypto.randomUUID();

    const insertRes = await db.query(
      `INSERT INTO loan_settlement_quotes (
         quote_uuid, loan_id, valid_until, principal_balance_paise,
         interest_accrued_paise, prepayment_waiver_paise, total_settlement_paise,
         is_accepted, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        quoteUuid,
        loanId,
        validUntilStr,
        remainingPrincipal.toString(),
        remainingInterest.toString(),
        effectiveWaiver.toString(),
        totalSettlementPaise.toString(),
      ]
    );

    return this.mapQuote(insertRes.rows[0]);
  }

  /**
   * Executes settlement payoff against an approved quote
   */
  public static async executeFinalSettlement(
    loanId: number,
    quoteUuid: string,
    paymentAmountPaise: bigint,
    transactionId: string,
    options?: { client?: any }
  ) {
    const db = options?.client || (await PostgresConnectionManager.getClient());

    // 1. Fetch quote
    const quoteRes = await db.query(
      `SELECT * FROM loan_settlement_quotes WHERE quote_uuid = $1 AND loan_id = $2`,
      [quoteUuid, loanId]
    );
    if (quoteRes.rows.length === 0) {
      throw new Error(`Settlement quote ${quoteUuid} not found for loan ${loanId}`);
    }

    const quote = this.mapQuote(quoteRes.rows[0]);
    if (quote.is_accepted) {
      throw new Error(`Replay Protection Breach: Settlement quote ${quoteUuid} has already been accepted and settled.`);
    }

    // Check validity
    const today = new Date().toISOString().split('T')[0];
    if (today > quote.valid_until) {
      throw new Error(`Settlement quote expired on ${quote.valid_until}`);
    }

    if (paymentAmountPaise < quote.total_settlement_paise) {
      throw new Error(
        `Payment amount ₹${(Number(paymentAmountPaise) / 100).toFixed(
          2
        )} is insufficient to satisfy total settlement payoff of ₹${(
          Number(quote.total_settlement_paise) / 100
        ).toFixed(2)}`
      );
    }

    // 2. Mark quote accepted
    await db.query(`UPDATE loan_settlement_quotes SET is_accepted = TRUE WHERE id = $1`, [quote.id]);

    // 3. Mark all remaining unpaid installments as PAID via early settlement
    await db.query(
      `UPDATE repayment_schedules
       SET status = 'PAID',
           principal_paid_paise = principal_due_paise,
           interest_paid_paise = interest_due_paise,
           paid_date = CURRENT_DATE
       WHERE loan_id = $1 AND status != 'PAID'`,
      [loanId]
    );

    // 4. Update loan_servicing_accounts status to SETTLED and zero out principal balance
    await db.query(
      `UPDATE loan_servicing_accounts
       SET current_principal_outstanding_paise = 0,
           total_principal_paid_paise = total_principal_paid_paise + $1,
           total_interest_paid_paise = total_interest_paid_paise + $2,
           status = 'SETTLED',
           current_dpd = 0,
           dpd_bucket = 'CURRENT',
           next_installment_due_date = NULL,
           next_installment_amount_paise = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE loan_id = $3`,
      [quote.principal_balance_paise.toString(), quote.interest_accrued_paise.toString(), loanId]
    );

    // 5. Record servicing audit event
    await LoanServicingService.transitionStatus(
      loanId,
      'SETTLED',
      `Full settlement payment of ₹${(Number(paymentAmountPaise) / 100).toFixed(
        2
      )} realized against quote ${quoteUuid}. Outstanding principal zeroed out.`,
      'BORROWER_SETTLEMENT',
      'EARLY_SETTLEMENT',
      db
    );

    return {
      success: true,
      loanId,
      settledAmountPaise: paymentAmountPaise,
      quoteUuid,
      status: 'SETTLED',
    };
  }

  /**
   * Issues formal closure record and generates tamper-proof document hash.
   * Enforces Zero-Balance Invariant: Loan cannot be closed if principal outstanding > 0.
   */
  public static async issueClosureCertificate(
    loanId: number,
    closureType: 'NORMAL_MATURITY' | 'EARLY_SETTLEMENT' | 'RESTRUCTURED' | 'WRITE_OFF' = 'EARLY_SETTLEMENT',
    closedByUserId: string = 'OPERATIONS_OFFICER',
    options?: { client?: any }
  ): Promise<LoanClosureRecord> {
    const db = options?.client || (await PostgresConnectionManager.getClient());

    // 1. Fetch servicing account
    const servicingAccount = await LoanServicingService.getServicingAccount(loanId, { client: db });
    if (!servicingAccount) {
      throw new Error(`Servicing account for loan ${loanId} not found`);
    }

    // Zero-Balance Invariant: Loan must not close while contractual principal remains outstanding
    if (servicingAccount.currentPrincipalOutstandingPaise > 0n) {
      throw new Error(
        `Zero Balance Invariant Breach: Loan closure blocked when outstanding principal balance is > 0 paise (${(
          Number(servicingAccount.currentPrincipalOutstandingPaise) / 100
        ).toFixed(2)} paise remaining).`
      );
    }

    // 2. Fetch loan details
    const loanRes = await db.query(
      `SELECT l.*, bp.participant_id
       FROM loans l
       JOIN borrower_profiles bp ON l.borrower_id = bp.participant_id
       WHERE l.id = $1`,
      [loanId]
    );
    const loanData = loanRes.rows[0];

    // 3. Compute immutable certificate SHA-256 hash
    const hashPayload = [
      loanId,
      servicingAccount.accountNumber,
      servicingAccount.disbursedAt || '',
      servicingAccount.totalPrincipalPaidPaise.toString(),
      servicingAccount.totalInterestPaidPaise.toString(),
      closureType,
      closedByUserId,
      new Date().toISOString(),
    ].join('|');

    const certificateHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

    // 4. Build formal sandbox NOC document with truthful integrity labeling
    const nocDoc = {
      certificate_id: `NOC-${servicingAccount.accountNumber}-${Date.now().toString(36).toUpperCase()}`,
      document_type: 'SANDBOX NOC • VERIFIED DOCUMENT INTEGRITY HASH',
      document_version: '1.1-SANDBOX',
      loan_id: loanId,
      loan_account_number: servicingAccount.accountNumber,
      borrower_name: 'Verified Borrower',
      borrower_pan_masked: 'XXXXX9999X',
      original_loan_amount_paise: loanData?.principal_amount_paise
        ? loanData.principal_amount_paise.toString()
        : '5000000',
      total_principal_cleared_paise: servicingAccount.totalPrincipalPaidPaise.toString(),
      total_interest_cleared_paise: servicingAccount.totalInterestPaidPaise.toString(),
      closure_type: closureType,
      closed_date: new Date().toISOString().split('T')[0],
      issuer: 'LenDenClub NBFC-P2P Platform (Development Architecture Testbed)',
      regulatory_declaration:
        'This certificate confirms full liquidation of loan dues in development sandbox. The SHA-256 digest validates internal database record integrity and does not constitute a statutory PKI digital signature under Information Technology Act Section 10A.',
      sha256_integrity_hash: certificateHash,
    };

    // 5. Insert closure record
    const insertRes = await db.query(
      `INSERT INTO loan_closure_records (
         loan_id, closure_type, closed_by_user_id, final_ledger_reconciled,
         certificate_hash, noc_document_json, issued_at
       ) VALUES ($1, $2, $3, TRUE, $4, $5, CURRENT_TIMESTAMP)
       RETURNING *`,
      [loanId, closureType, closedByUserId, certificateHash, JSON.stringify(nocDoc)]
    );

    // 6. Transition servicing account to CLOSED
    await LoanServicingService.transitionStatus(
      loanId,
      'CLOSED',
      `Formal loan closure certification issued under type ${closureType} by ${closedByUserId}`,
      closedByUserId,
      'LOAN_CLOSURE',
      db
    );

    // 7. Update closed_at in servicing account and legacy loans table
    await db.query(
      `UPDATE loan_servicing_accounts
       SET closed_at = CURRENT_TIMESTAMP,
           status = 'CLOSED',
           updated_at = CURRENT_TIMESTAMP
       WHERE loan_id = $1`,
      [loanId]
    );

    await db.query(
      `UPDATE loans
       SET status = 'CLOSED',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [loanId]
    );

    return {
      id: Number(insertRes.rows[0].id),
      loan_id: Number(insertRes.rows[0].loan_id),
      closure_type: insertRes.rows[0].closure_type,
      closed_by_user_id: insertRes.rows[0].closed_by_user_id,
      final_ledger_reconciled: insertRes.rows[0].final_ledger_reconciled,
      certificate_hash: insertRes.rows[0].certificate_hash,
      noc_document_json: insertRes.rows[0].noc_document_json,
      issued_at: new Date(insertRes.rows[0].issued_at).toISOString(),
    };
  }

  /**
   * Alias for issueClosureCertificate
   */
  public static closeLoan = this.issueClosureCertificate;

  /**
   * Fetch NOC document for a closed loan
   */
  public static async getClosureCertificate(loanId: number, options?: { client?: any }) {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const res = await db.query(`SELECT * FROM loan_closure_records WHERE loan_id = $1`, [loanId]);
    if (res.rows.length === 0) {
      return null;
    }
    const row = res.rows[0];
    return {
      id: Number(row.id),
      loan_id: Number(row.loan_id),
      closure_type: row.closure_type,
      closed_by_user_id: row.closed_by_user_id,
      final_ledger_reconciled: row.final_ledger_reconciled,
      certificate_hash: row.certificate_hash,
      noc_document_json:
        typeof row.noc_document_json === 'string'
          ? JSON.parse(row.noc_document_json)
          : row.noc_document_json,
      issued_at: new Date(row.issued_at).toISOString(),
    };
  }

  private static formatDate(val: any): string {
    if (!val) return '';
    if (val instanceof Date) return val.toISOString().split('T')[0];
    const s = String(val);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
    return s;
  }

  private static mapQuote(row: any): SettlementQuote {
    return {
      id: Number(row.id),
      quote_uuid: row.quote_uuid,
      loan_id: Number(row.loan_id),
      valid_until: this.formatDate(row.valid_until),
      principal_balance_paise: BigInt(row.principal_balance_paise),
      interest_accrued_paise: BigInt(row.interest_accrued_paise),
      prepayment_waiver_paise: BigInt(row.prepayment_waiver_paise),
      total_settlement_paise: BigInt(row.total_settlement_paise),
      is_accepted: Boolean(row.is_accepted),
      created_at: new Date(row.created_at).toISOString(),
    };
  }
}
