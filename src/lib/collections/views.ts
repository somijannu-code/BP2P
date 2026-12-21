// =============================================================================
// Read-only customer views for repayments (Phase 65K, workstream A).
//  - Borrower: own instalments on disbursed loans (ids needed to pay an instalment).
//  - Lender: own repayment payouts from the Borrowers' Escrow.
// Masked account numbers only; no PAN, names or full account numbers.
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';
import { indiaDate } from '@/lib/time/india-date';

export async function listBorrowerInstallments(borrowerParticipantId: string) {
  const db = await PostgresConnectionManager.getClient();
  return (await db.query(
    // DATE as text: a raw DATE serialises as a UTC timestamp, which reads as the previous day in India.
    `SELECT i.id, s.agreement_id, a.agreement_number, i.installment_number, to_char(i.due_date, 'YYYY-MM-DD') AS due_date, i.total_installment_paise,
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

// Phase 71: the borrower's disbursed P2P loans (p2p_loan_agreements + repayment schedule), for
// "My loans" and the loan detail page. Days overdue = days since the earliest unpaid EMI fell due
// (India date). A schedule marked COMPLETED (closed loan) shows as CLOSED.
const LOAN_SELECT = `
  SELECT a.id, a.agreement_number, a.principal_amount_paise, a.interest_rate_bps, a.tenure_months,
         a.monthly_emi_paise, a.created_at,
         (SELECT MAX(d.settled_at) FROM p2p_disbursements d WHERE d.agreement_id = a.id AND d.status = 'SETTLED') AS disbursed_at,
         s.status AS schedule_status, s.paid_principal_paise, s.outstanding_principal_paise, s.outstanding_total_paise,
         (SELECT MIN(i.due_date) FROM p2p_repayment_installments i
           WHERE i.schedule_id = s.id AND i.status <> 'PAID' AND i.due_date < (now() AT TIME ZONE 'Asia/Kolkata')::date) AS oldest_overdue_due_date,
         (SELECT MIN(i.due_date) FROM p2p_repayment_installments i WHERE i.schedule_id = s.id AND i.status <> 'PAID') AS next_due_date
    FROM p2p_loan_agreements a
    LEFT JOIN p2p_repayment_schedules s ON s.agreement_id = a.id
   WHERE a.borrower_id = $1 AND a.status = 'DISBURSED'`;


function shapeLoan(r: any) {
  const overdueSince = indiaDate(r.oldest_overdue_due_date);
  const today = indiaDate(new Date())!;
  const dpd = overdueSince ? Math.max(0, Math.round((Date.parse(today) - Date.parse(overdueSince)) / 86400000)) : 0;
  const closed = r.schedule_status === 'COMPLETED';
  return {
    id: String(r.id),
    loan_id: r.agreement_number,
    status: closed ? 'CLOSED' : dpd > 0 ? 'OVERDUE' : 'ACTIVE',
    current_principal_outstanding_paise: String(r.outstanding_principal_paise ?? r.principal_amount_paise),
    total_principal_paid_paise: String(r.paid_principal_paise ?? 0),
    outstanding_total_paise: String(r.outstanding_total_paise ?? 0),
    principal_amount_paise: String(r.principal_amount_paise),
    emi_amount_paise: String(r.monthly_emi_paise),
    interest_rate_bps: Number(r.interest_rate_bps),
    tenure_months: Number(r.tenure_months),
    disbursed_at: r.disbursed_at ? new Date(r.disbursed_at).toISOString() : null,
    created_at: r.created_at ? new Date(r.created_at).toISOString() : null,
    next_due_date: indiaDate(r.next_due_date),
    dpd,
    dpd_bucket: dpd === 0 ? 'CURRENT' : dpd <= 30 ? 'SMA_0' : dpd <= 60 ? 'SMA_1' : dpd <= 90 ? 'SMA_2' : 'NPA',
  };
}

export async function listBorrowerLoans(borrowerParticipantId: string) {
  const db = await PostgresConnectionManager.getClient();
  return (await db.query(`${LOAN_SELECT} ORDER BY a.id DESC LIMIT 100;`, [borrowerParticipantId])).rows.map(shapeLoan);
}

export async function getBorrowerLoan(borrowerParticipantId: string, agreementId: string) {
  if (!/^\d+$/.test(agreementId)) return null;
  const db = await PostgresConnectionManager.getClient();
  const row = (await db.query(`${LOAN_SELECT} AND a.id = $2;`, [borrowerParticipantId, agreementId])).rows[0];
  if (!row) return null;
  const schedule = (await db.query(
    `SELECT i.installment_number, i.due_date, i.scheduled_principal_paise, i.scheduled_interest_paise,
            i.total_installment_paise, i.outstanding_total_paise, i.status
       FROM p2p_repayment_installments i
       JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
      WHERE s.agreement_id = $1
      ORDER BY i.installment_number;`,
    [agreementId]
  )).rows.map((i: any) => ({
    installment_number: Number(i.installment_number),
    due_date: indiaDate(i.due_date),
    principal_due_paise: String(i.scheduled_principal_paise),
    interest_due_paise: String(i.scheduled_interest_paise),
    total_installment_paise: String(i.total_installment_paise),
    outstanding_total_paise: String(i.outstanding_total_paise),
    status: i.status,
  }));
  return { loan: shapeLoan(row), schedule };
}
