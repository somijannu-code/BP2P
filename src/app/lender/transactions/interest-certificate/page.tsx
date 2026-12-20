'use client';

// Phase 73: printable interest certificate for one financial year — interest actually paid to the
// signed-in lender's bank account, loan by loan, from recorded payouts.
import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Printer, ArrowLeft } from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const rs = (p: string | number) => `₹${formatRupees(Number(p || 0) / 100)}`;

function Certificate() {
  const fy = useSearchParams().get('fy') || '';
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/v1/lender/interest-certificate${fy ? `?fy=${encodeURIComponent(fy)}` : ''}`, { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => { if (!j.success) throw new Error(j.error || 'Could not load the certificate.'); setData(j); })
      .catch((e) => setError(friendlyErrorMessage(e)));
  }, [fy]);

  if (error) return <p className="text-rose-700">{error}</p>;
  if (!data) return <div className="h-40 rounded-xl bg-slate-100 animate-pulse" aria-hidden="true" />;
  const c = data.certificate;
  const issued = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());

  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-rule bg-white p-8 text-ink print:border-0 print:p-0 dark:bg-slate-900 dark:text-slate-100">
      <div className="flex items-center justify-between gap-4 print:hidden mb-6">
        <Link href="/lender/transactions" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:underline"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> Statements</Link>
        <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700">
          <Printer className="w-4 h-4" aria-hidden="true" /> Print or save as PDF
        </button>
      </div>
      <header className="border-b border-rule pb-4 mb-4">
        <p className="text-xs uppercase tracking-wide text-ink-muted">Sandbox document, not valid for tax filing</p>
        <h1 className="text-2xl font-semibold mt-1">Interest certificate</h1>
        <p className="text-sm text-ink-soft">{c.period.label}</p>
      </header>
      <dl className="grid grid-cols-2 gap-2 text-sm mb-6">
        <dt className="text-ink-muted">Lender</dt><dd>{data.lender.name}</dd>
        <dt className="text-ink-muted">Lender reference</dt><dd>{data.lender.participantRef}</dd>
        <dt className="text-ink-muted">Issued on</dt><dd>{issued}</dd>
      </dl>
      {c.loans.length === 0 ? (
        <p className="text-sm text-ink-soft">No interest was paid to you in this financial year.</p>
      ) : (
        <table className="w-full text-sm">
          <caption className="sr-only">Interest paid by loan</caption>
          <thead><tr className="text-left border-b border-rule"><th className="py-2">Loan agreement</th><th className="py-2 text-right">Payments</th><th className="py-2 text-right">Principal returned</th><th className="py-2 text-right">Interest paid</th></tr></thead>
          <tbody>
            {c.loans.map((l: any) => (
              <tr key={l.loan} className="border-b border-rule"><td className="py-2">{l.loan}</td><td className="py-2 text-right">{l.payouts}</td><td className="py-2 text-right money">{rs(l.principalPaise)}</td><td className="py-2 text-right money">{rs(l.interestPaise)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr className="font-semibold"><td className="py-2">Total</td><td /><td className="py-2 text-right money">{rs(c.totalPrincipalReturnedPaise)}</td><td className="py-2 text-right money">{rs(c.totalInterestPaise)}</td></tr></tfoot>
        </table>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm mt-6">
        <dt className="text-ink-muted">Tax deducted at source</dt><dd>{rs(c.taxDeductedPaise)}</dd>
        <dt className="text-ink-muted">Fees deducted from your interest</dt><dd>₹0</dd>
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
