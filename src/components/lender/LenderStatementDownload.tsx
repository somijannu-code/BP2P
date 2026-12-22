'use client';
import { useI18n } from '@/lib/i18n/client';
import { SelectField } from '@/components/ui/SelectField';

// Phase 73: download the lender's own statement for a date range (CSV, built on the server from
// recorded pay-ins, refunds and payouts), and open the yearly interest certificate.
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Download, FileText } from 'lucide-react';

function todayIndia(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function fyOptions(today: string): string[] {
  const y = Number(today.slice(0, 4));
  const start = Number(today.slice(5, 7)) >= 4 ? y : y - 1;
  return [0, 1, 2].map((k) => `${start - k}-${String((start - k + 1) % 100).padStart(2, '0')}`);
}

export function LenderStatementDownload() {
  const { tp } = useI18n();
  const today = useMemo(() => todayIndia(), []);
  const fys = useMemo(() => fyOptions(today), [today]);
  const [from, setFrom] = useState(`${fys[0].slice(0, 4)}-04-01`);
  const [to, setTo] = useState(today);
  const [fy, setFy] = useState(fys[0]);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to) && from <= to;
  const href = `/api/v1/lender/statements?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&format=csv`;

  return (
    <section aria-labelledby="stmt-h" className="grid gap-4 md:grid-cols-2">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 id="stmt-h" className="text-base font-semibold text-ink dark:text-white">{tp('Download a statement')}</h2>
        <p className="text-sm text-ink-muted">{tp('Commitments, money paid in, refunds, and repayments paid to you, with principal and interest shown separately.')}</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-ink-soft">{tp('From')}
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="block mt-1 px-3 py-2 rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-800 text-ink dark:text-white" />
          </label>
          <label className="text-sm text-ink-soft">{tp('To')}
            <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="block mt-1 px-3 py-2 rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-800 text-ink dark:text-white" />
          </label>
          {valid ? (
            <a href={href} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700">
              <Download className="w-4 h-4" aria-hidden="true" /> {tp('Download CSV')}
            </a>
          ) : (
            <span className="text-sm text-rose-700">{tp('Choose a start date on or before the end date.')}</span>
          )}
        </div>
      </div>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="text-base font-semibold text-ink dark:text-white">{tp('Interest certificate')}</h2>
        <p className="text-sm text-ink-muted">{tp("Interest paid to your bank account in a financial year (April to March), loan by loan, for your tax return.")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[160px] space-y-1">
            <label htmlFor="stmt-fy" className="block text-xs font-semibold text-[var(--bkc-ink)]">{tp('Financial year')}</label>
            <SelectField id="stmt-fy" value={fy} onChange={(e) => setFy(e.target.value)}>
              {fys.map((f) => <option key={f} value={f}>{tp('FY')} {f}</option>)}
            </SelectField>
          </div>
          <Link href={`/lender/transactions/interest-certificate?fy=${fy}`} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold border border-brand-600 text-brand-700 hover:bg-brand-50 dark:text-brand-300">
            <FileText className="w-4 h-4" aria-hidden="true" /> {tp('View certificate')}
          </Link>
        </div>
      </div>
    </section>
  );
}
