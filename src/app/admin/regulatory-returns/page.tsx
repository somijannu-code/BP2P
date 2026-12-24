'use client';

// Phase 88: the quarterly return to the RBI Regional Office (NBFC-P2P Directions 2025, para 75): loans, escrow
// funds and complaints for a quarter, each checked, with a CSV copy for the filing. Counts and amounts only.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminPageHeader, AdminErrorState, AdminLoadingSkeleton } from '@/components/admin/AdminComponents';
import { Card } from '@/components/ui/Card';
import { SelectField } from '@/components/ui/SelectField';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

const QUARTER_ENDS = ['03-31', '06-30', '09-30', '12-31'];

function todayIndia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** The running quarter and the seven before it, newest first. */
function recentQuarterEnds(today: string): string[] {
  let y = Number(today.slice(0, 4));
  let qi = Math.floor((Number(today.slice(5, 7)) - 1) / 3);
  const out: string[] = [];
  for (let n = 0; n < 8; n++) {
    out.push(`${y}-${QUARTER_ENDS[qi]}`);
    qi -= 1;
    if (qi < 0) { qi = 3; y -= 1; }
  }
  return out;
}

const rupees = (paise: string | number | null | undefined) => {
  const v = BigInt(String(paise ?? '0'));
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
};

// What each escrow account's closing balance is held for (ledger obligation accounts 2001, 2003 and 2010).
const HELD_FOR = {
  lenders: [
    ['lendersNotYetLentPaise', "Lenders' money not yet lent"],
    ['feesWithheldAtPayoutPaise', 'Fees withheld at payout, not yet transferred'],
    ['lendersUnmatchedPaise', 'Not matched to any obligation'],
  ],
  borrowers: [
    ['repaymentsOwedToLendersPaise', 'Repayments owed to lenders'],
    ['borrowersUnmatchedPaise', 'Not matched to any obligation'],
  ],
} as const;

function toCsv(r: any): string {
  const rows: Array<Array<string | number>> = [['Section', 'Item', 'Number', 'Amount (rupees)']];
  const L = r.loans;
  rows.push(['Loans (75(1))', 'Outstanding at start of quarter', L.outstandingAtStart.count, rupees(L.outstandingAtStart.principalPaise)]);
  rows.push(['Loans (75(1))', 'Disbursed in the quarter', L.disbursed.count, rupees(L.disbursed.principalPaise)]);
  rows.push(['Loans (75(1))', 'Closed in the quarter', L.closed.count, rupees(L.closed.principalPaise)]);
  rows.push(['Loans (75(1))', 'of which cooling-off exits', L.closed.coolingOffExits, '']);
  rows.push(['Loans (75(1))', 'Written off in the quarter', L.writtenOff.count, rupees(L.writtenOff.principalPaise)]);
  rows.push(['Loans (75(1))', 'Principal repaid in the quarter', '', rupees(L.reducedByRepaymentsPaise)]);
  rows.push(['Loans (75(1))', 'Outstanding at end of quarter', L.outstandingAtEnd.count, rupees(L.outstandingAtEnd.principalPaise)]);
  rows.push(['Loans (75(1))', 'Lenders with loans outstanding at end', L.lendersWithOutstanding, '']);
  rows.push(['Loans (75(1))', 'Borrowers with loans outstanding at end', L.borrowersWithOutstanding, '']);
  for (const [k, label] of [['lenders', "Lenders' funds (Escrow 1)"], ['borrowers', "Borrowers' funds (Escrow 2)"]] as const) {
    const e = r.escrow[k];
    rows.push(['Escrow (75(2))', `${label}: opening balance`, '', rupees(e.openingPaise)]);
    rows.push(['Escrow (75(2))', `${label}: credits in the quarter`, '', rupees(e.creditsPaise)]);
    rows.push(['Escrow (75(2))', `${label}: debits in the quarter`, '', rupees(e.debitsPaise)]);
    rows.push(['Escrow (75(2))', `${label}: closing balance`, '', rupees(e.closingPaise)]);
    for (const [part, what] of HELD_FOR[k]) rows.push(['Escrow (75(2))', `${label}: of which ${what.toLowerCase()}`, '', rupees(r.escrow.heldFor[part])]);
  }
  for (const [k, label] of [['lenders', 'Lenders'], ['borrowers', 'Borrowers'], ['others', 'Others'], ['total', 'Total']] as const) {
    const c = r.complaints[k];
    rows.push(['Complaints (75(3))', `${label}: outstanding at start`, c.outstandingAtStart, '']);
    rows.push(['Complaints (75(3))', `${label}: received`, c.received, '']);
    rows.push(['Complaints (75(3))', `${label}: reopened`, c.reopened, '']);
    rows.push(['Complaints (75(3))', `${label}: disposed of`, c.disposed, '']);
    rows.push(['Complaints (75(3))', `${label}: outstanding at end`, c.outstandingAtEnd, '']);
  }
  rows.push(['Leverage ratio (75(4))', 'From the company accounts', '', '']);
  const head = [`${r.quarter.label}${r.quarter.complete ? '' : ` (to ${r.quarter.asOn}, not final)`}; due ${r.quarter.dueDate}; ${r.forFiling ? 'for filing' : 'SANDBOX: simulated, not for filing'}`];
  return [head, ...rows].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n') + '\r\n';
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  return <span className={`text-xs font-semibold ${ok ? 'text-emerald-700' : 'text-rose-700'}`}>{ok ? `✓ ${label}` : `✗ ${label}: check the records`}</span>;
}

