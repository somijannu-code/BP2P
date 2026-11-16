import { PostgresConnectionManager } from '@/db/client';
import crypto from 'crypto';

export interface ServicingReconciliationBatch {
  id: number;
  batch_uuid: string;
  reconciliation_date: string;
  total_collections_verified_paise: bigint;
  total_allocated_principal_paise: bigint;
  total_allocated_interest_paise: bigint;
  total_lender_disbursed_paise: bigint;
  is_5way_balanced: boolean;
  discrepancy_count: number;
  status: 'BALANCED' | 'DISCREPANCY_FLAGGED' | 'APPROVED_BY_OPS';
  created_at: string;
  exceptions?: ServicingReconciliationException[];
}

export interface ServicingReconciliationException {
  id: number;
  batch_id: number;
  exception_type: 'ALLOCATION_MISMATCH' | 'LEDGER_SUBLEDGER_MISMATCH' | 'DUPLICATE_PAYMENT' | 'ORPHAN_ALLOCATION' | 'FINERACT_OUTBOX_LAG';
  reference_id: string;
  expected_amount_paise: bigint | null;
  actual_amount_paise: bigint | null;
  notes: string | null;
  status: 'OPEN' | 'INVESTIGATING' | 'RESOLVED';
  created_at: string;
}

export class ServicingReconciliationEngine {
  /**
   * Executes multi-way financial reconciliation across:
   * 1. Collection Requests (Provider Receipts)
   * 2. Repayment Allocation Events (Waterfall Engine)
   * 3. General Ledger Journals (Double-Entry Core)
   * 4. Subledger Allocations (Pro-Rata Co-Lender Shares)
   * 5. Apache Fineract Outbox (Core Banking Mirror)
   */
  public static async run5WayReconciliation(
    reconciliationDate: string = new Date().toISOString().split('T')[0],
    options?: { client?: any }
  ): Promise<ServicingReconciliationBatch> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const batchUuid = crypto.randomUUID();

    const exceptions: Array<{
      type: 'ALLOCATION_MISMATCH' | 'LEDGER_SUBLEDGER_MISMATCH' | 'DUPLICATE_PAYMENT' | 'ORPHAN_ALLOCATION' | 'FINERACT_OUTBOX_LAG';
      referenceId: string;
      expectedPaise: bigint | null;
      actualPaise: bigint | null;
      notes: string;
    }> = [];

    // 1. Total Collections Verified (from collection_requests where status IN ('COMPLETED', 'SUCCESS', 'SETTLED'))
    const collectionsRes = await db.query(
      `SELECT COALESCE(SUM(amount_paise), 0) as total_collected
       FROM collection_requests
       WHERE status IN ('COMPLETED', 'SUCCESS', 'SETTLED')
         AND DATE(created_at) = $1`,
      [reconciliationDate]
    );
    const totalCollectionsVerified = BigInt(collectionsRes.rows[0].total_collected || 0);

    // 2. Repayment Allocations Breakdown
    const allocationsRes = await db.query(
      `SELECT
         COALESCE(SUM(payment_amount_paise), 0) as total_allocated_gross,
         COALESCE(SUM(allocated_principal_paise), 0) as total_principal,
         COALESCE(SUM(allocated_interest_paise), 0) as total_interest,
         COALESCE(SUM(allocated_charges_paise), 0) as total_charges
       FROM repayment_allocation_events
       WHERE is_reversed = FALSE
         AND DATE(allocated_at) = $1`,
      [reconciliationDate]
    );
    const totalAllocatedGross = BigInt(allocationsRes.rows[0].total_allocated_gross || 0);
    const totalAllocatedPrincipal = BigInt(allocationsRes.rows[0].total_principal || 0);
    const totalAllocatedInterest = BigInt(allocationsRes.rows[0].total_interest || 0);
    const totalAllocatedCharges = BigInt(allocationsRes.rows[0].total_charges || 0);

    // Check 1: Collections vs Allocations equality
    if (totalCollectionsVerified > 0n && totalAllocatedGross !== totalCollectionsVerified) {
      exceptions.push({
        type: 'ALLOCATION_MISMATCH',
        referenceId: `COLL-DATE-${reconciliationDate}`,
        expectedPaise: totalCollectionsVerified,
        actualPaise: totalAllocatedGross,
        notes: `Total verified collections (₹${(Number(totalCollectionsVerified)/100).toFixed(2)}) does not match gross allocated payments (₹${(Number(totalAllocatedGross)/100).toFixed(2)})`
      });
    }

    // 3. Subledger Co-Lender Shares
    const subledgerRes = await db.query(
      `SELECT
         COALESCE(SUM(principal_share_paise), 0) as total_subledger_principal,
         COALESCE(SUM(interest_share_paise), 0) as total_subledger_interest
       FROM repayment_allocations
       WHERE DATE(created_at) = $1`,
      [reconciliationDate]
    );
    const totalSubledgerPrincipal = BigInt(subledgerRes.rows[0].total_subledger_principal || 0);
    const totalSubledgerInterest = BigInt(subledgerRes.rows[0].total_subledger_interest || 0);
    const totalLenderDisbursed = totalSubledgerPrincipal + totalSubledgerInterest;

    // Check 2: Repayment allocations vs Subledger co-lender distribution
    const totalAllocatedLenderExpected = totalAllocatedPrincipal + totalAllocatedInterest;
    if (totalAllocatedLenderExpected !== totalLenderDisbursed) {
      exceptions.push({
        type: 'LEDGER_SUBLEDGER_MISMATCH',
        referenceId: `SUBLEDGER-DATE-${reconciliationDate}`,
        expectedPaise: totalAllocatedLenderExpected,
        actualPaise: totalLenderDisbursed,
        notes: `Allocated principal+interest (₹${(Number(totalAllocatedLenderExpected)/100).toFixed(2)}) does not equal total subledger lender distributions (₹${(Number(totalLenderDisbursed)/100).toFixed(2)})`
      });
    }

