// =============================================================================
// Phase 94: the monthly lender statement. The month's money comes from lenderStatement() and the position from
// listLenderLoans(), the same functions behind the lender's screens, so the figures match them. A statement is made once
// per lender and month and then kept as it was. Own data only: callers pass the lender from the signed-in session.
// =============================================================================
import { isMonth, monthLabel } from '@/lib/time/month';
import { formatInrFromPaise } from '@/lib/ui/format';
import { lenderStatement, listLenderLoans, statementToCsv, type StatementEntry } from './portfolio-service';

type Db = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };

export interface MonthlyFigures {
  month: string;
  /** Money that moved in the month (paise as text). */
  received: { totalPaise: string; principalPaise: string; interestPaise: string; feesPaise: string };
  paidInPaise: string;
  refundedPaise: string;
  writtenOffPaise: string;
  /** Position on the day the statement was made, as the lender's screens showed it. */
  position: { asOn: string; outstandingPaise: string; overdueLoansOutstandingPaise: string; activeLoans: number; overdueLoans: number };
  loans: Array<{ loan: string; receivedPrincipalPaise: string; receivedInterestPaise: string; outstandingPaise: string; status: string; daysOverdue: number }>;
  entries: StatementEntry[];
}

export function monthRange(month: string): { from: string; to: string } {
  if (!isMonth(month)) throw new Error('INVALID_MONTH: use the form 2026-12.');
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, to: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
}

/** The month before an India calendar date. */
export function previousMonth(today: string): string {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

export async function statementsReady(db: Db): Promise<boolean> {
  return Boolean((await db.query(`SELECT to_regclass('public.lender_monthly_statements') IS NOT NULL AS ok;`)).rows[0]?.ok);
}

/** The figures for one lender and month, or null when nothing moved and no loan is running. */
export async function buildMonthlyFigures(db: Db, lenderId: string, month: string, madeOn: string): Promise<MonthlyFigures | null> {
  const { from, to } = monthRange(month);
  const [entries, book] = await Promise.all([lenderStatement(db, lenderId, from, to), listLenderLoans(db, lenderId, madeOn)]);
  // A loan paid out after the month ended does not make that month a statement.
  if (entries.length === 0 && !book.active.some((l: any) => l.disbursedOn && l.disbursedOn <= to)) return null;
  const sum = (rows: any[], key: string): string => {
    let total = 0n;
    for (const r of rows) total += BigInt(r[key]);
    return total.toString();
  };
  const back = entries.filter((e) => e.type === 'REPAYMENT_PAYOUT' || e.type === 'COOLING_OFF_PAYBACK');
  const lost = entries.filter((e) => e.type === 'WRITE_OFF');
  const overdue = book.active.filter((l: any) => l.dpd > 0);
  const touched = new Set([...back, ...lost].map((e) => e.loan));
  const loans = [...book.active, ...book.closed.filter((l: any) => touched.has(l.agreementNumber))].map((l: any) => {
    const mine = back.filter((e) => e.loan === l.agreementNumber);
    return { loan: l.agreementNumber, receivedPrincipalPaise: sum(mine, 'principalPaise'), receivedInterestPaise: sum(mine, 'interestPaise'), outstandingPaise: l.outstandingPrincipalPaise, status: l.status, daysOverdue: l.dpd };
  });
  return {
    month,
    received: { totalPaise: sum(back, 'moneyInPaise'), principalPaise: sum(back, 'principalPaise'), interestPaise: sum(back, 'interestPaise'), feesPaise: sum(back, 'feePaise') },
    paidInPaise: sum(entries.filter((e) => e.type === 'PAY_IN'), 'moneyOutPaise'),
    refundedPaise: sum(entries.filter((e) => e.type === 'REFUND'), 'moneyInPaise'),
    writtenOffPaise: (BigInt(sum(lost, 'principalPaise')) + BigInt(sum(lost, 'interestPaise'))).toString(),
    position: { asOn: madeOn, outstandingPaise: String(book.totals.outstandingPrincipalPaise), overdueLoansOutstandingPaise: sum(overdue, 'outstandingPrincipalPaise'), activeLoans: book.active.length, overdueLoans: overdue.length },
    loans,
    entries,
  };
}

/** Makes and stores one statement. MADE once; later calls for the same lender and month change nothing. */
export async function makeMonthlyStatement(db: Db, lenderId: string, month: string, madeOn: string, by: string): Promise<'MADE' | 'ALREADY_MADE' | 'NO_ACTIVITY'> {
  const has = (await db.query(`SELECT 1 FROM lender_monthly_statements WHERE lender_id = $1 AND statement_month = $2;`, [lenderId, month])).rows[0];
  if (has) return 'ALREADY_MADE';
  const figures = await buildMonthlyFigures(db, lenderId, month, madeOn);
  if (!figures) return 'NO_ACTIVITY';
  const r = await db.query(
    `INSERT INTO lender_monthly_statements (lender_id, statement_month, made_on, figures, created_by) VALUES ($1, $2, $3, $4::jsonb, $5)
     ON CONFLICT (lender_id, statement_month) DO NOTHING RETURNING id;`, [lenderId, month, madeOn, JSON.stringify(figures), by.slice(0, 160)]);
  return r.rows.length ? 'MADE' : 'ALREADY_MADE';
}

const parse = (v: any): MonthlyFigures => (typeof v === 'string' ? JSON.parse(v) : v);

export async function listMonthlyStatements(db: Db, lenderId: string) {
  const rows = (await db.query(`SELECT statement_month, figures FROM lender_monthly_statements WHERE lender_id = $1 ORDER BY statement_month DESC LIMIT 60;`, [lenderId])).rows;
  return rows.map((r) => {
    const f = parse(r.figures);
    return { month: String(r.statement_month), madeOn: f.position.asOn, receivedPaise: f.received.totalPaise, outstandingPaise: f.position.outstandingPaise };
  });
}

export async function getMonthlyStatement(db: Db, lenderId: string, month: string): Promise<MonthlyFigures | null> {
  if (!isMonth(month)) return null;
  const r = (await db.query(`SELECT figures FROM lender_monthly_statements WHERE lender_id = $1 AND statement_month = $2;`, [lenderId, month])).rows[0];
  return r ? parse(r.figures) : null;
}

export function monthlyStatementCsv(f: MonthlyFigures): string {
  const inr = (v: string) => formatInrFromPaise(v, { always: true });
  const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const top = [
    ['Statement for', monthLabel(f.month)], ['Repayments received', inr(f.received.totalPaise)], ['of which principal', inr(f.received.principalPaise)],
    ['of which interest', inr(f.received.interestPaise)], ['Fees', inr(f.received.feesPaise)], ['Paid in by you', inr(f.paidInPaise)], ['Refunded to you', inr(f.refundedPaise)],
    ['Written off', inr(f.writtenOffPaise)], [`Still owed to you on ${f.position.asOn}`, inr(f.position.outstandingPaise)], ['of which in overdue loans', inr(f.position.overdueLoansOutstandingPaise)],
  ].map((r) => r.map(cell).join(','));
  return `${top.join('\r\n')}\r\n\r\n${statementToCsv(f.entries)}`;
}