export default function RegulatoryReturnsPage() {
  const quarters = useMemo(() => recentQuarterEnds(todayIndia()), []);
  const [quarterEnd, setQuarterEnd] = useState(quarters[0]);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);

  const load = useCallback((qe: string) => {
    setData(null);
    setError(null);
    staffGet(`/api/v1/admin/regulatory-returns/quarterly?quarterEnd=${encodeURIComponent(qe)}`)
      .then((d) => setData(d.return))
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(() => load(quarterEnd)); }, [load, quarterEnd]);

  const downloadCsv = () => {
    if (!data) return;
    const blob = new Blob([toCsv(data)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rbi-p2p-quarterly-return-${data.quarter.end}${data.forFiling ? '' : '-sandbox'}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const L = data?.loans;
  const cell = 'py-1 pr-4';
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="RBI quarterly return"
        description="The statements due at the RBI Regional Office within 15 days after each quarter ends (NBFC-P2P Directions 2025, para 75): loans, escrow funds and complaints. Figures come from the loan book, the escrow ledger and complaint records."
        breadcrumbs={[{ label: 'RBI quarterly return' }]}
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="text-sm space-y-1">
          <label htmlFor="return-quarter" className="block">Quarter ended</label>
          <SelectField id="return-quarter" size="sm" value={quarterEnd} onChange={(e) => setQuarterEnd(e.target.value)} className="w-auto min-w-[200px]">
            {quarters.map((q) => <option key={q} value={q}>{formatIndiaDate(q)}</option>)}
          </SelectField>
        </div>
        <button type="button" onClick={downloadCsv} disabled={!data} className="px-3 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white disabled:opacity-50">Download CSV</button>
        <button type="button" onClick={() => window.print()} disabled={!data} className="px-3 py-2 rounded-lg text-sm font-semibold border border-[var(--bkc-rule)] disabled:opacity-50">Print</button>
      </div>

      {error && <AdminErrorState title="Couldn't build the return" message={error.msg} forbidden={error.forbidden} onRetry={() => load(quarterEnd)} />}
      {!error && !data && <AdminLoadingSkeleton />}
      {data && (
        <>
          <Card className={`p-4 space-y-1 text-sm ${data.forFiling ? '' : 'border-amber-300'}`}>
            <p className="font-semibold">{data.quarter.label}: due at the RBI Regional Office by {formatIndiaDate(data.quarter.dueDate)}.</p>
            {!data.quarter.complete && <p>This quarter is still running: the figures are up to {formatIndiaDate(data.quarter.asOn)} and are not final.</p>}
            {data.environment !== 'PRODUCTION' && <p className="text-amber-800">Sandbox figures: simulated money, not for filing.</p>}
          </Card>

          <Card className="p-4 space-y-2 overflow-x-auto">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="text-base font-semibold">Loans (para 75(1))</h2>
              <span className="space-x-3"><Check ok={data.checks.loans} label="Adds up" /><Check ok={data.checks.matchesPublishedBook} label="Matches the published portfolio figures" /></span>
            </div>
            <table className="text-sm">
              <thead><tr className="text-left text-[var(--bkc-muted)]"><th className={cell}>Item</th><th className={cell}>Number</th><th className={cell}>Principal</th></tr></thead>
              <tbody>
                <tr><td className={cell}>Outstanding at the start of the quarter</td><td className={cell}>{L.outstandingAtStart.count}</td><td className={cell}>{formatInrFromPaise(L.outstandingAtStart.principalPaise, { always: true })}</td></tr>
                <tr><td className={cell}>Disbursed in the quarter</td><td className={cell}>{L.disbursed.count}</td><td className={cell}>{formatInrFromPaise(L.disbursed.principalPaise, { always: true })}</td></tr>
                <tr><td className={cell}>Principal repaid in the quarter</td><td className={cell}>—</td><td className={cell}>{formatInrFromPaise(L.reducedByRepaymentsPaise, { always: true })}</td></tr>
                <tr><td className={cell}>Written off in the quarter</td><td className={cell}>{L.writtenOff.count}</td><td className={cell}>{formatInrFromPaise(L.writtenOff.principalPaise, { always: true })}</td></tr>
                <tr><td className={cell}>Outstanding at the end of the quarter</td><td className={cell}>{L.outstandingAtEnd.count}</td><td className={cell}>{formatInrFromPaise(L.outstandingAtEnd.principalPaise, { always: true })}</td></tr>
                <tr><td className={cell}>Closed in the quarter{L.closed.coolingOffExits ? ` (${L.closed.coolingOffExits} by cooling-off exit)` : ''}</td><td className={cell}>{L.closed.count}</td><td className={cell}>{formatInrFromPaise(L.closed.principalPaise, { always: true })} lent</td></tr>
                <tr><td className={cell}>Lenders with loans outstanding at the end</td><td className={cell}>{L.lendersWithOutstanding}</td><td className={cell} /></tr>
                <tr><td className={cell}>Borrowers with loans outstanding at the end</td><td className={cell}>{L.borrowersWithOutstanding}</td><td className={cell} /></tr>
              </tbody>
            </table>
            <p className="text-xs text-[var(--bkc-muted)]">A loan is closed once its principal is fully repaid, or when the borrower leaves in the cooling-off period. Written-off loans leave the book on their write-off date; the losses are published on the portfolio page.</p>
          </Card>

          <Card className="p-4 space-y-2 overflow-x-auto">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="text-base font-semibold">Escrow funds (para 75(2))</h2>
              <span className="space-x-3"><Check ok={data.checks.escrow} label="Balances are not negative" /><Check ok={data.checks.escrowMatchesObligations} label="Every rupee is accounted for" /></span>
            </div>
            <table className="text-sm">
              <thead><tr className="text-left text-[var(--bkc-muted)]"><th className={cell}>Account</th><th className={cell}>Opening</th><th className={cell}>Credits</th><th className={cell}>Debits</th><th className={cell}>Closing</th></tr></thead>
              <tbody>
                {([['lenders', "Lenders' funds (Escrow 1)"], ['borrowers', "Borrowers' funds (Escrow 2)"]] as const).map(([k, label]) => (
                  <tr key={k}>
                    <td className={cell}>{label}</td>
                    <td className={cell}>{formatInrFromPaise(data.escrow[k].openingPaise, { always: true })}</td>
                    <td className={cell}>{formatInrFromPaise(data.escrow[k].creditsPaise, { always: true })}</td>
                    <td className={cell}>{formatInrFromPaise(data.escrow[k].debitsPaise, { always: true })}</td>
                    <td className={cell}>{formatInrFromPaise(data.escrow[k].closingPaise, { always: true })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="text-sm">
              <caption className="text-left text-sm font-semibold pt-2 pb-1">What the closing balances are held for</caption>
              <tbody>
                {([['lenders', "Lenders' funds (Escrow 1)"], ['borrowers', "Borrowers' funds (Escrow 2)"]] as const).map(([k, label]) =>
                  HELD_FOR[k]
                    .filter(([part]) => !/Unmatched/.test(part) || data.escrow.heldFor[part] !== '0')
                    .map(([part, what], i) => (
                      <tr key={part} className={/Unmatched/.test(part) ? 'text-red-700 dark:text-red-400 font-semibold' : ''}>
                        <td className={cell}>{i === 0 ? label : ''}</td>
                        <td className={cell}>{what}</td>
                        <td className={cell}>{formatInrFromPaise(data.escrow.heldFor[part], { always: true })}</td>
                      </tr>
                    )))}
              </tbody>
            </table>
            <p className="text-xs text-[var(--bkc-muted)]">From the general ledger (accounts 1001 and 1002; what they hold is matched to accounts 2001, 2003 and 2010). Credits are money paid into the escrow account and debits are money paid out. The platform fee is withheld from each payout and stays in Escrow 1 until the Board decides how fees are collected. Any amount not matched to an obligation must be investigated, and the figures reconciled with the escrow bank statement, before filing.</p>
          </Card>

          <Card className="p-4 space-y-2 overflow-x-auto">
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="text-base font-semibold">Complaints (para 75(3))</h2>
              <Check ok={data.checks.complaints} label="Adds up" />
            </div>
            <table className="text-sm">
              <thead><tr className="text-left text-[var(--bkc-muted)]"><th className={cell}>From</th><th className={cell}>Outstanding at start</th><th className={cell}>Received</th><th className={cell}>Reopened</th><th className={cell}>Disposed of</th><th className={cell}>Outstanding at end</th></tr></thead>
              <tbody>
                {([['lenders', 'Lenders'], ['borrowers', 'Borrowers'], ['others', 'Others'], ['total', 'Total']] as const).map(([k, label]) => (
                  <tr key={k} className={k === 'total' ? 'font-semibold' : ''}>
                    <td className={cell}>{label}</td>
                    <td className={cell}>{data.complaints[k].outstandingAtStart}</td>
                    <td className={cell}>{data.complaints[k].received}</td>
                    <td className={cell}>{data.complaints[k].reopened}</td>
                    <td className={cell}>{data.complaints[k].disposed}</td>
                    <td className={cell}>{data.complaints[k].outstandingAtEnd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-[var(--bkc-muted)]">Outstanding at start, plus received, plus reopened, less disposed of, is outstanding at end. A complaint reopened after an earlier quarter does not change that quarter&apos;s figures.</p>
          </Card>

          <Card className="p-4 space-y-1 text-sm">
            <h2 className="text-base font-semibold">Leverage ratio (para 75(4))</h2>
            <p>{data.leverageRatio.note}</p>
          </Card>
        </>
      )}
    </div>
  );
}
