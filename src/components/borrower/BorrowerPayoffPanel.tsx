'use client';
import { apiError } from '@/lib/client/api-error';
import { formatInrFromPaise } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';
// Phase 70: early payoff (foreclosure) quote for each of the borrower's active loans.
// The quote is real (computed from the repayment schedule). Paying it is not open yet: the server
// refuses until the prepayment and interest-waiver policies are approved, so the button stays off
// and says why. Nothing here moves money.
import React, { useEffect, useState } from 'react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

type Quote = {
  agreementId: string;
  agreementNumber: string;
  validUntil: string;
  components: {
    dueNowPaise: string;
    futurePrincipalPaise: string;
    currentPeriodScheduledInterestPaise: string;
    prepaymentChargePaise: string;
  };
  indicativeTotalExcludingCurrentPeriodInterestPaise: string;
  indicativeTotalIncludingFullCurrentPeriodInterestPaise: string;
  unpaidInstallments: number;
  payable: boolean;
};

const rupees = (paise: string | number) => formatInrFromPaise(paise || 0);

export function BorrowerPayoffPanel() {
  const { tp, tpv } = useI18n();
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch('/api/v1/borrower/repayments/installments', { credentials: 'same-origin' });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw apiError(j, 'Could not load your loans.');
        const ids = Array.from(new Set<string>((j.installments || []).map((i: any) => String(i.agreement_id))));
        const out: Quote[] = [];
        for (const id of ids) {
          const q = await fetch(`/api/v1/borrower/repayments/payoff?agreementId=${encodeURIComponent(id)}`, { credentials: 'same-origin' });
          const qj = await q.json().catch(() => ({}));
          if (q.ok && qj.success && qj.quote) out.push(qj.quote);
        }
        if (!cancelled) setQuotes(out);
      } catch (e) {
        if (!cancelled) setError(friendlyErrorMessage(e as Error));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-sm text-debit">{error}</p>;
  if (!quotes || quotes.length === 0) return null;

  return (
    <section aria-labelledby="payoff-heading" className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div>
        <h2 id="payoff-heading" className="text-lg font-semibold text-ink dark:text-white">
          {tp('Pay off your loan early')}
        </h2>
        <p className="text-sm text-ink-muted dark:text-slate-400">{tp('What it would take to close each loan today.')}</p>
      </div>
      {quotes.map((q) => (
        <div key={q.agreementId} className="rounded-lg border border-rule dark:border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="font-semibold font-mono text-ink dark:text-white">{q.agreementNumber}</span>
            <span className="text-xs text-ink-muted">
              {q.unpaidInstallments === 1 ? tp('1 EMI left · valid until end of today') : tpv('{n} EMIs left · valid until end of today', { n: q.unpaidInstallments })}
            </span>
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">{tp('EMIs already due')}</dt>
              <dd className="money">{rupees(q.components.dueNowPaise)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">{tp('Remaining principal')}</dt>
              <dd className="money">{rupees(q.components.futurePrincipalPaise)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">{tp("This month's interest (up to)")}</dt>
              <dd className="money">{rupees(q.components.currentPeriodScheduledInterestPaise)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-ink-muted">{tp('Early payoff charge')}</dt>
              <dd className="money">{rupees(q.components.prepaymentChargePaise)}</dd>
            </div>
          </dl>
          <p className="text-sm text-ink dark:text-slate-200">
            {tp('To close today:')} <strong className="money">{rupees(q.indicativeTotalExcludingCurrentPeriodInterestPaise)}</strong> {tp('to')}{' '}
            <strong className="money">{rupees(q.indicativeTotalIncludingFullCurrentPeriodInterestPaise)}</strong>, depending on how this
            month&apos;s interest is charged.
          </p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-muted dark:text-slate-400">
              {tp('Paying off early opens once the early-payoff terms are approved. Until then, keep paying your EMIs as scheduled.')}
            </p>
            <button
              type="button"
              disabled
              className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-sm font-semibold opacity-50 cursor-not-allowed"
              title={tp('Not available yet')}
            >
              {tp("Pay off now")}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
