// =============================================================================
// Immutable Double-Entry Financial Ledger Service
// Enforces: Balanced journal debits/credits, idempotency, and audit traceability
// Database Target: PostgreSQL 16
// Currency Standard: 64-bit BigInt Paise
// =============================================================================

import { DatabaseClient } from '../../db/client';
import { StructuredLogger } from '@/lib/infra/structured-logger';

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type Direction = 'DEBIT' | 'CREDIT';

export interface JournalLineDraft {
  accountCode: string;
  direction: Direction;
  amountPaise: bigint;
  participantId?: bigint;
}

export interface JournalEntryDraft {
  transactionUuid: string;
  idempotencyKey: string;
  sourceEventType: string;
  sourceEventRef: string;
  description: string;
  lines: JournalLineDraft[];
  postedByUserId?: bigint;
  fineractTransactionId?: bigint;
  /** Accounting date (YYYY-MM-DD, Indian business date). Defaults to the database's current date. */
  entryDate?: string;
  /** SANDBOX or PRODUCTION (Phase 65G). */
  environment?: 'SANDBOX' | 'PRODUCTION';
}

export interface PostedJournalEntry {
  id: bigint;
  transactionUuid: string;
  idempotencyKey: string;
  sourceEventType: string;
  sourceEventRef: string;
  description: string;
  totalAmountPaise: bigint;
  isReversed: boolean;
  createdAt: Date;
}

export interface TrialBalanceRow {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  totalDebitsPaise: bigint;
  totalCreditsPaise: bigint;
  netBalancePaise: bigint;
}

export class LedgerService {
  /**
   * Posts an atomic, balanced journal entry.
   * Throws if Debits !== Credits or if any line has non-positive amount.
   */
  public static async postJournalEntry(
    draft: JournalEntryDraft,
    client: DatabaseClient,
    options?: { inTransaction?: boolean }
  ): Promise<PostedJournalEntry> {
    // 1. Invariant Validation: Balanced Debits & Credits
    let totalDebits = 0n;
    let totalCredits = 0n;

    for (const line of draft.lines) {
      if (line.amountPaise <= 0n) {
        throw new Error(`Invalid line amount: ${line.amountPaise}. Line amounts must be strictly positive.`);
      }
      if (line.direction === 'DEBIT') {
        totalDebits += line.amountPaise;
      } else if (line.direction === 'CREDIT') {
        totalCredits += line.amountPaise;
      } else {
        throw new Error(`Invalid direction: ${line.direction}`);
      }
    }

    if (totalDebits !== totalCredits) {
      throw new Error(
        `Critical Double-Entry Balance Violation! Total Debits (${totalDebits} paise) !== Total Credits (${totalCredits} paise).`
      );
    }

    if (totalDebits === 0n) {
      throw new Error('Journal entry must contain at least one positive debit/credit leg.');
    }

    // 2. Check Idempotency
    const existing = await client.query<{ id: string; transaction_uuid: string }>(
      'SELECT id, transaction_uuid FROM journal_entries WHERE idempotency_key = $1;',
      [draft.idempotencyKey]
    );

    if (existing.rows.length > 0) {
      StructuredLogger.info(`Idempotent journal replay for key: ${draft.idempotencyKey}`);
      const entryRes = await client.query(
        'SELECT * FROM journal_entries WHERE id = $1;',
        [existing.rows[0].id]
      );
      return this.mapRowToEntry(entryRes.rows[0]);
    }

    // 3. Insert Journal Entry & Lines in a Transaction
    const manageTx = !options?.inTransaction;
    if (manageTx) {
      if (client.exec) {
        await client.exec('BEGIN;');
      } else {
        await client.query('BEGIN;');
      }
    }

    try {
      const entryRes = await client.query<{ id: string }>(
        `INSERT INTO journal_entries (
          transaction_uuid, idempotency_key, source_event_type, source_event_ref,
          description, total_amount_paise, posted_by_user_id, fineract_transaction_id,
          entry_date, environment
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, CURRENT_DATE), $10)
        RETURNING id;`,
        [
          draft.transactionUuid,
          draft.idempotencyKey,
          draft.sourceEventType,
          draft.sourceEventRef,
          draft.description,
          totalDebits.toString(),
          draft.postedByUserId || null,
          draft.fineractTransactionId || null,
          draft.entryDate || null,
          draft.environment || null,
        ]
      );

      const entryId = BigInt(entryRes.rows[0].id);

      for (const line of draft.lines) {
        await client.query(
          `INSERT INTO journal_lines (
            entry_id, account_code, direction, amount_paise, participant_id
          ) VALUES ($1, $2, $3, $4, $5);`,
          [
            entryId.toString(),
            line.accountCode,
            line.direction,
            line.amountPaise.toString(),
            line.participantId ? line.participantId.toString() : null,
          ]
        );
      }

      if (manageTx) {
        if (client.exec) {
          await client.exec('COMMIT;');
        } else {
          await client.query('COMMIT;');
        }
      }

      return {
        id: entryId,
        transactionUuid: draft.transactionUuid,
        idempotencyKey: draft.idempotencyKey,
        sourceEventType: draft.sourceEventType,
        sourceEventRef: draft.sourceEventRef,
        description: draft.description,
        totalAmountPaise: totalDebits,
        isReversed: false,
        createdAt: new Date(),
      };
    } catch (err) {
      if (manageTx) {
        if (client.exec) {
          await client.exec('ROLLBACK;');
        } else {
          await client.query('ROLLBACK;');
        }
      }
      throw err;
    }
  }

