'use client';

// =============================================================================
// Bankscart lender loans — Route: /lender/investments
// Phase 20; Phase 73: active and closed loans from the lender portfolio API with principal and
// interest received, fees, outstanding principal, days past due and NPA flag. Own loans only.
// Upgraded with SegmentedControl tabs and responsive app-like list rows.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  RiskGradeBadge,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';
import { Amount } from '@/components/ui/Amount';
import { StatTile } from '@/components/ui/StatTile';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { AddToCalendar } from '@/components/calendar/AddToCalendar';
import { useI18n } from '@/lib/i18n/client';

const rs = (paise: string | number | null | undefined) => formatInr(Number(paise || 0) / 100);

const STATUS_STYLE: Record<string, string> = {
  ON_TIME: 'bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]',
  OVERDUE: 'bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]',
  NPA: 'bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]',
  CLOSED: 'bg-[var(--bkc-surface-alt)] text-[var(--bkc-body)]',
  WRITTEN_OFF: 'bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]',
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
          {active.length > 0 && <AddToCalendar kind="lender" href="/api/v1/lender/calendar" />}
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-xl text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)]"
            title={tp('Refresh')}
            aria-label={tp('Refresh loans')}
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
          </button>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          highlight
          label={tp('Principal lent')}
          value={<Amount paise={t.principalLentPaise || '0'} size="md" />}
          subtext={tpv('{a} active · {c} closed', { a: active.length, c: closed.length })}
        />
        <StatTile
          label={tp('Principal received')}
          value={<Amount paise={t.principalReceivedPaise || '0'} size="md" />}
          subtext={tp('Paid back to you')}
        />
        <StatTile
          label={tp('Interest received')}
          value={<Amount paise={t.interestReceivedPaise || '0'} size="md" tone="credit" />}
          subtext={tp('Fees deducted: ₹0')}
        />
        <StatTile
          label={tp('Outstanding principal')}
          value={<Amount paise={t.outstandingPrincipalPaise || '0'} size="md" />}
          subtext={tpv('In NPA: {amount}', { amount: rs(t.npaOutstandingPaise) })}
        />
      </div>

      <SegmentedControl<'active' | 'closed'>
        ariaLabel={tp('Loan status')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'active', label: tr('l.inv.tabActive', { count: active.length }) },
          { value: 'closed', label: tr('l.inv.tabClosed', { count: closed.length }) },
        ]}
      />

      {error && <LenderErrorState title={tr('l.inv.loadError')} message={error} onRetry={load} />}
      {loading && !error && <SkeletonList rows={4} />}

      {!loading && !error && rows.length === 0 && (
        <EmptyState
          illustration="portfolio"
          title={tab === 'active' ? tr('l.inv.noActive') : tr('l.inv.noClosed')}
          description={tab === 'active' ? tr('l.inv.emptyActiveBody') : tr('l.inv.emptyClosedBody')}
          action={tab === 'active' ? { label: tp('Browse loans'), href: '/lender/marketplace' } : undefined}
        />
      )}

      {!loading && !error && rows.length > 0 && (
        <div className="bkc-card overflow-hidden">
          {/* Mobile & Compact List Rows */}
          <ul className="divide-y divide-[var(--bkc-rule)] md:hidden">
            {rows.map((l) => (
              <li key={l.participationId}>
                <Link
                  href={`/lender/investments/${l.participationId}`}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bkc-surface-alt)]/60 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--bkc-ink)] truncate">
                        {l.borrowerCode || l.agreementNumber}
                      </span>
                      {l.riskGrade && <RiskGradeBadge grade={l.riskGrade} />}
                    </div>
                    <p className="text-xs text-[var(--bkc-muted)] truncate">
                      {l.agreementNumber} · {l.purpose ? tp(humanizeCode(l.purpose)) : tp('Loan')}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${STATUS_STYLE[l.status] || STATUS_STYLE.ON_TIME}`}>
                        {statusText(l, tpv)}
                      </span>
                      {l.disbursedOn && (
                        <span className="text-[11px] text-[var(--bkc-muted)]">
                          {formatIndiaDate(l.disbursedOn)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-right">
                    <div>
                      <span className="block text-[11px] text-[var(--bkc-muted)]">{tp('Outstanding')}</span>
                      <Amount paise={l.outstandingPrincipalPaise || '0'} size="sm" />
                    </div>
                    <ChevronRight className="w-4 h-4 text-[var(--bkc-muted)]" aria-hidden="true" />
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          {/* Desktop List Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">{tab === 'active' ? tp('Active loans') : tp('Closed loans')}</caption>
              <thead className="bg-[var(--bkc-canvas)] border-b border-[var(--bkc-rule)] text-xs font-semibold text-[var(--bkc-muted)]">
                <tr>
                  <th className="px-4 py-3">{tp('Loan')}</th>
                  <th className="px-4 py-3">{tp('Terms')}</th>
                  <th className="px-4 py-3 text-right">{tp('Lent')}</th>
                  <th className="px-4 py-3 text-right">{tp('Principal back')}</th>
                  <th className="px-4 py-3 text-right">{tp('Interest')}</th>
                  <th className="px-4 py-3 text-right">{tp('Outstanding')}</th>
                  <th className="px-4 py-3">{tp('Status')}</th>
                  <th className="px-4 py-3"><span className="sr-only">{tp('Actions')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bkc-rule)]">
                {rows.map((l) => (
                  <tr key={l.participationId} className="hover:bg-[var(--bkc-canvas)]/60 transition-colors">
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[var(--bkc-ink)]">{l.borrowerCode || l.agreementNumber}</span>
                        {l.riskGrade && <RiskGradeBadge grade={l.riskGrade} />}
                      </div>
                      <div className="text-xs text-[var(--bkc-muted)] mt-0.5">
                        {l.agreementNumber} · {l.purpose ? tp(humanizeCode(l.purpose)) : tp('Loan')}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[var(--bkc-ink)]">
                        {(l.interestRateBps / 100).toFixed(2)}{tp('% a year')}
                      </div>
                      <div className="text-xs text-[var(--bkc-muted)]">
                        {l.tenureMonths} {tp('months · paid out')} {formatIndiaDate(l.disbursedOn)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right"><Amount paise={l.principalLentPaise} size="sm" /></td>
                    <td className="px-4 py-3.5 text-right"><Amount paise={l.principalReceivedPaise} size="sm" /></td>
                    <td className="px-4 py-3.5 text-right"><Amount paise={l.interestReceivedPaise} size="sm" tone="credit" /></td>
                    <td className="px-4 py-3.5 text-right"><Amount paise={l.outstandingPrincipalPaise} size="sm" /></td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLE[l.status] || STATUS_STYLE.ON_TIME}`}>
                        {statusText(l, tpv)}
                      </span>
                      {BigInt(l.awaitingPayoutPaise || '0') > 0n && (
                        <div className="text-xs text-[var(--bkc-muted)] mt-1">
                          {rs(l.awaitingPayoutPaise)} {tp('on its way to your bank')}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Link
                        href={`/lender/investments/${l.participationId}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bkc-surface-alt)] text-[var(--bkc-ink)] hover:bg-[var(--bkc-primary-soft)] hover:text-[var(--bkc-primary)] transition-colors"
                      >
                        {tp('Timeline')} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-4 py-3 text-xs text-[var(--bkc-muted)] border-t border-[var(--bkc-rule)]">
            {tpv('A loan is an NPA (non-performing asset) when an EMI is more than {n} days overdue. Returns are not assured, and money comes back only as the borrower repays.', { n: data?.npaDpdThreshold ?? 90 })}
          </p>
        </div>
      )}
    </div>
  );
}
