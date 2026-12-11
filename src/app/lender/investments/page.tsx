'use client';

// =============================================================================
// Bankscart Active Loan Investments Page
// Route: /lender/investments
// Phase 20: Complete Lender Portal Modernization
// Shows executed loan participations, reducing-balance recoveries, and delinquency status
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
  Wallet,
  Receipt,
  TrendingUp,
  Coins,
  ChevronRight,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Clock,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function ActiveInvestmentsPage() {
  const [investments, setInvestments] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchInvestmentsRequest = () => {
    fetch('/api/v1/lender/investments', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch active investments.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw new Error(data.error || 'Failed to load investments');
        setInvestments(data.investments || []);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchInvestments = () => {
    setLoading(true);
    setError(null);
    return fetchInvestmentsRequest();
  };

  useEffect(() => {
    fetchInvestmentsRequest();
  }, []);

  let totalCommitted = 0n;
  let totalRecovered = 0n;
  let totalInterest = 0n;
  let totalOutstanding = 0n;

  for (const inv of investments) {
    totalCommitted += BigInt(inv.committedAmountPaise || 0);
    totalRecovered += BigInt(inv.principalRecoveredPaise || 0);
    totalInterest += BigInt(inv.interestEarnedPaise || 0);
    totalOutstanding += BigInt(inv.outstandingPrincipalPaise || 0);
  }

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="Active Loan Investments"
        description="Track active borrower loan participations, monthly reducing-balance EMI recoveries, earned interest income, and DPD delinquency status."
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
            {investments.length} Active Loans
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={fetchInvestments}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh Investments"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <Link
              href="/lender/repayments"
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs"
            >
              Repayments & Cashflow →
            </Link>
          </div>
        }
        breadcrumbs={[{ label: 'Active Investments' }]}
      />

      <ModelABanner />

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label="Total Invested Principal"
          value={formatRupees(Number(totalCommitted) / 100)}
          subtext={`${investments.length} active agreements`}
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label="Principal Recovered"
          value={formatRupees(Number(totalRecovered) / 100)}
          subtext="Returned to lender escrow"
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Interest Earned"
          value={formatRupees(Number(totalInterest) / 100)}
          subtext="Net realized yield"
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: 'Realized', positive: true }}
        />
        <LenderStatCard
          label="Outstanding Principal"
          value={formatRupees(Number(totalOutstanding) / 100)}
          subtext="Current credit exposure"
          icon={<Coins className="w-5 h-5" />}
        />
      </div>

      {/* Error state */}
      {error && <LenderErrorState title="Failed to load investments" message={error} onRetry={fetchInvestments} />}

      {/* Loading state */}
      {loading && !error && (
        <div className="space-y-4 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && investments.length === 0 && (
        <LenderEmptyState
          title="No active loan participations yet"
          description="When marketplace commitments reach 100% funding and loan agreements are executed by both parties, your active loans will appear here."
          actionText="Browse Marketplace"
          actionHref="/lender/marketplace"
          icon={<Wallet className="w-6 h-6" />}
        />
      )}

      {/* Investments Table / Cards */}
      {!loading && !error && investments.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase font-bold text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Agreement #</th>
                  <th className="px-5 py-3.5">Borrower (Masked)</th>
                  <th className="px-5 py-3.5">Committed Amount</th>
                  <th className="px-5 py-3.5">Terms</th>
                  <th className="px-5 py-3.5">Recovered / Outstanding</th>
                  <th className="px-5 py-3.5">Status & DPD</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {investments.map((inv) => {
                  const committed = Number(inv.committedAmountPaise) / 100;
                  const recovered = Number(inv.principalRecoveredPaise) / 100;
                  const outstanding = Number(inv.outstandingPrincipalPaise) / 100;
                  const interestEarned = Number(inv.interestEarnedPaise) / 100;

                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-5 py-4">
                        <div className="font-bold text-slate-900 dark:text-white">{inv.agreementNumber}</div>
                        <div className="text-[11px] text-slate-500">{inv.loanPurpose}</div>
                      </td>
                      <td className="px-5 py-4">
                        <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">
                          {inv.borrowerCode}
                        </span>
                        <div className="text-[10px] text-slate-400">Share: {(inv.shareBps / 100).toFixed(2)}%</div>
                      </td>
                      <td className="px-5 py-4 font-bold text-slate-900 dark:text-white">
                        {formatRupees(committed)}
                      </td>
                      <td className="px-5 py-4">
                        <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                          {(inv.interestRateBps / 100).toFixed(2)}% p.a.
                        </div>
                        <div className="text-[11px] text-slate-500">{inv.tenureMonths} Months EMI</div>
                      </td>
                      <td className="px-5 py-4">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">
                          {formatRupees(outstanding)} outst.
                        </div>
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          +{formatRupees(recovered + interestEarned)} total rec.
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            inv.currentDpd === 0
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                          }`}
                        >
                          {inv.currentDpd === 0 ? '✓ Current' : `DPD: ${inv.currentDpd} (${inv.dpdBucket})`}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Link
                          href={`/lender/investments/${inv.id}`}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-1"
                        >
                          Schedule <ChevronRight className="w-3.5 h-3.5" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
