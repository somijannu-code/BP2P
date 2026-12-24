// =============================================================================
// P2P loan disbursement (Phase 65C).
//   request (operations maker) → approve (independent checker) → execute → SETTLED
//   → agreement DISBURSED → repayment schedule anchored to the value date.
// Sandbox: the escrow transfer is SIMULATED through the sandbox escrow provider. Since Phase 65D
// every lender must first have paid their own commitment into the Lenders' Escrow Account (funding
// call FUNDED, each pay-in inside its T+1 window); execution consumes those exact pay-ins.
// Production: FinancialExecutionGate.assertOperationAllowed('DISBURSEMENT') must pass AND a live
// escrow adapter must exist — neither is true today, so live disbursement is impossible.
// Only the masked beneficiary account is used or stored here (never the full account number).
// =============================================================================

import { assertAgreementPartiesAllowed } from '@/lib/compliance/account-blocks';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';
import crypto from 'crypto';
import { indiaDate } from '@/lib/time/india-date';
import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { FinancialExecutionGate } from '@/lib/safety/execution-gate';
import { SandboxEscrowProvider } from '@/lib/escrow/sandbox-provider';
import { RepaymentScheduleService } from '@/lib/servicing/schedule-service';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { resolvePayoutAccount } from '@/lib/banking/payout-account';
import { assertAgreementFunded, dateStr } from '@/lib/funding/payin-service';
import { postDisbursementSettled } from '@/lib/accounting/escrow-postings';

export const SANDBOX_DISBURSEMENT_MARKER = 'SIMULATED_DISBURSEMENT — NO REAL MONEY MOVED';
const MAKER_ROLES = new Set(['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN']);
const CHECKER_ROLES = new Set(['OPERATIONS_CHECKER', 'ADMIN']);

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

async function event(c: DatabaseClient, id: string, type: string, from: string | null, to: string | null, actor: string | number | null, role: string | null, notes?: string) {
  await c.query(
    `INSERT INTO p2p_disbursement_events (disbursement_id, event_type, from_status, to_status, actor_user_id, actor_role, notes) VALUES ($1, $2, $3, $4, $5, $6, $7);`,
    [id, type, from, to, actor === null ? null : String(actor), role, notes ? notes.slice(0, 1000) : null]
  );
}

async function debitParts(c: DatabaseClient, disbursementId: string) {
  return (await c.query(`SELECT commitment_id, amount_paise AS committed_amount_paise FROM p2p_disbursement_lender_debits WHERE disbursement_id = $1 ORDER BY id;`, [disbursementId])).rows;
}

/**
 * The maker and checker agree to pay one named account. If the borrower's account in use has changed since
 * (Phase 89B: a change goes live after its waiting period), or there is none, the payment must not go out.
 */
async function assertPaysAccountInUse(c: DatabaseClient, d: any) {
  const bank = await resolvePayoutAccount(c, d.borrower_id);
  if (!bank) throw new Error('BORROWER_BANK_NOT_VERIFIED: the borrower has no verified bank account.');
  if (bank.masked.slice(0, 30) !== String(d.beneficiary_account_masked) || bank.ifsc !== String(d.beneficiary_ifsc)) {
    throw new Error('BORROWER_BANK_CHANGED: The borrower changed their bank account after this payment was requested. Cancel this payment and request it again so it goes to the account now in use.');
  }
}

