'use client';
import { formatInrFromPaise } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';
// Phase 70: no-dues certificates (NOC) for the borrower's closed loans. Issued when operations close a
// fully repaid loan (maker-checker). The certificate opens in a popup and can be printed or saved as PDF.
import React, { useEffect, useState } from 'react';
import { TermsPopup } from '@/components/ui/TermsConsent';
import { BankscartLogo } from '@/components/brand/BankscartLogo';

type Noc = {
  agreementId: string;
  agreementNumber: string;
  principalPaise: string;
  tenureMonths: number;
  totalRepaidPaise: string;
  nocNumber: string;
  issuedAt: string | null;
  borrowerName: string | null;
  panMasked: string | null;
};

const rupees = (paise: string) => formatInrFromPaise(paise || 0);
const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';

export function BorrowerNoDuesPanel() {
  const { tp } = useI18n();
  const [nocs, setNocs] = useState<Noc[]>([]);
  const [open, setOpen] = useState<Noc | null>(null);

  useEffect(() => {
    fetch('/api/v1/borrower/repayments/noc', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => setNocs(j?.success ? j.certificates || [] : []))
      .catch(() => setNocs([]));
  }, []);

  if (nocs.length === 0) return null;

  return (
    <section aria-labelledby="noc-heading" className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
      <h2 id="noc-heading" className="text-lg font-semibold text-ink dark:text-white">
        {tp('Closed loans')}
      </h2>
      <ul className="divide-y divide-rule dark:divide-slate-800">
        {nocs.map((n) => (
          <li key={n.agreementId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <div className="font-semibold font-mono text-ink dark:text-white">{n.agreementNumber}</div>
              <div className="text-xs text-ink-muted">
                {tp('Fully repaid · closed on')} {day(n.issuedAt)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(n)}
              className="px-3 py-1.5 rounded-lg border border-rule text-sm font-semibold text-ink dark:text-slate-200 hover:bg-paper dark:hover:bg-slate-800"
            >
              {tp("View no-dues certificate")}
            </button>
          </li>
        ))}
      </ul>

      <TermsPopup open={Boolean(open)} onClose={() => setOpen(null)} title={tp('No-dues certificate')}>
        {open && (
          <div className="space-y-3">
            <div className="pb-2 border-b border-rule/70 dark:border-slate-800">
              <BankscartLogo variant="full" size="sm" />
            </div>
            <p className="text-xs text-ink-muted">{tp('Certificate number')} {open.nocNumber}</p>
            <p>
              {tp('This is to certify that')} <strong>{open.borrowerName || 'the borrower'}</strong>
              {open.panMasked ? ` (PAN ${open.panMasked})` : ''} has repaid in full the loan under agreement{' '}
              <strong className="font-mono">{open.agreementNumber}</strong>.
            </p>
            <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
              <dt className="text-ink-muted">{tp('Loan amount')}</dt>
              <dd className="money">{rupees(open.principalPaise)}</dd>
              <dt className="text-ink-muted">{tp('Term')}</dt>
              <dd>{open.tenureMonths} {tp('months')}</dd>
              <dt className="text-ink-muted">{tp('Total repaid')}</dt>
              <dd className="money">{rupees(open.totalRepaidPaise)}</dd>
              <dt className="text-ink-muted">{tp('Closed on')}</dt>
              <dd>{day(open.issuedAt)}</dd>
            </dl>
            <p>{tp('Nothing is owed on this loan, and it has been closed.')}</p>
            <p className="text-xs text-ink-muted">{tp('Issued by Bankscart. Sandbox record: no real money moved.')}</p>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-sm font-semibold"
            >
              {tp("Print or save as PDF")}
            </button>
            <a href={`/api/v1/borrower/repayments/noc?format=pdf&agreementId=${encodeURIComponent(String(open.agreementId))}`} className="ml-2 inline-flex px-3 py-1.5 rounded-lg border border-rule text-sm font-semibold">
              {tp('Download PDF')}
            </a>
          </div>
        )}
      </TermsPopup>
    </section>
  );
}
