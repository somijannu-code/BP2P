// Phase 94: the due dates that go into a customer's calendar. Only the customer's own loans, and only the loan number,
// the amount and the date: no names, no account numbers.
import { indiaDate } from '@/lib/time/india-date';
import { istBusinessDate } from '@/lib/servicing/date-utils';
import { formatInrFromPaise } from '@/lib/ui/format';
import type { CalendarEvent } from './ics';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };
const STILL_DUE = `i.status NOT IN ('PAID', 'WAIVED', 'CANCELLED') AND i.outstanding_total_paise > 0 AND i.due_date >= $2::date AND s.status IN ('ACTIVE', 'IN_DEFAULT')`;

/** EMIs still to come on one of the borrower's own loans. null when the loan is not theirs. */
export async function borrowerDueDates(db: Db, borrowerId: string, agreementId: string, today = istBusinessDate(new Date())): Promise<{ loan: string; events: CalendarEvent[] } | null> {
  if (!/^\d{1,18}$/.test(agreementId)) return null;
  const loan = (await db.query(`SELECT agreement_number FROM p2p_loan_agreements WHERE id = $1 AND borrower_id = $2 AND status = 'DISBURSED';`, [agreementId, borrowerId])).rows[0];
  if (!loan) return null;
  const rows = (await db.query(
    `SELECT i.installment_number, i.due_date, i.outstanding_total_paise FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
      WHERE i.agreement_id = $1 AND ${STILL_DUE} ORDER BY i.installment_number;`, [agreementId, today])).rows;
  return {
    loan: loan.agreement_number,
    events: rows.map((r) => ({
      uid: `emi-${agreementId}-${r.installment_number}`,
      date: indiaDate(r.due_date) as string,
      title: `Bankscart EMI due: ${formatInrFromPaise(r.outstanding_total_paise)}`,
      details: `EMI ${r.installment_number} on loan ${loan.agreement_number}. Pay from Repayments in your Bankscart account. If you have already paid, ignore this.`,
      remindDaysBefore: [3, 0],
    })),
  };
}

/** Dates on which borrowers are due to pay on the lender's own loans (one loan, or all of them). */
export async function lenderDueDates(db: Db, lenderId: string, agreementId: string | null, today = istBusinessDate(new Date())): Promise<{ events: CalendarEvent[]; loanFound: boolean }> {
  if (agreementId !== null && !/^\d{1,18}$/.test(agreementId)) return { events: [], loanFound: false };
  const own = (await db.query(
    `SELECT DISTINCT ON (lp.agreement_id) lp.agreement_id, lp.monthly_emi_share_paise, a.agreement_number
       FROM p2p_loan_agreement_lender_participations lp JOIN p2p_loan_agreements a ON a.id = lp.agreement_id AND a.status = 'DISBURSED'
      WHERE lp.lender_id = $1 AND ($2::text IS NULL OR lp.agreement_id::text = $2) ORDER BY lp.agreement_id, lp.agreement_version_id DESC;`,
    [lenderId, agreementId])).rows;
  if (own.length === 0) return { events: [], loanFound: false };
  const byLoan = new Map(own.map((o) => [String(o.agreement_id), o]));
  const rows = (await db.query(
    `SELECT i.agreement_id, i.installment_number, i.due_date FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
      WHERE i.agreement_id::text = ANY($1::text[]) AND ${STILL_DUE} ORDER BY i.due_date, i.agreement_id;`, [[...byLoan.keys()], today])).rows;
  return {
    loanFound: true,
    events: rows.map((r) => {
      const o = byLoan.get(String(r.agreement_id));
      return {
        uid: `lender-due-${r.agreement_id}-${r.installment_number}`,
        date: indiaDate(r.due_date) as string,
        title: `Repayment due on loan ${o.agreement_number}`,
        details: `EMI ${r.installment_number}. Your share is about ${formatInrFromPaise(o.monthly_emi_share_paise)}. This is the date the borrower is due to pay. It is not guaranteed. Money that is paid reaches you after that date.`,
      };
    }),
  };
}
