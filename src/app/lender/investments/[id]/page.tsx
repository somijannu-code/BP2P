'use client';

// =============================================================================
// Bankscart Investment Participation Detail & Repayment Schedule View
// Route: /lender/investments/[id]
// Phase 20: Complete Lender Portal Modernization
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  LenderPageHeader,
  LenderStatCard,
  LenderErrorState,
  ModelABanner,
} from '@/components/lender/LenderComponents';
import {
  Wallet,
  Receipt,
  TrendingUp,
  Coins,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  FileCheck2,
  AlertTriangle,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function InvestmentDetailPage() {
  const params = useParams();
  const id = params?.id as string;

  const [loading, setLoading] = useState(true);
  const [investment, setInvestment] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDetailsRequest = useCallback(() => {
    fetch(`/api/v1/lender/investments/${id}`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load investment details.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw new Error(data.error || 'Failed to load investment');
        setInvestment(data.investment);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [id]);
  const fetchDetails = () => {
    setLoading(true);
    setError(null);
    return fetchDetailsRequest();
  };

  useEffect(() => {
    if (id) fetchDetailsRequest();
  }, [id, fetchDetailsRequest]);

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !investment) {
    return (
      <LenderErrorState
        title="Failed to load investment"
        message={error || 'Unable to load investment details.'}
        onRetry={fetchDetails}
      />
    );
  }

  const committedRupees = Number(investment.committedAmountPaise) / 100;
  const principalRecoveredRupees = Number(investment.principalRecoveredPaise) / 100;
  const interestEarnedRupees = Number(investment.interestEarnedPaise) / 100;
  const outstandingRupees = Number(investment.outstandingPrincipalPaise) / 100;

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={`Participation in Agreement #${investment.agreementNumber}`}
        description={`${investment.loanPurpose} • ${investment.borrowerCode} • Share: ${(investment.shareBps / 100).toFixed(2)}%`}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
            {investment.currentDpd === 0 ? '✓ Current' : `DPD: ${investment.currentDpd} (${investment.dpdBucket})`}
          </span>
        }
        actions={
          <Link
            href="/lender/investments"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Investments
          </Link>
        }
        breadcrumbs={[
          { label: 'Active Investments', href: '/lender/investments' },
          { label: investment.agreementNumber },
        ]}
      />

      <ModelABanner />

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label="Committed Capital"
          value={formatRupees(committedRupees)}
          subtext={`Share: ${(investment.shareBps / 100).toFixed(2)}%`}
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label="Outstanding Principal"
          value={formatRupees(outstandingRupees)}
          subtext="Net unpaid principal"
          icon={<Coins className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Principal Recovered"
          value={formatRupees(principalRecoveredRupees)}
          subtext="Returned to lender escrow"
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label="Interest Earned"
          value={formatRupees(interestEarnedRupees)}
          subtext="Realized interest income"
          icon={<TrendingUp className="w-5 h-5" />}
          trend={{ value: `${(investment.interestRateBps / 100).toFixed(2)}% p.a.`, positive: true }}
        />
      </div>

      {/* Repayment Installment Schedule */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs space-y-4 p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600" />
              Reducing-Balance Repayment Schedule & Lender Share Attributions
            </h2>
            <p className="text-xs text-slate-500">
              Each monthly EMI installment is split pro-rata based on your {(investment.shareBps / 100).toFixed(2)}% participation.
            </p>
          </div>
          <Link
            href={`/lender/agreements`}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
          >
            <FileCheck2 className="w-3.5 h-3.5" /> View Signed Agreement
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase font-bold text-slate-500">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Due Date</th>
                <th className="px-4 py-3">Total Installment</th>
                <th className="px-4 py-3">Principal Component</th>
                <th className="px-4 py-3">Interest Component</th>
                <th className="px-4 py-3">Your Share</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(investment.schedule || []).map((leg: any) => {
                const totalInst = Number(leg.total_installment_paise) / 100;
                const prinComp = Number(leg.principal_component_paise) / 100;
                const intComp = Number(leg.interest_component_paise) / 100;
                const yourShare = Number(leg.lender_total_share || 0) / 100;
                const isPaid = leg.installment_status === 'PAID';

                return (
                  <tr key={leg.installment_number} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-bold text-slate-700 dark:text-slate-300">
                      {leg.installment_number}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {leg.due_date ? new Date(leg.due_date).toLocaleDateString() : 'N/A'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                      {formatRupees(totalInst)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {formatRupees(prinComp)}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {formatRupees(intComp)}
                    </td>
                    <td className="px-4 py-3 font-bold text-emerald-600 dark:text-emerald-400">
                      {formatRupees(yourShare)}
                    </td>
                    <td className="px-4 py-3">
                      {isPaid ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> Paid & Attributed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <Clock className="w-3 h-3" /> Scheduled
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
