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

export default function PortfolioAnalyticsPage() {
  const [loading, setLoading] = useState<boolean>(true);
  const [dashboardData, setDashboardData] = useState<any | null>(null);
  const [investments, setInvestments] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = () => {
    setLoading(true);
    setError(null);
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
        setError(err.message);
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    fetchAnalytics();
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

  const { metrics, limits } = dashboardData;
  const totalCommitted = Number(metrics.totalCommittedPaise) / 100;
  const principalRecovered = Number(metrics.totalPrincipalRecoveredPaise) / 100;
  const interestEarned = Number(metrics.totalInterestEarnedPaise) / 100;
  const outstanding = Number(metrics.outstandingPrincipalPaise) / 100;

  // Breakdown by tenure
  const tenureMap: Record<number, number> = {};
  investments.forEach((inv) => {
    const t = inv.tenureMonths || 24;
    tenureMap[t] = (tenureMap[t] || 0) + (Number(inv.committedAmountPaise) / 100);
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

      {/* Primary Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label="Committed Capital"
          value={formatRupees(totalCommitted)}
          subtext="Total principal allocated"
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label="Outstanding Principal"
          value={formatRupees(outstanding)}
          subtext="Active credit exposure"
          icon={<Coins className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Principal Amortized"
          value={formatRupees(principalRecovered)}
          subtext="Returned to lender account"
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Realized Interest"
          value={formatRupees(interestEarned)}
          subtext="Cumulative earned income"
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Realized', positive: true }}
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
              <p className="text-xs text-slate-500">Distribution of committed principal across repayment terms</p>
            </div>
          </div>

          {Object.keys(tenureMap).length === 0 ? (
            <LenderEmptyState
              title="No active investments to analyze"
              description="Tenure breakdown will be generated automatically as you commit to loan opportunities."
              actionText="Browse Marketplace"
              actionHref="/lender/marketplace"
              icon={<PieChart className="w-6 h-6" />}
            />
          ) : (
            <div className="space-y-3">
              {Object.entries(tenureMap).map(([months, amt]) => {
                const pct = totalCommitted > 0 ? (amt / totalCommitted) * 100 : 0;
                return (
                  <div key={months} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {months} Months Term
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {formatRupees(amt)} ({pct.toFixed(1)}%)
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
