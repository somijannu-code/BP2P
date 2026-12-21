'use client';

// =============================================================================
// Bankscart lender home — Route: /lender
// Phase 20; Phase 66: leads with the remaining limit and the next step. Real data only:
// no invented tenure, rate or purpose when a value is missing.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  LenderStatCard,
  CommitmentStatusBadge,
  KycStatusIndicator,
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
import { LenderPayinsPanel } from '@/components/lender/LenderPayinsPanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { Money } from '@/components/ui/Money';
import { formatPersonName, formatInr, humanizeCode } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

const inr = (rupees: number) => formatInr(rupees);

export default function LenderDashboardPage() {
  const { t, tp, tpv } = useI18n();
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
        if (!payload.success) throw apiError(payload, "Couldn't load your home page. Please try again.");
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
        title={t('l.home.loadError')}
        message={error || 'Something went wrong. Please try again.'}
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

  const hasPortfolio =
    totalCommittedRupees > 0 || pendingCommitmentsRupees > 0 || Number(metrics.activeInvestmentsCount || 0) > 0 || principalRecoveredRupees > 0;
  const openLoans = Number(marketplaceSummary?.totalOpportunitiesAvailable || 0);
  const pendingSignatures = Number(pendingActions.pendingAgreementSignaturesCount || 0);
  const pendingConfirmations = Number(pendingActions.pendingConfirmationsCount || 0);

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={formatPersonName(lender.fullName) ? t('l.home.welcome', { name: formatPersonName(lender.fullName) }) : t('l.home.welcomePlain')}
        description={t('l.home.description')}
        badge={<KycStatusIndicator status={lender.kycStatus} />}
        actions={
          <button
            onClick={fetchDashboard}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-ink-soft hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            {tp('Refresh')}
          </button>
        }
      />

      {/* Hero: what the lender can still lend, and the next step */}
      <section aria-labelledby="limit-heading" className="grid gap-4 rounded-xl border border-rule bg-white p-5 dark:border-slate-800 dark:bg-slate-900 md:grid-cols-[1fr_auto] md:items-center">
        <div className="space-y-1">
          <h2 id="limit-heading" className="text-sm font-medium text-ink-muted">{t('l.home.canLend')}</h2>
          <Money paise={limits.remainingHeadroomPaise} size="xl" />
          <p className="text-sm text-ink-muted">
            of your {inr(Number(limits.statutoryAggregateCapPaise) / 100)} {tp('limit across all P2P platforms. Up to ₹50,000 per borrower.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/lender/marketplace"
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            {openLoans > 0 ? (openLoans === 1 ? tp('Browse 1 open loan') : tpv('Browse {n} open loans', { n: openLoans })) : tp('Browse loans')}
          </Link>
          <Link
            href="/lender/limits"
            className="inline-flex items-center gap-1.5 rounded-lg border border-rule px-4 py-2 text-sm font-medium text-ink-soft hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
          >
            {tp("See my limits")}
          </Link>
        </div>
      </section>

      {(pendingSignatures > 0 || pendingConfirmations > 0) && (
        <div className="flex flex-col gap-3 rounded-xl border border-caution/30 bg-caution-soft p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 text-sm text-ink">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-caution" aria-hidden="true" />
            <p>
              <span className="font-semibold">{tp('Waiting for you:')} </span>
              {pendingSignatures > 0 && <span>{pendingSignatures} {tp('loan agreement')}{pendingSignatures === 1 ? '' : 's'} {tp('to sign.')} </span>}
              {pendingConfirmations > 0 && <span>{pendingConfirmations} {tp('commitment')}{pendingConfirmations === 1 ? '' : 's'} {tp('to confirm.')} </span>}
            </p>
          </div>
          <Link
            href={pendingSignatures > 0 ? '/lender/agreements' : '/lender/commitments'}
            className="shrink-0 rounded-lg bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {pendingSignatures > 0 ? 'Review agreements' : 'Review commitments'}
          </Link>
        </div>
      )}

      {/* Money to send for loans the lender chose to fund (Phase 65E) */}
      <LenderPayinsPanel />

      {hasPortfolio && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <LenderStatCard
            label={tp('Committed')}
            value={inr(totalCommittedRupees)}
            subtext={Number(metrics.activeInvestmentsCount) === 1 ? tpv('{amount} waiting to be confirmed · 1 active loan', { amount: inr(pendingCommitmentsRupees) }) : tpv('{amount} waiting to be confirmed · {n} active loans', { amount: inr(pendingCommitmentsRupees), n: metrics.activeInvestmentsCount })}
            icon={<Coins className="w-5 h-5" />}
            highlight={true}
          />
          <LenderStatCard
            label={tp('Still owed to you')}
            value={inr(outstandingRupees)}
            subtext={tpv('{amount} paid out to borrowers', { amount: inr(Number(metrics.disbursedPrincipalPaise || 0) / 100) })}
            icon={<Wallet className="w-5 h-5" />}
          />
          <LenderStatCard
            label={tp('Principal repaid')}
            value={inr(principalRecoveredRupees)}
            subtext={tp('Sandbox figure — no money reached your bank')}
            icon={<Receipt className="w-5 h-5" />}
          />
          <LenderStatCard
            label={tp('Interest received')}
            value={inr(interestEarnedRupees)}
            subtext={tpv('{amount} scheduled, not yet received', { amount: inr(interestScheduledRupees) })}
            icon={<TrendingUp className="w-5 h-5" />}
          />
        </div>
      )}

      <StatutoryExposureMeter
        utilizedPaise={limits.totalUtilizedPaise}
        maxCapPaise={limits.statutoryAggregateCapPaise}
        hasCaCert={limits.hasCaNetWorthCert}
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="recent-commitments" className="space-y-4 rounded-xl border border-rule bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-rule pb-3 dark:border-slate-800">
            <div>
              <h2 id="recent-commitments" className="flex items-center gap-2 text-base font-semibold text-ink dark:text-white">
                <CheckSquare className="w-4 h-4 text-brand-600" aria-hidden="true" />
                {tp('Recent commitments')}
              </h2>
              <p className="text-sm text-ink-muted">{tp('Loans you chose to fund')}</p>
            </div>
            <Link href="/lender/commitments" className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
              {tp('See all')} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {recentCommitments.length === 0 ? (
            <LenderEmptyState
              title={t('l.home.noFundedTitle')}
              description={t('l.home.noFundedBody')}
              actionText="Browse loans"
              actionHref="/lender/marketplace"
              icon={<Search className="w-6 h-6" />}
            />
          ) : (
            <ul className="divide-y divide-rule dark:divide-slate-800">
              {recentCommitments.map((c: any) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-ink dark:text-slate-200">{c.borrower_code || tpv('Commitment {n}', { n: c.id })}</span>
                      {c.borrower_risk_grade && <RiskGradeBadge grade={c.borrower_risk_grade} />}
                    </div>
                    <p className="text-sm text-ink-muted">
                      {[
                        c.loan_purpose ? tp(humanizeCode(c.loan_purpose)) : null,
                        c.loan_tenure_months ? tpv('{n} months', { n: c.loan_tenure_months }) : null,
                        c.annual_interest_rate_bps ? tpv('{rate}% a year', { rate: (Number(c.annual_interest_rate_bps) / 100).toFixed(2) }) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || tp('Loan details not available')}
                    </p>
                  </div>
                  <div className="space-y-1 text-right">
                    <Money paise={c.commitment_amount_paise} size="sm" />
                    <div>
                      <CommitmentStatusBadge status={c.status} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="active-loans" className="space-y-4 rounded-xl border border-rule bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-rule pb-3 dark:border-slate-800">
            <div>
              <h2 id="active-loans" className="flex items-center gap-2 text-base font-semibold text-ink dark:text-white">
                <Wallet className="w-4 h-4 text-credit" aria-hidden="true" />
                {tp('Active loans')}
              </h2>
              <p className="text-sm text-ink-muted">{tp('Loans that have been paid out and are being repaid')}</p>
            </div>
            <Link href="/lender/investments" className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
              {tp('See all')} <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>

          {activeInvestments.length === 0 ? (
            <LenderEmptyState
              title={t('l.home.noActiveTitle')}
              description={t('l.home.noActiveBody')}
              actionText="See my commitments"
              actionHref="/lender/commitments"
              icon={<Wallet className="w-6 h-6" />}
            />
          ) : (
            <ul className="divide-y divide-rule dark:divide-slate-800">
              {activeInvestments.map((inv: any) => (
                <li key={inv.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-ink dark:text-slate-200">{inv.agreementNumber}</span>
                      <span className="rounded-sm bg-slate-100 px-1.5 py-0.5 text-xs text-ink-muted dark:bg-slate-800">{inv.borrowerCode}</span>
                    </div>
                    <p className="text-sm text-ink-muted">
                      {tp('Your share')} {(inv.shareBps / 100).toFixed(2)}% ·{' '}
                      {Number(inv.currentDpd) > 0 ? tpv('{n} days overdue', { n: inv.currentDpd }) : tp('On time')}
                    </p>
                  </div>
                  <div className="space-y-1 text-right">
                    <Money paise={inv.committedAmountPaise} size="sm" />
                    <div className="text-sm font-semibold text-credit">
                      {inr((Number(inv.principalRecoveredPaise) + Number(inv.interestEarnedPaise)) / 100)} {tp('repaid')}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
