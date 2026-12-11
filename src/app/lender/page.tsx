'use client';

// =============================================================================
// Bankscart Institutional Lender Portal — Primary Overview Dashboard
// Route: /lender
// Phase 20: Complete Lender Portal Modernization
// Shows real PostgreSQL data: Portfolio metrics, commitments, servicing & statutory caps
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  LenderStatCard,
  CommitmentStatusBadge,
  KycStatusIndicator,
  ModelABanner,
  StatutoryExposureMeter,
  LenderEmptyState,
  LenderErrorState,
  RiskGradeBadge,
} from '@/components/lender/LenderComponents';
import {
  Wallet,
  TrendingUp,
  Receipt,
  Search,
  CheckSquare,
  ShieldCheck,
  Coins,
  ArrowRight,
  Clock,
  RefreshCw,
  FileCheck2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { LenderPayinsPanel } from '@/components/lender/LenderPayinsPanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboardRequest = () => {
    fetch('/api/v1/lender/dashboard', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load lender dashboard.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw new Error(payload.error || 'Failed to load dashboard data.');
        setData(payload.data);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchDashboard = () => {
    setLoading(true);
    setError(null);
    return fetchDashboardRequest();
  };

  useEffect(() => {
    fetchDashboardRequest();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-20 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
        <div className="h-48 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <LenderErrorState
        title="Failed to load dashboard"
        message={error || 'Unknown error occurred'}
        onRetry={fetchDashboard}
      />
    );
  }

  const { lender, metrics, limits, recentCommitments, activeInvestments, marketplaceSummary, pendingActions } = data;

  const totalCommittedRupees = Number(metrics.confirmedCommitmentsPaise || metrics.totalCommittedPaise) / 100;
  const pendingCommitmentsRupees = Number(metrics.pendingCommitmentsPaise || 0) / 100;
  const principalRecoveredRupees = Number(metrics.simulatedPrincipalRepaidPaise || metrics.totalPrincipalRecoveredPaise) / 100;
  const interestEarnedRupees = Number(metrics.simulatedInterestCreditedPaise || metrics.totalInterestEarnedPaise) / 100;
  const interestScheduledRupees = Number(metrics.interestScheduledPaise || 0) / 100;
  const outstandingRupees = Number(metrics.outstandingPrincipalPaise) / 100;
  const upcomingRepaymentsRupees = Number(metrics.upcomingRepaymentsPaise) / 100;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <LenderPageHeader
        title={`Welcome, ${lender.fullName}`}
        description="Monitor individual loan opportunities, affirmative commitments, active loan participations, and repayment schedules under RBI NBFC-P2P Directions."
        badge={<KycStatusIndicator status={lender.kycStatus} />}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/lender/marketplace"
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center gap-1.5"
            >
              <Search className="w-3.5 h-3.5" />
              Browse Marketplace ({marketplaceSummary.totalOpportunitiesAvailable})
            </Link>
            <button
              onClick={fetchDashboard}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh Dashboard"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        }
      />

      {/* Model A Compliance Banner */}
      <ModelABanner />

      {/* Pending Actions Alert (if any) */}
      {(pendingActions.pendingAgreementSignaturesCount > 0 || pendingActions.pendingConfirmationsCount > 0) && (
        <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Clock className="w-5 h-5 text-amber-600 shrink-0" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <span className="font-bold">Pending Actions Required:</span>{' '}
              {pendingActions.pendingAgreementSignaturesCount > 0 && (
                <span>{pendingActions.pendingAgreementSignaturesCount} loan agreement(s) await digital execution. </span>
              )}
              {pendingActions.pendingConfirmationsCount > 0 && (
                <span>{pendingActions.pendingConfirmationsCount} commitment draft(s) await affirmative consent. </span>
              )}
            </div>
          </div>
          <Link
            href={pendingActions.pendingAgreementSignaturesCount > 0 ? '/lender/agreements' : '/lender/commitments'}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white hover:bg-amber-700 transition-colors shrink-0"
          >
            Review Now →
          </Link>
        </div>
      )}

      {/* Payments due for loans the lender chose to fund (Phase 65E) */}
      <LenderPayinsPanel />

      {/* Core Financial Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label="Confirmed Commitments"
          value={formatRupees(totalCommittedRupees)}
          subtext={`Pending: ${formatRupees(pendingCommitmentsRupees)} • ${metrics.activeInvestmentsCount} active loans`}
          icon={<Coins className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label="Outstanding Principal"
          value={formatRupees(outstandingRupees)}
          subtext={`Disbursed: ${formatRupees(Number(metrics.disbursedPrincipalPaise || 0) / 100)} (excluding pending)`}
          icon={<Wallet className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Principal Repaid (Simulated)"
          value={formatRupees(principalRecoveredRupees)}
          subtext="₹0 actual bank settlement (Sandbox)"
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Interest Credited (Simulated)"
          value={formatRupees(interestEarnedRupees)}
          subtext={`Scheduled (not received): ${formatRupees(interestScheduledRupees)}`}
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Simulated', positive: true }}
        />
      </div>

      {/* Statutory Exposure Cap Progress Meter */}
      <StatutoryExposureMeter
        utilizedPaise={limits.totalUtilizedPaise}
        maxCapPaise={limits.statutoryAggregateCapPaise}
        hasCaCert={limits.hasCaNetWorthCert}
      />

      {/* Dual Column: Recent Commitments & Active Loan Participations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Column: Recent Commitments */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-indigo-600" />
                Recent Commitments
              </h2>
              <p className="text-xs text-slate-500">Affirmative opportunity selections</p>
            </div>
            <Link
              href="/lender/commitments"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {recentCommitments.length === 0 ? (
            <LenderEmptyState
              title="No investment commitments yet"
              description="Explore vetted borrower loan opportunities on the manual marketplace and make your first explicit commitment."
              actionText="Browse Marketplace"
              actionHref="/lender/marketplace"
              icon={<Search className="w-6 h-6" />}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentCommitments.map((c: any) => (
                <div key={c.id} className="py-3 flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        {c.reference_number || `CMT-${c.id}`}
                      </span>
                      {c.borrower_risk_grade && <RiskGradeBadge grade={c.borrower_risk_grade} />}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {c.loan_purpose || 'Personal Loan'} • {c.loan_tenure_months || 24}M @ {Number(c.annual_interest_rate_bps || 1400) / 100}%
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {formatRupees(Number(c.commitment_amount_paise) / 100)}
                    </div>
                    <CommitmentStatusBadge status={c.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: Active Loan Participations */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-600" />
                Active Loan Participations
              </h2>
              <p className="text-xs text-slate-500">Servicing status & reducing-balance recoveries</p>
            </div>
            <Link
              href="/lender/investments"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {activeInvestments.length === 0 ? (
            <LenderEmptyState
              title="No active loan participations"
              description="When borrower loan requests reach 100% funding and dual loan agreements are executed, active loans appear here."
              actionText="View Commitments"
              actionHref="/lender/commitments"
              icon={<Wallet className="w-6 h-6" />}
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeInvestments.map((inv: any) => (
                <div key={inv.id} className="py-3 flex items-center justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                        {inv.agreementNumber}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-sm bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                        {inv.borrowerCode}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Share: {(inv.shareBps / 100).toFixed(2)}% • DPD: {inv.currentDpd} ({inv.dpdBucket})
                    </p>
                  </div>
                  <div className="text-right space-y-1">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      {formatRupees(Number(inv.committedAmountPaise) / 100)}
                    </div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      +{formatRupees((Number(inv.principalRecoveredPaise) + Number(inv.interestEarnedPaise)) / 100)} recovered
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
