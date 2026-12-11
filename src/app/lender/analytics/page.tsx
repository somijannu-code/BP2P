'use client';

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
  ModelABanner,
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
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function PortfolioAnalyticsPage() {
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
        if (!dash.success) throw new Error(dash.error || 'Failed to load dashboard data');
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
        title="Failed to load portfolio analytics"
        message={error || 'Unable to compute portfolio metrics.'}
        onRetry={fetchAnalytics}
      />
    );
  }

  const { metrics, analyticsTruthfulness } = dashboardData;
  const requestedCommitments = BigInt(metrics.requestedCommitmentsPaise || metrics.confirmedCommitmentsPaise || metrics.totalCommittedPaise || 0);
  const pendingCommitments = BigInt(metrics.pendingCommitmentsPaise || 0);
  const confirmedCommitments = BigInt(metrics.confirmedCommitmentsPaise || metrics.totalCommittedPaise || 0);
  const disbursedPrincipal = BigInt(metrics.disbursedPrincipalPaise || metrics.totalDisbursedPaise || 0);
  const principalRecovered = BigInt(metrics.principalRepaidPaise || metrics.totalPrincipalRecoveredPaise || 0);
  const interestScheduled = BigInt(metrics.interestScheduledPaise || 0);
  const interestEarned = BigInt(metrics.interestReceivedPaise || metrics.totalInterestEarnedPaise || 0);
  const outstanding = BigInt(metrics.outstandingPrincipalPaise || 0);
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
        title="Portfolio Analytics & Risk Concentration"
        description="Comprehensive breakdown of committed capital, tenure exposure, delinquency health, and realized cashflow yield. Derived strictly from verified transactional records."
        actions={
          <button
            onClick={fetchAnalytics}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Refresh Analytics"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
        breadcrumbs={[{ label: 'Portfolio Analytics' }]}
      />

      <ModelABanner />

      {/* Sandbox & Truthfulness Notice */}
      <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200">
        <span className="font-bold block mb-0.5">
          Sandbox Financial Truthfulness &amp; Classification Notice ({analyticsTruthfulness?.simulatedRepaymentEventsCount || 0} Simulated Repayment Events / {analyticsTruthfulness?.actualSettlementEventsCount || 0} Actual Bank Settlements)
        </span>
        Pending commitments (DRAFT / PENDING_CONFIRMATION) are never counted as confirmed commitments or realized investments. Confirmed commitments are separated from Disbursed Principal (ACTIVE agreements). Contractual Scheduled Interest is not Interest Received, and sandbox simulated repayments reflect zero real bank money movement.
      </div>

      {/* Primary Metrics: Pipeline vs Disbursed vs Simulated Cashflows */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label="Confirmed Commitments"
          value={formatRupees(Number(confirmedCommitments) / 100)}
          subtext={`Pending review: ${formatRupees(Number(pendingCommitments) / 100)} (not realized)`}
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label="Disbursed &amp; Outstanding"
          value={formatRupees(Number(outstanding) / 100)}
          subtext={`Disbursed: ${formatRupees(Number(disbursedPrincipal) / 100)} • Repaid (Sim): ${formatRupees(Number(principalRecovered) / 100)}`}
          icon={<Coins className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Scheduled Interest (Illustrative)"
          value={formatRupees(Number(interestScheduled) / 100)}
          subtext="Contractual schedule (not yet received)"
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Simulated Interest Credited"
          value={formatRupees(Number(interestEarned) / 100)}
          subtext={`Actual bank settlement: ${formatRupees(Number(actualBankSettlementInterest) / 100)} • Pipeline: ${formatRupees(Number(requestedCommitments) / 100)}`}
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Simulated', positive: true }}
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
                Tenure Concentration
              </h3>
              <p className="text-xs text-slate-500">Distribution of loan participations across repayment terms (paise-exact)</p>
            </div>
          </div>

          {Object.keys(tenureMapPaise).length === 0 ? (
            <LenderEmptyState
              title="No active investments to analyze"
              description="Tenure breakdown will be generated automatically as participations are formed."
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
                        {months} Months Term
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatRupees(Number(amtPaise) / 100)} ({pct.toFixed(1)}%)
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
                Statutory Return & Performance Standards
              </h3>
              <p className="text-xs text-slate-500">Mandated disclosures under RBI NBFC-P2P Directions 2025</p>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Zero Assured Returns Policy (RBI Para 26 & 40)
              </span>
              <p>
                Peer-to-peer lending is uncollateralized and carries credit risk. Bankscart does not guarantee principal recovery or minimum returns. Any historical rate shown reflects borrower contractual rates, not guaranteed yields.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Reducing Balance Amortization Method
              </span>
              <p>
                All loans amortize on a standard monthly reducing balance formula. As borrowers repay principal, your outstanding exposure decreases correspondingly, reducing the ongoing interest base.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Statutory Diversification Mandate (RBI Para 28)
              </span>
              <p>
                To minimize default impact, no single lender may commit more than ₹50,000 to an individual borrower across all P2P platforms. Total aggregate P2P exposure across platforms is capped at ₹50,00,000 (₹10,00,000 without CA Net-Worth Certificate under Para 26).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
