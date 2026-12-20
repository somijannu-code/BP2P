// =============================================================================
// Phase 74: daily LISTING_EXPIRY job. A published listing stays open for lenders until its funding
// deadline (marketplace_listings.expires_at, set from the draft servicing policy when it is
// published). Listings past the deadline that are not fully funded move to EXPIRED and their open
// lender commitments lapse (EXPIRED). Model A is unchanged: nothing is re-allocated to any other
// listing, and no lender is moved anywhere automatically.
//
// Money: lenders are asked to pay in only after a loan is fully funded and its agreement is signed,
// so an unfunded listing holds no lender money and there is nothing to refund. As a safeguard the
// job never expires a listing that already has a live loan agreement, a live loan-formation
// evaluation or any lender pay-in; those are reported as skipped for staff to look at (any
// refunds there follow the existing T+1 pay-in sweep).
//
// One run per Indian business date (scheduled_job_runs), each listing in its own transaction with a
// row lock, and notifications are sent only after each transaction commits.
// =============================================================================
import os from 'os';
import { PostgresConnectionManager } from '@/db/client';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import { hasPhase74Schema } from '@/lib/pricing/servicing-policy';

export const LISTING_EXPIRY_JOB = 'LISTING_EXPIRY';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_LISTING_STATUSES = ['ACTIVE', 'PAUSED', 'FUNDING_IN_PROGRESS'];
const OPEN_COMMITMENT_STATUSES = ['DRAFT', 'PENDING_CONFIRMATION', 'COMMITTED'];
const LIVE_AGREEMENT_EXCLUDED = ['CANCELLED', 'EXPIRED', 'INVALIDATED', 'REJECTED', 'SUPERSEDED'];

export interface ListingExpirySummary {
  candidates: number;
  expired: number;
  commitmentsLapsed: number;
  skipped: Array<{ listingId: string; reason: string }>;
}

