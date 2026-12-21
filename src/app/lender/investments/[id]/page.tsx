'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Investment Participation Detail & Repayment Schedule View
// Route: /lender/investments/[id]
// Phase 20: Complete Lender Portal Modernization
// =============================================================================

import { formatIndiaDate } from '@/lib/ui/format';
import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  LenderPageHeader,
  LenderStatCard,
  LenderErrorState,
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
  const { tp, tpv } = useI18n();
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
        if (!data.success) throw apiError(data, "Couldn't load investment. Please try again.");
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
        title={tp('Couldn\'t load this loan')}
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
        title={`Loan ${investment.agreementNumber}`}
        description={tpv('{purpose} · borrower {borrower} · your share {share}%', { purpose: tp(investment.loanPurpose), borrower: investment.borrowerCode, share: (investment.shareBps / 100).toFixed(2) })}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
            {investment.currentDpd === 0 ? tp('On time') : tpv('{n} days overdue', { n: investment.currentDpd })}
          </span>
        }
        actions={
          <Link
            href="/lender/investments"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {tp('Back to Investments')}
          </Link>
        }
        breadcrumbs={[
          { label: tp('Active Investments'), href: '/lender/investments' },
          { label: investment.agreementNumber },
        ]}
      />


      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LenderStatCard
          label={tp('Committed Capital')}
          value={formatRupees(committedRupees)}
          subtext={`Share: ${(investment.shareBps / 100).toFixed(2)}%`}
          icon={<Wallet className="w-5 h-5" />}
          highlight={true}
        />
        <LenderStatCard
          label={tp('Outstanding Principal')}
          value={formatRupees(outstandingRupees)}
          subtext={tp('Net unpaid principal')}
          icon={<Coins className="w-5 h-5" />}
        />
        <LenderStatCard
          label={tp('Principal Recovered')}
          value={formatRupees(principalRecoveredRupees)}
          subtext={tp('Paid back to you')}
          icon={<Receipt className="w-5 h-5" />}
        />
        <LenderStatCard
          label={tp('Interest Earned')}
          value={formatRupees(interestEarnedRupees)}
          subtext={tp('Realized interest income')}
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
              {tp('Repayment schedule and your share')}
            </h2>
            <p className="text-xs text-slate-500">
              {tp('Each monthly EMI is split between lenders in proportion to what they lent. Your share is')} {(investment.shareBps / 100).toFixed(2)}%.
            </p>
          </div>
          <Link
            href={`/lender/agreements`}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
          >
            <FileCheck2 className="w-3.5 h-3.5" /> {tp('View Signed Agreement')}
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">{tp('Due Date')}</th>
                <th className="px-4 py-3">{tp('Total Installment')}</th>
                <th className="px-4 py-3">{tp('Principal Component')}</th>
                <th className="px-4 py-3">{tp('Interest Component')}</th>
                <th className="px-4 py-3">{tp('Your Share')}</th>
                <th className="px-4 py-3">{tp('Status')}</th>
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
                      {leg.due_date ? formatIndiaDate(leg.due_date) : 'N/A'}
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
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> Paid & Attributed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <Clock className="w-3 h-3" /> {tp('Scheduled')}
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
