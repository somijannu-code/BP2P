'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// Phase 73: printable interest certificate for one financial year — interest actually paid to the
// signed-in lender's bank account, loan by loan, from recorded payouts.
import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Printer, ArrowLeft } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatInr } from '@/lib/ui/format';

// A tax document: every amount to the paisa, always with two decimals.
const rs = (p: string | number) => formatInr(Number(p || 0) / 100, { always: true });

function Certificate() {
  const { tp } = useI18n();
  const fy = useSearchParams().get('fy') || '';
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/v1/lender/interest-certificate${fy ? `?fy=${encodeURIComponent(fy)}` : ''}`, { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => { if (!j.success) throw apiError(j, 'Could not load the certificate.'); setData(j); })
      .catch((e) => setError(friendlyErrorMessage(e)));
  }, [fy]);

  if (error) return <p className="text-rose-700">{error}</p>;
  if (!data) return <div className="h-40 rounded-xl bg-slate-100 animate-pulse" aria-hidden="true" />;
  const c = data.certificate;
  const issued = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-rule bg-white p-8 text-ink print:border-0 print:p-0 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex items-center justify-between gap-4 print:hidden mb-6">
        <Link href="/lender/transactions" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:underline"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tp('Statements')}</Link>
        <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700">
          <Printer className="w-4 h-4" aria-hidden="true" /> {tp('Print or save as PDF')}
        </button>
        <a href={`/api/v1/lender/interest-certificate?format=pdf${fy ? `&fy=${encodeURIComponent(fy)}` : ''}`} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold border border-rule">
          {tp('Download PDF')}
        </a>
      </div>
      <header className="border-b border-rule pb-4 mb-4">
        <p className="text-xs uppercase tracking-wide text-ink-muted">{tp('Sandbox document, not valid for tax filing')}</p>
        <h1 className="text-2xl font-semibold mt-1">{tp('Interest certificate')}</h1>
        <p className="text-sm text-ink-soft">{c.period.label}</p>
      </header>
      <dl className="grid grid-cols-2 gap-2 text-sm mb-6">
        <dt className="text-ink-muted">{tp('Lender')}</dt><dd>{data.lender.name}</dd>
        <dt className="text-ink-muted">{tp('Lender reference')}</dt><dd>{data.lender.participantRef}</dd>
        <dt className="text-ink-muted">{tp('Issued on')}</dt><dd>{issued}</dd>
      </dl>
      {c.loans.length === 0 ? (
        <p className="text-sm text-ink-soft">{tp('No interest was paid to you in this financial year.')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">{tp('Interest paid by loan')}</caption>
            <thead><tr className="text-left border-b border-rule"><th className="py-2">{tp('Loan agreement')}</th><th className="py-2 text-right">{tp('Payments')}</th><th className="py-2 text-right">{tp('Principal returned')}</th><th className="py-2 text-right">{tp('Interest paid')}</th></tr></thead>
            <tbody>
              {c.loans.map((l: any) => (
                <tr key={l.loan} className="border-b border-rule"><td className="py-2">{l.loan}</td><td className="py-2 text-right">{l.payouts}</td><td className="py-2 text-right money">{rs(l.principalPaise)}</td><td className="py-2 text-right money">{rs(l.interestPaise)}</td></tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td className="py-2">{tp('Total')}</td><td /><td className="py-2 text-right money">{rs(c.totalPrincipalReturnedPaise)}</td><td className="py-2 text-right money">{rs(c.totalInterestPaise)}</td></tr></tfoot>
          </table>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm mt-6">
        <dt className="text-ink-muted">{tp('Tax deducted at source')}</dt><dd>{rs(c.taxDeductedPaise)}</dd>
        <dt className="text-ink-muted">{tp('Fees deducted from your interest')}</dt><dd>₹0</dd>
      </dl>
      <p className="text-xs text-ink-muted mt-6">{c.basis} Interest from P2P lending is taxable income; please check with your tax adviser.</p>
    </article>
  );
}

export default function InterestCertificatePage() {
  return (
    <Suspense fallback={<div className="h-40 rounded-xl bg-slate-100 animate-pulse" aria-hidden="true" />}>
      <Certificate />
    </Suspense>
  );
}
