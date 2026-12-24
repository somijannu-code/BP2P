// =============================================================================
// Deterministic Loan Settlement & Closure Engine
// Conforms to: Strict Zero-Balance Invariant, Early Payoff Quotes,
//           Maker-Checker Settlement Waiver Dual-Control (DEF-15.2-01),
//           Atomic Settlement Execution with Row-Level Locking (DEF-15.2-02),
//           Pro-Rata Lender Distribution & Double-Entry Ledger (DEF-15.2-03)
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import crypto from 'crypto';
import { StructuredLogger } from '@/lib/infra/structured-logger';
import { LoanServicingService } from './service';
import { LedgerService } from '../financial/ledger';
import { Money } from '../financial/money';
import { RBACGuard } from '../auth/rbac';
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';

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

export interface SettlementWaiverProposal {
  id: number;
  proposal_uuid: string;
  loan_id: number;
  quote_id: number | null;
  quote_uuid: string;
  borrower_id: number;
  principal_balance_paise: bigint;
  interest_accrued_paise: bigint;
  proposed_waiver_paise: bigint;
  settlement_amount_paise: bigint;
  waiver_reason: string;
  terms_hash: string;
  status: 'PENDING_CHECKER_APPROVAL' | 'CHECKER_APPROVED' | 'CHECKER_REJECTED' | 'SUPERSEDED';
  maker_user_id: string;
  checker_user_id: string | null;
  checker_decision_notes: string | null;
  created_at: string;
  decided_at: string | null;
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
   * Idempotently ensures the settlement waiver proposals table and indexes exist.
   */
  public static async ensureWaiverTableExists(client: DatabaseClient): Promise<void> {
    const ddl = `
      CREATE TABLE IF NOT EXISTS loan_settlement_waiver_proposals (
        id BIGSERIAL PRIMARY KEY,
        proposal_uuid VARCHAR(36) NOT NULL UNIQUE,
        loan_id BIGINT NOT NULL REFERENCES loans(id),
        quote_id BIGINT REFERENCES loan_settlement_quotes(id),
        quote_uuid VARCHAR(36) NOT NULL,
        borrower_id BIGINT NOT NULL,
        principal_balance_paise BIGINT NOT NULL,
        interest_accrued_paise BIGINT NOT NULL,
        proposed_waiver_paise BIGINT NOT NULL,
        settlement_amount_paise BIGINT NOT NULL,
        waiver_reason TEXT NOT NULL,
        terms_hash VARCHAR(64) NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'PENDING_CHECKER_APPROVAL'
          CHECK (status IN ('PENDING_CHECKER_APPROVAL', 'CHECKER_APPROVED', 'CHECKER_REJECTED', 'SUPERSEDED')),
        maker_user_id VARCHAR(50) NOT NULL,
        checker_user_id VARCHAR(50),
        checker_decision_notes TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        decided_at TIMESTAMP WITH TIME ZONE,
        CONSTRAINT chk_maker_checker_distinct CHECK (
          (status != 'CHECKER_APPROVED') OR (maker_user_id != checker_user_id)
        )
      );
      CREATE INDEX IF NOT EXISTS idx_waiver_proposals_quote ON loan_settlement_waiver_proposals(quote_uuid);
      CREATE INDEX IF NOT EXISTS idx_waiver_proposals_loan ON loan_settlement_waiver_proposals(loan_id);
    `;
    if (client.exec) {
      await client.exec(ddl);
    } else {
      await client.query(ddl);
    }
  }

  /**
   * Computes a deterministic SHA-256 hash binding the exact financial terms of a settlement proposal.
   */
  public static computeTermsHash(
    loanId: number,
    quoteUuid: string,
    principalBalancePaise: bigint,
    interestAccruedPaise: bigint,
    proposedWaiverPaise: bigint,
    settlementAmountPaise: bigint
  ): string {
    const payload = [
      loanId,
      quoteUuid,
      principalBalancePaise.toString(),
      interestAccruedPaise.toString(),
      proposedWaiverPaise.toString(),
      settlementAmountPaise.toString(),
    ].join('|');
    return crypto.createHash('sha256').update(payload).digest('hex');
  }

  /**
   * Generates a deterministic settlement payoff quote for a borrower.
   * If a waiver > 0 is requested, automatically creates a settlement waiver proposal
   * in PENDING_CHECKER_APPROVAL state to satisfy Maker-Checker dual control.
   */
  public static async generateSettlementQuote(
    loanId: number,
    waiverPaise: bigint = 0n,
    validityDays: number = 7,
    options?: {
      client?: DatabaseClient;
      makerUserId?: string;
      waiverReason?: string;
      skipProposalCreation?: boolean;
    }
  ): Promise<SettlementQuote> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    await this.ensureWaiverTableExists(db);

