'use client';

// =============================================================================
// Bankscart lender loans — Route: /lender/investments
// Phase 20; Phase 73: active and closed loans from the lender portfolio API with principal and
// interest received, fees, outstanding principal, days past due and NPA flag. Own loans only.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  LenderStatCard,
  LenderEmptyState,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import { Wallet, Receipt, TrendingUp, Coins, ChevronRight, RefreshCw } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

const rs = (paise: string | number | null | undefined) => formatInr(Number(paise || 0) / 100);

const STATUS_STYLE: Record<string, string> = {
  ON_TIME: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300',
  OVERDUE: 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300',
  NPA: 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300',
  CLOSED: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  WRITTEN_OFF: 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300',
};

type Tpv = (phrase: string, vars: Record<string, string | number | null | undefined>) => string;
const plainTpv: Tpv = (phrase, vars) => phrase.replace(/\{(\w+)\}/g, (_m, k) => String(vars[k] ?? ''));

function statusText(l: any, tpv: Tpv = plainTpv): string {
  if (l.status === 'CLOSED') return tpv('Closed', {});
  if (l.status === 'WRITTEN_OFF') {
    const rec = Number(l.recoveredAfterWriteOffPaise || 0);
    const loss = rs(l.netWriteOffLossPaise ?? (Number(l.writtenOffPrincipalPaise || 0) + Number(l.writtenOffInterestPaise || 0)));
    return rec > 0
      ? tpv('Written off · loss {loss} after {rec} recovered', { loss, rec: rs(rec) })
      : tpv('Written off · loss {loss}', { loss });
  }
  if (l.status === 'NPA') return tpv('NPA · {n} days overdue', { n: l.dpd });
  if (l.status === 'OVERDUE') return tpv('{n} days overdue', { n: l.dpd });
  return tpv('On time', {});
}

