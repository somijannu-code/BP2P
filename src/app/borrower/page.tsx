'use client';

// =============================================================================
// Bankscart borrower home — Route: /borrower
// Phase 19; Phase 66 redesign: lead with the next step, show money only when there is some,
// plain language, no repeated regulatory banners (the shell's sandbox ribbon covers that).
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
import { ArrowRight, ChevronRight } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatPersonName, formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';
import { Money } from '@/components/ui/Money';
import { EmptyState } from '@/components/ui/EmptyState';
import { useI18n } from '@/lib/i18n/client';
import { InfoTooltip } from '@/components/ui/InfoTooltip';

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
      <div className="space-y-6 animate-pulse" role="status" aria-label={tp('Loading your home page')}>
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="h-28 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="h-48 bg-slate-200 dark:bg-slate-800 rounded-xl" />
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

  return (
    <div className="space-y-8 max-w-5xl">
      <BorrowerPageHeader
        title={firstName ? t('b.home.hello', { name: firstName }) : t('b.home.welcome')}
        description={t('b.home.description')}
        badge={<KycStatusIndicator status={borrower.kycStatus} />}
      />

      {/* Next step — primary navy hero strip */}
      {recommendedAction && (
        <section aria-labelledby="next-step" className="bkc-hero-strip rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">{tp('Next step')}</p>
            <h2 id="next-step" className="text-2xl font-bold text-white tracking-tight">
              {recommendedAction.type === 'PAY_REPAYMENT' && recommendedAction.params
                ? tpv('Next EMI due on {date}', { date: formatIndiaDate(String(recommendedAction.params.dueDate)) })
                : recommendedAction.type === 'REVIEW_AGREEMENT' && recommendedAction.params
                ? tpv('Review agreement {ref}', { ref: String(recommendedAction.params.agreementNumber) })
                : recommendedAction.type === 'RESUME_DRAFT' && recommendedAction.params
                ? tpv('Finish application {ref}', { ref: String(recommendedAction.params.reference) })
                : tp(recommendedAction.title)}
            </h2>
            <p className="text-sm text-slate-300 max-w-xl">
              {recommendedAction.type === 'PAY_REPAYMENT' && recommendedAction.params
                ? tpv('EMI {n} of {amount}', { n: recommendedAction.params.installmentNumber, amount: formatInrFromPaise(String(recommendedAction.params.amountPaise)) })
                : tp(recommendedAction.description)}
            </p>
          </div>
          <Link
            href={recommendedAction.href}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-bold bg-white text-[#0B1F3A] hover:bg-[#E8F0FE] transition-colors shrink-0 bkc-touch-target"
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
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>
      )}

      {/* Money summary — only once there is a loan */}
      {hasLoans && (
        <section aria-label={tp('Your loans at a glance')} className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
            <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Still to repay')}</p>
            <Money paise={servicing.totalOutstandingPrincipal} size="xl" />
            <p className="text-xs text-[var(--bkc-muted)] mt-1">{Number(servicing.activeLoansCount) === 1 ? tp('Principal across 1 active loan') : tpv('Principal across {n} active loans', { n: servicing.activeLoansCount })}</p>
          </div>
          <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
            <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Next EMI')}</p>
            {servicing.nextInstallment ? (
              <>
                <Money paise={servicing.nextInstallment.amountPaise} decimals size="xl" />
                <p className="text-xs text-[var(--bkc-muted)] mt-1">{tpv('EMI {n} · due on {date}', { n: servicing.nextInstallment.installmentNumber, date: formatIndiaDate(servicing.nextInstallment.dueDate) })}</p>
              </>
            ) : (
              <p className="text-base text-[var(--bkc-muted)] mt-1">{tp('Nothing due right now')}</p>
            )}
          </div>
          <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
            <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Overdue')}</p>
            <Money paise={servicing.totalOverdue} size="xl" tone={Number(servicing.totalOverdue) > 0 ? 'debit' : 'default'} />
            <p className="text-xs text-[var(--bkc-muted)] mt-1">{Number(servicing.totalOverdue) > 0 ? tp('Pay now to avoid late charges') : tp('You are up to date')}</p>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Applications */}
        <section aria-labelledby="apps-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="apps-heading" className="text-lg font-semibold text-ink dark:text-white">{t('b.home.yourApplications')}</h2>
            {hasApplications && (
              <Link href="/borrower/applications" className="text-sm font-medium text-brand-700 hover:underline inline-flex items-center gap-1">
                {tp('See all')} <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          {!hasApplications ? (
            <EmptyState
              title={t('b.home.noApplicationsTitle')}
              description={t('b.home.noApplicationsBody')}
              action={{ label: tp('Apply for a loan'), href: '/borrower/apply' }}
            />
          ) : (
            <ul className="divide-y divide-rule dark:divide-slate-800 rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827]">
              {applications.recent.map((app: any) => (
                <li key={app.id}>
                  <Link href={`/borrower/applications/${app.id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-900/60">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink dark:text-white truncate">{tp(app.loan_purpose)}</p>
                      <p className="text-xs text-ink-muted">
                        <Money paise={app.requested_amount_paise} size="sm" /> for {app.requested_tenure_months} {tp('months · Ref.')} {app.reference_number}
                      </p>
                    </div>
                    <ApplicationStatusBadge status={app.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Loans */}
        <section aria-labelledby="loans-heading" className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 id="loans-heading" className="text-lg font-semibold text-ink dark:text-white">{t('b.home.yourLoans')}</h2>
            {hasLoans && (
              <Link href="/borrower/repayments" className="text-sm font-medium text-brand-700 hover:underline inline-flex items-center gap-1">
                {tp('EMI schedule')} <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          {servicing.schedules.length === 0 ? (
            <EmptyState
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
                  <li key={key} className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      {agreementNumber && (
                        <p className="text-xs text-ink-muted truncate">{tp('Agreement')} {agreementNumber}</p>
                      )}
                      {showOutstanding && (
                        <p className="text-sm text-ink dark:text-white mt-0.5">
                          <Money paise={outstandingPrincipalPaise} size="md" /> {tp('left to repay')}
                        </p>
                      )}
                      {totalInstallments > 0 && (
                        <p className="text-xs text-ink-muted">
                          {tpv('{paid} of {total} EMIs paid', { paid: paidInstallments, total: totalInstallments })}
                        </p>
                      )}
                    </div>
                    <Link href="/borrower/repayments" className="shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-sm font-medium border border-rule dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">
                      {tp('View EMIs')}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--bkc-muted)]">
        <span>{tp('Model A · You pick every loan')}</span>
        <InfoTooltip label={tp('Learn more')} title={tp('Model A · You pick every loan')}>
          <p>{tp("Bankscart lists your request; individual lenders choose whether to fund it. Lenders' money is never pooled, and funding is not guaranteed.")}</p>
        </InfoTooltip>
      </div>
    </div>
  );
}
