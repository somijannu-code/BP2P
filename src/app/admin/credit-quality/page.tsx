'use client';

// Phase 90: how the paid-out loans are doing, by grade, month paid out, purpose and where the income figure came
// from. Counts and amounts; no percentages, because a few loans would make them misleading.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { staffGet, StaffApiError } from '@/components/admin/useStaffRole';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

const VIEWS = [
  ['grade', 'By grade', 'Grade'],
  ['month', 'By month paid out', 'Paid out in'],
  ['purpose', 'By purpose', 'Purpose'],
  ['income', 'By where the income figure came from', 'Income'],
] as const;
const BUCKET: Record<string, string> = { '1-30': '1 to 30 days late', '31-60': '31 to 60 days late', '61-90': '61 to 90 days late', '90+': 'Over 90 days late' };
const rs = (p: string) => formatInrFromPaise(p, { always: true });
const loansWord = (n: number) => `${n} ${n === 1 ? 'loan' : 'loans'}`;

/** Two lines: the amount, and how many loans it is. Zero is shown quietly. */
function Cell({ loans, paise }: { loans: number; paise: string }) {
  if (loans === 0) return <td className="px-3 py-2.5 text-right text-[var(--bkc-muted)]">None</td>;
  return <td className="px-3 py-2.5 text-right"><span className="block whitespace-nowrap font-medium text-[var(--bkc-ink)]">{rs(paise)}</span><span className="text-xs text-[var(--bkc-muted)]">{loansWord(loans)}</span></td>;
}

/** Outstanding money, split into on time and overdue. The table next to it has the same figures in words. */
function Bar({ row }: { row: any }) {
  const total = Number(BigInt(row.outstandingPaise));
  if (total === 0) return null;
  const late = row.overdue.reduce((t: number, b: any) => t + Number(BigInt(b.outstandingPaise)), 0);
  return (
    <div className="mt-1.5 flex h-1.5 w-full max-w-[10rem] overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" aria-hidden="true">
      <div className="bg-emerald-600" style={{ width: `${((total - late) / total) * 100}%` }} />
      <div className="bg-rose-600" style={{ width: `${(late / total) * 100}%` }} />
    </div>
  );
}

export default function CreditQualityPage() {
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const load = useCallback(() => {
    staffGet('/api/v1/admin/credit-quality')
      .then((j) => { setReport(j.report); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="Credit quality"
        description="How the loans we have paid out are doing: what is still owed, what is late and what was written off."
        breadcrumbs={[{ label: 'Credit quality' }]}
      />
      {error ? <AdminErrorState title="Couldn't load credit quality" message={error.msg} forbidden={error.forbidden} onRetry={load} />
        : !report ? <AdminLoadingSkeleton />
        : report.total.loans === 0 ? <AdminEmptyState title="No loans paid out yet" description="Figures appear here after the first loan is paid out." />
        : (
          <>
            <Card className="space-y-3 p-5">
              <p className="text-xs text-[var(--bkc-muted)]">As on {formatIndiaDate(report.asOn)}. {report.reconciled ? 'Every table below adds up to the published loan figures.' : 'These tables do not add up to the published loan figures. Tell the finance team before using them.'}</p>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[['Paid out', report.total.loans, report.total.paidOutPaise], ['Still owed', report.total.outstandingLoans, report.total.outstandingPaise],
                  ['Late', report.total.overdue.reduce((n: number, b: any) => n + b.loans, 0), report.total.overdue.reduce((t: bigint, b: any) => t + BigInt(b.outstandingPaise), 0n).toString()],
                  ['Written off', report.total.writtenOffLoans, report.total.writtenOffPaise]].map(([label, loans, paise]) => (
                  <div key={String(label)}>
                    <dt className="text-xs text-[var(--bkc-muted)]">{label}</dt>
                    <dd className="text-lg font-semibold text-[var(--bkc-ink)]">{rs(String(paise))}</dd>
                    <dd className="text-xs text-[var(--bkc-muted)]">{loansWord(Number(loans))}</dd>
                  </div>
                ))}
              </dl>
              {report.total.loans < 30 && <p className="text-xs text-[var(--bkc-muted)]">With this few loans, one late loan changes the picture a lot. Look at the loans themselves before drawing conclusions.</p>}
            </Card>
            {VIEWS.map(([key, title, head]) => (
              <Card key={key} className="space-y-2 p-5">
                <h2 id={`cq-${key}`} className="text-base font-semibold text-[var(--bkc-ink)]">{title}</h2>
                <div className="overflow-x-auto" role="region" aria-labelledby={`cq-${key}`} tabIndex={0}>
                  <table className="w-full min-w-[60rem] text-sm">
                    <thead className="border-b border-[var(--bkc-rule)] text-xs text-[var(--bkc-muted)]">
                      <tr>
                        <th scope="col" className="px-3 py-2 text-left font-medium">{head}</th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">Paid out</th>
                        <th scope="col" className="px-3 py-2 text-right font-medium">Still owed</th>
                        {report.total.overdue.map((b: any) => <th key={b.bucket} scope="col" className="px-3 py-2 text-right font-medium">{BUCKET[b.bucket]}</th>)}
                        <th scope="col" className="px-3 py-2 text-right font-medium">Written off</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--bkc-rule)]">
                      {report.groups[key].map((r: any) => (
                        <tr key={r.key} className="align-top">
                          <th scope="row" className="min-w-[11rem] px-3 py-2.5 text-left font-medium text-[var(--bkc-ink)]">{r.label}<Bar row={r} /></th>
                          <Cell loans={r.loans} paise={r.paidOutPaise} />
                          <Cell loans={r.outstandingLoans} paise={r.outstandingPaise} />
                          {r.overdue.map((b: any) => <Cell key={b.bucket} loans={b.loans} paise={b.outstandingPaise} />)}
                          <Cell loans={r.writtenOffLoans} paise={r.writtenOffPaise} />
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            ))}
            <p className="text-xs text-[var(--bkc-muted)]">In the bars, green is money still owed on loans that are up to date and red is money owed on late loans.</p>
          </>
        )}
    </div>
  );
}