  /**
   * Generates a Trial Balance across all active ledger accounts
   * Validates: Sum of Total Debits === Sum of Total Credits
   */
  public static async generateTrialBalance(client: DatabaseClient): Promise<{
    rows: TrialBalanceRow[];
    totalDebitsPaise: bigint;
    totalCreditsPaise: bigint;
    isBalanced: boolean;
  }> {
    const res = await client.query<any>(`
      SELECT 
        a.account_code,
        a.account_name,
        a.account_type,
        COALESCE(SUM(CASE WHEN l.direction = 'DEBIT' THEN l.amount_paise ELSE 0 END), 0) AS total_debits,
        COALESCE(SUM(CASE WHEN l.direction = 'CREDIT' THEN l.amount_paise ELSE 0 END), 0) AS total_credits
      FROM ledger_accounts a
      LEFT JOIN journal_lines l ON a.account_code = l.account_code
      GROUP BY a.account_code, a.account_name, a.account_type
      ORDER BY a.account_code ASC;
    `);

    let globalDebits = 0n;
    let globalCredits = 0n;

    const rows: TrialBalanceRow[] = res.rows.map(r => {
      const debits = BigInt(r.total_debits);
      const credits = BigInt(r.total_credits);
      globalDebits += debits;
      globalCredits += credits;

      // Net balance calculation based on normal account balance nature:
      // ASSET & EXPENSE normal balance = Debits - Credits
      // LIABILITY, EQUITY & REVENUE normal balance = Credits - Debits
      let netBalance = 0n;
      if (r.account_type === 'ASSET' || r.account_type === 'EXPENSE') {
        netBalance = debits - credits;
      } else {
        netBalance = credits - debits;
      }

      return {
        accountCode: r.account_code,
        accountName: r.account_name,
        accountType: r.account_type,
        totalDebitsPaise: debits,
        totalCreditsPaise: credits,
        netBalancePaise: netBalance,
      };
    });

    return {
      rows,
      totalDebitsPaise: globalDebits,
      totalCreditsPaise: globalCredits,
      isBalanced: globalDebits === globalCredits,
    };
  }

  private static mapRowToEntry(row: any): PostedJournalEntry {
    return {
      id: BigInt(row.id),
      transactionUuid: row.transaction_uuid,
      idempotencyKey: row.idempotency_key,
      sourceEventType: row.source_event_type,
      sourceEventRef: row.source_event_ref,
      description: row.description,
      totalAmountPaise: BigInt(row.total_amount_paise),
      isReversed: Boolean(row.is_reversed),
      createdAt: new Date(row.created_at),
    };
  }
}