    // 1. Get servicing account
    const servicingAccount = await LoanServicingService.getServicingAccount(loanId, { client: db });
    if (!servicingAccount) {
      throw new Error(`Servicing account for loan ${loanId} not found`);
    }

    if (['CLOSED', 'CANCELLED', 'SETTLED'].includes(servicingAccount.status)) {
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

    // Invariant: Prepayment waiver cannot exceed accrued interest (Model A principal protection)
    if (waiverPaise > remainingInterest) {
      throw new Error(
        `Waiver Exceeds Accrued Interest Breach: Under Model A (RBI NBFC-P2P Directions), settlement waivers cannot reduce co-lender principal. Requested waiver of ₹${(
          Number(waiverPaise) / 100
        ).toFixed(2)} exceeds remaining contractual interest of ₹${(
          Number(remainingInterest) / 100
        ).toFixed(2)}.`
      );
    }
    const effectiveWaiver = waiverPaise;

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

    const quote = this.mapQuote(insertRes.rows[0]);

    // If a waiver was requested and proposal creation is not skipped, record a Maker proposal
    if (effectiveWaiver > 0n && !options?.skipProposalCreation) {
      const makerUserId = options?.makerUserId || 'OPERATIONS_OFFICER';
      const waiverReason = options?.waiverReason || 'Discretionary early payoff concession';

      const loanRes = await db.query('SELECT borrower_id FROM loans WHERE id = $1', [loanId]);
      const borrowerId = loanRes.rows.length > 0 ? Number(loanRes.rows[0].borrower_id) : 0;

      // Supersede any earlier pending or approved unexecuted proposals for this loan
      await db.query(
        `UPDATE loan_settlement_waiver_proposals
         SET status = 'SUPERSEDED'
         WHERE loan_id = $1 AND status IN ('PENDING_CHECKER_APPROVAL', 'CHECKER_APPROVED')`,
        [loanId]
      );

      const termsHash = this.computeTermsHash(
        loanId,
        quoteUuid,
        quote.principal_balance_paise,
        quote.interest_accrued_paise,
        quote.prepayment_waiver_paise,
        quote.total_settlement_paise
      );

      await db.query(
        `INSERT INTO loan_settlement_waiver_proposals (
           proposal_uuid, loan_id, quote_id, quote_uuid, borrower_id,
           principal_balance_paise, interest_accrued_paise, proposed_waiver_paise,
           settlement_amount_paise, waiver_reason, terms_hash, status,
           maker_user_id, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING_CHECKER_APPROVAL', $12, CURRENT_TIMESTAMP)`,
        [
          crypto.randomUUID(),
          loanId,
          quote.id,
          quoteUuid,
          borrowerId,
          quote.principal_balance_paise.toString(),
          quote.interest_accrued_paise.toString(),
          quote.prepayment_waiver_paise.toString(),
          quote.total_settlement_paise.toString(),
          waiverReason,
          termsHash,
          makerUserId,
        ]
      );
    }

    return quote;
  }

  /**
   * Explicit Maker proposal for a settlement waiver under Dual Control.
   */
  public static async proposeSettlementWaiver(
    params: {
      loanId: number;
      waiverPaise: bigint;
      waiverReason: string;
      makerUserId: string;
      validityDays?: number;
    },
    options?: { client?: DatabaseClient }
  ): Promise<{ quote: SettlementQuote; proposal: SettlementWaiverProposal }> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    await this.ensureWaiverTableExists(db);

    if (!params.makerUserId || !params.makerUserId.trim()) {
      throw new Error('Maker identity required to propose settlement concession/waiver');
    }
    if (params.waiverPaise <= 0n) {
      throw new Error('Proposed waiver must be strictly positive');
    }

    const loanRes = await db.query('SELECT borrower_id FROM loans WHERE id = $1', [params.loanId]);
    if (loanRes.rows.length === 0) {
      throw new Error(`Loan ${params.loanId} not found`);
    }
    const borrowerId = Number(loanRes.rows[0].borrower_id);

    // Generate settlement quote with skipProposalCreation so we can create it explicitly
    const quote = await this.generateSettlementQuote(
      params.loanId,
      params.waiverPaise,
      params.validityDays ?? 7,
      { client: db, makerUserId: params.makerUserId, skipProposalCreation: true }
    );

