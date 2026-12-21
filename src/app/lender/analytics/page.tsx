'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Portfolio Analytics & Risk Concentration Page
// Route: /lender/analytics
// Phase 20: Complete Lender Portal Modernization
// Derived strictly from verified PostgreSQL records — zero guaranteed return claims
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  LenderStatCard,
  LenderEmptyState,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  PieChart,
  TrendingUp,
  Wallet,
  ShieldCheck,
  AlertTriangle,
  Receipt,
  Coins,
  RefreshCw,
  BarChart3,
  Percent,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { formatInr } from '@/lib/ui/format';

export default function PortfolioAnalyticsPage() {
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
      .then(([dash, inv]) => {
        if (!dash.success) throw apiError(dash, "Couldn't load your home page. Please try again.");
        setDashboardData(dash.data);
        setInvestments(inv.investments || []);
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
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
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
        title={tp('Couldn\'t load your portfolio')}
        message={error || 'Unable to compute portfolio metrics.'}
        onRetry={fetchAnalytics}
      />
    );
  }

  const { metrics, analyticsTruthfulness } = dashboardData;
  const pendingCommitments = BigInt(metrics.pendingCommitmentsPaise || 0);
  const confirmedCommitments = BigInt(metrics.confirmedCommitmentsPaise || metrics.totalCommittedPaise || 0);
  const disbursedPrincipal = BigInt(metrics.disbursedPrincipalPaise || metrics.totalDisbursedPaise || 0);
  const principalRecovered = BigInt(metrics.principalRepaidPaise || metrics.totalPrincipalRecoveredPaise || 0);
  const interestScheduled = BigInt(metrics.interestScheduledPaise || 0);
  const interestEarned = BigInt(metrics.interestReceivedPaise || metrics.totalInterestEarnedPaise || 0);
  const outstanding = BigInt(metrics.outstandingPrincipalPaise || 0);
  // Confirmed but not yet paid out to a borrower (Phase 78): never negative.
  const notYetPaidOut = confirmedCommitments > disbursedPrincipal ? confirmedCommitments - disbursedPrincipal : 0n;
  const actualBankSettlementInterest = BigInt(metrics.actualBankSettlementInterestPaise || 0);

  // Breakdown by tenure using strict integer-paise BigInt arithmetic (never floating point accumulation)
  const tenureMapPaise: Record<number, bigint> = {};
  let totalTenurePrincipalPaise = 0n;
  investments.forEach((inv) => {
    const t = Number(inv.tenureMonths || 24);
    const amt = BigInt(inv.committedAmountPaise || 0);
    tenureMapPaise[t] = (tenureMapPaise[t] || 0n) + amt;
    totalTenurePrincipalPaise += amt;
  });

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Portfolio')}
        description={tp('Where your money is lent, for how long, how repayments are going and what you have actually earned. Built only from recorded transactions.')}
        actions={
          <button
            onClick={fetchAnalytics}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={tp('Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
        breadcrumbs={[{ label: tp('Portfolio') }]}
      />


      {/* How to read these figures (truthfulness notice, kept short) */}
      <p className="rounded-xl border border-rule bg-white p-4 text-sm text-ink-soft dark:border-slate-800 dark:bg-slate-900">
        <strong className="font-semibold text-ink dark:text-white">{tp('How to read these figures.')} </strong>
        {tpv("Commitments you haven't confirmed are never counted as lent. Money committed is shown apart from money paid out to borrowers, and scheduled interest is shown apart from interest you have received. Repayments here are sandbox tests ({sim} test repayments, {real} real bank settlements).", { sim: analyticsTruthfulness?.simulatedRepaymentEventsCount || 0, real: analyticsTruthfulness?.actualSettlementEventsCount || 0 })}
      </p>

      {/* Primary Metrics: Pipeline vs Disbursed vs Simulated Cashflows */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label={tp('Confirmed Commitments')}
          value={formatInr(Number(confirmedCommitments) / 100)}
          subtext={tpv('Pending review: {amount} (not realized)', { amount: formatInr(Number(pendingCommitments) / 100) })}
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label={tp('Still owed to you')}
          value={formatInr(Number(outstanding) / 100)}
          subtext={tpv('Paid out: {d} • Principal repaid (sandbox): {r}', { d: formatInr(Number(disbursedPrincipal) / 100), r: formatInr(Number(principalRecovered) / 100) })}
          icon={<Coins className="w-5 h-5" />}
        />
        <LenderStatCard
          label={tp('Interest still to come')}
          value={formatInr(Number(interestScheduled) / 100)}
          subtext={tp('Contractual schedule (not yet received)')}
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label={tp('Interest received (sandbox)')}
          value={formatInr(Number(interestEarned) / 100)}
          subtext={tpv('Reached your bank: {s} • Committed, not yet paid out: {p}', { s: formatInr(Number(actualBankSettlementInterest) / 100), p: formatInr(Number(notYetPaidOut) / 100) })}
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Sandbox', positive: true }}
        />
      </div>

      {/* Analytics Breakdown Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Tenure Exposure Breakdown */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-indigo-600" />
                {tp('Loan lengths')}
              </h3>
              <p className="text-xs text-slate-500">{tp("How your lending is spread across loan lengths")}</p>
            </div>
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
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {Number(months) === 1 ? tp('1 month') : tpv('{n} months', { n: months })}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatInr(Number(amtPaise) / 100)} ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-indigo-600 h-2 rounded-full"
                        style={{ width: `${Math.min(pct, 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Regulatory Truthfulness & Return Disclaimers */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                {tp('Risks and rules to know')}
              </h3>
            </div>
          </div>

          <div className="space-y-3 text-sm text-ink-soft dark:text-slate-400 leading-relaxed">
            <p><LegalPhrase text={'Returns are not guaranteed: P2P loans are unsecured and you can lose some or all of what you lend.'} /></p>
            <RulesDisclosure title={tp('View risks and limits')}>
              <h3>{tp("Returns are not guaranteed (paras 26 and 40)")}</h3>
              <p>
                <LegalPhrase text={'P2P loans are unsecured, so you can lose some or all of what you lend. Bankscart does not guarantee that your principal or any minimum return will be repaid. Rates shown are what borrowers agreed to pay, not a promised return.'} />
              </p>
              <h3>{tp('How repayments shrink what you are owed')}</h3>
              <p>
                {tp('Loans are repaid in monthly EMIs on a reducing balance. As borrowers repay principal, the amount you are owed falls, and so does the interest charged on it.')}
              </p>
              <h3>{tp("Lending limits (paras 26 and 28)")}</h3>
              <p>
                <LegalPhrase text={'You can lend at most ₹50,000 to any one borrower across all P2P platforms. Your total P2P lending across platforms is capped at ₹50,00,000, or ₹10,00,000 without a CA net-worth certificate. These rules come from the RBI NBFC-P2P Directions, 2025.'} />
              </p>
            </RulesDisclosure>
          </div>
        </div>
      </div>
    </div>
  );
}
