// =============================================================================
// Lender pay-in to the Lenders' Escrow Account (Phase 65D).
//   openFundingCall (operations maker, agreement PRE_DISBURSEMENT_READY)
//     → each lender pays exactly their own commitment by an explicit action (Model A)
//     → funding call FUNDED → disbursement consumes those pay-ins (ALLOCATED)
//   T+1 rule (RBI, amended 16 Aug 2024): a pay-in received on day T that is not disbursed by the
//   end of T+1 is returned to the lender's own verified bank account (sweep).
// Sandbox: receipts and refunds are SIMULATED (no real money). Production: blocked — no live
// collection or escrow adapter exists; FinancialExecutionGate must also allow it.
// Only masked account numbers are used or stored.
// =============================================================================

import { assertAgreementPartiesAllowed, assertNewBusinessAllowed } from '@/lib/compliance/account-blocks';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import crypto from 'crypto';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { SandboxEscrowProvider } from '@/lib/escrow/sandbox-provider';
import { resolvePayoutAccount } from '@/lib/banking/payout-account';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { indiaDate } from '@/lib/time/india-date';
import { postPayinReceived, postPayinRefunded } from '@/lib/accounting/escrow-postings';

export const SANDBOX_PAYIN_MARKER = 'SIMULATED_LENDER_PAYIN — NO REAL MONEY MOVED';
const MAKER_ROLES = new Set(['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
}
/** A DATE column as its calendar day. Never toISOString(): on a server set to Indian time that is the day before. */
export function dateStr(v: unknown): string {
  return indiaDate(v) ?? '';
}
const isLive = () => FinancialExecutionGate.getEnvironment() === 'production';

async function tx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if ((client as any).withTransaction) return (client as any).withTransaction(fn);
  await client.query('BEGIN;');
  try {
    const r = await fn(client);
    await client.query('COMMIT;');
    return r;
  } catch (e) {
    await client.query('ROLLBACK;');
    throw e;
  }
}

