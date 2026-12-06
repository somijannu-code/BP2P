// =============================================================================
// Sandbox Trustee Escrow Provider Adapter & Simulator
// Simulates: ICICI Trusteeship Services Limited Dual Escrow API
// Enforces: Server-Side Financial Execution Gate & Idempotency
// =============================================================================

import { 
  IEscrowProvider, EscrowAccountInfo, EscrowTransferInstruction, 
  EscrowTransferResult, EscrowStatementLine, ReconciliationBatchSummary 
} from './types';
import { FinancialExecutionGate } from '../safety/execution-gate';
import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import crypto from 'crypto';
import { maskAccountNumber } from './mask';

export class SandboxEscrowProvider implements IEscrowProvider {
  private client?: DatabaseClient;

  constructor(client?: DatabaseClient) {
    this.client = client;
  }

  private async getDb(): Promise<DatabaseClient> {
    if (this.client) return this.client;
    return PostgresConnectionManager.getClient();
  }

  /**
   * Retrieves escrow account information (Disbursement or Collection Escrow)
   */
  public async getAccountInfo(accountUuid: string): Promise<EscrowAccountInfo> {
    const db = await this.getDb();
    const res = await db.query(
      `SELECT * FROM escrow_provider_accounts WHERE account_uuid = $1 OR account_number = $1;`,
      [accountUuid]
    );

    if (res.rows.length === 0) {
      // Return default deterministic sandbox profile if not yet seeded
      const isColl = accountUuid.includes('COLL');
      return {
        id: '1',
        accountUuid: accountUuid,
        accountNumber: isColl ? '999000333444' : '999000111222',
        ifscCode: 'ICIC0000011',
        trusteeName: 'ICICI Trusteeship Services Limited',
        bankName: 'ICICI Bank Limited',
        accountType: isColl ? 'COLLECTION' : 'DISBURSEMENT',
        reportedBalancePaise: 5000000000n, // ₹5,00,00,000 sandbox float
        currency: 'INR',
        isActive: true,
      };
    }

    const row = res.rows[0];
    return {
      id: row.id.toString(),
      accountUuid: row.account_uuid,
      accountNumber: row.account_number,
      ifscCode: row.ifsc_code,
      trusteeName: row.trustee_name,
      bankName: row.bank_name,
      accountType: row.account_type,
      reportedBalancePaise: BigInt(row.reported_balance_paise),
      currency: row.currency,
      isActive: row.is_active,
    };
  }

  /**
   * Initiates a transfer instruction in sandbox mode.
   * Asserts that live execution is locked if invoked in production context.
   */
  public async initiateTransfer(instruction: EscrowTransferInstruction): Promise<EscrowTransferResult> {
    // 1. Strict Server-Side Financial Safety Gate Check
    if (FinancialExecutionGate.getEnvironment() === 'production') {
      FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
    }

    const db = await this.getDb();

    // 2. Idempotency Check: Verify if idempotencyKey has already been processed
    const existing = await db.query(
      `SELECT * FROM escrow_transfer_requests WHERE idempotency_key = $1;`,
      [instruction.idempotencyKey]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      return {
        requestUuid: row.request_uuid,
        status: row.status,
        utrNumber: row.utr_number,
        providerReference: row.provider_reference,
        failureReason: row.failure_reason,
        environment: row.environment,
        executedAt: row.updated_at.toISOString(),
      };
    }

    // 3. Validation Rules
    const requestUuid = crypto.randomUUID();
    const isSyntheticFailure = instruction.beneficiaryIfsc === 'FAIL0000000' || instruction.amountPaise <= 0n;
    const isSyntheticUnknown = instruction.beneficiaryIfsc === 'UNKN0000000';

    const status = isSyntheticFailure ? 'FAILED' : isSyntheticUnknown ? 'UNKNOWN' : 'SUCCESS';
    const utrNumber = isSyntheticFailure ? undefined : `ICICR5202611${Math.floor(10000000 + Math.random() * 90000000)}`;
    const providerReference = `ICICI-ESC-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const failureReason = isSyntheticFailure ? 'BENEFICIARY_ACCOUNT_INVALID_OR_DORMANT' : undefined;

    // 4. Record Escrow Transfer Request in Audit Table
    await db.query(
      `INSERT INTO escrow_transfer_requests (
        request_uuid, transfer_type, source_escrow_account_id,
        beneficiary_name, beneficiary_account, beneficiary_ifsc,
        amount_paise, status, utr_number, provider_reference,
        failure_reason, idempotency_key, environment
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'sandbox');`,
      [
        requestUuid,
        instruction.transferType,
        instruction.sourceAccountId.toString(),
        instruction.beneficiaryName,
        maskAccountNumber(instruction.beneficiaryAccount), // never persist a full account number
        instruction.beneficiaryIfsc,
        instruction.amountPaise.toString(),
        status,
        utrNumber || null,
        providerReference,
        failureReason || null,
        instruction.idempotencyKey,
      ]
    );

    return {
      requestUuid,
      status,
      utrNumber,
      providerReference,
      failureReason,
      environment: 'sandbox',
      executedAt: new Date().toISOString(),
    };
  }

  /**
   * Inquires provider transaction status by requestUuid
   */
  public async getTransactionStatus(requestUuid: string): Promise<EscrowTransferResult> {
    const db = await this.getDb();
    const res = await db.query(
      `SELECT * FROM escrow_transfer_requests WHERE request_uuid = $1;`,
      [requestUuid]
    );

    if (res.rows.length === 0) {
      throw new Error(`Escrow transfer request '${requestUuid}' not found.`);
    }

    const row = res.rows[0];
    return {
      requestUuid: row.request_uuid,
      status: row.status,
      utrNumber: row.utr_number,
      providerReference: row.provider_reference,
      failureReason: row.failure_reason,
      environment: row.environment,
      executedAt: row.updated_at.toISOString(),
    };
  }

  /**
   * Fetches simulated statement lines for account reconciliation
   */
  public async fetchStatement(accountUuid: string, date: string): Promise<EscrowStatementLine[]> {
    const db = await this.getDb();
    const res = await db.query(
      `SELECT esl.* FROM escrow_statement_lines esl
       JOIN escrow_provider_accounts epa ON esl.escrow_account_id = epa.id
       WHERE (epa.account_uuid = $1 OR epa.account_number = $1)
         AND esl.statement_date = $2
       ORDER BY esl.transaction_date ASC;`,
      [accountUuid, date]
    );

    return res.rows.map((r: any) => ({
      id: r.id.toString(),
      statementDate: r.statement_date,
      transactionDate: r.transaction_date,
      valueDate: r.value_date,
      narration: r.narration,
      refNumber: r.ref_number,
      debitPaise: BigInt(r.debit_paise),
      creditPaise: BigInt(r.credit_paise),
      balancePaise: BigInt(r.balance_paise),
      isReconciled: r.is_reconciled,
    }));
  }

  /**
   * Executes reconciliation for a daily batch
   */
  public async reconcileDailyBatch(reconciliationDate: string): Promise<ReconciliationBatchSummary> {
    const { EscrowReconciliationEngine } = require('./reconciliation');
    const engine = new EscrowReconciliationEngine(this.client);
    return engine.runDailyReconciliation(reconciliationDate);
  }
}
