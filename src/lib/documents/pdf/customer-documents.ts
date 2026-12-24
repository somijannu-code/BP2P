// Phase 79: the four customer PDFs, built from the same service data as their web pages:
// borrower statement (buildBorrowerStatement), no-dues certificate (P2pLoanClosureService.nocsForBorrower),
// lender interest certificate (interestCertificate) and the loan agreement (published version text).
import { formatInrFromPaise, formatIndiaDate, statusLabel } from '@/lib/ui/format';
import type { MonthlyFigures } from '@/lib/lender/monthly-statement';
import { monthLabel } from '@/lib/time/month';
import { renderPdf, type PdfBlock, type PdfSpec } from './render';

const inr = (p: string | number | bigint | null | undefined) => formatInrFromPaise(p ?? 0, { always: true });
const day = (d: string | null | undefined) => (d ? formatIndiaDate(d) : '—');
const LOAN_STATUS: Record<string, string> = { ON_TIME: 'On time', OVERDUE: 'Overdue', NPA: 'Over 90 days overdue', WRITTEN_OFF: 'Written off', CLOSED: 'Closed' };
const pct = (bps: number) => `${(Number(bps) / 100).toFixed(2)}% a year`;

export function borrowerStatementSpec(st: any): PdfSpec {
  const blocks: PdfBlock[] = [
    { kind: 'fields', rows: [
      ['Loan', String(st.loan.agreementNumber)],
      ['Loan amount', inr(st.loan.principalPaise)],
      ['Interest rate', pct(st.loan.interestRateBps)],
      ['Tenure', `${st.loan.tenureMonths} ${Number(st.loan.tenureMonths) === 1 ? 'month' : 'months'}`],
      ['EMI', inr(st.loan.emiPaise)],
      ['Processing fee', inr(st.loan.processingFeePaise)],
      ['Paid out on', st.loan.disbursedOn ? day(st.loan.disbursedOn) : 'Not yet'],
    ] },
    { kind: 'heading', text: 'Transactions' },
    { kind: 'table', columns: [{ label: 'Date', width: 18 }, { label: 'Description', width: 46 }, { label: 'Charged', width: 18, align: 'right' }, { label: 'Paid', width: 18, align: 'right' }],
      rows: (st.entries || []).map((e: any) => [day(e.date), String(e.description), BigInt(e.debitPaise || 0) > 0n ? inr(e.debitPaise) : '', BigInt(e.creditPaise || 0) > 0n ? inr(e.creditPaise) : '']) },
    { kind: 'heading', text: 'EMI schedule' },
    { kind: 'table', columns: [{ label: 'EMI', width: 6 }, { label: 'Due date', width: 16 }, { label: 'Principal', width: 15, align: 'right' }, { label: 'Interest', width: 13, align: 'right' }, { label: 'EMI', width: 14, align: 'right' }, { label: 'Paid', width: 14, align: 'right' }, { label: 'Status', width: 22 }],
      rows: (st.installments || []).map((i: any) => [String(i.installmentNumber), day(i.dueDate), inr(i.principalPaise), inr(i.interestPaise), inr(i.emiPaise), inr(i.paidPaise), statusLabel(i.status)]) },
  ];
  if (st.totals) blocks.push({ kind: 'fields', rows: [['Total paid', inr(st.totals.paidPaise)], ['Still due', inr(st.totals.outstandingPaise)]] });
  if (st.coolingOffExit) blocks.push({ kind: 'fields', rows: [['Cooling-off exit settled on', day(st.coolingOffExit.settledOn)], ['Paid to exit', inr(st.coolingOffExit.totalPaidPaise)]] });
  if (Array.isArray(st.byFinancialYear) && st.byFinancialYear.length) {
    blocks.push({ kind: 'heading', text: 'Interest and principal paid, by financial year' });
    blocks.push({ kind: 'table', columns: [{ label: 'Financial year', width: 30 }, { label: 'Interest paid', width: 35, align: 'right' }, { label: 'Principal paid', width: 35, align: 'right' }],
      rows: st.byFinancialYear.map((y: any) => [String(y.financialYear), inr(y.interestPaidPaise), inr(y.principalPaidPaise)]) });
  }
  blocks.push({ kind: 'paragraph', muted: true, text: 'Generated from Bankscart records. Dates are India time.' });
  return { title: 'Statement of account', subtitle: `Generated on ${day(st.generatedOn)}`, reference: `Statement ${st.loan.agreementNumber}`, blocks };
}
export const borrowerStatementPdf = (st: any): Promise<Buffer> => renderPdf(borrowerStatementSpec(st));

export function noDuesCertificateSpec(noc: any): PdfSpec {
  return {
    title: 'No-dues certificate',
    subtitle: `Certificate number ${noc.nocNumber}`,
    reference: `NOC ${noc.nocNumber}`,
    blocks: [
      { kind: 'paragraph', text: `This is to certify that ${noc.borrowerName || 'the borrower'}${noc.panMasked ? ` (PAN ${noc.panMasked})` : ''} has repaid in full the loan under agreement ${noc.agreementNumber}.` },
      { kind: 'fields', rows: [['Loan amount', inr(noc.principalPaise)], ['Term', `${noc.tenureMonths} ${Number(noc.tenureMonths) === 1 ? 'month' : 'months'}`], ['Total repaid', inr(noc.totalRepaidPaise)], ['Closed on', day(noc.issuedAt)]] },
      { kind: 'paragraph', text: 'Nothing is owed on this loan, and it has been closed.' },
      { kind: 'paragraph', muted: true, text: 'Issued by Bankscart.' },
    ],
  };
}

