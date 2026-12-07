// =============================================================================
// Read-only customer views for repayments (Phase 65K, workstream A).
//  - Borrower: own instalments on disbursed loans (ids needed to pay an instalment).
//  - Lender: own repayment payouts from the Borrowers' Escrow.
// Masked account numbers only; no PAN, names or full account numbers.
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';

export async function listBorrowerInstallments(borrowerParticipantId: string) {
  const db = await PostgresConnectionManager.getClient();
  return (await db.query(
    `SELECT i.id, s.agreement_id, a.agreement_number, i.installment_number, i.due_date, i.total_installment_paise,
            i.outstanding_total_paise, i.status
       FROM p2p_repayment_installments i
       JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
       JOIN p2p_loan_agreements a ON a.id = s.agreement_id
      WHERE a.borrower_id = $1 AND a.status = 'DISBURSED'
      ORDER BY s.agreement_id, i.installment_number
      LIMIT 500;`,
    [borrowerParticipantId]
  )).rows;
}

export async function listLenderRepaymentPayouts(lenderParticipantId: string) {
  const db = await PostgresConnectionManager.getClient();
  return (await db.query(
    `SELECT p.id, p.amount_paise, p.status, p.paid_on, p.beneficiary_account_masked, p.utr_number,
            c.agreement_id, a.agreement_number, i.installment_number, c.received_on, c.simulation_marker
       FROM p2p_collection_payouts p
       JOIN p2p_borrower_collections c ON c.id = p.collection_id
       JOIN p2p_repayment_installments i ON i.id = c.installment_id
       JOIN p2p_loan_agreements a ON a.id = c.agreement_id
      WHERE p.lender_id = $1
      ORDER BY p.id DESC
      LIMIT 200;`,
    [lenderParticipantId]
  )).rows;
}
