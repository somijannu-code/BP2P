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
import { Amount } from '@/components/ui/Amount';
import { StatTile } from '@/components/ui/StatTile';
import { EmptyState } from '@/components/ui/EmptyState';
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
      <section className="bkc-hero-strip p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
        <div>
          <p className="text-xs font-semibold text-sky-100/90 flex flex-wrap items-center gap-2">
            {tp('Money received this month')}
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white">
              {tp('Model A · You pick every loan')}
            </span>
          </p>
          <div className="mt-2">
            <Amount paise={receivedMonthPaise} size="xl" tone="inverse" />
          </div>
          <p className="mt-1.5 text-xs text-sky-100/85">
            {tpv('{p} principal · {i} interest', {
              p: formatInrFromPaise(receivedMonthPrincipalPaise),
              i: formatInrFromPaise(receivedMonthInterestPaise),
            })}
          </p>
        </div>
        <Link
          href="/lender/marketplace"
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white px-7 py-3.5 text-base font-bold text-[#0a2239] hover:bg-[#e6f3f6] shadow-[0_6px_18px_rgba(0,0,0,0.18)] transition-all shrink-0 bkc-touch-target"
        >
          <Search className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
          {tp('Lend')}
          {openLoans > 0 && (
            <span className="rounded-full bg-[#e6f3f6] px-2.5 py-0.5 text-xs font-bold text-[#084d64]">
              {openLoans}
            </span>
          )}
        </Link>
      </section>

      {/* 4 Headline KPIs (from real recorded data only — Received this month leads the hero strip above) */}
      <section aria-label={tp('Portfolio')} className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatTile
            label={tp('Total lent')}
            value={<Amount paise={disbursedPaise} size="lg" />}
            subtext={
              <>
                <span>
                  {totalFundedLoansCount === 1
                    ? tp('1 loan funded')
                    : tpv('{n} loans funded', { n: totalFundedLoansCount })}
                </span>
                {notYetPaidOutPaise > 0n && (
                  <span className="block mt-0.5">
                    {tpv('Committed, not yet paid out: {amount}', { amount: formatInrFromPaise(notYetPaidOutPaise) })}
                  </span>
                )}
              </>
            }
          />

          <StatTile
            label={tp('Outstanding')}
            value={<Amount paise={outstandingPaise} size="lg" />}
            subtext={activeLoansCount === 1 ? tp('1 active loan') : tpv('{n} active loans', { n: activeLoansCount })}
          />

          <StatTile
            label={tp('Interest earned')}
            value={<Amount paise={interestEarnedPaise} size="lg" tone="credit" />}
            subtext={tp('Gross · before tax')}
          />

          <StatTile
            highlight
            label={
              <span className="inline-flex items-center gap-1.5">
                <span>{tp('Returns % p.a.')}</span>
                <InfoTooltip title={tp('How returns % is calculated')}>
                  <p>{tp('Annualised money-weighted return (XIRR) computed only from actual dated disbursement and repayment cash flows in this sandbox. Returns are not assured; borrower defaults reduce actual returns.')}</p>
                </InfoTooltip>
              </span>
            }
            value={
              <span className="bkc-money text-2xl font-extrabold text-[var(--bkc-primary-hover)] dark:text-[#56ccf2]">
                {annualisedReturnPct !== null ? `${annualisedReturnPct.toFixed(1)}% p.a.` : tp('Too early')}
              </span>
            }
            subtext={
              annualisedReturnPct !== null
                ? tp('Annualised from actual cash flows · not assured')
                : tp('After 30 days of repayments')
            }
          />
        </div>
        <p className="text-xs text-[var(--bkc-muted)] px-1">
          {tp('P2P lending carries risk, including loss of principal.')}
        </p>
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
        <section aria-labelledby="recent-commitments" className="bkc-card space-y-4 p-5 sm:p-6">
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
            <EmptyState
              illustration="portfolio"
              title={t('l.home.noFundedTitle')}
              description={t('l.home.noFundedBody')}
              action={{ label: tp('Browse loans'), href: '/lender/marketplace' }}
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

        <section aria-labelledby="active-loans" className="bkc-card space-y-4 p-5 sm:p-6">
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
            <EmptyState
              illustration="loans"
              title={t('l.home.noActiveTitle')}
              description={t('l.home.noActiveBody')}
              action={{ label: tp('See my commitments'), href: '/lender/commitments' }}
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