async function event(c: DatabaseClient, callId: string, payinId: string | null, type: string, from: string | null, to: string | null,
  actor: string | number | null, role: string | null, notes?: string) {
  await c.query(
    `INSERT INTO p2p_lender_payin_events (funding_call_id, payin_id, event_type, from_status, to_status, actor_user_id, actor_role, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
    [callId, payinId, type, from, to, actor === null ? null : String(actor), role, notes ? notes.slice(0, 1000) : null]
  );
}

/**
 * Funding readiness for an agreement: a FUNDED call whose pay-ins are all RECEIVED, still inside
 * their T+1 window on `asOf`, and exactly match the lenders' participations. Throws otherwise.
 */
export async function assertAgreementFunded(c: DatabaseClient, agreementId: string, participations: Array<{ commitment_id: any; committed_amount_paise: any }>, asOf: string, lock = false) {
  const call = (await c.query(`SELECT * FROM p2p_funding_calls WHERE agreement_id = $1 AND status IN ('OPEN', 'FUNDED') ORDER BY id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''};`, [agreementId])).rows[0];
  if (!call || call.status !== 'FUNDED') {
    throw new Error(`FUNDING_NOT_RECEIVED: lenders' funds have not all been received in the Lenders' Escrow Account (funding call ${call ? call.status : 'not opened'}).`);
  }
  const payins = (await c.query(`SELECT * FROM p2p_lender_payins WHERE funding_call_id = $1 ORDER BY id${lock ? ' FOR UPDATE' : ''};`, [call.id])).rows;
  const byCommitment = new Map(payins.map((p: any) => [String(p.commitment_id), p]));
  for (const part of participations) {
    const p: any = byCommitment.get(String(part.commitment_id));
    if (!p || p.status !== 'RECEIVED' || BigInt(p.amount_paise) !== BigInt(part.committed_amount_paise)) {
      throw new Error(`FUNDING_NOT_RECEIVED: pay-in for commitment ${part.commitment_id} is ${p ? p.status : 'missing'} or does not match the commitment.`);
    }
    if (dateStr(p.must_clear_by) < asOf) {
      throw new Error(`PAYIN_T1_EXPIRED: pay-in ${p.id} was due to clear by ${dateStr(p.must_clear_by)}; it must be refunded, not disbursed.`);
    }
  }
  if (payins.length !== participations.length) throw new Error('FUNDING_NOT_RECEIVED: pay-ins do not match the lender participations.');
  return { call, payins };
}

export class LenderPayinService {
  static async openFundingCall(p: { agreementId: string; actorUserId: number; actorRole: string }) {
    if (!MAKER_ROLES.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot open funding calls.`);
    const opened = await tx(async (c) => {
      const ag = (await c.query(`SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`, [p.agreementId])).rows[0];
      if (!ag) throw new Error(`AGREEMENT_NOT_FOUND: agreement ${p.agreementId} does not exist.`);
      const existing = (await c.query(`SELECT * FROM p2p_funding_calls WHERE agreement_id = $1 AND status IN ('OPEN', 'FUNDED', 'CONSUMED');`, [p.agreementId])).rows[0];
      if (existing) return { fundingCall: existing, isExisting: true };
      if (ag.status !== 'PRE_DISBURSEMENT_READY' || ag.is_pre_disbursement_ready !== true) {
        throw new Error(`AGREEMENT_NOT_READY: agreement is '${ag.status}'; it must be PRE_DISBURSEMENT_READY.`);
      }
      const version = (await c.query(`SELECT id FROM p2p_loan_agreement_versions WHERE agreement_id = $1 AND status = 'ACTIVE' ORDER BY version_number DESC LIMIT 1;`, [p.agreementId])).rows[0];
      if (!version) throw new Error('ACTIVE_VERSION_NOT_FOUND: agreement has no active version.');
      const parts = (await c.query(`SELECT lender_id, commitment_id, committed_amount_paise FROM p2p_loan_agreement_lender_participations WHERE agreement_version_id = $1 ORDER BY id;`, [version.id])).rows;
      const principal = BigInt(ag.principal_amount_paise);
      const total = parts.reduce((a: bigint, r: any) => a + BigInt(r.committed_amount_paise), 0n);
      if (parts.length === 0 || total !== principal) throw new Error(`LENDER_FUNDING_MISMATCH: lender commitments total ${total} paise but principal is ${principal} paise.`);

      const live = isLive();
      const today = istBusinessDate();
      const call = (await c.query(
        `INSERT INTO p2p_funding_calls (agreement_id, status, total_amount_paise, pay_by_date, opened_by_user_id, opened_by_role, mode, simulation_marker)
         VALUES ($1, 'OPEN', $2, $3, $4, $5, $6, $7) RETURNING *;`,
        [p.agreementId, principal.toString(), addDays(today, 1), p.actorUserId, p.actorRole, live ? 'PRODUCTION' : 'SANDBOX', live ? null : SANDBOX_PAYIN_MARKER]
      )).rows[0];
      for (const r of parts) {
        await c.query(
          `INSERT INTO p2p_lender_payins (funding_call_id, agreement_id, lender_id, commitment_id, amount_paise, status, simulation_marker)
           VALUES ($1, $2, $3, $4, $5, 'AWAITING_FUNDS', $6);`,
          [call.id, p.agreementId, r.lender_id, r.commitment_id, r.committed_amount_paise, live ? null : SANDBOX_PAYIN_MARKER]
        );
      }
      await event(c, call.id, null, 'FUNDING_CALL_OPENED', null, 'OPEN', p.actorUserId, p.actorRole, `pay by ${dateStr(call.pay_by_date)}; ${parts.length} lender(s)`);
      return { fundingCall: call, isExisting: false };
    });
    if (!opened.isExisting) await LifecycleHooks.fundingCallOpened(opened.fundingCall.id);
    return opened;
  }

  /** The lender's own explicit payment of their own pay-in. Sandbox: simulated receipt. Live: blocked. */
  static async pay(p: { payinId: string; lenderParticipantId: string; authUserId: number; idempotencyKey?: string }) {
    if (p.idempotencyKey !== undefined && !/^[A-Za-z0-9:_-]{8,128}$/.test(p.idempotencyKey)) {
      throw new Error('INVALID_IDEMPOTENCY_KEY: 8–128 characters [A-Za-z0-9:_-] required.');
    }
    return tx(async (c) => {
      const pi = (await c.query(`SELECT * FROM p2p_lender_payins WHERE id = $1 FOR UPDATE;`, [p.payinId])).rows[0];
      // Another lender's pay-in is reported as not found (no enumeration).
      if (!pi || String(pi.lender_id) !== String(p.lenderParticipantId)) throw new Error(`PAYIN_NOT_FOUND: ${p.payinId}`);
      if (pi.status === 'RECEIVED' || pi.status === 'ALLOCATED') return { payin: pi, isExisting: true };
      if (pi.status !== 'AWAITING_FUNDS') throw new Error(`INVALID_PAYIN_STATE: pay-in is '${pi.status}'.`);
      const call = (await c.query(`SELECT * FROM p2p_funding_calls WHERE id = $1 FOR UPDATE;`, [pi.funding_call_id])).rows[0];
      // Money is not taken for a loan that cannot be paid out while a party is blocked.
      await assertNewBusinessAllowed(c, { participantId: pi.lender_id });
      await assertAgreementPartiesAllowed(c, String(call.agreement_id), 'OTHER_CUSTOMER');
      const today = istBusinessDate();
      if (call.status !== 'OPEN' || dateStr(call.pay_by_date) < today) throw new Error(`PAYIN_WINDOW_CLOSED: funding call is '${call.status}' (pay by ${dateStr(call.pay_by_date)}).`);

      if (isLive() || call.mode === 'PRODUCTION') {
        FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
        throw new Error('LIVE_PAYIN_COLLECTION_NOT_CONFIGURED: no licensed bank collection (virtual account) adapter is configured; live pay-in is blocked.');
      }
      // RBI: lender funds may come only from the lender's own bank account — the verified one.
      const bank = await resolvePayoutAccount(c, pi.lender_id);
      if (!bank) throw new Error('LENDER_BANK_NOT_VERIFIED: pay-in must come from your own verified bank account; verify it first.');

      const utr = `SBXPAYIN${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const up = (await c.query(
        `UPDATE p2p_lender_payins SET status = 'RECEIVED', source_account_masked = $2, source_ifsc = $3, payer_auth_user_id = $4,
            receipt_utr = $5, received_on = $6, must_clear_by = $7, idempotency_key = COALESCE($8, idempotency_key), updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *;`,
        [pi.id, bank.masked, bank.ifsc, p.authUserId, utr, today, addDays(today, 1), p.idempotencyKey || null]
      )).rows[0];
      await postPayinReceived(c, up, p.authUserId); // GL: Dr Escrow 1 / Cr lender payable (same transaction)
      await event(c, call.id, pi.id, 'PAYIN_RECEIVED', 'AWAITING_FUNDS', 'RECEIVED', p.authUserId, 'LENDER', `${SANDBOX_PAYIN_MARKER}; clear by ${addDays(today, 1)}`);
      const pending = (await c.query(`SELECT COUNT(*)::int AS n FROM p2p_lender_payins WHERE funding_call_id = $1 AND status <> 'RECEIVED';`, [call.id])).rows[0].n;
      if (pending === 0) {
        await c.query(`UPDATE p2p_funding_calls SET status = 'FUNDED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [call.id]);
        await event(c, call.id, null, 'FUNDING_CALL_FUNDED', 'OPEN', 'FUNDED', null, 'SYSTEM', 'all lender pay-ins received');
      }
      return { payin: up, isExisting: false };
    });
  }

  static async listForLender(lenderParticipantId: string) {
    const db = await PostgresConnectionManager.getClient();
    return (await db.query(
      `SELECT p.id, p.payin_uuid, p.agreement_id, p.commitment_id, p.amount_paise, p.status, p.source_account_masked, p.receipt_utr,
              p.received_on, p.must_clear_by, p.refunded_on, p.refund_utr, p.simulation_marker, f.pay_by_date, f.status AS funding_call_status
         FROM p2p_lender_payins p JOIN p2p_funding_calls f ON f.id = p.funding_call_id
        WHERE p.lender_id = $1 ORDER BY p.id DESC LIMIT 200;`,
      [lenderParticipantId]
    )).rows;
  }

  static async getFundingCall(id: string) {
    const db = await PostgresConnectionManager.getClient();
    const call = (await db.query(`SELECT * FROM p2p_funding_calls WHERE id = $1;`, [id])).rows[0];
    if (!call) return null;
    const payins = (await db.query(
      `SELECT id, lender_id, commitment_id, amount_paise, status, source_account_masked, received_on, must_clear_by, allocated_disbursement_id, refunded_on
         FROM p2p_lender_payins WHERE funding_call_id = $1 ORDER BY id;`, [id])).rows;
    const events = (await db.query(`SELECT payin_id, event_type, from_status, to_status, actor_role, created_at FROM p2p_lender_payin_events WHERE funding_call_id = $1 ORDER BY id;`, [id])).rows;
    return { fundingCall: call, payins, events };
  }

  /**
   * T+1 sweep (run daily ~17:30 IST, before bank cut-off). For `asOf`:
   *  - funding calls past their pay-by date expire; unpaid pay-ins expire;
   *  - any RECEIVED pay-in whose T+1 deadline is today or earlier, or whose call has expired, is
   *    refunded to the lender's own verified account in use that day, and its call is cancelled (a loan is never
   *    disbursed partially funded).
   * Late refunds (asOf beyond the deadline) are still made and reported as T+1 breaches.
   */
  static async sweep(opts: { asOf?: string } = {}) {
    const today = istBusinessDate();
    const asOf = opts.asOf || today;
    if (!DATE_RE.test(asOf) || Number.isNaN(Date.parse(`${asOf}T00:00:00Z`))) throw new Error(`INVALID_BUSINESS_DATE: '${asOf}'.`);
    if (asOf > today) throw new Error(`FUTURE_BUSINESS_DATE_REFUSED: ${asOf} is after today's Indian business date ${today}.`);
    const summary = { callsExpired: 0, callsCancelled: 0, payinsExpired: 0, refunded: 0, refundFailures: 0, t1Breaches: 0, blockedByTransferInFlight: 0 };

    // 1. Close calls that can no longer be funded.
    const closing = (await (await PostgresConnectionManager.getClient()).query(
      `SELECT DISTINCT f.id, f.status, f.pay_by_date FROM p2p_funding_calls f
         LEFT JOIN p2p_lender_payins p ON p.funding_call_id = f.id AND p.status = 'RECEIVED'
        WHERE (f.status = 'OPEN' AND f.pay_by_date < $1) OR (f.status IN ('OPEN', 'FUNDED') AND p.must_clear_by <= $1)
        ORDER BY f.id;`, [asOf])).rows;
    for (const f of closing) {
      await tx(async (c) => {
        const call = (await c.query(`SELECT * FROM p2p_funding_calls WHERE id = $1 FOR UPDATE;`, [f.id])).rows[0];
        if (!['OPEN', 'FUNDED'].includes(call.status)) return;
        // Never refund lenders while a disbursement transfer for this loan may have reached the borrower
        // (status UNKNOWN / in progress): that could pay out the same money twice. Reconcile first.
        const inFlight = (await c.query(
          `SELECT 1 FROM p2p_disbursements d JOIN escrow_transfer_requests t ON t.request_uuid = d.escrow_request_uuid
            WHERE d.agreement_id = $1 AND d.status = 'APPROVED' AND t.status IN ('UNKNOWN', 'PROCESSING', 'SUBMITTED', 'PENDING', 'CREATED') LIMIT 1;`,
          [call.agreement_id])).rows[0];
        if (inFlight) {
          summary.blockedByTransferInFlight++;
          await event(c, call.id, null, 'REFUND_HELD_TRANSFER_IN_FLIGHT', call.status, call.status, null, 'SYSTEM', 'disbursement transfer status unknown — reconcile before any refund');
          return;
        }
        const expired = call.status === 'OPEN' && dateStr(call.pay_by_date) < asOf;
        const to = expired ? 'EXPIRED' : 'CANCELLED';
        const reason = expired ? 'pay-by date passed before all lenders paid' : 'T+1: received funds not disbursed in time';
        await c.query(`UPDATE p2p_funding_calls SET status = $2, closed_reason = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [call.id, to, reason]);
        await event(c, call.id, null, `FUNDING_CALL_${to}`, call.status, to, null, 'SYSTEM', reason);
        const unpaid = (await c.query(`UPDATE p2p_lender_payins SET status = 'EXPIRED', updated_at = CURRENT_TIMESTAMP WHERE funding_call_id = $1 AND status = 'AWAITING_FUNDS' RETURNING id;`, [call.id])).rows;
        for (const u of unpaid) await event(c, call.id, u.id, 'PAYIN_EXPIRED', 'AWAITING_FUNDS', 'EXPIRED', null, 'SYSTEM');
        summary.payinsExpired += unpaid.length;
        if (expired) summary.callsExpired++; else summary.callsCancelled++;
      });
    }

    // 2. Refund every RECEIVED pay-in of a closed call to the lender's own account.
    const toRefund = (await (await PostgresConnectionManager.getClient()).query(
      `SELECT p.id FROM p2p_lender_payins p JOIN p2p_funding_calls f ON f.id = p.funding_call_id
        WHERE p.status = 'RECEIVED' AND f.status IN ('EXPIRED', 'CANCELLED') ORDER BY p.id;`)).rows;
    if (toRefund.length > 0 && isLive()) {
      FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
      throw new Error('LIVE_ESCROW_ADAPTER_NOT_CONFIGURED: refunds require a licensed escrow adapter; none is configured.');
    }
    for (const r of toRefund) {
      await tx(async (c) => {
        const pi = (await c.query(`SELECT * FROM p2p_lender_payins WHERE id = $1 FOR UPDATE;`, [r.id])).rows[0];
        if (pi.status !== 'RECEIVED') return;
        const source = (await c.query(`SELECT id FROM escrow_provider_accounts WHERE account_type = 'DISBURSEMENT' AND is_active = TRUE ORDER BY id LIMIT 1;`)).rows[0];
        if (!source) throw new Error('ESCROW_ACCOUNT_NOT_CONFIGURED: no active Lenders\' escrow account.');
        // The lender's verified account in use today; if there is none any more, the verified account the money came from.
        const inUse = await resolvePayoutAccount(c, pi.lender_id);
        const to = inUse || (IFSC_RE.test(String(pi.source_ifsc || '')) && pi.source_account_masked ? { masked: String(pi.source_account_masked), ifsc: String(pi.source_ifsc) } : null);
        if (!to) {
          summary.refundFailures++;
          await event(c, pi.funding_call_id, pi.id, 'REFUND_FAILED', 'RECEIVED', 'RECEIVED', null, 'SYSTEM', 'no verified bank account for this lender');
          return;
        }
        const t = await new SandboxEscrowProvider().initiateTransfer({
          transferType: 'LENDER_CAPITAL_REFUND', sourceAccountId: BigInt(source.id),
          beneficiaryName: `LENDER-${pi.lender_id}`, beneficiaryAccount: to.masked, beneficiaryIfsc: to.ifsc,
          amountPaise: BigInt(pi.amount_paise), idempotencyKey: `payin-refund-${pi.payin_uuid}`, notes: SANDBOX_PAYIN_MARKER,
        });
        if (t.status !== 'SUCCESS') {
          summary.refundFailures++;
          await event(c, pi.funding_call_id, pi.id, t.status === 'FAILED' ? 'REFUND_FAILED' : 'REFUND_STATUS_UNKNOWN', 'RECEIVED', 'RECEIVED', null, 'SYSTEM', t.failureReason || 'reconcile before retry');
          return;
        }
        const late = asOf > dateStr(pi.must_clear_by);
        await c.query(
          `UPDATE p2p_lender_payins SET status = 'REFUNDED', refunded_on = $2, refund_escrow_request_uuid = $3, refund_utr = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [pi.id, asOf, t.requestUuid, t.utrNumber || null]
        );
        await postPayinRefunded(c, pi); // GL: Dr lender payable / Cr Escrow 1 (same transaction)
        await event(c, pi.funding_call_id, pi.id, late ? 'PAYIN_REFUNDED_T1_BREACH' : 'PAYIN_REFUNDED', 'RECEIVED', 'REFUNDED', null, 'SYSTEM',
          `${SANDBOX_PAYIN_MARKER}; due by ${dateStr(pi.must_clear_by)}, refunded ${asOf}`);
        summary.refunded++;
        if (late) summary.t1Breaches++;
      });
    }
    if (toRefund.length > 0) await LifecycleHooks.payinsRefunded(toRefund.map((r: any) => r.id));
    return { asOf, ...summary };
  }
}
