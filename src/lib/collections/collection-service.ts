// =============================================================================
// Borrower repayment collection and payout to lenders (Phase 65J).
//   pay (borrower's own explicit action, from their verified bank account)
//     → credit to the Borrowers' Escrow (COLLECTION account) → applied to the instalment and split
//       pro rata across lenders (existing servicing engine, same transaction) → GL Dr 1002 / Cr 2010
//   distribute (operations checker, or the daily job) → one escrow transfer per lender share to the
//       lender's verified bank account → GL Dr 2010 / Cr 1002 → collection DISTRIBUTED
// RBI: Borrowers' Escrow funds go only to the respective lenders and must clear within T+1.
// Sandbox: simulated. Production: blocked (no live collection or escrow adapter).
// =============================================================================

import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import crypto from 'crypto';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { SandboxEscrowProvider } from '@/lib/escrow/sandbox-provider';
import { maskAccountNumber } from '@/lib/escrow/mask';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { RepaymentService } from '@/lib/servicing/repayment-service';
import { addDays, dateStr } from '@/lib/funding/payin-service';
import { postCollectionReceived, postLenderRepaymentPaid } from '@/lib/accounting/escrow-postings';

export const SANDBOX_COLLECTION_MARKER = 'SIMULATED_BORROWER_REPAYMENT — NO REAL MONEY MOVED';
const CHECKERS = new Set(['OPERATIONS_CHECKER', 'ADMIN']);
const isLive = () => FinancialExecutionGate.getEnvironment() === 'production';

async function tx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

/**
 * Phase 75: a payment on a written-off loan is a recovery. It is paid to the lenders through the usual
 * path (attributions → payouts); here each lender's share is also recorded against the write-off so
 * their recorded loss and the published losses borne by lenders go down by what was recovered.
 * Before migration 064 the table does not exist and nothing is recorded.
 */
async function recordWriteOffRecovery(c: DatabaseClient, coll: any, paymentEventId: string, receivedOn: string) {
  const ok = (await c.query(`SELECT to_regclass('public.p2p_write_off_recoveries') IS NOT NULL AS ok;`)).rows[0]?.ok === true;
  if (!ok) return;
  const wo = (await c.query(`SELECT id FROM p2p_loan_write_offs WHERE agreement_id = $1 AND status = 'WRITTEN_OFF' ORDER BY id DESC LIMIT 1;`, [coll.agreement_id])).rows[0];
  if (!wo) return;
  const shares = (await c.query(
    `SELECT id, lender_id, principal_share_paise, interest_share_paise FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1 ORDER BY id;`,
    [paymentEventId])).rows;
  for (const sh of shares) {
    if (BigInt(sh.principal_share_paise) + BigInt(sh.interest_share_paise) <= 0n) continue;
    await c.query(
      `INSERT INTO p2p_write_off_recoveries (write_off_id, agreement_id, lender_id, collection_id, attribution_id, principal_paise, interest_paise, received_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (attribution_id) DO NOTHING;`,
      [wo.id, coll.agreement_id, sh.lender_id, coll.id, sh.id, sh.principal_share_paise, sh.interest_share_paise, receivedOn]);
  }
}

