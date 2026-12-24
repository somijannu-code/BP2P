'use client';

// =============================================================================
// Bankscart borrower home — Route: /borrower
// Friendly fintech home: Next EMI hero with Pay EMI CTA, loan summary card with
// SVG progress ring, application status tracker, and help card.
// Model A: individual lenders decide whether to fund; sandbox only.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  ApplicationStatusBadge,
  KycStatusIndicator,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import { ArrowRight, ChevronRight, HelpCircle, MessageSquare, CheckCircle2 } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatPersonName, formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';
import { Money } from '@/components/ui/Money';
import { Amount } from '@/components/ui/Amount';
import { StatTile } from '@/components/ui/StatTile';
import { SkeletonCard, SkeletonList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { useI18n } from '@/lib/i18n/client';
import { InfoTooltip } from '@/components/ui/InfoTooltip';

function ProgressRing({ paid, total, size = 64 }: { paid: number; total: number; size?: number }) {
  const pct = total > 0 ? Math.min(100, Math.max(0, (paid / total) * 100)) : 0;
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--bkc-rule)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--bkc-primary)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-500"
        />
      </svg>
      <span className="absolute text-xs font-extrabold text-[var(--bkc-ink)]">
        {Math.round(pct)}%
      </span>
    </div>
  );
}

/** What the badge says: the real step, unless the borrower has something to do on the request. */
function badgeFor(app: { status: string; progress?: { step: string } | null }): string {
  const waitingForBorrower = ['ADDITIONAL_INFORMATION_REQUIRED', 'RETURNED_TO_BORROWER'].includes(app.status);
  return waitingForBorrower ? app.status : app.progress?.step || app.status;
}