export function interestCertificateSpec(lender: { name?: string | null; participantRef: string }, c: any): PdfSpec {
  return {
    title: 'Interest certificate',
    subtitle: String(c.period?.label || c.financialYear),
    reference: `Interest certificate ${lender.participantRef} ${c.financialYear}`,
    blocks: [
      { kind: 'fields', rows: [['Lender', lender.name || '—'], ['Lender reference', lender.participantRef], ['Financial year', String(c.financialYear)]] },
      { kind: 'table', columns: [{ label: 'Loan', width: 34 }, { label: 'Payouts', width: 14, align: 'right' }, { label: 'Interest received', width: 26, align: 'right' }, { label: 'Principal returned', width: 26, align: 'right' }],
        rows: (c.loans || []).map((l: any) => [String(l.loan), String(l.payouts), inr(l.interestPaise), inr(l.principalPaise)]) },
      { kind: 'fields', rows: [['Total interest received', inr(c.totalInterestPaise)], ['Total principal returned', inr(c.totalPrincipalReturnedPaise)], ['Tax deducted at source (TDS)', inr(c.taxDeductedPaise)]] },
      { kind: 'paragraph', muted: true, text: String(c.basis || '') },
    ],
  };
}

export function lenderMonthlyStatementSpec(lender: { name?: string | null; participantRef: string }, f: MonthlyFigures): PdfSpec {
  const month = monthLabel(f.month);
  return {
    title: `Statement for ${month}`,
    subtitle: `Made on ${day(f.position.asOn)}`,
    reference: `Lender statement ${lender.participantRef} ${f.month}`,
    blocks: [
      { kind: 'fields', rows: [['Lender', lender.name || '—'], ['Lender reference', lender.participantRef]] },
      { kind: 'heading', text: `Money in ${month}` },
      { kind: 'fields', rows: [['Repayments paid to you', inr(f.received.totalPaise)], ['  Principal', inr(f.received.principalPaise)], ['  Interest', inr(f.received.interestPaise)], ['Fees taken', inr(f.received.feesPaise)],
        ['Paid in by you', inr(f.paidInPaise)], ['Refunded to you', inr(f.refundedPaise)], ['Written off (your loss)', inr(f.writtenOffPaise)]] },
      { kind: 'heading', text: `Your loans on ${day(f.position.asOn)}` },
      { kind: 'fields', rows: [['Still owed to you (principal)', inr(f.position.outstandingPaise)], ['In overdue loans', inr(f.position.overdueLoansOutstandingPaise)], ['Running loans', `${f.position.activeLoans} (${f.position.overdueLoans} overdue)`]] },
      { kind: 'table', columns: [{ label: 'Loan', width: 30 }, { label: 'Principal received', width: 18, align: 'right' }, { label: 'Interest received', width: 18, align: 'right' }, { label: 'Still owed', width: 17, align: 'right' }, { label: 'Status', width: 17, align: 'right' }],
        rows: f.loans.map((l) => [l.loan, inr(l.receivedPrincipalPaise), inr(l.receivedInterestPaise), inr(l.outstandingPaise), l.daysOverdue > 0 ? `${l.daysOverdue} days overdue` : LOAN_STATUS[l.status] || statusLabel(l.status)]) },
      { kind: 'heading', text: 'Every entry' },
      { kind: 'table', columns: [{ label: 'Date', width: 15 }, { label: 'What happened', width: 45 }, { label: 'Out', width: 20, align: 'right' }, { label: 'In', width: 20, align: 'right' }],
        rows: f.entries.map((e) => [day(e.date), `${e.note}${e.loan ? ` (${e.loan})` : ''}`, BigInt(e.moneyOutPaise) > 0n ? inr(e.moneyOutPaise) : '', BigInt(e.moneyInPaise) > 0n ? inr(e.moneyInPaise) : '']) },
      { kind: 'paragraph', muted: true, text: 'Loans are unsecured and repayment is not assured. The interest you receive is taxable income. The figures were taken from your account on the day this statement was made and do not change afterwards. Dates are India time.' },
    ],
  };
}
export const lenderMonthlyStatementPdf = (lender: { name?: string | null; participantRef: string }, f: MonthlyFigures): Promise<Buffer> => renderPdf(lenderMonthlyStatementSpec(lender, f));

export function loanAgreementSpec(agreement: any, version: any): PdfSpec {
  const text = String(version?.rendered_agreement_text || '').trim();
  if (!text) throw new Error('AGREEMENT_TEXT_MISSING');
  return {
    title: 'Loan agreement',
    subtitle: `Agreement ${agreement.agreement_number} · version ${version.version_number} · ${statusLabel(String(agreement.status || ''))}`,
    reference: `Agreement ${agreement.agreement_number} v${version.version_number}`,
    footerNote: `Agreement content hash ${String(version.content_hash || '').slice(0, 16)}…`,
    blocks: [{ kind: 'preformatted', text }],
  };
}
export const noDuesCertificatePdf = (noc: any): Promise<Buffer> => renderPdf(noDuesCertificateSpec(noc));
export const interestCertificatePdf = (lender: { name?: string | null; participantRef: string }, c: any): Promise<Buffer> => renderPdf(interestCertificateSpec(lender, c));
export const loanAgreementPdf = (agreement: any, version: any): Promise<Buffer> => renderPdf(loanAgreementSpec(agreement, version));