export default function LenderLoansPage() {
  const { t: tr, tp, tpv } = useI18n();
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'active' | 'closed'>('active');

  const request = () =>
    fetch('/api/v1/lender/portfolio', { credentials: 'same-origin' })
      .then((res) => res.json().then((j) => ({ ok: res.ok, j })))
      .then(({ ok, j }) => {
        if (!ok || !j.success) throw apiError(j, "Couldn't load your loans. Please try again.");
        setData(j);
      })
      .catch((err) => setError(friendlyErrorMessage(err)))
      .finally(() => setLoading(false));
  const load = () => {
    setLoading(true);
    setError(null);
    request();
  };

  useEffect(() => {
    request();
  }, []);

  const active: any[] = data?.active || [];
  const closed: any[] = data?.closed || [];
  const rows = tab === 'active' ? active : closed;
  const t = data?.totals || {};

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tr('l.inv.title')}
        description={tr('l.inv.description')}
        actions={
          <div className="flex items-center gap-2">
            <button onClick={load} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title={tp('Refresh')} aria-label={tp('Refresh loans')}>
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
            <Link href="/lender/transactions" className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700">
              {tp('Statements')}
            </Link>
          </div>
        }
        breadcrumbs={[{ label: tp('My loans') }]}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard label={tp('Principal lent')} value={rs(t.principalLentPaise)} subtext={`${active.length} active · ${closed.length} closed`} icon={<Wallet className="w-5 h-5" />} highlight />
        <LenderStatCard label={tp('Principal received')} value={rs(t.principalReceivedPaise)} subtext={tp('Paid back to you')} icon={<Receipt className="w-5 h-5" />} />
        <LenderStatCard label={tp('Interest received')} value={rs(t.interestReceivedPaise)} subtext={tp('Fees deducted: ₹0')} icon={<TrendingUp className="w-5 h-5" />} />
        <LenderStatCard label={tp('Outstanding principal')} value={rs(t.outstandingPrincipalPaise)} subtext={tpv('In NPA: {amount}', { amount: rs(t.npaOutstandingPaise) })} icon={<Coins className="w-5 h-5" />} />
      </div>

      <div role="tablist" aria-label={tp('Loan status')} className="inline-flex rounded-lg border border-rule dark:border-slate-800 p-1 bg-white dark:bg-slate-900">
        {(['active', 'closed'] as const).map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`px-4 py-1.5 rounded-md text-sm font-medium ${tab === k ? 'bg-brand-600 text-white' : 'text-ink-soft hover:bg-slate-50 dark:hover:bg-slate-800'}`}>
            {k === 'active' ? tr('l.inv.tabActive', { count: active.length }) : tr('l.inv.tabClosed', { count: closed.length })}
          </button>
        ))}
      </div>

      {error && <LenderErrorState title={tr('l.inv.loadError')} message={error} onRetry={load} />}
      {loading && !error && <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" aria-hidden="true" />}

      {!loading && !error && rows.length === 0 && (
        <LenderEmptyState
          title={tab === 'active' ? tr('l.inv.noActive') : tr('l.inv.noClosed')}
          description={tab === 'active' ? tr('l.inv.emptyActiveBody') : tr('l.inv.emptyClosedBody')}
          actionText={tab === 'active' ? 'Browse loans' : undefined}
          actionHref={tab === 'active' ? '/lender/marketplace' : undefined}
          icon={<Wallet className="w-6 h-6" />}
        />
      )}

      {!loading && !error && rows.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{tab === 'active' ? 'Active loans' : 'Closed loans'}</caption>
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-ink-muted">
                <tr>
                  <th className="px-4 py-3">{tp('Loan')}</th>
                  <th className="px-4 py-3">{tp('Terms')}</th>
                  <th className="px-4 py-3 text-right">{tp('Lent')}</th>
                  <th className="px-4 py-3 text-right">{tp('Principal back')}</th>
                  <th className="px-4 py-3 text-right">{tp('Interest')}</th>
                  <th className="px-4 py-3 text-right">{tp('Fees')}</th>
                  <th className="px-4 py-3 text-right">{tp('Outstanding')}</th>
                  <th className="px-4 py-3">{tp('Status')}</th>
                  <th className="px-4 py-3 md:sticky md:right-0 bg-slate-50 dark:bg-slate-800/60"><span className="sr-only">{tp('Actions')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((l) => (
                  <tr key={l.participationId}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink dark:text-white">{l.agreementNumber}</div>
                      <div className="text-xs text-ink-muted">{l.borrowerCode || 'Borrower'} · {l.purpose ? humanizeCode(l.purpose) : 'Loan'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{(l.interestRateBps / 100).toFixed(2)}{tp('% a year')}</div>
                      <div className="text-xs text-ink-muted">{l.tenureMonths} {tp('months · paid out')} {formatIndiaDate(l.disbursedOn)}</div>
                    </td>
                    <td className="px-4 py-3 text-right money">{rs(l.principalLentPaise)}</td>
                    <td className="px-4 py-3 text-right money">{rs(l.principalReceivedPaise)}</td>
                    <td className="px-4 py-3 text-right money">{rs(l.interestReceivedPaise)}</td>
                    <td className="px-4 py-3 text-right money">{rs(l.feesDeductedPaise)}</td>
                    <td className="px-4 py-3 text-right money">{rs(l.outstandingPrincipalPaise)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${STATUS_STYLE[l.status] || STATUS_STYLE.ON_TIME}`}>{statusText(l, tpv)}</span>
                      {BigInt(l.awaitingPayoutPaise || '0') > 0n && (
                        <div className="text-xs text-ink-muted mt-1">{rs(l.awaitingPayoutPaise)} {tp('on its way to your bank')}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right md:sticky md:right-0 bg-white dark:bg-slate-900">
                      <Link href={`/lender/investments/${l.participationId}`} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200">
                        {tp('Schedule')} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-xs text-ink-muted border-t border-rule dark:border-slate-800">
            {tpv('A loan is an NPA (non-performing asset) when an EMI is more than {n} days overdue. Returns are not assured, and money comes back only as the borrower repays.', { n: data?.npaDpdThreshold ?? 90 })}
          </p>
        </div>
      )}
    </div>
  );
}