export default function BorrowerDashboardPage() {
  const { t, tp, tpv } = useI18n();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchDashboardRequest = () => {
    fetch('/api/v1/borrower/dashboard', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to load borrower dashboard.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw apiError(payload, 'Failed to load dashboard data.');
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
      <div className="space-y-6 max-w-5xl" role="status" aria-label={tp('Loading your home page')}>
        <SkeletonCard className="h-32" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
        <SkeletonList rows={3} />
      </div>
    );
  }

  if (error || !data) {
    return <ErrorState title={t('b.home.loadError')} message={error || undefined} onRetry={fetchDashboard} />;
  }

  const { borrower, servicing, applications, recommendedAction } = data;
  const name = formatPersonName(borrower.fullName);
  const firstName = name.split(' ')[0] || name;
  const hasLoans = Number(servicing.activeLoansCount) > 0;
  const hasApplications = Number(applications.counts.total) > 0;
  const nextInst = servicing.nextInstallment;
  const latestApp = applications.recent?.[0] || null;
  // null when the request ended without a loan (not approved, withdrawn or not funded): no steps to show.
  const latestStage: number | null = latestApp?.progress ? latestApp.progress.stage : null;

  return (
    <div className="space-y-6 max-w-5xl">
      <BorrowerPageHeader
        title={firstName ? t('b.home.hello', { name: firstName }) : t('b.home.welcome')}
        description={t('b.home.description')}
        badge={<KycStatusIndicator status={borrower.kycStatus} />}
      />

      {/* Primary Hero Card: Next EMI due + Pay EMI button (or next step when no EMI is due) */}
      {nextInst ? (
        <section aria-labelledby="next-step" className="bkc-hero-strip p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-sky-100/90">
              {tpv('Next EMI #{n}', { n: nextInst.installmentNumber })}
            </p>
            <h2 id="next-step" className="text-xl sm:text-2xl font-bold text-white tracking-tight flex flex-wrap items-baseline gap-2">
              <span>{tp('Next EMI')}</span>
              <Amount paise={nextInst.amountPaise} size="lg" tone="inverse" />
              <span className="text-sm sm:text-base font-medium text-sky-100/90">
                {tpv('due on {date}', { date: formatIndiaDate(nextInst.dueDate) })}
              </span>
            </h2>
            <p className="text-xs text-sky-100/85">
              {Number(servicing.totalOverdue) > 0
                ? tpv('Overdue: {amount} — pay now to stay on track', { amount: formatInrFromPaise(String(servicing.totalOverdue)) })
                : tp('Pay directly from your verified bank account (simulated in sandbox)')}
            </p>
          </div>
          <Link
            href="/borrower/repayments"
            className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-2xl text-base font-bold bg-white text-[#0a2239] hover:bg-[#e6f3f6] shadow-[0_6px_18px_rgba(0,0,0,0.18)] transition-all shrink-0 bkc-touch-target"
          >
            {tp('Pay EMI')}
            <ArrowRight className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
          </Link>
        </section>
      ) : recommendedAction ? (
        <section aria-labelledby="next-step" className="bkc-hero-strip p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs font-semibold text-sky-100/90">{tp('Next step')}</p>
            <h2 id="next-step" className="text-2xl font-bold text-white tracking-tight">
              {recommendedAction.type === 'PAY_REPAYMENT' && recommendedAction.params
                ? tpv('Next EMI due on {date}', { date: formatIndiaDate(String(recommendedAction.params.dueDate)) })
                : recommendedAction.type === 'REVIEW_AGREEMENT' && recommendedAction.params
                ? tpv('Review agreement {ref}', { ref: String(recommendedAction.params.agreementNumber) })
                : recommendedAction.type === 'RESUME_DRAFT' && recommendedAction.params
                ? tpv('Finish application {ref}', { ref: String(recommendedAction.params.reference) })
                : tp(recommendedAction.title)}
            </h2>
            <p className="text-sm text-sky-100/85 max-w-xl">
              {recommendedAction.type === 'PAY_REPAYMENT' && recommendedAction.params
                ? tpv('EMI {n} of {amount}', { n: recommendedAction.params.installmentNumber, amount: formatInrFromPaise(String(recommendedAction.params.amountPaise)) })
                : tp(recommendedAction.description)}
            </p>
          </div>
          <Link
            href={recommendedAction.href}
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-bold bg-white text-[#0a2239] hover:bg-[#e6f3f6] shadow-[0_6px_18px_rgba(0,0,0,0.18)] transition-all shrink-0 bkc-touch-target"
          >
            {recommendedAction.type === 'APPLY_LOAN'
              ? tp('Start application')
              : recommendedAction.type === 'COMPLETE_KYC'
              ? tp('Verify identity')
              : recommendedAction.type === 'REVIEW_AGREEMENT'
              ? tp('Review agreement')
              : recommendedAction.type === 'PAY_REPAYMENT'
              ? tp('Pay EMI')
              : recommendedAction.type === 'RESUME_DRAFT'
              ? tp('Continue application')
              : tp('Continue')}
            <ArrowRight className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
          </Link>
        </section>
      ) : null}

      {/* Money summary — only once there is a loan */}
      {hasLoans && (
        <section aria-label={tp('Your loans at a glance')} className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <StatTile
            label={tp('Still to repay')}
            value={<Amount paise={servicing.totalOutstandingPrincipal} size="xl" />}
            subtext={Number(servicing.activeLoansCount) === 1 ? tp('Principal across 1 active loan') : tpv('Principal across {n} active loans', { n: servicing.activeLoansCount })}
          />
          <StatTile
            highlight
            label={tp('Next EMI')}
            value={
              servicing.nextInstallment ? (
                <Amount paise={servicing.nextInstallment.amountPaise} size="xl" tone="primary" />
              ) : (
                <p className="text-base text-[var(--bkc-muted)]">{tp('Nothing due right now')}</p>
              )
            }
            subtext={
              servicing.nextInstallment
                ? tpv('EMI {n} · due on {date}', { n: servicing.nextInstallment.installmentNumber, date: formatIndiaDate(servicing.nextInstallment.dueDate) })
                : undefined
            }
          />
          <StatTile
            label={tp('Overdue')}
            value={<Amount paise={servicing.totalOverdue} size="xl" tone={Number(servicing.totalOverdue) > 0 ? 'debit' : 'default'} />}
            subtext={Number(servicing.totalOverdue) > 0 ? tp('Pay now to avoid late charges') : tp('You are up to date')}
          />
        </section>
      )}

      {/* Application Status Tracker (latest application) */}
      {latestApp && (
        <section aria-labelledby="tracker-heading" className="bkc-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="tracker-heading" className="text-sm font-bold text-[var(--bkc-ink)]">
                {tp('Application tracker')}
              </h2>
              <p className="text-xs text-[var(--bkc-muted)] mt-0.5">
                {tp(latestApp.loan_purpose)} · {tpv('Ref. {ref}', { ref: latestApp.reference_number })}
              </p>
            </div>
            <ApplicationStatusBadge status={badgeFor(latestApp)} />
          </div>
          {latestStage !== null && <ol className="grid grid-cols-4 gap-2" aria-label={tp('Application progress')}>
            {[tp('Draft'), tp('Review'), tp('Funding'), tp('Paid out')].map((label, idx) => {
              const done = idx < latestStage;
              const current = idx === latestStage;
              return (
                <li key={label} className="flex flex-col items-center text-center gap-1.5">
                  <div className="flex items-center w-full">
                    <span className={`h-0.5 flex-1 ${idx === 0 ? 'invisible' : done || current ? 'bg-[var(--bkc-primary)]' : 'bg-[var(--bkc-rule)]'}`} />
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                        done
                          ? 'bg-[var(--bkc-credit)] text-white'
                          : current
                          ? 'bg-[var(--bkc-primary)] text-white ring-4 ring-[var(--bkc-primary-soft)]'
                          : 'bg-[var(--bkc-surface-alt)] text-[var(--bkc-muted)] border border-[var(--bkc-rule)]'
                      }`}
                    >
                      {done ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : idx + 1}
                    </span>
                    <span className={`h-0.5 flex-1 ${idx === 3 ? 'invisible' : done ? 'bg-[var(--bkc-primary)]' : 'bg-[var(--bkc-rule)]'}`} />
                  </div>
                  <span className={`text-[11px] font-semibold ${current ? 'text-[var(--bkc-primary)]' : 'text-[var(--bkc-muted)]'}`}>
                    {label}
                  </span>
                </li>
              );
            })}
          </ol>}
          <div className="flex justify-end">
            <Link
              href={`/borrower/applications/${latestApp.id}`}
              className="text-xs font-semibold text-[var(--bkc-primary)] hover:underline inline-flex items-center gap-1"
            >
              {tp('View application details')} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Applications */}
        <section aria-labelledby="apps-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="apps-heading" className="text-lg font-semibold text-[var(--bkc-ink)]">{t('b.home.yourApplications')}</h2>
            {hasApplications && (
              <Link href="/borrower/applications" className="text-sm font-medium text-[var(--bkc-primary)] hover:underline inline-flex items-center gap-1">
                {tp('See all')} <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          {!hasApplications ? (
            <EmptyState
              illustration="welcome"
              title={t('b.home.noApplicationsTitle')}
              description={t('b.home.noApplicationsBody')}
              action={{ label: tp('Apply for a loan'), href: '/borrower/apply' }}
            />
          ) : (
            <ul className="divide-y divide-[var(--bkc-rule)] rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[var(--bkc-shadow-sm)] overflow-hidden">
              {applications.recent.map((app: any) => (
                <li key={app.id}>
                  <Link href={`/borrower/applications/${app.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 hover:bg-[var(--bkc-surface-alt)]/60 transition-colors">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--bkc-ink)] truncate">{tp(app.loan_purpose)}</p>
                      <p className="text-xs text-[var(--bkc-muted)]">
                        <Money paise={app.requested_amount_paise} size="sm" /> · {app.requested_tenure_months} {tp('months · Ref.')} {app.reference_number}
                      </p>
                    </div>
                    <ApplicationStatusBadge status={badgeFor(app)} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Loans with Progress Ring */}
        <section aria-labelledby="loans-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="loans-heading" className="text-lg font-semibold text-[var(--bkc-ink)]">{t('b.home.yourLoans')}</h2>
            {hasLoans && (
              <Link href="/borrower/repayments" className="text-sm font-medium text-[var(--bkc-primary)] hover:underline inline-flex items-center gap-1">
                {tp('EMI schedule')} <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          {servicing.schedules.length === 0 ? (
            <EmptyState
              illustration="loans"
              title={t('b.home.noLoansTitle')}
              description={t('b.home.noLoansBody')}
            />
          ) : (
            <ul className="space-y-3">
              {servicing.schedules.slice(0, 3).map((sched: any) => {
                const key = String(sched.agreementId ?? sched.agreementNumber ?? sched.schedule_id);
                const agreementNumber = sched.agreementNumber ?? sched.agreement_number;
                const outstandingPrincipalPaise = sched.outstandingPrincipalPaise ?? sched.outstanding_principal_paise ?? null;
                const installments = Array.isArray(sched.installments) ? sched.installments : [];
                const totalInstallments =
                  typeof sched.total_installments === 'number' ? sched.total_installments : installments.length;
                const paidInstallments =
                  typeof sched.installments_paid === 'number'
                    ? sched.installments_paid
                    : installments.filter((inst: any) => String(inst.status).toUpperCase() === 'PAID').length;
                const showOutstanding =
                  outstandingPrincipalPaise !== null &&
                  outstandingPrincipalPaise !== undefined &&
                  String(outstandingPrincipalPaise) !== '';

                return (
                  <li key={key} className="bkc-card p-4 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      {totalInstallments > 0 && (
                        <ProgressRing paid={paidInstallments} total={totalInstallments} size={60} />
                      )}
                      <div className="min-w-0">
                        {agreementNumber && (
                          <p className="text-xs font-medium text-[var(--bkc-muted)] truncate">{tp('Agreement')} {agreementNumber}</p>
                        )}
                        {showOutstanding && (
                          <p className="text-sm font-semibold text-[var(--bkc-ink)] mt-0.5 flex flex-wrap items-baseline gap-1">
                            <Amount paise={outstandingPrincipalPaise} size="md" />
                            <span className="text-xs font-normal text-[var(--bkc-muted)]">{tp('left to repay')}</span>
                          </p>
                        )}
                        {totalInstallments > 0 && (
                          <p className="text-xs text-[var(--bkc-muted)] mt-0.5">
                            {tpv('{paid} of {total} EMIs paid', { paid: paidInstallments, total: totalInstallments })}
                          </p>
                        )}
                      </div>
                    </div>
                    <Link
                      href="/borrower/repayments"
                      className="shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)] transition-colors"
                    >
                      {tp('View EMIs')}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Help Card */}
      <section className="bkc-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)]">
            <HelpCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[var(--bkc-ink)]">{tp('Need help with your loan?')}</h2>
            <p className="text-xs text-[var(--bkc-muted)] mt-0.5">
              {tp('Read answers about EMIs, verification and escrow, or raise a support ticket or complaint.')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/help"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)]"
          >
            {tp('Help centre')}
          </Link>
          <Link
            href="/borrower/support"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--bkc-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--bkc-primary-hover)]"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            {tp('Support')}
          </Link>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--bkc-muted)]">
        <span>{tp('Each lender decides for themselves whether to fund your loan')}</span>
        <InfoTooltip label={tp('Learn more')} title={tp('How your loan gets funded')}>
          <p>{tp("Bankscart lists your request; individual lenders choose whether to fund it. Lenders' money is never pooled, and funding is not guaranteed.")}</p>
        </InfoTooltip>
      </div>
    </div>
  );
}
