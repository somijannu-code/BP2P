'use client';

// =============================================================================
// Bankscart Lender Repayments & Cashflow Portal
// Route: /lender/repayments
// Phase 20: Complete Lender Portal Modernization
// Shows reducing-balance collections, pro-rata lender shares, and simulator notices
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  LenderStatCard,
  LenderEmptyState,
  LenderErrorState,
  ModelABanner,
} from '@/components/lender/LenderComponents';
import {
  Receipt,
  TrendingUp,
  Calendar,
  Clock,
  ShieldAlert,
  Coins,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { LenderRepaymentPayoutsPanel } from '@/components/lender/LenderRepaymentPayoutsPanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderRepaymentsPage() {
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboardRequest = () => {
    fetch('/api/v1/servicing/lender/dashboard', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch servicing dashboard.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw new Error(payload.error || 'Failed to load servicing data');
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
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <LenderErrorState
        title="Failed to load repayment cashflow"
        message={error || 'Unable to load repayment data.'}
        onRetry={fetchDashboard}
      />
    );
  }

  const participations = data.participations || [];
  const totalCommittedRupees = Number(data.totalCommittedPaise || 0) / 100;
  const principalReceivedRupees = Number(data.totalPrincipalReceivedPaise || 0) / 100;
  const interestReceivedRupees = Number(data.totalInterestReceivedPaise || 0) / 100;
  const totalReturnsRupees = Number(data.totalReturnsReceivedPaise || 0) / 100;

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="Repayments & Cashflow Servicing"
        description="Monitor pro-rata monthly EMI collections, principal amortizations, earned interest credits, and delinquency management under RBI NBFC-P2P Directions."
        actions={
          <button
            onClick={fetchDashboard}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title="Refresh Repayments"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
        breadcrumbs={[{ label: 'Repayments & Cashflow' }]}
      />

      {/* Mandatory Sandbox Simulator Disclaimer Banner */}
      <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold uppercase tracking-wider text-[11px] text-amber-800 dark:text-amber-300">
            [SANDBOX PAYMENT SIMULATOR — NO REAL MONEY MOVEMENT]
          </p>
          <p className="leading-relaxed">
            All repayment collections and lender attributions shown in this environment are simulated for system verification and testing. In sandbox mode, no actual bank accounts are debited or credited, and no funds are settled to lender bank accounts. No escrow bank partner has been appointed yet; live banking integrations will be considered only after the platform obtains a Certificate of Registration (CoR) from the Reserve Bank of India.
          </p>
        </div>
      </div>

      <ModelABanner />

      {/* Phase 65K: actual repayment shares paid out from the Borrowers' Escrow */}
      <LenderRepaymentPayoutsPanel />

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label="Total Invested Principal"
          value={formatRupees(totalCommittedRupees)}
          subtext="Participating agreements"
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label="Principal Recovered"
          value={formatRupees(principalReceivedRupees)}
          subtext="Simulated principal credits"
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Interest Earned"
          value={formatRupees(interestReceivedRupees)}
          subtext="Simulated interest income"
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Realized', positive: true }}
        />
        <LenderStatCard
          label="Total Returns Credited"
          value={formatRupees(totalReturnsRupees)}
          subtext="Principal + Interest sum"
          icon={<Coins className="w-5 h-5" />}
        />
      </div>

      {/* Participations and Attributions Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs space-y-4 p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              Loan Agreement Participation Attributions
            </h2>
            <p className="text-xs text-slate-500">
              Breakdown of repayments allocated across individual borrower loan agreements.
            </p>
          </div>
        </div>

        {participations.length === 0 ? (
          <LenderEmptyState
            title="No repayment attributions yet"
            description="When active loans begin repayment cycles, simulated installment recoveries will be attributed to your account pro-rata."
            actionText="Browse Marketplace"
            actionHref="/lender/marketplace"
            icon={<Receipt className="w-6 h-6" />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase font-bold text-slate-500">
                <tr>
                  <th className="px-4 py-3">Agreement #</th>
                  <th className="px-4 py-3">Borrower (Masked)</th>
                  <th className="px-4 py-3">Committed Amount</th>
                  <th className="px-4 py-3">Share %</th>
                  <th className="px-4 py-3">Principal Recovered</th>
                  <th className="px-4 py-3">Interest Earned</th>
                  <th className="px-4 py-3">Total Attributed</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {participations.map((p: any) => {
                  const committed = Number(p.committedAmountPaise) / 100;
                  const attrPrin = Number(p.attributedPrincipalPaise) / 100;
                  const attrInt = Number(p.attributedInterestPaise) / 100;
                  const totalAttr = Number(p.totalAttributedPaise) / 100;

                  return (
                    <tr key={p.agreementId} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3.5 font-bold text-slate-900 dark:text-white">
                        {p.agreementNumber}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-600 dark:text-slate-400">
                        {p.borrowerPseudonym}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-white">
                        {formatRupees(committed)}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 dark:text-slate-400">
                        {(p.shareBps / 100).toFixed(2)}%
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-800 dark:text-slate-200">
                        {formatRupees(attrPrin)}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatRupees(attrInt)}
                      </td>
                      <td className="px-4 py-3.5 font-bold text-indigo-600 dark:text-indigo-400">
                        {formatRupees(totalAttr)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> Pro-Rata Attributed
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