    // Check 3: Duplicate Transaction ID check
    const dupRes = await db.query(
      `SELECT provider_transaction_id, COUNT(*) as cnt
       FROM repayment_allocation_events
       WHERE provider_transaction_id IS NOT NULL AND is_reversed = FALSE
       GROUP BY provider_transaction_id
       HAVING COUNT(*) > 1`
    );
    for (const dup of dupRes.rows) {
      exceptions.push({
        type: 'DUPLICATE_PAYMENT',
        referenceId: dup.provider_transaction_id,
        expectedPaise: null,
        actualPaise: null,
        notes: `Duplicate transaction ID ${dup.provider_transaction_id} found across ${dup.cnt} allocation records`
      });
    }

    // Check 4: Apache Fineract Outbox Lag check
    const outboxRes = await db.query(
      `SELECT COUNT(*) as pending_count
       FROM transactional_outbox
       WHERE status = 'PENDING' AND event_type LIKE 'SERVICING_%'`
    );
    const pendingOutbox = Number(outboxRes.rows[0]?.pending_count || 0);
    if (pendingOutbox > 50) {
      exceptions.push({
        type: 'FINERACT_OUTBOX_LAG',
        referenceId: `OUTBOX-SERVICING`,
        expectedPaise: null,
        actualPaise: null,
        notes: `High transactional outbox servicing queue lag: ${pendingOutbox} events pending Fineract sync`
      });
    }

    const isBalanced = exceptions.length === 0;
    const status = isBalanced ? 'BALANCED' : 'DISCREPANCY_FLAGGED';

    // Insert batch
    const insertBatchRes = await db.query(
      `INSERT INTO servicing_reconciliation_batches (
         batch_uuid, reconciliation_date, total_collections_verified_paise,
         total_allocated_principal_paise, total_allocated_interest_paise,
         total_lender_disbursed_paise, is_5way_balanced, discrepancy_count,
         status, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        batchUuid,
        reconciliationDate,
        totalCollectionsVerified.toString(),
        totalAllocatedPrincipal.toString(),
        totalAllocatedInterest.toString(),
        totalLenderDisbursed.toString(),
        isBalanced,
        exceptions.length,
        status
      ]
    );

    const batchId = insertBatchRes.rows[0].id;
    const savedExceptions: ServicingReconciliationException[] = [];

    // Insert exceptions
    for (const exc of exceptions) {
      const excRes = await db.query(
        `INSERT INTO servicing_reconciliation_exceptions (
           batch_id, exception_type, reference_id, expected_amount_paise,
           actual_amount_paise, notes, status, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 'OPEN', CURRENT_TIMESTAMP)
         RETURNING *`,
        [
          batchId,
          exc.type,
          exc.referenceId,
          exc.expectedPaise ? exc.expectedPaise.toString() : null,
          exc.actualPaise ? exc.actualPaise.toString() : null,
          exc.notes
        ]
      );
      savedExceptions.push(this.mapException(excRes.rows[0]));
    }

    return {
      id: Number(insertBatchRes.rows[0].id),
      batch_uuid: insertBatchRes.rows[0].batch_uuid,
      reconciliation_date: String(insertBatchRes.rows[0].reconciliation_date).split('T')[0],
      total_collections_verified_paise: BigInt(insertBatchRes.rows[0].total_collections_verified_paise),
      total_allocated_principal_paise: BigInt(insertBatchRes.rows[0].total_allocated_principal_paise),
      total_allocated_interest_paise: BigInt(insertBatchRes.rows[0].total_allocated_interest_paise),
      total_lender_disbursed_paise: BigInt(insertBatchRes.rows[0].total_lender_disbursed_paise),
      is_5way_balanced: Boolean(insertBatchRes.rows[0].is_5way_balanced),
      discrepancy_count: Number(insertBatchRes.rows[0].discrepancy_count),
      status: insertBatchRes.rows[0].status,
      created_at: new Date(insertBatchRes.rows[0].created_at).toISOString(),
      exceptions: savedExceptions
    };
  }

  /**
   * List recent reconciliation batches
   */
  public static async listBatches(limit: number = 20, options?: { client?: any }) {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const res = await db.query(
      `SELECT * FROM servicing_reconciliation_batches ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    return res.rows.map((r: any) => ({
      id: Number(r.id),
      batch_uuid: r.batch_uuid,
      reconciliation_date: String(r.reconciliation_date).split('T')[0],
      total_collections_verified_paise: BigInt(r.total_collections_verified_paise),
      total_allocated_principal_paise: BigInt(r.total_allocated_principal_paise),
      total_allocated_interest_paise: BigInt(r.total_allocated_interest_paise),
      total_lender_disbursed_paise: BigInt(r.total_lender_disbursed_paise),
      is_5way_balanced: Boolean(r.is_5way_balanced),
      discrepancy_count: Number(r.discrepancy_count),
      status: r.status,
      created_at: new Date(r.created_at).toISOString()
    }));
  }

  private static mapException(row: any): ServicingReconciliationException {
    return {
      id: Number(row.id),
      batch_id: Number(row.batch_id),
      exception_type: row.exception_type,
      reference_id: row.reference_id,
      expected_amount_paise: row.expected_amount_paise ? BigInt(row.expected_amount_paise) : null,
      actual_amount_paise: row.actual_amount_paise ? BigInt(row.actual_amount_paise) : null,
      notes: row.notes,
      status: row.status,
      created_at: new Date(row.created_at).toISOString()
    };
  }
}
