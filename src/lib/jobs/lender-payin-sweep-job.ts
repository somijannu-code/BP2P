// =============================================================================
// Escrow T+1 job (Phase 65D, extended 65J). Runs daily at ~17:30 IST (before bank cut-off):
//  - Lenders' Escrow: funds received on day T and not disbursed are returned to lenders within T+1;
//  - Borrowers' Escrow: repayments are paid out to lenders, and anything past T+1 is reported (RBI, Aug 2024).
// One claimed run per business date (scheduled_job_runs); the sweep itself is idempotent, and a
// FAILED or stale RUNNING run may be retried. Sandbox refunds are simulated; live refunds are blocked.
// =============================================================================

import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { LenderPayinService } from '@/lib/funding/payin-service';
import { CollectionService } from '@/lib/collections/collection-service';
import { istBusinessDate } from '@/lib/servicing/date-utils';

export const LENDER_PAYIN_SWEEP_JOB = 'LENDER_PAYIN_T1_SWEEP';
const STALE_RUNNING_MINUTES = 60;

export async function runLenderPayinSweepJob(opts: { businessDate?: string; host?: string } = {}) {
  const businessDate = opts.businessDate || istBusinessDate();
  const host = (opts.host || os.hostname()).slice(0, 128);
  const db = await PostgresConnectionManager.getClient();
  let claim = await db.query<{ id: string; attempt: number }>(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host) VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO NOTHING RETURNING id, attempt;`,
    [LENDER_PAYIN_SWEEP_JOB, businessDate, host]
  );
  if (claim.rows.length === 0) {
    const existing = (await db.query<{ status: string }>(`SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [LENDER_PAYIN_SWEEP_JOB, businessDate])).rows[0];
    if (existing?.status === 'SUCCEEDED') return { outcome: 'ALREADY_SUCCEEDED' as const, businessDate };
    claim = await db.query<{ id: string; attempt: number }>(
      `UPDATE scheduled_job_runs SET status = 'RUNNING', attempt = attempt + 1, host = $3, started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL
        WHERE job_name = $1 AND business_date = $2
          AND (status = 'FAILED' OR (status = 'RUNNING' AND started_at < CURRENT_TIMESTAMP - ($4 || ' minutes')::interval))
        RETURNING id, attempt;`,
      [LENDER_PAYIN_SWEEP_JOB, businessDate, host, String(STALE_RUNNING_MINUTES)]
    );
    if (claim.rows.length === 0) return { outcome: 'IN_PROGRESS_ELSEWHERE' as const, businessDate };
  }
  const runId = claim.rows[0].id;
  try {
    const payins = await LenderPayinService.sweep({ asOf: businessDate });
    // Phase 65J: pay out borrower repayments held in the Borrowers' Escrow, then check its T+1 rule.
    const payouts = await CollectionService.distribute();
    const collectionT1Breaches = await CollectionService.t1Breaches(businessDate);
    const summary = { ...payins, lenderPayouts: payouts, collectionT1Breaches };
    // Refund failures leave money in escrow: the run is FAILED so it is retried and alerted on.
    // Failed refunds or refunds held behind an in-flight transfer need same-day human action: FAILED alerts and allows retry.
    const payoutProblems = payouts.failed + payouts.unknown + payouts.missingBank;
    const status = summary.refundFailures > 0 || summary.blockedByTransferInFlight > 0 || payoutProblems > 0 || collectionT1Breaches > 0 ? 'FAILED' : 'SUCCEEDED';
    await db.query(
      `UPDATE scheduled_job_runs SET status = $2, finished_at = CURRENT_TIMESTAMP, result_summary = $3::jsonb, error_message = $4 WHERE id = $1;`,
      [runId, status, JSON.stringify(summary), status === 'FAILED' ? `refunds failed ${summary.refundFailures}, held ${summary.blockedByTransferInFlight}; lender payouts failed/unknown/no-bank ${payoutProblems}; Borrowers' Escrow T+1 breaches ${collectionT1Breaches} — act today` : null]
    );
    return { outcome: status as 'SUCCEEDED' | 'FAILED', businessDate, summary };
  } catch (err: any) {
    const message = String(err?.message || err).replace(/postgres(ql)?:\/\/\S+/gi, '<redacted>').slice(0, 1000);
    await db.query(`UPDATE scheduled_job_runs SET status = 'FAILED', finished_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1;`, [runId, message]);
    return { outcome: 'FAILED' as const, businessDate, error: message };
  }
}