    // Supersede any existing PENDING or APPROVED unexecuted proposals for this loan
    await db.query(
      `UPDATE loan_settlement_waiver_proposals
       SET status = 'SUPERSEDED'
       WHERE loan_id = $1 AND status IN ('PENDING_CHECKER_APPROVAL', 'CHECKER_APPROVED')`,
      [params.loanId]
    );

    const termsHash = this.computeTermsHash(
      params.loanId,
      quote.quote_uuid,
      quote.principal_balance_paise,
      quote.interest_accrued_paise,
      quote.prepayment_waiver_paise,
      quote.total_settlement_paise
    );

    const proposalUuid = crypto.randomUUID();
    const insertRes = await db.query(
      `INSERT INTO loan_settlement_waiver_proposals (
         proposal_uuid, loan_id, quote_id, quote_uuid, borrower_id,
         principal_balance_paise, interest_accrued_paise, proposed_waiver_paise,
         settlement_amount_paise, waiver_reason, terms_hash, status,
         maker_user_id, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'PENDING_CHECKER_APPROVAL', $12, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        proposalUuid,
        params.loanId,
        quote.id,
        quote.quote_uuid,
        borrowerId,
        quote.principal_balance_paise.toString(),
        quote.interest_accrued_paise.toString(),
        quote.prepayment_waiver_paise.toString(),
        quote.total_settlement_paise.toString(),
        params.waiverReason,
        termsHash,
        params.makerUserId,
      ]
    );

    const proposal = this.mapProposal(insertRes.rows[0]);
    return { quote, proposal };
  }

  /**
   * Independent Checker decision on a settlement waiver proposal.
   * Strictly enforces MAKER_CHECKER_SELF_APPROVAL_PROHIBITED: maker cannot be checker.
   */
  public static async decideSettlementWaiver(
    params: {
      proposalUuid: string;
      decision: 'APPROVE' | 'REJECT';
      checkerUserId: string;
      decisionNotes?: string;
    },
    options?: { client?: DatabaseClient }
  ): Promise<SettlementWaiverProposal> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    await this.ensureWaiverTableExists(db);

    if (!params.checkerUserId || !params.checkerUserId.trim()) {
      throw new Error('Checker identity required to review settlement concession/waiver');
    }

    const propRes = await db.query(
      'SELECT * FROM loan_settlement_waiver_proposals WHERE proposal_uuid = $1',
      [params.proposalUuid]
    );
    if (propRes.rows.length === 0) {
      throw new Error(`Settlement waiver proposal ${params.proposalUuid} not found`);
    }

    const proposal = this.mapProposal(propRes.rows[0]);
    if (proposal.status !== 'PENDING_CHECKER_APPROVAL') {
      throw new Error(
        `Cannot decide proposal in '${proposal.status}' status. Only PENDING_CHECKER_APPROVAL proposals can be decided.`
      );
    }

    // Strict Maker-Checker Separation
    RBACGuard.assertMakerCheckerSeparation(proposal.maker_user_id, params.checkerUserId);

    const newStatus = params.decision === 'APPROVE' ? 'CHECKER_APPROVED' : 'CHECKER_REJECTED';

    const updateRes = await db.query(
      `UPDATE loan_settlement_waiver_proposals
       SET status = $1,
           checker_user_id = $2,
           checker_decision_notes = $3,
           decided_at = CURRENT_TIMESTAMP
       WHERE proposal_uuid = $4
       RETURNING *`,
      [newStatus, params.checkerUserId, params.decisionNotes || null, params.proposalUuid]
    );

    return this.mapProposal(updateRes.rows[0]);
  }

  /**
   * Look up waiver proposal by quote UUID
   */
  public static async getWaiverProposalByQuote(
    quoteUuid: string,
    options?: { client?: DatabaseClient }
  ): Promise<SettlementWaiverProposal | null> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    await this.ensureWaiverTableExists(db);
    const res = await db.query(
      'SELECT * FROM loan_settlement_waiver_proposals WHERE quote_uuid = $1 ORDER BY id DESC LIMIT 1',
      [quoteUuid]
    );
    if (res.rows.length === 0) return null;
    return this.mapProposal(res.rows[0]);
  }

  /**
   * Executes settlement payoff against an approved quote.
   * Atomically performs:
   * 1. Single database connection / transaction checkout (withTransaction on Pool).
   * 2. Deterministic row-level locks on loan_servicing_accounts (primary mutex), quote, and proposal.
   * 3. Servicing balance freshness validation (guarantees anti-race with repayments).
   * 4. Idempotency verification and replay protection.
   * 5. Maker-Checker waiver approval and cryptographic terms binding verification.
   * 6. Schedule updates to PAID.
   * 7. Servicing account zeroing and state transition to SETTLED.
   * 8. Pro-rata lender settlement distribution in repayment_allocations with status 'PENDING' and 0 residual drift.
   * 9. Double-entry general ledger journal entry posting (Debit 1002, Credit 1010, Credit 2010).
   * 10. Atomic commit or full rollback on any failure.
   */
  public static async executeFinalSettlement(
    loanId: number,
    quoteUuid: string,
    paymentAmountPaise: bigint,
    transactionId: string,
    options?: {
      client?: DatabaseClient;
      inTransaction?: boolean;
      injectFailureAtStage?:
        | 'AFTER_SCHEDULES_PAID'
        | 'AFTER_SERVICING_MUTATION'
        | 'AFTER_REPAYMENT'
        | 'AFTER_ALLOCATION'
        | 'AFTER_LEDGER_JOURNAL'
        | 'BEFORE_COMMIT';
    }
  ) {
    const rootDb = options?.client || (await PostgresConnectionManager.getClient());
    await this.ensureWaiverTableExists(rootDb);

    if (options?.client) {
      return await this.executeFinalSettlementOnClient(
        loanId,
        quoteUuid,
        paymentAmountPaise,
        transactionId,
        options.client,
        options
      );
    }

    if (rootDb.withTransaction) {
      return await rootDb.withTransaction(async (txClient) => {
        return await this.executeFinalSettlementOnClient(
          loanId,
          quoteUuid,
          paymentAmountPaise,
          transactionId,
          txClient,
          { ...options, inTransaction: true }
        );
      });
    }

    return await this.executeFinalSettlementOnClient(
      loanId,
      quoteUuid,
      paymentAmountPaise,
      transactionId,
      rootDb,
      options
    );
  }

  private static async executeFinalSettlementOnClient(
    loanId: number,
    quoteUuid: string,
    paymentAmountPaise: bigint,
    transactionId: string,
    db: DatabaseClient,
    options?: {
      inTransaction?: boolean;
      injectFailureAtStage?: string;
    }
  ) {
    const manageTx = !options?.inTransaction;
    if (manageTx) {
      if (db.exec) {
        await db.exec('BEGIN;');
      } else {
        await db.query('BEGIN;');
      }
    }

    try {
      // 1. Check Idempotency by bank_utr first
      const existingRepayment = await db.query(
        'SELECT id FROM repayments WHERE bank_utr = $1',
        [transactionId]
      );
      if (existingRepayment.rows.length > 0) {
        StructuredLogger.info(`Idempotent settlement replay for transactionId: ${transactionId}`);
        if (manageTx) {
          if (db.exec) await db.exec('COMMIT;');
          else await db.query('COMMIT;');
        }
        return {
          success: true,
          loanId,
          settledAmountPaise: paymentAmountPaise,
          quoteUuid,
          status: 'SETTLED',
          repaymentId: Number(existingRepayment.rows[0].id),
          isReplay: true,
        };
      }

      // 2. Deterministic Row-Level Lock on Servicing Account (Primary Mutex)
      const srvRes = await db.query(
        `SELECT * FROM loan_servicing_accounts WHERE loan_id = $1 FOR UPDATE`,
        [loanId]
      );
      if (srvRes.rows.length === 0) {
        throw new Error(`Servicing account for loan ${loanId} not found`);
      }
      const srvAccount = srvRes.rows[0];

      // 3. Row-Level Lock on Quote
      const quoteRes = await db.query(
        `SELECT * FROM loan_settlement_quotes WHERE quote_uuid = $1 AND loan_id = $2 FOR UPDATE`,
        [quoteUuid, loanId]
      );
      if (quoteRes.rows.length === 0) {
        throw new Error(`Settlement quote ${quoteUuid} not found for loan ${loanId}`);
      }

      const quote = this.mapQuote(quoteRes.rows[0]);
      if (quote.is_accepted) {
        throw new Error(
          `Replay Protection Breach: Settlement quote ${quoteUuid} has already been accepted and settled.`
        );
      }

      if (
        ['SETTLED', 'CLOSED', 'CANCELLED'].includes(srvAccount.status) ||
        BigInt(srvAccount.current_principal_outstanding_paise) === 0n
      ) {
        throw new Error(
          `Cannot execute settlement: Loan servicing account is already in '${srvAccount.status}' status with zero outstanding balance.`
        );
      }

      // 4. Principal & Interest Balance Freshness Validation (Anti-Race with Repayments)
      //    An interim interest-only payment leaves principal unchanged; checking both
      //    prevents over-collecting already-paid interest when settling.
      const freshSchedRes = await db.query(
        `SELECT
           COALESCE(SUM(principal_due_paise - principal_paid_paise), 0) as remaining_principal,
           COALESCE(SUM(interest_due_paise - interest_paid_paise), 0) as remaining_interest
         FROM repayment_schedules
         WHERE loan_id = $1 AND status != 'PAID'`,
        [loanId]
      );
      const freshPrincipal = BigInt(freshSchedRes.rows[0]?.remaining_principal || 0);
      const freshInterest = BigInt(freshSchedRes.rows[0]?.remaining_interest || 0);
      if (
        BigInt(srvAccount.current_principal_outstanding_paise) !== quote.principal_balance_paise ||
        freshPrincipal !== quote.principal_balance_paise ||
        freshInterest !== quote.interest_accrued_paise
      ) {
        throw new Error(
          `Settlement Invalidation: Loan balance has changed (principal ${srvAccount.current_principal_outstanding_paise}/${freshPrincipal} paise vs quote ${quote.principal_balance_paise}; interest ${freshInterest} paise vs quote ${quote.interest_accrued_paise}) due to interim repayments. Quote is invalid and must be re-quoted.`
        );
      }

      // 5. Validity Date and Payment Amount Checks
      const today = istBusinessDate();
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

      // 6. Maker-Checker Waiver Verification (DEF-15.2-01)
      if (quote.prepayment_waiver_paise > 0n) {
        const propRes = await db.query(
          `SELECT * FROM loan_settlement_waiver_proposals
           WHERE quote_uuid = $1 AND loan_id = $2
           ORDER BY id DESC LIMIT 1 FOR UPDATE`,
          [quoteUuid, loanId]
        );
        if (propRes.rows.length === 0) {
          throw new Error(
            `UNAUTHORIZED_WAIVER_EXECUTION: Settlement quote includes a concession/waiver of ₹${(
              Number(quote.prepayment_waiver_paise) / 100
            ).toFixed(2)} that has no recorded Maker-Checker proposal.`
          );
        }

        const proposal = this.mapProposal(propRes.rows[0]);
        if (proposal.status !== 'CHECKER_APPROVED') {
          throw new Error(
            `UNAUTHORIZED_WAIVER_EXECUTION: Settlement quote includes a concession/waiver of ₹${(
              Number(quote.prepayment_waiver_paise) / 100
            ).toFixed(2)} that has not been approved by an independent Checker (current status: ${proposal.status}).`
          );
        }

        // Verify cryptographic terms binding
        const expectedTermsHash = this.computeTermsHash(
          loanId,
          quote.quote_uuid,
          quote.principal_balance_paise,
          quote.interest_accrued_paise,
          quote.prepayment_waiver_paise,
          quote.total_settlement_paise
        );
        if (proposal.terms_hash !== expectedTermsHash) {
          throw new Error(
            'UNAUTHORIZED_WAIVER_EXECUTION: Cryptographic terms binding mismatch. Settlement terms have been altered since Checker approval.'
          );
        }

        // Verify independent dual control
        RBACGuard.assertMakerCheckerSeparation(proposal.maker_user_id, proposal.checker_user_id || '');
      }

      // 7. Mark quote accepted
      await db.query(`UPDATE loan_settlement_quotes SET is_accepted = TRUE WHERE id = $1`, [quote.id]);

      // 8. Mark all remaining unpaid installments as PAID via early settlement
      await db.query(
        `UPDATE repayment_schedules
         SET status = 'PAID',
             principal_paid_paise = principal_due_paise,
             interest_paid_paise = interest_due_paise,
             paid_date = CURRENT_DATE
         WHERE loan_id = $1 AND status != 'PAID'`,
        [loanId]
      );

      if (options?.injectFailureAtStage === 'AFTER_SCHEDULES_PAID') {
        throw new Error('INJECTED_FAILURE_AFTER_SCHEDULES_PAID');
      }

      // 9. Update loan_servicing_accounts status to SETTLED and zero out principal balance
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

      if (options?.injectFailureAtStage === 'AFTER_SERVICING_MUTATION') {
        throw new Error('INJECTED_FAILURE_AFTER_SERVICING_MUTATION');
      }

      // 10. Record settlement repayment row for realization tracking
      const repRes = await db.query(
        `INSERT INTO repayments (
           loan_id, installment_id, amount_realized_paise, payment_method, bank_utr, settled_in_escrow_2_at
         ) VALUES ($1, NULL, $2, 'NETBANKING_DIRECT', $3, CURRENT_TIMESTAMP)
         RETURNING id`,
        [loanId, paymentAmountPaise.toString(), transactionId]
      );
      const repaymentId = Number(repRes.rows[0].id);

      if (options?.injectFailureAtStage === 'AFTER_REPAYMENT') {
        throw new Error('INJECTED_FAILURE_AFTER_REPAYMENT');
      }

      // 12. Distribute Pro-Rata Share to Co-Funding Lenders (DEF-15.2-03)
      // Canonical status: 'PENDING' (funds reside in Escrow 2, payable under Account 2010, pending payout dispatch)
      const allocatedPrincipal = quote.principal_balance_paise;
      let allocatedInterest = quote.interest_accrued_paise - quote.prepayment_waiver_paise;
      if (allocatedInterest < 0n) allocatedInterest = 0n;

      const allocRes = await db.query(
        `SELECT la.lender_id, la.slice_amount_paise, l.principal_amount_paise
         FROM loan_allocations la
         JOIN loans l ON la.loan_id = l.id
         WHERE la.loan_id = $1
         ORDER BY la.id ASC`,
        [loanId]
      );

      const lenderAllocations: Array<{
        lenderId: number;
        principalSharePaise: bigint;
        interestSharePaise: bigint;
        netPayoutPaise: bigint;
      }> = [];

      if (allocRes.rows.length > 0 && (allocatedPrincipal > 0n || allocatedInterest > 0n)) {
        const weights = allocRes.rows.map(r => BigInt(r.slice_amount_paise));
        const pShares = Money.distributeProRata(allocatedPrincipal, weights);
        const iShares = Money.distributeProRata(allocatedInterest, weights);

        for (let idx = 0; idx < allocRes.rows.length; idx++) {
          const row = allocRes.rows[idx];
          const pShare = pShares[idx];
          const iShare = iShares[idx];
          const netPayout = pShare + iShare;

          await db.query(
            `INSERT INTO repayment_allocations (
               repayment_id, loan_id, lender_id, principal_share_paise,
               interest_share_paise, platform_fee_paise, tds_deducted_paise,
               net_payout_to_lender_paise, payout_status, paid_at
             ) VALUES ($1, $2, $3, $4, $5, 0, 0, $6, 'PENDING', NULL)
             ON CONFLICT (repayment_id, lender_id) DO UPDATE SET
               principal_share_paise = EXCLUDED.principal_share_paise,
               interest_share_paise = EXCLUDED.interest_share_paise,
               net_payout_to_lender_paise = EXCLUDED.net_payout_to_lender_paise,
               payout_status = 'PENDING'`,
            [
              repaymentId,
              loanId,
              row.lender_id,
              pShare.toString(),
              iShare.toString(),
              netPayout.toString(),
            ]
          );

          lenderAllocations.push({
            lenderId: Number(row.lender_id),
            principalSharePaise: pShare,
            interestSharePaise: iShare,
            netPayoutPaise: netPayout,
          });
        }
      }

      if (options?.injectFailureAtStage === 'AFTER_ALLOCATION') {
        throw new Error('INJECTED_FAILURE_AFTER_ALLOCATION');
      }

      // 13. Post Double-Entry General Ledger Journal Entry (DEF-15.2-03)
      const txUuid = crypto.randomUUID();
      const journalLines: Array<{
        accountCode: string;
        direction: 'DEBIT' | 'CREDIT';
        amountPaise: bigint;
      }> = [
        // Bank Asset: Escrow 2 (Borrower Collections Pool)
        { accountCode: '1002', direction: 'DEBIT', amountPaise: quote.total_settlement_paise },
        // Asset Receivable: Loan Principal Outstanding
        { accountCode: '1010', direction: 'CREDIT', amountPaise: quote.principal_balance_paise },
      ];

      // Liability: Lender Payable Realized Collections (interest portion after waiver)
      if (allocatedInterest > 0n) {
        journalLines.push({
          accountCode: '2010',
          direction: 'CREDIT',
          amountPaise: allocatedInterest,
        });
      }

      const postedJournal = await LedgerService.postJournalEntry(
        {
          transactionUuid: txUuid,
          idempotencyKey: `settle_${loanId}_${quote.id}_${quoteUuid}`,
          sourceEventType: 'EARLY_SETTLEMENT',
          sourceEventRef: `SETTLE_${quoteUuid}`,
          description: `Early settlement realization for Loan #${loanId} against quote ${quoteUuid}`,
          lines: journalLines,
        },
        db,
        { inTransaction: true }
      );

      if (options?.injectFailureAtStage === 'AFTER_LEDGER_JOURNAL') {
        throw new Error('INJECTED_FAILURE_AFTER_LEDGER_JOURNAL');
      }

      // 14. Record servicing audit event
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

      if (options?.injectFailureAtStage === 'BEFORE_COMMIT') {
        throw new Error('INJECTED_FAILURE_BEFORE_COMMIT');
      }

      // 15. Commit transaction
      if (manageTx) {
        if (db.exec) {
          await db.exec('COMMIT;');
        } else {
          await db.query('COMMIT;');
        }
      }

      return {
        success: true,
        loanId,
        settledAmountPaise: paymentAmountPaise,
        quoteUuid,
        status: 'SETTLED',
        repaymentId,
        allocations: lenderAllocations,
        journalEntryId: postedJournal.id.toString(),
        journalTransactionUuid: txUuid,
      };
    } catch (err) {
      if (manageTx) {
        try {
          if (db.exec) {
            await db.exec('ROLLBACK;');
          } else {
            await db.query('ROLLBACK;');
          }
        } catch {
          // Ignore rollback error
        }
      }
      throw err;
    }
  }

  /**
   * Issues formal closure record and generates tamper-proof document hash.
   * Enforces Zero-Balance Invariant: Loan cannot be closed if principal outstanding > 0.
   */
  public static async issueClosureCertificate(
    loanId: number,
    closureType: 'NORMAL_MATURITY' | 'EARLY_SETTLEMENT' | 'RESTRUCTURED' | 'WRITE_OFF' = 'EARLY_SETTLEMENT',
    closedByUserId: string = 'OPERATIONS_OFFICER',
    options?: {
      client?: DatabaseClient;
      requireAllLenderPayoutsDispatched?: boolean;
    }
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

    // Contractual Interest & Schedule Obligations
    if (closureType === 'NORMAL_MATURITY') {
      if (servicingAccount.currentInterestOutstandingPaise > 0n) {
        throw new Error(
          `Outstanding Contractual Interest Breach: Loan closure under NORMAL_MATURITY blocked when interest balance is > 0 paise (${(
            Number(servicingAccount.currentInterestOutstandingPaise) / 100
          ).toFixed(2)} paise remaining).`
        );
      }
      const unpaidScheds = await db.query(
        `SELECT COUNT(*) AS c FROM repayment_schedules WHERE loan_id = $1 AND status != 'PAID'`,
        [loanId]
      );
      if (Number(unpaidScheds.rows[0].c) > 0) {
        throw new Error(
          `Outstanding Repayment Obligation Breach: Loan closure blocked when ${unpaidScheds.rows[0].c} scheduled installment(s) remain unpaid.`
        );
      }
    }

    // Settlement Execution State Invariant
    if (closureType === 'EARLY_SETTLEMENT') {
      if (!['SETTLED', 'CLOSED'].includes(servicingAccount.status)) {
        throw new Error(
          `Unresolved Settlement Breach: Early settlement closure requires servicing account to be in SETTLED or CLOSED status (current status: '${servicingAccount.status}').`
        );
      }
    }

    // Pending In-Flight Transactions Invariant (e.g. pending outbox event or un-reconciled transaction)
    const pendingOutbox = await db.query(
      `SELECT COUNT(*) AS c FROM transactional_outbox
       WHERE aggregate_type IN ('LOAN', 'REPAYMENT') AND aggregate_id = $1 AND status = 'PENDING'`,
      [loanId.toString()]
    );
    if (Number(pendingOutbox.rows[0].c) > 0) {
      throw new Error(
        `Pending Transaction Breach: Loan closure blocked while ${pendingOutbox.rows[0].c} pending in-flight financial transaction(s) exist in outbox.`
      );
    }

    // Unallocated Repayments Invariant (for loans with co-funding lenders)
    const hasCoLenders = await db.query(
      `SELECT COUNT(*) AS c FROM loan_allocations WHERE loan_id = $1`,
      [loanId]
    );
    if (Number(hasCoLenders.rows[0].c) > 0) {
      const unallocatedRepayments = await db.query(
        `SELECT r.id FROM repayments r
         LEFT JOIN repayment_allocations ra ON r.id = ra.repayment_id
         WHERE r.loan_id = $1 AND ra.id IS NULL
         LIMIT 1`,
        [loanId]
      );
      if (unallocatedRepayments.rows.length > 0) {
        throw new Error(
          `Unallocated Repayment Breach: Loan closure blocked when realized repayments have not been allocated to co-funding lenders.`
        );
      }
    }

    // Delinquency Recovery Invariant
    const activeDelinquency = await db.query(
      `SELECT COUNT(*) AS c FROM delinquency_cases
       WHERE loan_id = $1 AND total_overdue_paise > 0 AND classification != 'CURRENT'`,
      [loanId]
    );
    if (Number(activeDelinquency.rows[0].c) > 0) {
      throw new Error(
        `Delinquency Recovery Breach: Loan closure blocked while unresolved delinquency cases remain active.`
      );
    }

    // Pending Lender Payouts Gate (Escrow 2 Accounting)
    const pendingPayoutsRes = await db.query(
      `SELECT COUNT(*) AS c FROM repayment_allocations WHERE loan_id = $1 AND payout_status = 'PENDING'`,
      [loanId]
    );
    const pendingPayoutsCount = Number(pendingPayoutsRes.rows[0].c);
    if (options?.requireAllLenderPayoutsDispatched && pendingPayoutsCount > 0) {
      throw new Error(
        `Pending Lender Payout Breach: Loan closure blocked because ${pendingPayoutsCount} lender payout(s) remain PENDING escrow bank dispatch.`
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
      closed_date: istBusinessDate(),
      issuer: 'Bankscart P2P lending platform (sandbox — not yet registered with the RBI)',
      regulatory_declaration:
        'This certificate confirms full liquidation of loan dues in development sandbox. The SHA-256 digest validates internal database record integrity and does not constitute a statutory PKI digital signature under Information Technology Act Section 10A.',
      lender_payout_status: pendingPayoutsCount > 0 ? 'PENDING_ESCROW_DISPATCH' : 'DISPATCHED_TO_LENDERS',
      pending_payouts_count: pendingPayoutsCount,
      sha256_integrity_hash: certificateHash,
    };

    // 5. Insert closure record (idempotent / updates certificate metadata if already issued)
    const insertRes = await db.query(
      `INSERT INTO loan_closure_records (
         loan_id, closure_type, closed_by_user_id, final_ledger_reconciled,
         certificate_hash, noc_document_json, issued_at
       ) VALUES ($1, $2, $3, TRUE, $4, $5, CURRENT_TIMESTAMP)
       ON CONFLICT (loan_id) DO UPDATE SET
         certificate_hash = EXCLUDED.certificate_hash,
         noc_document_json = EXCLUDED.noc_document_json,
         issued_at = CURRENT_TIMESTAMP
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
  public static async getClosureCertificate(loanId: number, options?: { client?: DatabaseClient }) {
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
    if (val instanceof Date) return indiaDate(val) ?? '';
    const s = String(val);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
    const d = new Date(val);
    if (!isNaN(d.getTime())) return indiaDate(d) ?? '';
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

  private static mapProposal(row: any): SettlementWaiverProposal {
    return {
      id: Number(row.id),
      proposal_uuid: row.proposal_uuid,
      loan_id: Number(row.loan_id),
      quote_id: row.quote_id ? Number(row.quote_id) : null,
      quote_uuid: row.quote_uuid,
      borrower_id: Number(row.borrower_id),
      principal_balance_paise: BigInt(row.principal_balance_paise),
      interest_accrued_paise: BigInt(row.interest_accrued_paise),
      proposed_waiver_paise: BigInt(row.proposed_waiver_paise),
      settlement_amount_paise: BigInt(row.settlement_amount_paise),
      waiver_reason: row.waiver_reason,
      terms_hash: row.terms_hash,
      status: row.status,
      maker_user_id: row.maker_user_id,
      checker_user_id: row.checker_user_id || null,
      checker_decision_notes: row.checker_decision_notes || null,
      created_at: new Date(row.created_at).toISOString(),
      decided_at: row.decided_at ? new Date(row.decided_at).toISOString() : null,
    };
  }
}
