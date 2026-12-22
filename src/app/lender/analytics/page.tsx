'use client';

// =============================================================================
// Bankscart lender portfolio overview — Route: /lender/analytics
// Refreshed layout: 4 KPIs (active principal, annualised XIRR return from real
// cash flows, interest received, interest scheduled), trailing 6-month SVG
// repayment bar chart, tenure breakdown, and concise risk disclosure pop-up.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  LenderEmptyState,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  BarChart3,
  PieChart,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatInr, formatInrFromPaise } from '@/lib/ui/format';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { InfoTooltip } from '@/components/ui/InfoTooltip';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

export default function LenderAnalyticsPage() {
  const { tp, tpv } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [dashboardData, setDashboardData] = useState<any | null>(null);
  const [investments, setInvestments] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalyticsRequest = () => {
    Promise.all([
      fetch('/api/v1/lender/dashboard', { credentials: 'same-origin' }).then((r) => r.json()),
      fetch('/api/v1/lender/investments', { credentials: 'same-origin' }).then((r) => r.json()),
    ])
      .then(([dashJson, invJson]) => {
        if (!dashJson.success) throw apiError(dashJson, 'Failed to load portfolio analytics.');
        setDashboardData(dashJson.data);
        setInvestments(invJson.investments || []);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchAnalytics = () => {
    setLoading(true);
    setError(null);
    return fetchAnalyticsRequest();
  };

  useEffect(() => {
    fetchAnalyticsRequest();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-14 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !dashboardData) {
    return (
      <LenderErrorState
        title={tp("Couldn't load your portfolio")}
        message={error || 'Unable to compute portfolio metrics.'}
        onRetry={fetchAnalytics}
      />
    );
  }

  const { metrics, analyticsTruthfulness, returns } = dashboardData;
  const confirmedCommitments = BigInt(metrics.confirmedCommitmentsPaise || metrics.totalCommittedPaise || 0);
  const disbursedPrincipal = BigInt(metrics.disbursedPrincipalPaise || metrics.totalDisbursedPaise || 0);
  const notYetPaidOut = confirmedCommitments > disbursedPrincipal ? confirmedCommitments - disbursedPrincipal : 0n;
  const outstanding = BigInt(metrics.outstandingPrincipalPaise || 0);
  const interestScheduled = BigInt(metrics.interestScheduledPaise || 0);
  const interestEarned = BigInt(metrics.interestReceivedPaise || metrics.totalInterestEarnedPaise || 0);
  const annualisedReturnPct: number | null =
    typeof returns?.annualisedReturnPct === 'number' && Number.isFinite(returns.annualisedReturnPct)
      ? returns.annualisedReturnPct
      : null;
  const monthlyBuckets: Array<{ month: string; label: string; totalPaise: string }> =
    Array.isArray(returns?.monthlyCashFlows) ? returns.monthlyCashFlows : [];
  const maxMonthTotal = monthlyBuckets.reduce(
    (mx, b) => (Number(b.totalPaise) > mx ? Number(b.totalPaise) : mx),
    0
  );

  // Breakdown by tenure using strict integer-paise BigInt arithmetic
  const tenureMapPaise: Record<number, bigint> = {};
  let totalTenurePrincipalPaise = 0n;
  investments.forEach((inv) => {
    const t = Number(inv.tenureMonths || 0);
    if (t <= 0) return;
    const amt = BigInt(inv.committedAmountPaise || 0);
    tenureMapPaise[t] = (tenureMapPaise[t] || 0n) + amt;
    totalTenurePrincipalPaise += amt;
  });

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Portfolio')}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/lender/transactions/interest-certificate"
              className="rounded-lg border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-3 py-1.5 text-sm font-medium text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)]"
            >
              {tp('Download PDF')}
            </Link>
            <button
              onClick={fetchAnalytics}
              className="p-2 rounded-lg text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)]"
              title={tp('Refresh')}
              aria-label={tp('Refresh')}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        }
        breadcrumbs={[{ label: tp('Portfolio') }]}
      />

      {/* 4 Headline Portfolio KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Active principal')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-ink)] truncate">{formatInrFromPaise(outstanding)}</p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">
            {Number(metrics.activeInvestmentsCount || 0) === 1
              ? tp('1 active loan')
              : tpv('{n} active loans', { n: Number(metrics.activeInvestmentsCount || 0) })}
          </p>
          {notYetPaidOut > 0n && (
            <p className="mt-0.5 text-[11px] text-[var(--bkc-muted)]">
              {tpv('Committed, not yet paid out: {amount}', { amount: formatInrFromPaise(notYetPaidOut) })}
            </p>
          )}
        </div>
        <div className="rounded-xl border bkc-kpi-highlight p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)] flex items-center gap-1.5">
            <span>{tp('Annualised return')}</span>
            <InfoTooltip title={tp('How returns % is calculated')}>
              <p>{tp('Annualised money-weighted return (XIRR) computed only from actual dated disbursement and repayment cash flows in this sandbox. Returns are not assured; borrower defaults reduce actual returns.')}</p>
            </InfoTooltip>
          </p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-primary-hover)] truncate">
            {annualisedReturnPct !== null ? `${annualisedReturnPct.toFixed(1)}% p.a.` : tp('Too early')}
          </p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">
            {tp('Annualised from actual cash flows · not assured')}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Interest earned')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-credit)] truncate">{formatInrFromPaise(interestEarned)}</p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">{tp('Gross · before tax')}</p>
        </div>
        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Interest still to come')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-ink)] truncate">{formatInrFromPaise(interestScheduled)}</p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">{tp('Contractual schedule (not yet received)')}</p>
        </div>
      </div>

      {/* Pure SVG 6-Month Cash Flow Bar Chart */}
      {monthlyBuckets.length > 0 && (
        <section className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-bold text-[var(--bkc-ink)]">{tp('Repayments received (last 6 months)')}</h2>
            <span className="text-xs text-[var(--bkc-muted)]">{tp('Principal + Interest')}</span>
          </div>
          <svg viewBox="0 0 600 135" className="w-full h-36" role="img" aria-label={tp('Repayments received (last 6 months)')}>
            {monthlyBuckets.map((b, i) => {
              const val = Number(b.totalPaise || 0);
              const barH = maxMonthTotal > 0 ? Math.max(val > 0 ? 6 : 2, Math.round((val / maxMonthTotal) * 86)) : 2;
              const x = 28 + i * 94;
              const y = 104 - barH;
              const isLast = i === monthlyBuckets.length - 1;
              return (
                <g key={b.month}>
                  <rect
                    x={x}
                    y={y}
                    width={48}
                    height={barH}
                    rx={6}
                    fill={val === 0 ? '#E2E8F0' : isLast ? '#0B57D0' : '#BFDBFE'}
                  />
                  {val > 0 && (
                    <text x={x + 24} y={y - 6} textAnchor="middle" fontSize="11" fontWeight="700" className="fill-[var(--bkc-ink)]">
                      {formatInr(val / 100)}
                    </text>
                  )}
                  <text x={x + 24} y={124} textAnchor="middle" fontSize="11" className="fill-[var(--bkc-muted)]">
                    {b.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </section>
      )}

      {/* Breakdown Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[var(--bkc-rule)]">
            <h3 className="text-sm font-bold text-[var(--bkc-ink)] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
              {tp('Loan lengths')}
            </h3>
            <InfoTooltip title={tp('How to read these figures.')}>
              <p>{tpv("Commitments you haven't confirmed are never counted as lent. Money committed is shown apart from money paid out to borrowers, and scheduled interest is shown apart from interest you have received. Repayments here are sandbox tests ({sim} test repayments, {real} real bank settlements).", { sim: analyticsTruthfulness?.simulatedRepaymentEventsCount || 0, real: analyticsTruthfulness?.actualSettlementEventsCount || 0 })}</p>
            </InfoTooltip>
          </div>

          {Object.keys(tenureMapPaise).length === 0 ? (
            <LenderEmptyState
              title={tp('Nothing to show yet')}
              description={tp('Tenure breakdown will be generated automatically as participations are formed.')}
              actionText="Browse Marketplace"
              actionHref="/lender/marketplace"
              icon={<PieChart className="w-6 h-6" />}
            />
          ) : (
            <div className="space-y-3">
              {Object.entries(tenureMapPaise).map(([months, amtPaise]) => {
                const pct =
                  totalTenurePrincipalPaise > 0n
                    ? Number((amtPaise * 1000n) / totalTenurePrincipalPaise) / 10
                    : 0;
                return (
                  <div key={months} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-[var(--bkc-body)]">
                        {Number(months) === 1 ? tp('1 month') : tpv('{n} months', { n: months })}
                      </span>
                      <span className="font-bold text-[var(--bkc-ink)]">
                        {formatInr(Number(amtPaise) / 100)} ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full bg-[var(--bkc-surface-alt)] rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-[var(--bkc-primary)] h-2 rounded-full"
                        style={{ width: `${Math.min(pct, 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--bkc-ink)] flex items-center gap-2 pb-3 border-b border-[var(--bkc-rule)]">
            <ShieldCheck className="w-4 h-4 text-[var(--bkc-credit)]" aria-hidden="true" />
            {tp('Risks and rules to know')}
          </h3>
          <p className="text-sm text-[var(--bkc-body)] leading-relaxed">
            <LegalPhrase text={'Returns are not guaranteed: P2P loans are unsecured and you can lose some or all of what you lend.'} />
          </p>
          <RulesDisclosure title={tp('View risks and limits')}>
            <h3>{tp('Returns are not guaranteed (paras 26 and 40)')}</h3>
            <p>
              <LegalPhrase text={'P2P loans are unsecured, so you can lose some or all of what you lend. Bankscart does not guarantee that your principal or any minimum return will be repaid. Rates shown are what borrowers agreed to pay, not a promised return.'} />
            </p>
            <h3>{tp('How repayments shrink what you are owed')}</h3>
            <p>
              {tp('Loans are repaid in monthly EMIs on a reducing balance. As borrowers repay principal, the amount you are owed falls, and so does the interest charged on it.')}
            </p>
            <h3>{tp('Lending limits (paras 26 and 28)')}</h3>
            <p>
              <LegalPhrase text={'You can lend at most ₹50,000 to any one borrower across all P2P platforms. Your total P2P lending across platforms is capped at ₹50,00,000, or ₹10,00,000 without a CA net-worth certificate. These rules come from the RBI NBFC-P2P Directions, 2025.'} />
            </p>
          </RulesDisclosure>
        </div>
      </div>
    </div>
  );
}
