'use client';

// =============================================================================
// Bankscart lender home — Route: /lender
// UX refresh: leads with real cash-flow metrics (total lent, outstanding, interest
// earned, annualised return % from actual cash flows, received this month) and
// a prominent "Lend" button, followed by Needs action items.
// Model A: lenders pick every loan themselves; no auto-invest or assured returns.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  CommitmentStatusBadge,
  KycStatusIndicator,
  LenderEmptyState,
  LenderErrorState,
  RiskGradeBadge,
} from '@/components/lender/LenderComponents';
import {
  Wallet,
  Search,
  CheckSquare,
  ArrowRight,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { LenderPayinsPanel } from '@/components/lender/LenderPayinsPanel';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { Money } from '@/components/ui/Money';
import { InfoTooltip } from '@/components/ui/InfoTooltip';
import { formatPersonName, formatInr, formatInrFromPaise, humanizeCode } from '@/lib/ui/format';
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
      <div className="space-y-5 animate-pulse" role="status" aria-label={tp('Loading…')}>
        <div className="h-14 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-28 rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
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

  const { lender, metrics, limits, recentCommitments, activeInvestments, marketplaceSummary, pendingActions, returns } = data;

  const disbursedPaise = BigInt(metrics.disbursedPrincipalPaise || metrics.totalDisbursedPaise || 0);
  const confirmedPaise = BigInt(metrics.confirmedCommitmentsPaise || metrics.totalCommittedPaise || 0);
  const notYetPaidOutPaise = confirmedPaise > disbursedPaise ? confirmedPaise - disbursedPaise : 0n;
  const outstandingPaise = BigInt(metrics.outstandingPrincipalPaise || 0);
  const interestEarnedPaise = BigInt(metrics.interestReceivedPaise || metrics.totalInterestEarnedPaise || 0);
  const receivedMonthPaise = BigInt(returns?.receivedThisMonthPaise || 0);
  const receivedMonthPrincipalPaise = BigInt(returns?.receivedThisMonthPrincipalPaise || 0);
  const receivedMonthInterestPaise = BigInt(returns?.receivedThisMonthInterestPaise || 0);
  const annualisedReturnPct: number | null =
    typeof returns?.annualisedReturnPct === 'number' && Number.isFinite(returns.annualisedReturnPct)
      ? returns.annualisedReturnPct
      : null;

  const activeLoansCount = Number(metrics.activeInvestmentsCount || 0);
  const totalFundedLoansCount = activeLoansCount + Number(metrics.closedLoansCount || 0);
  const openLoans = Number(marketplaceSummary?.totalOpportunitiesAvailable || 0);
  const pendingSignatures = Number(pendingActions.pendingAgreementSignaturesCount || 0);
  const pendingConfirmations = Number(pendingActions.pendingConfirmationsCount || 0);
  const actionCount = (pendingSignatures > 0 ? 1 : 0) + (pendingConfirmations > 0 ? 1 : 0);

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={formatPersonName(lender.fullName) ? t('l.home.welcome', { name: formatPersonName(lender.fullName) }) : t('l.home.welcomePlain')}
        badge={<KycStatusIndicator status={lender.kycStatus} />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bkc-surface-alt)] px-3 py-1.5 text-xs font-semibold text-[var(--bkc-body)] border border-[var(--bkc-rule)]">
              {tpv('Cap: {used} / {cap} used', {
                used: formatInrFromPaise(limits.totalUtilizedPaise),
                cap: formatInrFromPaise(limits.statutoryAggregateCapPaise),
              })}
              <InfoTooltip title={tp('Investment limits')}>
                <p>{tp('Up to ₹50,000 per borrower across all P2P platforms. Overall limit is ₹10,00,000 without a CA net-worth certificate, or ₹50,00,000 with one.')}</p>
                <p>
                  <Link href="/lender/limits" className="font-semibold text-[var(--bkc-primary)] hover:underline">
                    {tp('See my limits')}
                  </Link>
                </p>
              </InfoTooltip>
            </span>
            <button
              onClick={fetchDashboard}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)]"
              aria-label={tp('Refresh')}
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        }
      />

      {/* Primary Hero Strip: Received this month + Big Lend CTA */}
      <section className="bkc-hero-strip rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            {tp('Money received this month')}
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-slate-200">
              {tp('Model A · You pick every loan')}
            </span>
          </p>
          <div className="mt-1 text-3xl sm:text-4xl bkc-money text-white">
            {formatInrFromPaise(receivedMonthPaise)}
          </div>
          <p className="mt-1 text-xs text-slate-300">
            {tpv('{p} principal · {i} interest', {
              p: formatInrFromPaise(receivedMonthPrincipalPaise),
              i: formatInrFromPaise(receivedMonthInterestPaise),
            })}
          </p>
        </div>
        <Link
          href="/lender/marketplace"
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-7 py-3.5 text-base font-bold text-[#0B1F3A] hover:bg-[#E8F0FE] transition-colors shrink-0 bkc-touch-target"
        >
          <Search className="w-4 h-4" aria-hidden="true" />
          {tp('Lend')}
          {openLoans > 0 && (
            <span className="rounded-full bg-[#E8F0FE] px-2 py-0.5 text-xs font-bold text-[#0842A0]">
              {openLoans}
            </span>
          )}
        </Link>
      </section>

      {/* 5 Headline KPIs (from real recorded data only) */}
      <section aria-label={tp('Portfolio')} className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Total lent')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-ink)] truncate">
            {formatInrFromPaise(disbursedPaise)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">
            {totalFundedLoansCount === 1
              ? tp('1 loan funded')
              : tpv('{n} loans funded', { n: totalFundedLoansCount })}
          </p>
          {notYetPaidOutPaise > 0n && (
            <p className="mt-0.5 text-[11px] text-[var(--bkc-muted)]">
              {tpv('Committed, not yet paid out: {amount}', { amount: formatInrFromPaise(notYetPaidOutPaise) })}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Outstanding')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-ink)] truncate">
            {formatInrFromPaise(outstandingPaise)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">
            {activeLoansCount === 1 ? tp('1 active loan') : tpv('{n} active loans', { n: activeLoansCount })}
          </p>
        </div>

        <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Interest earned')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-credit)] truncate">
            {formatInrFromPaise(interestEarnedPaise)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)]">{tp('Gross · before tax')}</p>
        </div>

        <div className="rounded-xl border bkc-kpi-highlight p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)] flex items-center gap-1.5">
            <span>{tp('Returns % p.a.')}</span>
            <InfoTooltip title={tp('How returns % is calculated')}>
              <p>{tp('Annualised money-weighted return (XIRR) computed only from actual dated disbursement and repayment cash flows in this sandbox. Returns are not assured; borrower defaults reduce actual returns.')}</p>
            </InfoTooltip>
          </p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-primary-hover)] truncate">
            {annualisedReturnPct !== null ? `${annualisedReturnPct.toFixed(1)}% p.a.` : tp('Too early')}
          </p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)] leading-snug">
            {annualisedReturnPct !== null
              ? tp('Annualised from actual cash flows · not assured')
              : tp('After 30 days of repayments')}
          </p>
        </div>

        <div className="col-span-2 lg:col-span-1 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4 min-w-0">
          <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Received this month')}</p>
          <p className="mt-1 text-xl bkc-money text-[var(--bkc-ink)] truncate">
            {formatInrFromPaise(receivedMonthPaise)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--bkc-muted)] truncate">
            {tpv('{p} principal · {i} interest', {
              p: formatInrFromPaise(receivedMonthPrincipalPaise),
              i: formatInrFromPaise(receivedMonthInterestPaise),
            })}
          </p>
        </div>
      </section>

      {/* Needs Action: agreements, confirmations & T+1 pay-ins */}
      <section aria-labelledby="needs-action-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="needs-action-heading" className="text-base font-bold text-[var(--bkc-ink)] flex items-center gap-2">
            {tp('Needs your action')}
            {actionCount > 0 && (
              <span className="rounded-full bg-[var(--bkc-caution-soft)] px-2 py-0.5 text-xs font-bold text-[var(--bkc-caution)]">
                {actionCount}
              </span>
            )}
          </h2>
          <Link href="/lender/analytics" className="text-sm font-semibold text-[var(--bkc-primary)] hover:underline">
            {tp('Portfolio')} →
          </Link>
        </div>

        {(pendingSignatures > 0 || pendingConfirmations > 0) && (
          <div className="flex flex-col gap-3 rounded-xl border border-[#F4D59A] bg-[var(--bkc-caution-soft)] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 text-sm text-[var(--bkc-ink)]">
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[var(--bkc-caution)]" aria-hidden="true" />
              <p>
                <span className="font-semibold">{tp('Waiting for you:')} </span>
                {pendingSignatures > 0 && <span>{pendingSignatures} {tp('loan agreement')}{pendingSignatures === 1 ? '' : 's'} {tp('to sign.')} </span>}
                {pendingConfirmations > 0 && <span>{pendingConfirmations} {tp('commitment')}{pendingConfirmations === 1 ? '' : 's'} {tp('to confirm.')} </span>}
              </p>
            </div>
            <Link
              href={pendingSignatures > 0 ? '/lender/agreements' : '/lender/commitments'}
              className="shrink-0 rounded-xl bg-[var(--bkc-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--bkc-primary-hover)] text-center"
            >
              {pendingSignatures > 0 ? tp('Review agreements') : tp('Review commitments')}
            </Link>
          </div>
        )}

        {/* Money to send for loans the lender chose to fund (T+1 escrow pay-ins) */}
        <LenderPayinsPanel />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section aria-labelledby="recent-commitments" className="space-y-4 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--bkc-rule)] pb-3">
            <h2 id="recent-commitments" className="flex items-center gap-2 text-base font-semibold text-[var(--bkc-ink)]">
              <CheckSquare className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
              {tp('Recent commitments')}
            </h2>
            <Link href="/lender/commitments" className="flex items-center gap-1 text-sm font-semibold text-[var(--bkc-primary)] hover:underline">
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
            <ul className="divide-y divide-[var(--bkc-rule)]">
              {recentCommitments.slice(0, 5).map((c: any) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--bkc-ink)]">{c.borrower_code || tpv('Commitment {n}', { n: c.id })}</span>
                      {c.borrower_risk_grade && <RiskGradeBadge grade={c.borrower_risk_grade} />}
                    </div>
                    <p className="text-xs text-[var(--bkc-muted)]">
                      {[
                        c.loan_purpose ? tp(humanizeCode(c.loan_purpose)) : null,
                        c.loan_tenure_months ? tpv('{n} months', { n: c.loan_tenure_months }) : null,
                        c.annual_interest_rate_bps ? tpv('{rate}% a year', { rate: (Number(c.annual_interest_rate_bps) / 100).toFixed(2) }) : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || tp('Loan details not available')}
                    </p>
                  </div>
                  <div className="space-y-1 text-right shrink-0">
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

        <section aria-labelledby="active-loans" className="space-y-4 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
          <div className="flex items-center justify-between border-b border-[var(--bkc-rule)] pb-3">
            <h2 id="active-loans" className="flex items-center gap-2 text-base font-semibold text-[var(--bkc-ink)]">
              <Wallet className="w-4 h-4 text-[var(--bkc-credit)]" aria-hidden="true" />
              {tp('Active loans')}
            </h2>
            <Link href="/lender/investments" className="flex items-center gap-1 text-sm font-semibold text-[var(--bkc-primary)] hover:underline">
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
            <ul className="divide-y divide-[var(--bkc-rule)]">
              {activeInvestments.slice(0, 5).map((inv: any) => (
                <li key={inv.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--bkc-ink)]">{inv.agreementNumber}</span>
                      <span className="rounded-sm bg-[var(--bkc-surface-alt)] px-1.5 py-0.5 text-xs text-[var(--bkc-muted)]">{inv.borrowerCode}</span>
                    </div>
                    <p className="text-xs text-[var(--bkc-muted)]">
                      {tp('Your share')} {(inv.shareBps / 100).toFixed(2)}% ·{' '}
                      {Number(inv.currentDpd) > 0 ? tpv('{n} days overdue', { n: inv.currentDpd }) : tp('On time')}
                    </p>
                  </div>
                  <div className="space-y-1 text-right shrink-0">
                    <Money paise={inv.committedAmountPaise} size="sm" />
                    <div className="text-xs font-semibold text-[var(--bkc-credit)]">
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