export async function verifiedBank(c: DatabaseClient, participantId: string) {
  const b = (await c.query(
    `SELECT input_identifier_masked, normalized_result FROM verification_cases
      WHERE participant_id = $1 AND verification_type = 'BANK_ACCOUNT' AND status = 'VERIFIED' ORDER BY updated_at DESC LIMIT 1;`, [participantId])).rows[0];
  const nr = typeof b?.normalized_result === 'string' ? JSON.parse(b.normalized_result) : b?.normalized_result || {};
  const ifsc = String(nr.ifscCode || '').toUpperCase();
  if (!b || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return null;
  return { masked: maskAccountNumber(b.input_identifier_masked), ifsc };
}

export class CollectionService {
  /**
   * The borrower pays their own instalment: the full outstanding amount, or a part of it (Phase 65 C:
   * amountPaise, 1 ≤ amount ≤ outstanding; overpayment refused). The servicing engine applies interest
   * first, then principal, and splits the payment across lenders exactly.
   */
  static async pay(p: { installmentId: string; borrowerParticipantId: string; authUserId: number; idempotencyKey: string; amountPaise?: string }) {
    if (!/^[A-Za-z0-9:_-]{8,128}$/.test(p.idempotencyKey || '')) throw new Error('INVALID_IDEMPOTENCY_KEY: 8–128 characters [A-Za-z0-9:_-] required.');
    if (p.amountPaise !== undefined && (!/^\d{1,15}$/.test(String(p.amountPaise)) || BigInt(p.amountPaise) <= 0n)) {
      throw new Error('INVALID_AMOUNT: amountPaise must be a whole number of paise greater than zero.');
    }
    if (isLive()) {
      FinancialExecutionGate.assertOperationAllowed('COLLECTION');
      throw new Error('LIVE_COLLECTION_NOT_CONFIGURED: no licensed collection (eNACH / virtual account) adapter is configured; live repayment collection is blocked.');
    }
    const paid = await tx(async (c) => {
      const dup = (await c.query(`SELECT * FROM p2p_borrower_collections WHERE idempotency_key = $1;`, [p.idempotencyKey])).rows[0];
      if (dup) {
        if (String(dup.borrower_id) !== String(p.borrowerParticipantId) || String(dup.installment_id) !== String(p.installmentId)
          || (p.amountPaise !== undefined && String(dup.amount_paise) !== String(BigInt(p.amountPaise)))) throw new Error('IDEMPOTENCY_KEY_REUSED: key already used.');
        return { collection: dup, isExisting: true };
      }
      const inst = (await c.query(
        `SELECT i.*, s.agreement_id, a.borrower_id, a.status AS agreement_status FROM p2p_repayment_installments i
           JOIN p2p_repayment_schedules s ON s.id = i.schedule_id JOIN p2p_loan_agreements a ON a.id = s.agreement_id
          WHERE i.id = $1 FOR UPDATE OF i;`, [p.installmentId])).rows[0];
      // Another borrower's instalment is reported as not found (no enumeration).
      if (!inst || String(inst.borrower_id) !== String(p.borrowerParticipantId)) throw new Error(`INSTALLMENT_NOT_FOUND: ${p.installmentId}`);
      if (inst.agreement_status !== 'DISBURSED') throw new Error('LOAN_NOT_ACTIVE: repayments can be made only on a disbursed loan.');
      const outstanding = BigInt(inst.outstanding_total_paise);
      if (outstanding <= 0n || ['PAID', 'WAIVED', 'CANCELLED'].includes(inst.status)) throw new Error(`NOTHING_DUE: instalment is '${inst.status}' with nothing outstanding.`);
      const amount = p.amountPaise === undefined ? outstanding : BigInt(p.amountPaise);
      if (amount > outstanding) {
        throw new Error(`AMOUNT_EXCEEDS_OUTSTANDING: ${amount} paise is more than the ${outstanding} paise outstanding on this instalment; overpayments are not accepted.`);
      }
      const acct = (await c.query(`SELECT id FROM escrow_provider_accounts WHERE account_type = 'COLLECTION' AND is_active = TRUE ORDER BY id LIMIT 1;`)).rows[0];
      if (!acct) throw new Error('ESCROW_ACCOUNT_NOT_CONFIGURED: no active Borrowers\' (collection) escrow account.');
      const bank = await verifiedBank(c, p.borrowerParticipantId);
      if (!bank) throw new Error('BORROWER_BANK_NOT_VERIFIED: repayments must come from your own verified bank account.');

      const today = istBusinessDate();
      const utr = `SBXCOLL${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const applied = await RepaymentService.recordSimulatedPayment({
        agreementId: BigInt(inst.agreement_id), installmentId: BigInt(inst.id), amountPaise: amount, paymentDate: today,
        paymentReference: utr, idempotencyKey: `coll-${p.idempotencyKey}`.slice(0, 128), actorUserId: BigInt(p.authUserId), actorRole: 'SYSTEM',
        notes: 'Borrower repayment received in the Borrowers\' Escrow Account (sandbox simulated bank credit)',
      }, c, { inTransaction: true });
      const coll = (await c.query(
        `INSERT INTO p2p_borrower_collections (agreement_id, installment_id, borrower_id, escrow_account_id, amount_paise, status, source_account_masked, source_ifsc,
            receipt_utr, received_on, must_clear_by, payment_event_id, payer_auth_user_id, idempotency_key, mode, simulation_marker)
         VALUES ($1, $2, $3, $4, $5, 'RECEIVED', $6, $7, $8, $9, $10, $11, $12, $13, 'SANDBOX', $14) RETURNING *;`,
        [inst.agreement_id, inst.id, p.borrowerParticipantId, acct.id, amount.toString(), bank.masked, bank.ifsc, utr, today, addDays(today, 1),
         applied.paymentEvent.id.toString(), p.authUserId, p.idempotencyKey, SANDBOX_COLLECTION_MARKER])).rows[0];
      const shares = (await c.query(`SELECT id, attribution_uuid, lender_id, total_attributed_paise FROM p2p_lender_repayment_attributions WHERE payment_event_id = $1 ORDER BY id;`,
        [applied.paymentEvent.id.toString()])).rows;
      await postCollectionReceived(c, coll, shares);
      await recordWriteOffRecovery(c, coll, applied.paymentEvent.id.toString(), today);
      for (const s of shares) {
        if (BigInt(s.total_attributed_paise) <= 0n) continue;
        await c.query(`INSERT INTO p2p_collection_payouts (collection_id, attribution_id, lender_id, amount_paise, status) VALUES ($1, $2, $3, $4, 'PENDING');`,
          [coll.id, s.id, s.lender_id, s.total_attributed_paise]);
      }
      return { collection: coll, isExisting: false };
    });
    if (!paid.isExisting) await LifecycleHooks.collectionReceived(paid.collection.id);
    return paid;
  }

  /**
   * Pay each lender's share out of the Borrowers' Escrow. Idempotent per share: a retry re-asks the bank with
   * the same key, so an UNKNOWN transfer later settled by reconciliation completes here.
   */
  static async distribute(p: { collectionId?: string; actorUserId?: number; actorRole?: string } = {}) {
    if (p.actorRole !== undefined && !CHECKERS.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot distribute repayments. Checker role required.`);
    const db = await PostgresConnectionManager.getClient();
    const ids = p.collectionId
      ? [p.collectionId]
      : (await db.query(`SELECT id FROM p2p_borrower_collections WHERE status IN ('RECEIVED', 'DISTRIBUTING') ORDER BY id;`)).rows.map((r: any) => String(r.id));
    const summary = { collections: 0, paid: 0, failed: 0, unknown: 0, missingBank: 0, distributed: 0 };
    for (const id of ids) {
      const exists = (await db.query(`SELECT status FROM p2p_borrower_collections WHERE id = $1;`, [id])).rows[0];
      if (!exists) throw new Error(`COLLECTION_NOT_FOUND: ${id}`);
      if (exists.status === 'DISTRIBUTED') continue;
      if (isLive()) {
        FinancialExecutionGate.assertOperationAllowed('ESCROW_TRANSFER');
        throw new Error('LIVE_ESCROW_ADAPTER_NOT_CONFIGURED: lender payouts require a licensed escrow adapter; none is configured.');
      }
      summary.collections++;
      const payouts = (await db.query(`SELECT id FROM p2p_collection_payouts WHERE collection_id = $1 AND status IN ('PENDING', 'UNKNOWN') ORDER BY id;`, [id])).rows;
      for (const row of payouts) {
        await tx(async (c) => {
          const po = (await c.query(
            `SELECT p.*, a.attribution_uuid, col.escrow_account_id FROM p2p_collection_payouts p
               JOIN p2p_lender_repayment_attributions a ON a.id = p.attribution_id JOIN p2p_borrower_collections col ON col.id = p.collection_id
              WHERE p.id = $1 FOR UPDATE OF p;`, [row.id])).rows[0];
          if (!po || !['PENDING', 'UNKNOWN'].includes(po.status)) return;
          const bank = await verifiedBank(c, String(po.lender_id));
          if (!bank) {
            summary.missingBank++;
            await c.query(`UPDATE p2p_collection_payouts SET last_error = 'LENDER_BANK_NOT_VERIFIED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [po.id]);
            return;
          }
          const t = await new SandboxEscrowProvider().initiateTransfer({
            transferType: 'LENDER_REPAYMENT_PAYOUT', sourceAccountId: BigInt(po.escrow_account_id), beneficiaryName: `LENDER-${po.lender_id}`,
            beneficiaryAccount: bank.masked, beneficiaryIfsc: bank.ifsc, amountPaise: BigInt(po.amount_paise),
            idempotencyKey: `coll-pay-${po.attribution_uuid}`, notes: SANDBOX_COLLECTION_MARKER,
          });
          if (t.status === 'SUCCESS') {
            const paid = (await c.query(
              `UPDATE p2p_collection_payouts SET status = 'PAID', beneficiary_account_masked = $2, escrow_request_uuid = $3, utr_number = $4, paid_on = $5, last_error = NULL,
                  updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`, [po.id, bank.masked, t.requestUuid, t.utrNumber || null, istBusinessDate()])).rows[0];
            await postLenderRepaymentPaid(c, paid, po.attribution_uuid);
            summary.paid++;
          } else {
            const st = t.status === 'FAILED' ? 'FAILED' : 'UNKNOWN';
            await c.query(`UPDATE p2p_collection_payouts SET status = $2, beneficiary_account_masked = $3, escrow_request_uuid = $4, last_error = $5, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
              [po.id, st, bank.masked, t.requestUuid, (t.failureReason || t.status).slice(0, 300)]);
            if (st === 'FAILED') summary.failed++; else summary.unknown++;
          }
        });
      }
      await tx(async (c) => {
        const col = (await c.query(`SELECT * FROM p2p_borrower_collections WHERE id = $1 FOR UPDATE;`, [id])).rows[0];
        const open = (await c.query(`SELECT COUNT(*)::int AS n FROM p2p_collection_payouts WHERE collection_id = $1 AND status <> 'PAID';`, [id])).rows[0].n;
        const next = open === 0 ? 'DISTRIBUTED' : 'DISTRIBUTING';
        if (col.status !== next) {
          await c.query(`UPDATE p2p_borrower_collections SET status = $2, distributed_on = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [id, next, next === 'DISTRIBUTED' ? istBusinessDate() : null]);
        }
        if (next === 'DISTRIBUTED') summary.distributed++;
      });
    }
    await LifecycleHooks.payoutsPaid(ids);
    return summary;
  }

  /** Collections still holding money in the Borrowers' Escrow past their T+1 date. */
  static async t1Breaches(asOf = istBusinessDate()) {
    const db = await PostgresConnectionManager.getClient();
    return (await db.query(`SELECT COUNT(*)::int AS n FROM p2p_borrower_collections WHERE status <> 'DISTRIBUTED' AND must_clear_by < $1;`, [asOf])).rows[0].n as number;
  }

  static async listForBorrower(borrowerParticipantId: string) {
    const db = await PostgresConnectionManager.getClient();
    return (await db.query(
      `SELECT id, agreement_id, installment_id, amount_paise, status, source_account_masked, receipt_utr,
              to_char(received_on, 'YYYY-MM-DD') AS received_on, to_char(distributed_on, 'YYYY-MM-DD') AS distributed_on, simulation_marker
         FROM p2p_borrower_collections WHERE borrower_id = $1 ORDER BY id DESC LIMIT 100;`, [borrowerParticipantId])).rows;
  }

  static async get(id: string) {
    const db = await PostgresConnectionManager.getClient();
    const collection = (await db.query(`SELECT * FROM p2p_borrower_collections WHERE id = $1;`, [id])).rows[0];
    if (!collection) return null;
    const payouts = (await db.query(`SELECT id, lender_id, amount_paise, status, beneficiary_account_masked, utr_number, paid_on, last_error FROM p2p_collection_payouts WHERE collection_id = $1 ORDER BY id;`, [id])).rows;
    return { collection: { ...collection, received_on: dateStr(collection.received_on) }, payouts };
  }
}