export class DisbursementService {
  static async request(p: { agreementId: string; makerUserId: number; makerRole: string; notes?: string; idempotencyKey: string }) {
    if (!MAKER_ROLES.has(p.makerRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.makerRole}' cannot request disbursements.`);
    if (!/^[A-Za-z0-9:_-]{8,128}$/.test(p.idempotencyKey || '')) throw new Error('INVALID_IDEMPOTENCY_KEY: 8–128 characters [A-Za-z0-9:_-] required.');
    return tx(async (c) => {
      const dup = (await c.query(`SELECT * FROM p2p_disbursements WHERE idempotency_key = $1;`, [p.idempotencyKey])).rows[0];
      if (dup) {
        if (String(dup.agreement_id) !== String(p.agreementId)) throw new Error('IDEMPOTENCY_KEY_REUSED: key already used for another agreement.');
        return { disbursement: dup, isExisting: true };
      }
      const ag = (await c.query(`SELECT * FROM p2p_loan_agreements WHERE id = $1 FOR UPDATE;`, [p.agreementId])).rows[0];
      if (!ag) throw new Error(`AGREEMENT_NOT_FOUND: agreement ${p.agreementId} does not exist.`);
      if (ag.status !== 'PRE_DISBURSEMENT_READY' || ag.is_pre_disbursement_ready !== true) {
        throw new Error(`AGREEMENT_NOT_READY: agreement is '${ag.status}'; it must be PRE_DISBURSEMENT_READY.`);
      }
      await assertAgreementPartiesAllowed(c, p.agreementId, 'STAFF');
      const active = (await c.query(`SELECT id FROM p2p_disbursements WHERE agreement_id = $1 AND status IN ('REQUESTED', 'APPROVED', 'SETTLED');`, [p.agreementId])).rows[0];
      if (active) throw new Error('DISBURSEMENT_ALREADY_ACTIVE: this agreement already has an active disbursement.');

      const version = (await c.query(`SELECT id FROM p2p_loan_agreement_versions WHERE agreement_id = $1 AND status = 'ACTIVE' ORDER BY version_number DESC LIMIT 1;`, [p.agreementId])).rows[0];
      if (!version) throw new Error('ACTIVE_VERSION_NOT_FOUND: agreement has no active version.');
      const parts = (await c.query(
        `SELECT lender_id, commitment_id, committed_amount_paise FROM p2p_loan_agreement_lender_participations WHERE agreement_version_id = $1 ORDER BY id;`,
        [version.id]
      )).rows;
      const principal = BigInt(ag.principal_amount_paise);
      const committed = parts.reduce((a: bigint, r: any) => a + BigInt(r.committed_amount_paise), 0n);
      if (parts.length === 0 || committed !== principal) {
        throw new Error(`LENDER_FUNDING_MISMATCH: lender commitments total ${committed} paise but principal is ${principal} paise.`);
      }
      await assertAgreementFunded(c, p.agreementId, parts, istBusinessDate());
      const bank = await resolvePayoutAccount(c, ag.borrower_id);
      if (!bank) throw new Error('BORROWER_BANK_NOT_VERIFIED: the borrower has no verified bank account.');
      const fee = BigInt(ag.origination_fee_paise || 0);
      if (fee < 0n || fee >= principal) throw new Error('INVALID_FEE: origination fee must be ≥ 0 and below principal.');

      const live = FinancialExecutionGate.getEnvironment() === 'production';
      const ins = (await c.query(
        `INSERT INTO p2p_disbursements (agreement_id, borrower_id, principal_paise, fee_paise, net_amount_paise, status,
           beneficiary_account_masked, beneficiary_ifsc, maker_user_id, maker_notes, mode, simulation_marker, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, 'REQUESTED', $6, $7, $8, $9, $10, $11, $12) RETURNING *;`,
        [p.agreementId, ag.borrower_id, principal.toString(), fee.toString(), (principal - fee).toString(),
         bank.masked.slice(0, 30), bank.ifsc, p.makerUserId, p.notes || null,
         live ? 'PRODUCTION' : 'SANDBOX', live ? null : SANDBOX_DISBURSEMENT_MARKER, p.idempotencyKey]
      )).rows[0];
      for (const r of parts) {
        await c.query(
          `INSERT INTO p2p_disbursement_lender_debits (disbursement_id, lender_id, commitment_id, amount_paise, funding_status) VALUES ($1, $2, $3, $4, 'PENDING');`,
          [ins.id, r.lender_id, r.commitment_id, r.committed_amount_paise]
        );
      }
      await event(c, ins.id, 'REQUESTED', null, 'REQUESTED', p.makerUserId, p.makerRole, p.notes);
      return { disbursement: ins, isExisting: false };
    });
  }

  static async approve(p: { disbursementId: string; checkerUserId: number; checkerRole: string; notes: string }) {
    if (!CHECKER_ROLES.has(p.checkerRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.checkerRole}' cannot approve disbursements. Checker role required.`);
    if (!p.notes || p.notes.trim().length < 5) throw new Error('REASON_REQUIRED: approval notes of at least 5 characters are required.');
    return tx(async (c) => {
      const d = (await c.query(`SELECT * FROM p2p_disbursements WHERE id = $1 FOR UPDATE;`, [p.disbursementId])).rows[0];
      if (!d) throw new Error(`DISBURSEMENT_NOT_FOUND: ${p.disbursementId}`);
      if (d.status !== 'REQUESTED') throw new Error(`INVALID_DISBURSEMENT_STATE: disbursement is '${d.status}', expected REQUESTED.`);
      if (String(d.maker_user_id) === String(p.checkerUserId)) throw new Error('MAKER_CHECKER_VIOLATION: the requester cannot approve their own disbursement.');
      const ag = (await c.query(`SELECT status, is_pre_disbursement_ready FROM p2p_loan_agreements WHERE id = $1;`, [d.agreement_id])).rows[0];
      if (ag?.status !== 'PRE_DISBURSEMENT_READY' || ag?.is_pre_disbursement_ready !== true) throw new Error('AGREEMENT_NOT_READY: agreement is no longer pre-disbursement ready.');
      await assertPaysAccountInUse(c, d);
      await assertAgreementPartiesAllowed(c, String(d.agreement_id), 'STAFF');
      await assertAgreementFunded(c, String(d.agreement_id), await debitParts(c, d.id), istBusinessDate());
      const up = (await c.query(
        `UPDATE p2p_disbursements SET status = 'APPROVED', checker_user_id = $2, checker_notes = $3, approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`,
        [p.disbursementId, p.checkerUserId, p.notes.trim()]
      )).rows[0];
      await event(c, p.disbursementId, 'APPROVED', 'REQUESTED', 'APPROVED', p.checkerUserId, p.checkerRole, p.notes);
      return up;
    });
  }

  static async execute(p: { disbursementId: string; actorUserId: number; actorRole: string }) {
    if (!CHECKER_ROLES.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot execute disbursements.`);
    const outcome = await tx(async (c) => {
      const d = (await c.query(`SELECT * FROM p2p_disbursements WHERE id = $1 FOR UPDATE;`, [p.disbursementId])).rows[0];
      if (!d) throw new Error(`DISBURSEMENT_NOT_FOUND: ${p.disbursementId}`);
      if (d.status === 'SETTLED') return { disbursement: d, isExisting: true };
      if (d.status !== 'APPROVED') throw new Error(`INVALID_DISBURSEMENT_STATE: disbursement is '${d.status}', expected APPROVED.`);

      if (FinancialExecutionGate.getEnvironment() === 'production' || d.mode === 'PRODUCTION') {
        FinancialExecutionGate.assertOperationAllowed('DISBURSEMENT');
        throw new Error('LIVE_ESCROW_ADAPTER_NOT_CONFIGURED: no licensed trustee/bank escrow adapter is configured; live disbursement is blocked.');
      }

      // A block placed after approval still stops the payout, unless the bank has already made the transfer: that
      // money has gone to the borrower, so the loan must be recorded and serviced.
      const sent = (await c.query(`SELECT 1 FROM escrow_transfer_requests WHERE idempotency_key = $1 AND status NOT IN ('FAILED');`, [`disb-${d.disbursement_uuid}`])).rows.length > 0;
      if (!sent) await assertAgreementPartiesAllowed(c, String(d.agreement_id), 'STAFF');

      const source = (await c.query(`SELECT id FROM escrow_provider_accounts WHERE account_type = 'DISBURSEMENT' AND is_active = TRUE ORDER BY id LIMIT 1;`)).rows[0];
      if (!source) throw new Error('ESCROW_ACCOUNT_NOT_CONFIGURED: no active lenders\' (disbursement) escrow account.');
      // If the escrow transfer was already made and its UNKNOWN status was later settled as SUCCESS by
      // reconciliation (Phase 65H), the money left on the bank's value date: use that date for the T+1
      // check and as the disbursement value date, not the day the operator re-runs execution.
      const prior = (await c.query(
        `SELECT t.status, l.value_date FROM escrow_transfer_requests t
           LEFT JOIN escrow_recon_items i ON i.id = t.status_resolved_by_recon_item_id
           LEFT JOIN escrow_statement_lines l ON l.id = i.statement_line_id
          WHERE t.idempotency_key = $1;`, [`disb-${d.disbursement_uuid}`])).rows[0];
      // Checked only before the first transfer: once one was attempted, it is settled as it was sent.
      if (!prior) await assertPaysAccountInUse(c, d);
      const bankValueDate = prior?.status === 'SUCCESS' && prior?.value_date ? dateStr(prior.value_date) : null;
      const funded = await assertAgreementFunded(c, String(d.agreement_id), await debitParts(c, d.id), bankValueDate || istBusinessDate(), true);

      const transfer = await new SandboxEscrowProvider().initiateTransfer({
        transferType: 'DISBURSEMENT_TO_BORROWER',
        sourceAccountId: BigInt(source.id),
        beneficiaryName: `BORROWER-${d.borrower_id}`,
        beneficiaryAccount: d.beneficiary_account_masked, // masked only — sandbox never needs the full number
        beneficiaryIfsc: d.beneficiary_ifsc,
        amountPaise: BigInt(d.net_amount_paise),
        idempotencyKey: `disb-${d.disbursement_uuid}`,
        notes: SANDBOX_DISBURSEMENT_MARKER,
      });

      if (transfer.status !== 'SUCCESS') {
        const reason = transfer.status === 'FAILED' ? transfer.failureReason || 'TRANSFER_FAILED' : 'TRANSFER_STATUS_UNKNOWN';
        if (transfer.status === 'FAILED') {
          await c.query(`UPDATE p2p_disbursements SET status = 'FAILED', failure_reason = $2, escrow_request_uuid = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [d.id, reason.slice(0, 200), transfer.requestUuid]);
          await event(c, d.id, 'FAILED', 'APPROVED', 'FAILED', p.actorUserId, p.actorRole, reason);
        } else {
          await c.query(`UPDATE p2p_disbursements SET failure_reason = $2, escrow_request_uuid = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [d.id, reason, transfer.requestUuid]);
          await event(c, d.id, 'TRANSFER_UNKNOWN', 'APPROVED', 'APPROVED', p.actorUserId, p.actorRole, 'escrow status unknown — reconcile before retry');
        }
        return { disbursement: (await c.query(`SELECT * FROM p2p_disbursements WHERE id = $1;`, [d.id])).rows[0], isExisting: false, failed: reason };
      }

      const valueDate = bankValueDate || istBusinessDate();
      const settled = (await c.query(
        `UPDATE p2p_disbursements SET status = 'SETTLED', value_date = $2, settled_at = CURRENT_TIMESTAMP, utr_number = $3, provider_reference = $4,
           escrow_request_uuid = $5, failure_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`,
        [d.id, valueDate, transfer.utrNumber || null, transfer.providerReference || null, transfer.requestUuid]
      )).rows[0];
      await c.query(`UPDATE p2p_loan_agreements SET status = 'DISBURSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND status = 'PRE_DISBURSEMENT_READY';`, [d.agreement_id]);
      await c.query(`UPDATE p2p_lender_payins SET status = 'ALLOCATED', allocated_disbursement_id = $2, updated_at = CURRENT_TIMESTAMP WHERE funding_call_id = $1 AND status = 'RECEIVED';`, [funded.call.id, d.id]);
      await c.query(`UPDATE p2p_funding_calls SET status = 'CONSUMED', consumed_by_disbursement_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [funded.call.id, d.id]);
      await c.query(
        `INSERT INTO p2p_lender_payin_events (funding_call_id, event_type, from_status, to_status, actor_user_id, actor_role, notes) VALUES ($1, 'FUNDING_CALL_CONSUMED', 'FUNDED', 'CONSUMED', $2, $3, $4);`,
        [funded.call.id, String(p.actorUserId), p.actorRole, `disbursement ${d.id}`]
      );
      await c.query(`UPDATE p2p_disbursement_lender_debits SET funding_status = 'FUNDED' WHERE disbursement_id = $1;`, [d.id]);
      const glDebits = (await c.query(`SELECT lender_id, amount_paise FROM p2p_disbursement_lender_debits WHERE disbursement_id = $1 ORDER BY id;`, [d.id])).rows;
      await postDisbursementSettled(c, settled, glDebits, p.actorUserId); // GL in the same transaction
      await event(c, d.id, 'SETTLED', 'APPROVED', 'SETTLED', p.actorUserId, p.actorRole, `value date ${valueDate}; ${SANDBOX_DISBURSEMENT_MARKER}`);
      return { disbursement: settled, isExisting: false };
    });

    if (outcome.disbursement.status !== 'SETTLED') return { ...outcome, schedule: null };
    const vd = outcome.disbursement.value_date;
    const anchorDate = indiaDate(vd) as string;
    const schedule = await RepaymentScheduleService.generateRepaymentSchedule(
      BigInt(outcome.disbursement.agreement_id), BigInt(p.actorUserId), p.actorRole, undefined, { anchorDate }
    );
    if (!outcome.isExisting) await LifecycleHooks.disbursementSettled(outcome.disbursement.id);
    return { ...outcome, schedule };
  }

  /**
   * Cancel a disbursement that has not settled (Phase 65E). Moves no money.
   *  - REQUESTED: the requester may withdraw it, or a checker may reject it.
   *  - APPROVED: only a checker may cancel it (a maker cannot undo a checker's decision).
   * A reason of at least 10 characters is mandatory. Cancelling twice is idempotent.
   */
  static async cancel(p: { disbursementId: string; actorUserId: number; actorRole: string; reason: string }) {
    const isChecker = CHECKER_ROLES.has(p.actorRole);
    if (!isChecker && !MAKER_ROLES.has(p.actorRole)) throw new Error(`UNAUTHORIZED_ACTOR_ROLE: Role '${p.actorRole}' cannot cancel disbursements.`);
    const reason = (p.reason || '').trim();
    if (reason.length < 10) throw new Error('REASON_REQUIRED: a cancellation reason of at least 10 characters is required.');
    return tx(async (c) => {
      const d = (await c.query(`SELECT * FROM p2p_disbursements WHERE id = $1 FOR UPDATE;`, [p.disbursementId])).rows[0];
      if (!d) throw new Error(`DISBURSEMENT_NOT_FOUND: ${p.disbursementId}`);
      if (d.status === 'CANCELLED') return { disbursement: d, isExisting: true };
      if (d.status !== 'REQUESTED' && d.status !== 'APPROVED') {
        throw new Error(`INVALID_DISBURSEMENT_STATE: disbursement is '${d.status}'; only REQUESTED or APPROVED disbursements can be cancelled.`);
      }
      if (d.escrow_request_uuid) {
        // A transfer was attempted. Unless the bank definitively failed it, money may have left the
        // escrow: the disbursement must be settled through reconciliation, not cancelled.
        const t = (await c.query(`SELECT status FROM escrow_transfer_requests WHERE request_uuid = $1;`, [d.escrow_request_uuid])).rows[0];
        if (t && t.status !== 'FAILED') {
          throw new Error(`TRANSFER_IN_FLIGHT: the escrow transfer for this disbursement is '${t.status}'; resolve it through reconciliation before cancelling.`);
        }
      }
      if (!isChecker) {
        if (d.status === 'APPROVED') throw new Error('UNAUTHORIZED_ACTOR_ROLE: an approved disbursement can only be cancelled by a checker.');
        if (String(d.maker_user_id) !== String(p.actorUserId)) throw new Error('UNAUTHORIZED_ACTOR_ROLE: only the requester (or a checker) can withdraw this request.');
      }
      const up = (await c.query(
        `UPDATE p2p_disbursements SET status = 'CANCELLED', cancelled_by_user_id = $2, cancelled_by_role = $3, cancellation_reason = $4,
            cancelled_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`,
        [d.id, p.actorUserId, p.actorRole, reason.slice(0, 1000)]
      )).rows[0];
      const type = d.status === 'APPROVED' ? 'CANCELLED' : isChecker && String(d.maker_user_id) !== String(p.actorUserId) ? 'REJECTED' : 'WITHDRAWN';
      await event(c, d.id, type, d.status, 'CANCELLED', p.actorUserId, p.actorRole, reason);
      return { disbursement: up, isExisting: false };
    });
  }

  static async get(id: string) {
    const db = await PostgresConnectionManager.getClient();
    const d = (await db.query(`SELECT * FROM p2p_disbursements WHERE id = $1;`, [id])).rows[0];
    if (!d) return null;
    const debits = (await db.query(`SELECT lender_id, commitment_id, amount_paise, funding_status FROM p2p_disbursement_lender_debits WHERE disbursement_id = $1 ORDER BY id;`, [id])).rows;
    const events = (await db.query(`SELECT event_type, from_status, to_status, actor_user_id, actor_role, created_at FROM p2p_disbursement_events WHERE disbursement_id = $1 ORDER BY id;`, [id])).rows;
    return { disbursement: d, debits, events };
  }

  static newIdempotencyKey(): string {
    return `disb-${crypto.randomUUID()}`;
  }
}
