'use client';

import React, { useState, useEffect } from 'react';
import {
  Users,
  TrendingUp,
  FileText,
  CreditCard,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Scale,
  ShieldCheck,
  Building2,
  PieChart,
  ArrowUpRight,
} from 'lucide-react';

interface AnalyticsData {
  participants: {
    totalBorrowers: number;
    totalLenders: number;
  };
  origination: {
    totalApplications: number;
    approvedForListing: number;
    averageRequestedAmountPaise: number;
  };
  marketplace: {
    activeListings: number;
    totalListings: number;
    totalFundedPaise: number;
    totalTargetPaise: number;
    fundingConversionRatioPercent: number;
    averageFundingDurationSeconds: number;
  };
  servicing: {
    activePrincipalOutstandingPaise: number;
    closedLoansCount: number;
    repaymentPerformance: {
      paidCount: number;
      overdueCount: number;
      pendingCount: number;
      onTimeRatePercent: number;
    };
    delinquencyDistribution: {
      current: number;
      sma0: number;
      sma1: number;
      sma2: number;
      npaProxy: number;
    };
  };
  grievances: {
    breakdown: Record<string, number>;
    total: number;
  };
}

export function BusinessAnalyticsView() {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('');

  const fetchAnalytics = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/analytics', {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (json.success && json.analytics) {
        setData(json.analytics);
        setLastRefreshed(new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }));
      } else {
        setError(json.error || 'Failed to load platform analytics');
      }
    } catch (err: any) {
      setError(err.message || 'Network error fetching analytics');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const formatCurrency = (paise: number) => {
    const rupees = (paise || 0) / 100;
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(rupees);
  };

  if (isLoading && !data) {
    return (
      <div className="p-8 max-w-7xl mx-auto flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin" />
        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
          Aggregating verified ledger and origination metrics...
        </p>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Platform Business Analytics
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800">
              PostgreSQL Verified
            </span>
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Real-time regulatory & operational indicators under RBI NBFC-P2P Master Directions
          </p>
        </div>

        <div className="flex items-center gap-3">
          {lastRefreshed && (
            <span className="text-xs text-slate-400 dark:text-slate-500">
              Updated at {lastRefreshed} IST
            </span>
          )}
          <button
            onClick={fetchAnalytics}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          {/* Top 4 Primary KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Participants */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Total Participants
                </span>
                <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                  <Users className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">
                  {data.participants.totalBorrowers + data.participants.totalLenders}
                </span>
                <span className="text-xs text-slate-500">Registered</span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>{data.participants.totalBorrowers} Borrowers</span>
                <span>{data.participants.totalLenders} Lenders</span>
              </div>
            </div>

            {/* Marketplace Listings */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Active Listings
                </span>
                <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">
                  {data.marketplace.activeListings}
                </span>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                  {data.marketplace.fundingConversionRatioPercent}% Conversion
                </span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>{formatCurrency(data.marketplace.totalFundedPaise)} Funded</span>
                <span>{data.marketplace.totalListings} Total</span>
              </div>
            </div>

            {/* Servicing Portfolio */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Outstanding Principal
                </span>
                <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 flex items-center justify-center text-amber-600 dark:text-amber-400">
                  <CreditCard className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">
                  {formatCurrency(data.servicing.activePrincipalOutstandingPaise)}
                </span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>{data.servicing.closedLoansCount} Loans Closed</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {data.servicing.repaymentPerformance.onTimeRatePercent}% On-time
                </span>
              </div>
            </div>

            {/* Grievance Redressal */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Grievance Redressal (§51–53)
                </span>
                <div className="w-8 h-8 rounded-lg bg-purple-50 dark:bg-purple-950/50 flex items-center justify-center text-purple-600 dark:text-purple-400">
                  <Scale className="w-4 h-4" />
                </div>
              </div>
              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 dark:text-white">
                  {data.grievances.total}
                </span>
                <span className="text-xs text-slate-500">Total Filed</span>
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span className="text-amber-600 dark:text-amber-400">
                  {(data.grievances.breakdown.OPEN || 0) + (data.grievances.breakdown.SUBMITTED || 0)} Open
                </span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  {data.grievances.breakdown.RESOLVED || 0} Resolved
                </span>
              </div>
            </div>
          </div>

          {/* Section 2: Origination & Marketplace Metrics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Origination Funnel Card */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 text-sm">
                  <FileText className="w-4 h-4 text-indigo-600" />
                  Origination & Underwriting Funnel
                </h3>
                <span className="text-xs text-slate-500">Model A Retail</span>
              </div>

              <div className="space-y-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Total Applications Received</span>
                  <span className="font-bold text-slate-900 dark:text-white">{data.origination.totalApplications}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Approved for Marketplace Listing</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">{data.origination.approvedForListing}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Average Requested Amount</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatCurrency(data.origination.averageRequestedAmountPaise)}
                  </span>
                </div>

                {/* Progress bar */}
                <div>
                  <div className="flex justify-between text-xs text-slate-500 mb-1">
                    <span>Approval Ratio</span>
                    <span>
                      {data.origination.totalApplications > 0
                        ? Math.round((data.origination.approvedForListing / data.origination.totalApplications) * 100)
                        : 0}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-indigo-600 h-2.5 rounded-full"
                      style={{
                        width: `${
                          data.origination.totalApplications > 0
                            ? (data.origination.approvedForListing / data.origination.totalApplications) * 100
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Marketplace Funding Dynamics */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 text-sm">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  Manual Marketplace Funding Performance
                </h3>
                <span className="text-xs text-slate-500">No Auto-Invest</span>
              </div>

              <div className="space-y-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Total Target Principal</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {formatCurrency(data.marketplace.totalTargetPaise)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Total Funded by Individual Lenders</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(data.marketplace.totalFundedPaise)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-slate-600 dark:text-slate-400">Average Funding Velocity</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {data.marketplace.averageFundingDurationSeconds > 0
                      ? `${Math.round(data.marketplace.averageFundingDurationSeconds / 60)} mins`
                      : 'In Progress'}
                  </span>
                </div>

                {/* Progress bar */}
                <div>
                  <div className="flex justify-between text-xs text-slate-500 mb-1">
                    <span>Overall Capital Allocation Rate</span>
                    <span>{data.marketplace.fundingConversionRatioPercent}%</span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-emerald-500 h-2.5 rounded-full"
                      style={{ width: `${Math.min(data.marketplace.fundingConversionRatioPercent, 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section 3: Internal Delinquency Monitoring */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-3 gap-2">
              <div>
                <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 text-sm">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  Internal Delinquency Monitoring
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Operational portfolio health monitoring based on Days Past Due (DPD). Note: Overdue aging categories and NPA Proxy are internal operational indicators and not statutory prudential asset classifications.
                </p>
              </div>
              <span className="inline-flex items-center text-xs font-medium text-slate-500">
                Total Serviced Loans:{' '}
                {data.servicing.delinquencyDistribution.current +
                  data.servicing.delinquencyDistribution.sma0 +
                  data.servicing.delinquencyDistribution.sma1 +
                  data.servicing.delinquencyDistribution.sma2 +
                  data.servicing.delinquencyDistribution.npaProxy}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2">
              <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-center">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                  Standard (0 DPD)
                </span>
                <p className="text-2xl font-bold text-emerald-900 dark:text-emerald-200 mt-1">
                  {data.servicing.delinquencyDistribution.current}
                </p>
                <span className="text-[10px] text-emerald-700 dark:text-emerald-400">Current Regular</span>
              </div>

              <div className="p-4 rounded-xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 text-center">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-400">
                  Overdue (1–30 DPD)
                </span>
                <p className="text-2xl font-bold text-amber-900 dark:text-amber-200 mt-1">
                  {data.servicing.delinquencyDistribution.sma0}
                </p>
                <span className="text-[10px] text-amber-700 dark:text-amber-400">Early Watch</span>
              </div>

              <div className="p-4 rounded-xl bg-orange-50/60 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-800/40 text-center">
                <span className="text-[11px] font-bold uppercase tracking-wider text-orange-800 dark:text-orange-400">
                  Overdue (31–60 DPD)
                </span>
                <p className="text-2xl font-bold text-orange-900 dark:text-orange-200 mt-1">
                  {data.servicing.delinquencyDistribution.sma1}
                </p>
                <span className="text-[10px] text-orange-700 dark:text-orange-400">Active Delinquent</span>
              </div>

              <div className="p-4 rounded-xl bg-rose-50/60 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/40 text-center">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-400">
                  Overdue (61–90 DPD)
                </span>
                <p className="text-2xl font-bold text-rose-900 dark:text-rose-200 mt-1">
                  {data.servicing.delinquencyDistribution.sma2}
                </p>
                <span className="text-[10px] text-rose-700 dark:text-rose-400">Critical Watch</span>
              </div>

              <div className="p-4 rounded-xl bg-red-100/60 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-center col-span-2 sm:col-span-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-red-900 dark:text-red-300">
                  NPA Proxy (&gt;90 DPD)
                </span>
                <p className="text-2xl font-bold text-red-900 dark:text-red-200 mt-1">
                  {data.servicing.delinquencyDistribution.npaProxy}
                </p>
                <span className="text-[10px] text-red-700 dark:text-red-400">Default Recovery</span>
              </div>
            </div>
          </div>

          {/* Section 4: Repayment Performance & Grievance Categories */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Repayment Health */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 text-sm border-b border-slate-100 dark:border-slate-800 pb-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Escrow 2 Repayment Installment Health
              </h3>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">Paid</span>
                  <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {data.servicing.repaymentPerformance.paidCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">Pending</span>
                  <p className="text-lg font-bold text-slate-700 dark:text-slate-300 mt-0.5">
                    {data.servicing.repaymentPerformance.pendingCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">Overdue</span>
                  <p className="text-lg font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                    {data.servicing.repaymentPerformance.overdueCount}
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex justify-between items-center text-xs text-slate-600 dark:text-slate-400 mb-1">
                  <span>On-time Collection Efficiency</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    {data.servicing.repaymentPerformance.onTimeRatePercent}%
                  </span>
                </div>
                <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-emerald-500 h-2 rounded-full"
                    style={{ width: `${data.servicing.repaymentPerformance.onTimeRatePercent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Grievance Redressal Status Breakdown */}
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <h3 className="font-semibold text-slate-900 dark:text-white flex items-center gap-2 text-sm border-b border-slate-100 dark:border-slate-800 pb-3">
                <Scale className="w-4 h-4 text-purple-600" />
                Customer Grievance Resolution Status (§51–53)
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">Open / Submitted</span>
                  <p className="text-lg font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                    {(data.grievances.breakdown.OPEN || 0) + (data.grievances.breakdown.SUBMITTED || 0)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">In Progress</span>
                  <p className="text-lg font-bold text-indigo-600 dark:text-indigo-400 mt-0.5">
                    {data.grievances.breakdown.INVESTIGATING || 0}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">Resolved</span>
                  <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {data.grievances.breakdown.RESOLVED || 0}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 text-center">
                  <span className="text-xs text-slate-500">Escalated</span>
                  <p className="text-lg font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                    {data.grievances.breakdown.ESCALATED || 0}
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/40 text-xs text-indigo-900 dark:text-indigo-300">
                <strong>Statutory Compliance:</strong> Grievance Redressal Officer (GRO) SLA enforces final disposal
                within the statutory maximum of one month (30 calendar days) pursuant to Paragraph 51 of RBI NBFC-P2P Master Directions, 2025 (RBI/DOR/2025-26/370).
                Unresolved disputes beyond one month may be escalated to the RBI Regional Office (Paragraph 52) or, where eligible under scheme jurisdiction criteria, to the Reserve Bank – Integrated Ombudsman Scheme (Paragraph 53).
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
