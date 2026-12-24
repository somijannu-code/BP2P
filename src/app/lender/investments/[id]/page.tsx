'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Investment Participation Detail & Repayment Schedule View
// Route: /lender/investments/[id]
// Phase 20: Complete Lender Portal Modernization
// =============================================================================

import { formatIndiaDate, formatInr } from '@/lib/ui/format';
import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  LenderPageHeader,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  FileCheck2,
} from 'lucide-react';
import { AddToCalendar, isTodayOrLater } from '@/components/calendar/AddToCalendar';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { Amount } from '@/components/ui/Amount';
import { StatTile } from '@/components/ui/StatTile';
import { SkeletonCard, SkeletonList } from '@/components/ui/Skeleton';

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
      <div className="space-y-5">
        <SkeletonCard />
        <SkeletonList rows={4} />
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          highlight
          label={tp('Committed capital')}
          value={<Amount paise={investment.committedAmountPaise} size="md" />}
          subtext={tpv('Share: {share}%', { share: (investment.shareBps / 100).toFixed(2) })}
        />
        <StatTile
          label={tp('Outstanding principal')}
          value={<Amount paise={investment.outstandingPrincipalPaise} size="md" />}
          subtext={tp('Net unpaid principal')}
        />
        <StatTile
          label={tp('Principal recovered')}
          value={<Amount paise={investment.principalRecoveredPaise} size="md" />}
          subtext={tp('Paid back to you')}
        />
        <StatTile
          label={tp('Interest earned')}
          value={<Amount paise={investment.interestEarnedPaise} size="md" tone="credit" />}
          subtext={`${(investment.interestRateBps / 100).toFixed(2)}${tp('% a year')}`}
        />
      </div>

      {/* Visual Repayment Timeline */}
      <div className="bkc-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--bkc-rule)]">
          <div>
            <h2 className="text-sm font-bold text-[var(--bkc-ink)] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
              {tp('Repayment timeline')}
            </h2>
            <p className="text-xs text-[var(--bkc-muted)] mt-0.5">
              {tp('Each monthly EMI is split between lenders in proportion to what they lent. Your share is')} {(investment.shareBps / 100).toFixed(2)}%.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
          {(investment.schedule || []).some((x: any) => !['PAID', 'WAIVED', 'CANCELLED'].includes(x.installment_status) && isTodayOrLater(x.due_date)) && (
            <AddToCalendar kind="lender" href={`/api/v1/lender/calendar?loan=${encodeURIComponent(investment.agreementId)}`} />
          )}
          <Link
            href="/lender/agreements"
            className="text-xs font-semibold text-[var(--bkc-primary)] hover:underline flex items-center gap-1"
          >
            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" /> {tp('View Signed Agreement')}
          </Link>
          </div>
        </div>

        {/* Vertical Timeline Steps */}
        <ol className="relative ml-3 border-l-2 border-[var(--bkc-rule)] space-y-5">
          {(investment.schedule || []).map((leg: any) => {
            const totalInst = Number(leg.total_installment_paise) / 100;
            const prinComp = Number(leg.principal_component_paise) / 100;
            const intComp = Number(leg.interest_component_paise) / 100;
            const yourSharePaise = Number(leg.lender_total_share || 0);
            const isPaid = leg.installment_status === 'PAID';

            return (
              <li key={leg.installment_number} className="relative pl-6">
                <span
                  aria-hidden="true"
                  className={`absolute -left-[11px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                    isPaid
                      ? 'border-[var(--bkc-credit)] bg-[var(--bkc-credit)] text-white'
                      : 'border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] text-[var(--bkc-muted)]'
                  }`}
                >
                  {isPaid ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                </span>
                <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--bkc-ink)]">
                        {tpv('Installment #{n}', { n: leg.installment_number })}
                      </span>
                      <span className="text-xs text-[var(--bkc-muted)]">
                        {leg.due_date ? formatIndiaDate(leg.due_date) : '—'}
                      </span>
                      {isPaid ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]">
                          {tp('Paid & attributed')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bkc-surface-alt)] text-[var(--bkc-muted)]">
                          {tp('Scheduled')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[var(--bkc-muted)]">
                      {tpv('Total {total} ({p} principal · {i} interest)', {
                        total: formatInr(totalInst),
                        p: formatInr(prinComp),
                        i: formatInr(intComp),
                      })}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="block text-[11px] text-[var(--bkc-muted)]">{tp('Your share')}</span>
                    <Amount paise={yourSharePaise} size="sm" tone={isPaid ? 'credit' : 'default'} />
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
