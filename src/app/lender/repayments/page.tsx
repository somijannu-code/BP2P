'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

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
  const { tp } = useI18n();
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
        if (!payload.success) throw apiError(payload, "Couldn't load your repayments. Please try again.");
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
        title={tp('Couldn\'t load your repayments')}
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
        title={tp('Repayments')}
        description={tp('Your share of each EMI borrowers pay, split into principal and interest, and paid from the borrowers\' escrow account.')}
        actions={
          <button
            onClick={fetchDashboard}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={tp('Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
        breadcrumbs={[{ label: tp('Repayments') }]}
      />

      {/* Phase 65K: actual repayment shares paid out from the Borrowers' Escrow */}
      <LenderRepaymentPayoutsPanel />

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label={tp('Total Invested Principal')}
          value={formatRupees(totalCommittedRupees)}
          subtext={tp('Participating agreements')}
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label={tp('Principal Recovered')}
          value={formatRupees(principalReceivedRupees)}
          subtext={tp('Sandbox figure, no real money')}
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label={tp('Interest Earned')}
          value={formatRupees(interestReceivedRupees)}
          subtext={tp('Sandbox figure, no real money')}
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Realized', positive: true }}
        />
        <LenderStatCard
          label={tp('Total Returns Credited')}
          value={formatRupees(totalReturnsRupees)}
          subtext={tp('Principal + Interest sum')}
          icon={<Coins className="w-5 h-5" />}
        />
      </div>

      {/* Your share of each loan */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs space-y-4 p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              {tp('Your share of each loan')}
            </h2>
            <p className="text-xs text-slate-500">
              {tp('Breakdown of repayments allocated across individual borrower loan agreements.')}
            </p>
          </div>
        </div>

        {participations.length === 0 ? (
          <LenderEmptyState
            title={tp('No repayments yet')}
            description={tp('Once a loan you funded starts repaying, your share of each EMI appears here.')}
            actionText="Browse Marketplace"
            actionHref="/lender/marketplace"
            icon={<Receipt className="w-6 h-6" />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tp('Agreement #')}</th>
                  <th className="px-4 py-3">{tp("Borrower (Masked)")}</th>
                  <th className="px-4 py-3">{tp('Committed Amount')}</th>
                  <th className="px-4 py-3">{tp('Share %')}</th>
                  <th className="px-4 py-3">{tp('Principal Recovered')}</th>
                  <th className="px-4 py-3">{tp('Interest Earned')}</th>
                  <th className="px-4 py-3">{tp('Total Attributed')}</th>
                  <th className="px-4 py-3">{tp('Status')}</th>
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
                      <td className="px-4 py-3.5 tabular-nums text-slate-600 dark:text-slate-400">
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
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> {tp('Credited to you')}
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