async function inTx<T>(client: any, fn: (c: any) => Promise<T>): Promise<T> {
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

type ExpireOutcome =
  | { status: 'EXPIRED'; listingId: string; lapsed: string[] }
  | { status: 'SKIPPED'; listingId: string; reason: string }
  | { status: 'NOT_DUE'; listingId: string };

/** Expire one listing if it is still open, past its deadline and not fully funded. */
export async function expireListingIfDue(listingId: string, now: Date = new Date()): Promise<ExpireOutcome> {
  const db = await PostgresConnectionManager.getClient();
  const withExpiredAt = await hasPhase74Schema(db);
  const outcome = await inTx(db, async (tx: any): Promise<ExpireOutcome> => {
    const l = (await tx.query(
      `SELECT id, loan_request_id, status, expires_at, target_principal_paise, funded_principal_paise
         FROM marketplace_listings WHERE id = $1 FOR UPDATE;`,
      [listingId]
    )).rows[0];
    if (!l || !OPEN_LISTING_STATUSES.includes(String(l.status)) || !l.expires_at || new Date(l.expires_at).getTime() > now.getTime()) {
      return { status: 'NOT_DUE', listingId };
    }
    if (BigInt(l.funded_principal_paise || 0) >= BigInt(l.target_principal_paise || 0) && BigInt(l.target_principal_paise || 0) > 0n) {
      return { status: 'SKIPPED', listingId, reason: 'Fully funded; waiting for the loan to be formed.' };
    }
    const agreement = (await tx.query(
      `SELECT COUNT(*)::int AS n FROM p2p_loan_agreements WHERE marketplace_listing_id = $1 AND status <> ALL($2::text[]);`,
      [listingId, LIVE_AGREEMENT_EXCLUDED]
    )).rows[0];
    if (Number(agreement?.n || 0) > 0) return { status: 'SKIPPED', listingId, reason: 'A loan agreement exists for this listing.' };
    const formation = (await tx.query(
      `SELECT COUNT(*)::int AS n FROM loan_formation_readiness_evaluations
        WHERE marketplace_listing_id = $1 AND readiness_status IN ('EVALUATING', 'FORMATION_READY');`,
      [listingId]
    )).rows[0];
    if (Number(formation?.n || 0) > 0) return { status: 'SKIPPED', listingId, reason: 'Loan formation is in progress for this listing.' };
    const payins = (await tx.query(
      `SELECT COUNT(*)::int AS n FROM p2p_lender_payins p
         JOIN lender_commitments c ON c.id = p.commitment_id
        WHERE c.marketplace_listing_id = $1;`,
      [listingId]
    )).rows[0];
    if (Number(payins?.n || 0) > 0) return { status: 'SKIPPED', listingId, reason: 'Lender money has been paid in; staff must review.' };

    const lapsed = (await tx.query(
      `UPDATE lender_commitments
          SET status = 'EXPIRED', updated_at = CURRENT_TIMESTAMP
        WHERE marketplace_listing_id = $1 AND status = ANY($2::text[])
        RETURNING id, commitment_uuid, status;`,
      [listingId, OPEN_COMMITMENT_STATUSES]
    )).rows;
    // The commitment rows are returned after the update, so the previous status is recorded generically.
    for (const c of lapsed) {
      await tx.query(
        `INSERT INTO lender_commitment_lifecycle_events (commitment_id, commitment_uuid, from_status, to_status, actor_user_id, actor_role, event_reason, metadata)
         VALUES ($1, $2, NULL, 'EXPIRED', NULL, 'SYSTEM', $3, $4);`,
        [c.id, c.commitment_uuid, 'Listing funding window closed before the loan was fully funded.', JSON.stringify({ job: LISTING_EXPIRY_JOB, listingId })]
      );
    }
    await tx.query(
      withExpiredAt
        ? `UPDATE marketplace_listings SET status = 'EXPIRED', expired_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`
        : `UPDATE marketplace_listings SET status = 'EXPIRED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
      withExpiredAt ? [listingId, now.toISOString()] : [listingId]
    );
    await tx.query(
      `INSERT INTO listing_state_history (listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason)
       VALUES ($1, $2, $3, 'EXPIRED', 'SYSTEM_CRON', $4, $5);`,
      [listingId, l.loan_request_id, l.status, LISTING_EXPIRY_JOB, `Funding window closed; ${lapsed.length} open commitment(s) lapsed. No lender money was held.`]
    );
    return { status: 'EXPIRED', listingId, lapsed: lapsed.map((c: any) => String(c.id)) };
  });
  if (outcome.status === 'EXPIRED') await LifecycleHooks.listingExpired(listingId, outcome.lapsed);
  return outcome;
}

/** Expire every due listing. Safe to call repeatedly; does not claim a run (the job wrapper does). */
export async function expireDueListings(now: Date = new Date()): Promise<ListingExpirySummary> {
  const db = await PostgresConnectionManager.getClient();
  const due = (await db.query(
    `SELECT id FROM marketplace_listings
      WHERE status = ANY($1::text[]) AND expires_at IS NOT NULL AND expires_at <= $2
      ORDER BY expires_at ASC, id ASC LIMIT 500;`,
    [OPEN_LISTING_STATUSES, now.toISOString()]
  )).rows;
  const summary: ListingExpirySummary = { candidates: due.length, expired: 0, commitmentsLapsed: 0, skipped: [] };
  for (const r of due) {
    const o = await expireListingIfDue(String(r.id), now);
    if (o.status === 'EXPIRED') { summary.expired++; summary.commitmentsLapsed += o.lapsed.length; }
    else if (o.status === 'SKIPPED') summary.skipped.push({ listingId: o.listingId, reason: o.reason });
  }
  return summary;
}

export async function runListingExpiryJob(opts: { businessDate?: string; host?: string; now?: Date } = {}) {
  const today = istBusinessDate(new Date());
  const businessDate = opts.businessDate || today;
  if (!DATE_RE.test(businessDate) || Number.isNaN(Date.parse(`${businessDate}T00:00:00Z`))) {
    throw new Error(`INVALID_BUSINESS_DATE: '${businessDate}' is not a YYYY-MM-DD date.`);
  }
  if (businessDate > today) throw new Error(`FUTURE_BUSINESS_DATE_REFUSED: ${businessDate} is after today's Indian business date ${today}.`);
  const host = (opts.host || os.hostname()).slice(0, 128);
  const db = await PostgresConnectionManager.getClient();
  const claim = await db.query<any>(
    `INSERT INTO scheduled_job_runs (job_name, business_date, status, host)
     VALUES ($1, $2, 'RUNNING', $3)
     ON CONFLICT (job_name, business_date) DO UPDATE
       SET status = 'RUNNING', attempt = scheduled_job_runs.attempt + 1, host = EXCLUDED.host,
           started_at = CURRENT_TIMESTAMP, finished_at = NULL, error_message = NULL
       WHERE scheduled_job_runs.status = 'FAILED'
     RETURNING id, attempt;`,
    [LISTING_EXPIRY_JOB, businessDate, host]
  );
  if (claim.rows.length === 0) {
    const existing = (await db.query<any>(`SELECT status FROM scheduled_job_runs WHERE job_name = $1 AND business_date = $2;`, [LISTING_EXPIRY_JOB, businessDate])).rows[0];
    return { outcome: existing?.status === 'SUCCEEDED' ? 'ALREADY_SUCCEEDED' : 'IN_PROGRESS_ELSEWHERE', businessDate };
  }
  const runId = claim.rows[0].id;
  try {
    const summary = await expireDueListings(opts.now || new Date());
    await db.query(`UPDATE scheduled_job_runs SET status = 'SUCCEEDED', finished_at = CURRENT_TIMESTAMP, result_summary = $2::jsonb WHERE id = $1;`, [runId, JSON.stringify(summary)]);
    return { outcome: 'SUCCEEDED', businessDate, attempt: Number(claim.rows[0].attempt), summary };
  } catch (err: any) {
    const message = String(err?.message || err).slice(0, 500);
    await db.query(`UPDATE scheduled_job_runs SET status = 'FAILED', finished_at = CURRENT_TIMESTAMP, error_message = $2 WHERE id = $1;`, [runId, message]);
    return { outcome: 'FAILED', businessDate, error: message };
  }
}
