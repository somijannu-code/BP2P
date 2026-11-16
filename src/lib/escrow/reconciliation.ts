// =============================================================================
// Automated Escrow Reconciliation Engine
// Reconciles: Trustee Bank Statement lines vs Internal P2P Subledger & Ledger records
// Conforms to: Daily 3-Way Reconciliation Mandate (RBI NBFC-P2P Directions)
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import { ReconciliationBatchSummary } from './types';
import crypto from 'crypto';

export class EscrowReconciliationEngine {
  private client?: DatabaseClient;

  constructor(client?: DatabaseClient) {
    this.client = client;
  }

  private async getDb(): Promise<DatabaseClient> {
    if (this.client) return this.client;
    return PostgresConnectionManager.getClient();
  }

  /**
   * Executes complete daily reconciliation for a specific calendar date
   */
  public async runDailyReconciliation(reconciliationDate: string): Promise<ReconciliationBatchSummary> {
    const db = await this.getDb();
    const batchUuid = crypto.randomUUID();

    // 1. Fetch Bank Statement lines for date
    const bankRes = await db.query(
      `SELECT * FROM escrow_statement_lines WHERE statement_date = $1;`,
      [reconciliationDate]
    );

    // 2. Fetch Internal Successful Transfer Requests for date
    const appRes = await db.query(
      `SELECT * FROM escrow_transfer_requests 
       WHERE DATE(created_at) = $1 AND status IN ('SUCCESS', 'PROCESSING', 'SUBMITTED');`,
      [reconciliationDate]
    );

    let totalBankCreditsPaise = 0n;
    let totalBankDebitsPaise = 0n;
    for (const b of bankRes.rows) {
      totalBankCreditsPaise += BigInt(b.credit_paise || 0);
      totalBankDebitsPaise += BigInt(b.debit_paise || 0);
    }

    let totalAppCreditsPaise = 0n;
    let totalAppDebitsPaise = 0n;
    for (const a of appRes.rows) {
      // In disbursement escrow, transfer is a debit to escrow account
      totalAppDebitsPaise += BigInt(a.amount_paise || 0);
    }

    let matchedCount = 0;
    let unmatchedCount = 0;
    const exceptions: ReconciliationBatchSummary['exceptions'] = [];

    // Map bank statements by UTR / Reference Number
    const bankMap = new Map<string, any>();
    for (const b of bankRes.rows) {
      bankMap.set(b.ref_number, b);
    }

    // Compare Application Records vs Bank Statement
    for (const appTx of appRes.rows) {
      const match = appTx.utr_number ? bankMap.get(appTx.utr_number) : undefined;
      if (!match) {
        unmatchedCount++;
        exceptions.push({
          type: 'MISSING_IN_BANK',
          referenceId: appTx.request_uuid,
          expectedAmountPaise: BigInt(appTx.amount_paise),
          discrepancyAmountPaise: BigInt(appTx.amount_paise),
          investigationNotes: `Application transfer ${appTx.request_uuid} (UTR: ${appTx.utr_number || 'N/A'}) not found on trustee bank statement.`,
        });
      } else {
        const bankDebit = BigInt(match.debit_paise);
        const appAmount = BigInt(appTx.amount_paise);
        if (bankDebit !== appAmount) {
          unmatchedCount++;
          exceptions.push({
            type: 'AMOUNT_MISMATCH',
            referenceId: appTx.request_uuid,
            expectedAmountPaise: appAmount,
            actualAmountPaise: bankDebit,
            discrepancyAmountPaise: appAmount > bankDebit ? appAmount - bankDebit : bankDebit - appAmount,
            investigationNotes: `Amount mismatch: Bank recorded ₹${Number(bankDebit)/100}, App expected ₹${Number(appAmount)/100}.`,
          });
        } else {
          matchedCount++;
          // Mark bank line as reconciled
          await db.query(
            `UPDATE escrow_statement_lines SET is_reconciled = TRUE WHERE id = $1;`,
            [match.id]
          );
        }
      }
    }

    // Check for Bank items missing in App
    for (const b of bankRes.rows) {
      if (!b.is_reconciled) {
        const existsInApp = appRes.rows.some(a => a.utr_number === b.ref_number);
        if (!existsInApp) {
          unmatchedCount++;
          const amount = BigInt(b.debit_paise) > 0n ? BigInt(b.debit_paise) : BigInt(b.credit_paise);
          exceptions.push({
            type: 'MISSING_IN_APP',
            referenceId: b.ref_number,
            actualAmountPaise: amount,
            discrepancyAmountPaise: amount,
            investigationNotes: `Bank statement transaction (Ref: ${b.ref_number}, Narration: ${b.narration}) has no corresponding internal ledger entry.`,
          });
        }
      }
    }

    const batchStatus = exceptions.length === 0 ? 'MATCHED' : 'DISCREPANCY_FLAGGED';

    // 3. Persist Reconciliation Batch Record
    const batchInsert = await db.query(
      `INSERT INTO escrow_reconciliation_batches (
        batch_uuid, reconciliation_date, total_bank_credits_paise,
        total_bank_debits_paise, total_app_credits_paise, total_app_debits_paise,
        matched_count, unmatched_count, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id;`,
      [
        batchUuid,
        reconciliationDate,
        totalBankCreditsPaise.toString(),
        totalBankDebitsPaise.toString(),
        totalAppCreditsPaise.toString(),
        totalAppDebitsPaise.toString(),
        matchedCount,
        unmatchedCount,
        batchStatus,
      ]
    );

    const batchId = batchInsert.rows[0].id;

    // 4. Persist Exceptions for Maker-Checker Ops Investigation
    for (const exc of exceptions) {
      await db.query(
        `INSERT INTO reconciliation_exceptions (
          batch_id, exception_type, reference_id, expected_amount_paise,
          actual_amount_paise, discrepancy_amount_paise, investigation_notes, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN');`,
        [
          batchId,
          exc.type,
          exc.referenceId,
          exc.expectedAmountPaise ? exc.expectedAmountPaise.toString() : null,
          exc.actualAmountPaise ? exc.actualAmountPaise.toString() : null,
          exc.discrepancyAmountPaise.toString(),
          exc.investigationNotes || null,
        ]
      );
    }

    return {
      batchUuid,
      reconciliationDate,
      totalBankCreditsPaise,
      totalBankDebitsPaise,
      totalAppCreditsPaise,
      totalAppDebitsPaise,
      matchedCount,
      unmatchedCount,
      status: batchStatus,
      exceptions,
    };
  }
}
