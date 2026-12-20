// Phase 70: closing a fully repaid P2P loan and issuing its no-dues certificate (NOC).
// Maker (operations) requests closure with their own note → a different checker approves or rejects
// with their own note. Approval marks the repayment schedule COMPLETED and issues the NOC number.
// Eligibility is recomputed inside the decision transaction (nothing outstanding, every collection
// distributed, no lender payout pending), so a stale screen cannot close a loan that still owes money.
import { PostgresConnectionManager, type DatabaseClient } from '@/db/client';
import { LifecycleHooks } from '@/lib/notifications/lifecycle-hooks';

async function inTx<T>(fn: (c: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await PostgresConnectionManager.getClient();
  if (client.withTransaction) return client.withTransaction(fn);
  await client.query('BEGIN;');
  try { const r = await fn(client); await client.query('COMMIT;'); return r; }
  catch (e) { await client.query('ROLLBACK;').catch(() => {}); throw e; }
}

export const MIN_CLOSURE_NOTE = 10;

export interface ClosureEligibility {
  eligible: boolean;
  reasons: string[];
}

async function eligibility(db: any, agreementId: string): Promise<ClosureEligibility & { agreement: any }> {
  const ag = (await db.query(
    `SELECT a.id, a.agreement_number, a.status, a.borrower_id, s.id AS schedule_id, s.status AS schedule_status,
            s.total_repayable_paise, s.paid_total_paise
       FROM p2p_loan_agreements a LEFT JOIN p2p_repayment_schedules s ON s.agreement_id = a.id
      WHERE a.id = $1;`, [agreementId])).rows[0];
  if (!ag) throw new Error(`AGREEMENT_NOT_FOUND: ${agreementId}`);
  const reasons: string[] = [];
  if (ag.status !== 'DISBURSED') reasons.push('The loan has not been paid out.');
  if (!ag.schedule_id) reasons.push('The loan has no repayment schedule.');
  const open = Number((await db.query(
    `SELECT COUNT(*)::int AS c FROM p2p_repayment_installments WHERE agreement_id = $1 AND status NOT IN ('PAID', 'WAIVED', 'CANCELLED');`,
    [agreementId])).rows[0]?.c || 0);
  if (open > 0) reasons.push(`${open} EMI${open === 1 ? ' is' : 's are'} still unpaid.`);
  const undistributed = Number((await db.query(
    `SELECT COUNT(*)::int AS c FROM p2p_borrower_collections WHERE agreement_id = $1 AND status <> 'DISTRIBUTED';`,
    [agreementId])).rows[0]?.c || 0);
  if (undistributed > 0) reasons.push('Some EMI payments have not been passed on to lenders yet.');
  const pendingPayouts = Number((await db.query(
    `SELECT COUNT(*)::int AS c FROM p2p_collection_payouts p JOIN p2p_borrower_collections c ON c.id = p.collection_id
      WHERE c.agreement_id = $1 AND p.status <> 'PAID';`, [agreementId])).rows[0]?.c || 0);
  if (pendingPayouts > 0) reasons.push('Some lender payouts are not confirmed as paid.');
  return { eligible: reasons.length === 0, reasons, agreement: ag };
}

export function nocNumber(agreementNumber: string, agreementId: string): string {
  const safe = String(agreementNumber || agreementId).replace(/[^A-Za-z0-9-]/g, '').slice(0, 32);
  return `NOC-${safe}`;
}

export class P2pLoanClosureService {
  /** Disbursed loans with their closure state, for the staff screen. */
  static async listForStaff(): Promise<any[]> {
    const db = await PostgresConnectionManager.getClient();
    const rows = (await db.query(
      `SELECT a.id, a.agreement_number, a.principal_amount_paise, s.status AS schedule_status,
              s.total_repayable_paise, s.paid_total_paise, s.outstanding_total_paise,
              c.status AS closure_status, c.maker_user_id, c.maker_notes, c.checker_notes, c.noc_number, c.noc_issued_at,
              c.requested_at, c.decided_at
         FROM p2p_loan_agreements a
         JOIN p2p_repayment_schedules s ON s.agreement_id = a.id
         LEFT JOIN p2p_loan_closures c ON c.agreement_id = a.id
        WHERE a.status = 'DISBURSED'
        ORDER BY (c.status = 'PENDING_CHECKER') DESC NULLS LAST, s.outstanding_total_paise ASC, a.id DESC
        LIMIT 100;`)).rows;
    const out = [];
    for (const r of rows) {
      const e = r.closure_status === 'CLOSED' ? { eligible: false, reasons: [] } : await eligibility(db, String(r.id));
      out.push({
        agreementId: String(r.id),
        agreementNumber: r.agreement_number,
        principalPaise: String(r.principal_amount_paise),
        totalRepayablePaise: String(r.total_repayable_paise),
        paidPaise: String(r.paid_total_paise),
        outstandingPaise: String(r.outstanding_total_paise ?? 0),
        closureStatus: r.closure_status || null,
        makerUserId: r.maker_user_id ? Number(r.maker_user_id) : null,
        makerNotes: r.maker_notes || null,
        checkerNotes: r.checker_notes || null,
        nocNumber: r.noc_number || null,
        nocIssuedAt: r.noc_issued_at ? new Date(r.noc_issued_at).toISOString() : null,
        eligible: e.eligible,
        blockers: e.reasons,
      });
    }
    return out;
  }

  /** Maker step: request closure of a fully repaid loan. */
  static async requestClosure(p: { agreementId: string; makerUserId: number; notes: string }) {
    const notes = String(p.notes || '').trim();
    if (notes.length < MIN_CLOSURE_NOTE) throw new Error('VALIDATION_ERROR: Write why this loan can be closed, in your own words (at least 10 characters).');
    const db = await PostgresConnectionManager.getClient();
    const e = await eligibility(db, p.agreementId);
    if (!e.eligible) throw new Error(`LOAN_NOT_CLOSABLE: ${e.reasons.join(' ')}`);
    const row = (await db.query(
      `INSERT INTO p2p_loan_closures (agreement_id, status, maker_user_id, maker_notes)
       VALUES ($1, 'PENDING_CHECKER', $2, $3)
       ON CONFLICT (agreement_id) DO UPDATE
         SET status = 'PENDING_CHECKER', maker_user_id = EXCLUDED.maker_user_id, maker_notes = EXCLUDED.maker_notes,
             requested_at = CURRENT_TIMESTAMP, checker_user_id = NULL, checker_notes = NULL, decided_at = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE p2p_loan_closures.status = 'REJECTED'
       RETURNING *;`, [p.agreementId, p.makerUserId, notes])).rows[0];
    if (!row) throw new Error('CLOSURE_ALREADY_REQUESTED: closure for this loan is already waiting for a checker or done.');
    return row;
  }

  /** Checker step: a different person approves (closes + issues NOC) or rejects. */
  static async decideClosure(p: { agreementId: string; checkerUserId: number; decision: 'APPROVE' | 'REJECT'; notes: string }) {
    const notes = String(p.notes || '').trim();
    if (notes.length < MIN_CLOSURE_NOTE) throw new Error('VALIDATION_ERROR: Write the reason for your decision in your own words (at least 10 characters).');
    if (p.decision !== 'APPROVE' && p.decision !== 'REJECT') throw new Error('VALIDATION_ERROR: decision must be APPROVE or REJECT.');
    const decided = await inTx(async (tx: any) => {
      const c = (await tx.query(`SELECT * FROM p2p_loan_closures WHERE agreement_id = $1 FOR UPDATE;`, [p.agreementId])).rows[0];
      if (!c || c.status !== 'PENDING_CHECKER') throw new Error('CLOSURE_NOT_PENDING: there is no closure request waiting for a decision.');
      if (Number(c.maker_user_id) === p.checkerUserId) {
        throw new Error('MAKER_CHECKER_VIOLATION: the person who requested closure cannot also approve it.');
      }
      if (p.decision === 'REJECT') {
        return (await tx.query(
          `UPDATE p2p_loan_closures SET status = 'REJECTED', checker_user_id = $2, checker_notes = $3, decided_at = CURRENT_TIMESTAMP,
                  updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING *;`, [c.id, p.checkerUserId, notes])).rows[0];
      }
      const e = await eligibility(tx, p.agreementId);
      if (!e.eligible) throw new Error(`LOAN_NOT_CLOSABLE: ${e.reasons.join(' ')}`);
      await tx.query(`UPDATE p2p_repayment_schedules SET status = 'COMPLETED', updated_at = CURRENT_TIMESTAMP WHERE agreement_id = $1;`, [p.agreementId]);
      return (await tx.query(
        `UPDATE p2p_loan_closures SET status = 'CLOSED', checker_user_id = $2, checker_notes = $3, decided_at = CURRENT_TIMESTAMP,
                noc_number = $4, noc_issued_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1 RETURNING *;`, [c.id, p.checkerUserId, notes, nocNumber(e.agreement.agreement_number, p.agreementId)])).rows[0];
    });
    if (decided?.status === 'CLOSED') await LifecycleHooks.loanClosed(p.agreementId);
    return decided;
  }

  /** The borrower's own closed loans with their no-dues certificate details. */
  static async nocsForBorrower(borrowerParticipantId: string): Promise<any[]> {
    const db = await PostgresConnectionManager.getClient();
    const rows = (await db.query(
      `SELECT a.id, a.agreement_number, a.principal_amount_paise, a.tenure_months, s.total_repayable_paise, s.paid_total_paise,
              c.noc_number, c.noc_issued_at, i.full_legal_name, i.pan_masked
         FROM p2p_loan_closures c
         JOIN p2p_loan_agreements a ON a.id = c.agreement_id
         JOIN p2p_repayment_schedules s ON s.agreement_id = a.id
         LEFT JOIN identity_records i ON i.participant_id = a.borrower_id
        WHERE c.status = 'CLOSED' AND a.borrower_id = $1
        ORDER BY c.noc_issued_at DESC;`, [borrowerParticipantId])).rows;
    return rows.map((r: any) => ({
      agreementId: String(r.id),
      agreementNumber: r.agreement_number,
      principalPaise: String(r.principal_amount_paise),
      tenureMonths: Number(r.tenure_months),
      totalRepaidPaise: String(r.paid_total_paise),
      nocNumber: r.noc_number,
      issuedAt: r.noc_issued_at ? new Date(r.noc_issued_at).toISOString() : null,
      borrowerName: r.full_legal_name || null,
      panMasked: r.pan_masked || null,
    }));
  }
}
