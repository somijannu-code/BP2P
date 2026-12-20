// =============================================================================
// Borrower statement of account (Phase 73): disbursement, fee, each EMI due and paid, outstanding,
// and interest/principal paid per Indian financial year (April–March, India dates).
// Own loans only: every query is filtered by the borrower's participant id.
// =============================================================================
import { PostgresConnectionManager } from '@/db/client';
import { indiaDate } from '@/lib/time/india-date';

/** Indian financial year of a YYYY-MM-DD date, e.g. 2027-01-18 → "2026-27". */
export function financialYearOf(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** Split a payment into interest and principal in the instalment's own proportion (interest rounded). */
export function splitPayment(amountPaise: bigint, scheduledInterestPaise: bigint, totalInstallmentPaise: bigint) {
  if (totalInstallmentPaise <= 0n) return { interestPaise: 0n, principalPaise: amountPaise };
  let interest = (amountPaise * scheduledInterestPaise * 2n + totalInstallmentPaise) / (totalInstallmentPaise * 2n);
  if (interest > scheduledInterestPaise) interest = scheduledInterestPaise;
  return { interestPaise: interest, principalPaise: amountPaise - interest };
}

export interface StatementEntry { date: string | null; description: string; debitPaise: string; creditPaise: string }

export async function buildBorrowerStatement(borrowerParticipantId: string, agreementId: string, dbClient?: any) {
  if (!/^\d+$/.test(String(agreementId))) return null;
  const db = dbClient || (await PostgresConnectionManager.getClient());
  const a = (await db.query(
    `SELECT a.id, a.agreement_number, a.principal_amount_paise, a.interest_rate_bps, a.tenure_months, a.monthly_emi_paise,
            a.origination_fee_paise
       FROM p2p_loan_agreements a WHERE a.id = $1 AND a.borrower_id = $2 AND a.status = 'DISBURSED';`,
    [String(agreementId), String(borrowerParticipantId)]
  )).rows[0];
  if (!a) return null;
  const d = (await db.query(
    `SELECT settled_at, principal_paise, fee_paise, net_amount_paise FROM p2p_disbursements
      WHERE agreement_id = $1 AND status = 'SETTLED' ORDER BY id LIMIT 1;`, [String(agreementId)]
  )).rows[0];
  const inst = (await db.query(
    `SELECT i.id, i.installment_number, i.due_date, i.scheduled_principal_paise, i.scheduled_interest_paise, i.total_installment_paise,
            i.paid_total_paise, i.outstanding_total_paise, i.status
       FROM p2p_repayment_installments i JOIN p2p_repayment_schedules s ON s.id = i.schedule_id
      WHERE s.agreement_id = $1 ORDER BY i.installment_number;`, [String(agreementId)]
  )).rows;
  const pays = (await db.query(
    `SELECT c.received_on, c.amount_paise, c.receipt_utr, c.mode, i.installment_number, i.scheduled_interest_paise, i.total_installment_paise
       FROM p2p_borrower_collections c JOIN p2p_repayment_installments i ON i.id = c.installment_id
      WHERE c.agreement_id = $1 AND c.borrower_id = $2 ORDER BY c.received_on, c.id;`,
    [String(agreementId), String(borrowerParticipantId)]
  )).rows;

  // A settled cooling-off exit: the borrower repaid principal + proportionate cost in one payment and the remaining EMIs
  // were cancelled. Shown as its own line; cancelled instalments carry nothing outstanding.
  const exit = (await db.query(
    `SELECT payment_recorded_at, settled_at, principal_paise, proportionate_cost_paise, total_payable_paise, payment_reference
       FROM p2p_cooling_off_exits WHERE agreement_id = $1 AND borrower_id = $2 AND status = 'SETTLED' ORDER BY id DESC LIMIT 1;`,
    [String(agreementId), String(borrowerParticipantId)]
  ).catch(() => ({ rows: [] as any[] }))).rows[0];

  const entries: StatementEntry[] = [];
  const disbursedOn = d ? indiaDate(d.settled_at) : null;
  if (d) {
    entries.push({ date: disbursedOn, description: 'Loan amount (principal)', debitPaise: String(d.principal_paise), creditPaise: '0' });
    entries.push({ date: disbursedOn, description: 'Processing fee deducted at disbursement', debitPaise: String(d.fee_paise), creditPaise: '0' });
    entries.push({ date: disbursedOn, description: `Paid to your bank account (net Rs ${(Number(d.net_amount_paise) / 100).toFixed(2)})`, debitPaise: '0', creditPaise: '0' });
  }
  const byYear = new Map<string, { interestPaise: bigint; principalPaise: bigint }>();
  let totalPaid = 0n;
  for (const p of pays) {
    const date = indiaDate(p.received_on)!;
    const amount = BigInt(p.amount_paise);
    totalPaid += amount;
    const split = splitPayment(amount, BigInt(p.scheduled_interest_paise), BigInt(p.total_installment_paise));
    const fy = financialYearOf(date);
    const acc = byYear.get(fy) || { interestPaise: 0n, principalPaise: 0n };
    acc.interestPaise += split.interestPaise;
    acc.principalPaise += split.principalPaise;
    byYear.set(fy, acc);
    entries.push({
      date,
      description: `EMI ${p.installment_number} received (ref ${p.receipt_utr})${p.mode === 'SANDBOX' ? ' — sandbox, no real money' : ''}`,
      debitPaise: '0',
      creditPaise: amount.toString(),
    });
  }
  if (exit) {
    const date = indiaDate(exit.payment_recorded_at || exit.settled_at)!;
    const amount = BigInt(exit.total_payable_paise);
    totalPaid += amount;
    const fy = financialYearOf(date);
    const acc = byYear.get(fy) || { interestPaise: 0n, principalPaise: 0n };
    acc.interestPaise += BigInt(exit.proportionate_cost_paise);
    acc.principalPaise += BigInt(exit.principal_paise);
    byYear.set(fy, acc);
    entries.push({
      date,
      description: `Cooling-off exit: loan repaid in full (principal plus cost for the days used${exit.payment_reference ? `, ref ${exit.payment_reference}` : ''}); remaining EMIs cancelled`,
      debitPaise: '0',
      creditPaise: amount.toString(),
    });
  }
  const owed = (i: any) => (i.status === 'CANCELLED' || i.status === 'WAIVED' ? 0n : BigInt(i.outstanding_total_paise));
  const outstanding = inst.reduce((s: bigint, i: any) => s + owed(i), 0n);
  return {
    loan: {
      id: String(a.id), agreementNumber: a.agreement_number, principalPaise: String(a.principal_amount_paise),
      interestRateBps: Number(a.interest_rate_bps), tenureMonths: Number(a.tenure_months), emiPaise: String(a.monthly_emi_paise),
      processingFeePaise: String(a.origination_fee_paise || 0), disbursedOn,
      netDisbursedPaise: d ? String(d.net_amount_paise) : null,
    },
    entries,
    installments: inst.map((i: any) => ({
      installmentNumber: Number(i.installment_number), dueDate: indiaDate(i.due_date),
      principalPaise: String(i.scheduled_principal_paise), interestPaise: String(i.scheduled_interest_paise),
      emiPaise: String(i.total_installment_paise), paidPaise: String(i.paid_total_paise),
      outstandingPaise: owed(i).toString(), status: i.status,
    })),
    totals: { paidPaise: totalPaid.toString(), outstandingPaise: outstanding.toString() },
    coolingOffExit: exit ? { settledOn: indiaDate(exit.settled_at), totalPaidPaise: String(exit.total_payable_paise) } : null,
    byFinancialYear: [...byYear.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([fy, v]) => ({
      financialYear: fy, interestPaidPaise: v.interestPaise.toString(), principalPaidPaise: v.principalPaise.toString(),
    })),
    generatedOn: indiaDate(new Date()),
  };
}

const rupees = (p: string | bigint | null | undefined) => (p === null || p === undefined ? '' : (Number(p) / 100).toFixed(2));
function cell(v: unknown): string {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function statementCsv(st: NonNullable<Awaited<ReturnType<typeof buildBorrowerStatement>>>): string {
  const lines: string[][] = [];
  lines.push(['Bankscart statement of account']);
  lines.push(['Loan', st.loan.agreementNumber]);
  lines.push(['Generated on', st.generatedOn || '']);
  lines.push(['Loan amount (Rs)', rupees(st.loan.principalPaise)]);
  lines.push(['Interest rate (% a year)', (st.loan.interestRateBps / 100).toFixed(2)]);
  lines.push(['Tenure (months)', String(st.loan.tenureMonths)]);
  lines.push(['EMI (Rs)', rupees(st.loan.emiPaise)]);
  lines.push(['Processing fee (Rs)', rupees(st.loan.processingFeePaise)]);
  lines.push(['Disbursed on', st.loan.disbursedOn || 'Not yet']);
  lines.push([]);
  lines.push(['Date', 'Description', 'Charged (Rs)', 'Paid (Rs)']);
  for (const e of st.entries) lines.push([e.date || '', e.description, rupees(e.debitPaise), rupees(e.creditPaise)]);
  lines.push([]);
  lines.push(['EMI', 'Due date', 'Principal (Rs)', 'Interest (Rs)', 'EMI (Rs)', 'Paid (Rs)', 'Still due (Rs)', 'Status']);
  for (const i of st.installments) {
    lines.push([String(i.installmentNumber), i.dueDate || '', rupees(i.principalPaise), rupees(i.interestPaise), rupees(i.emiPaise), rupees(i.paidPaise), rupees(i.outstandingPaise), i.status]);
  }
  lines.push([]);
  lines.push(['Total paid (Rs)', rupees(st.totals.paidPaise)]);
  lines.push(['Total still due (Rs)', rupees(st.totals.outstandingPaise)]);
  lines.push([]);
  lines.push(['Financial year', 'Interest paid (Rs)', 'Principal paid (Rs)']);
  for (const y of st.byFinancialYear) lines.push([y.financialYear, rupees(y.interestPaidPaise), rupees(y.principalPaidPaise)]);
  return lines.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
