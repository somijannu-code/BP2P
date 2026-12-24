'use client';

// =============================================================================
// Bankscart Borrower Servicing & Repayment Center
// Vertical EMI timeline with status chips (Paid, Due, Overdue), late-charge
// notice (draft, not levied), payoff quote, and no-dues certificate when closed.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { humanizeCode, formatIndiaDate, formatInr } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import {
  BorrowerPageHeader,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  Building,
  RefreshCw,
} from 'lucide-react';
import { BorrowerEmiPaymentsPanel } from '@/components/borrower/BorrowerEmiPaymentsPanel';
import { PaymentHelpCard } from '@/components/borrower/PaymentHelpCard';
import { BorrowerPayoffPanel } from '@/components/borrower/BorrowerPayoffPanel';
import { BorrowerNoDuesPanel } from '@/components/borrower/BorrowerNoDuesPanel';
import { LatePaymentChargeNotice } from '@/components/borrower/LatePaymentChargeNotice';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { Amount } from '@/components/ui/Amount';
import { StatTile } from '@/components/ui/StatTile';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonList } from '@/components/ui/Skeleton';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

interface ServicingDashboard {
  activeLoansCount?: number;
  totalOutstandingPrincipalPaise?: string;
  nextDueInstallment?: {
    loanId: string | number;
    installmentNumber: number;
    dueDate: string;
    totalAmountPaise: string;
  };
  overdueInstallmentsCount?: number;
  schedules?: any[];
}

export default function BorrowerRepaymentsPage() {
  const { t, tp, tpv } = useI18n();
  const [dashboard, setDashboard] = useState<ServicingDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchServicingDataRequest = () => {
    return Promise.resolve()
      .then(async () => {
        const res = await fetch('/api/v1/servicing/borrower/dashboard', {
          credentials: 'same-origin',
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw apiError(data, 'Failed to load servicing repayment dashboard.');
        }
        const d = data.data || {};
        const rows = (Array.isArray(d.schedules) ? d.schedules : []).flatMap((sch: any) =>
          (Array.isArray(sch.installments) ? sch.installments : []).map((inst: any) => ({
            loan_id: sch.agreementNumber,
            installment_number: inst.installment_number,
            due_date: inst.due_date,
            principal_amount_paise: inst.scheduled_principal_paise,
            interest_amount_paise: inst.scheduled_interest_paise,
            total_installment_paise: inst.total_installment_paise,
            status: inst.status,
          }))
        );
        setDashboard({
          activeLoansCount: Number(d.activeSchedulesCount || 0),
          totalOutstandingPrincipalPaise: d.totalOutstandingPrincipalPaise,
          nextDueInstallment: d.nextInstallment
            ? {
                loanId: d.nextInstallment.agreementNumber,
                installmentNumber: d.nextInstallment.installmentNumber,
                dueDate: d.nextInstallment.dueDate,
                totalAmountPaise: d.nextInstallment.amountPaise,
              }
            : undefined,
          overdueInstallmentsCount: rows.filter((r: any) => r.status === 'OVERDUE').length,
          schedules: rows,
        });
      })
      .catch((err: any) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchServicingData = () => {
    setLoading(true);
    setError(null);
    return fetchServicingDataRequest();
  };

  useEffect(() => {
    fetchServicingDataRequest();
  }, []);

  const goToPayPanel = () => document.getElementById('pay-emi')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const nextDue = dashboard?.nextDueInstallment;
  const nextDueRupees = nextDue ? Number(nextDue.totalAmountPaise) / 100 : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={t('b.pay.title')}
        description={t('b.pay.description')}
        actions={
          <button
            type="button"
            onClick={fetchServicingData}
            disabled={loading}
            aria-label={tp('Refresh')}
            className="p-2 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-muted)] hover:bg-[var(--bkc-surface-alt)] transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[var(--bkc-primary)]' : ''}`} />
          </button>
        }
      />

      {/* Pay EMI panel with UPI checkout sheet */}
      <BorrowerEmiPaymentsPanel />
      <LatePaymentChargeNotice />
      <PaymentHelpCard />

      <BorrowerPayoffPanel />

      <BorrowerNoDuesPanel />

      {error && <ErrorState title={t('b.pay.loadError')} message={error} onRetry={fetchServicingData} />}

      {/* Summary Metric Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatTile
          highlight={Boolean(nextDue)}
          label={tp('Next EMI')}
          value={nextDue ? <Amount paise={nextDue.totalAmountPaise} size="md" tone="primary" /> : <span className="text-lg font-bold text-[var(--bkc-muted)]">₹0</span>}
          subtext={nextDue ? tpv('Due {date}', { date: formatIndiaDate(nextDue.dueDate) }) : tp('Nothing due right now')}
        />
        <StatTile
          label={tp('Still to repay')}
          value={<Amount paise={dashboard?.totalOutstandingPrincipalPaise || '0'} size="md" />}
          subtext={tp('Principal across your loans')}
        />
        <StatTile
          label={tp('Active loans')}
          value={<span className="text-2xl font-extrabold text-[var(--bkc-ink)]">{dashboard?.activeLoansCount || 0}</span>}
          subtext={tp('Being repaid')}
        />
        <StatTile
          label={tp('Overdue EMIs')}
          value={
            <span className={`text-2xl font-extrabold ${(dashboard?.overdueInstallmentsCount || 0) > 0 ? 'text-[var(--bkc-danger)]' : 'text-[var(--bkc-credit)]'}`}>
              {dashboard?.overdueInstallmentsCount || 0}
            </span>
          }
          subtext={(dashboard?.overdueInstallmentsCount || 0) > 0 ? tp('Pay now to avoid late charges') : tp('You are up to date')}
        />
      </div>

      {/* Escrow Notice */}
      <div className="bkc-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-start gap-3">
          <Building className="w-5 h-5 text-[var(--bkc-primary)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-[var(--bkc-ink)] text-sm">
              {tp('Where your EMI goes')}
            </h2>
            <p className="text-[var(--bkc-muted)] text-xs mt-0.5 leading-relaxed">
              <LegalPhrase text={'Your EMI is paid into an escrow account run by a trustee, then passed to each lender in proportion to what they lent. No escrow bank or trustee has been appointed yet: this is a sandbox payment simulation and no real money moves.'} />
            </p>
          </div>
        </div>

        {nextDue && (
          <button
            type="button"
            onClick={goToPayPanel}
            className="px-4 py-2 rounded-xl bkc-btn-gradient text-white font-semibold text-xs shrink-0 bkc-touch-target"
          >
            {tp('Pay next EMI')} · {formatInr(nextDueRupees)}
          </button>
        )}
      </div>

      {/* Vertical EMI Timeline */}
      <div className="bkc-card p-5 space-y-5">
        <div className="flex items-center justify-between border-b border-[var(--bkc-rule)] pb-3">
          <h2 className="text-base font-bold text-[var(--bkc-ink)] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
            {tp('Repayment timeline')}
          </h2>
          <span className="text-xs text-[var(--bkc-muted)]">{tp('Oldest first')}</span>
        </div>

        {loading ? (
          <SkeletonList rows={4} />
        ) : !dashboard?.schedules || dashboard.schedules.length === 0 ? (
          <EmptyState
            illustration="loans"
            title={tp('No instalments yet')}
            description={tp('Your EMI schedule appears here once a loan is paid out to you.')}
          />
        ) : (
          <ol className="relative ml-3 border-l-2 border-[var(--bkc-rule)] space-y-4">
            {dashboard.schedules.map((row: any) => {
              const status = String(row.status || '').toUpperCase();
              const isPaid = status === 'PAID';
              const isOverdue = status === 'OVERDUE';
              const isDue = status === 'DUE' || status === 'PARTIALLY_PAID';
              const isPending = ['PENDING', 'SCHEDULED', 'DUE', 'PARTIALLY_PAID', 'OVERDUE'].includes(status);
              const pRupees = Number(row.principal_amount_paise || '0') / 100;
              const iRupees = Number(row.interest_amount_paise || '0') / 100;

              return (
                <li key={`${row.loan_id}-${row.installment_number}`} className="relative pl-6">
                  <span
                    aria-hidden="true"
                    className={`absolute -left-[11px] top-1 flex h-5 w-5 items-center justify-center rounded-full border-2 ${
                      isPaid
                        ? 'border-[var(--bkc-credit)] bg-[var(--bkc-credit)] text-white'
                        : isOverdue
                        ? 'border-[var(--bkc-danger)] bg-[var(--bkc-danger)] text-white'
                        : isDue
                        ? 'border-[var(--bkc-caution)] bg-[var(--bkc-caution)] text-white'
                        : 'border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] text-[var(--bkc-muted)]'
                    }`}
                  >
                    {isPaid ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : isOverdue ? (
                      <AlertCircle className="h-3 w-3" />
                    ) : (
                      <Clock className="h-3 w-3" />
                    )}
                  </span>

                  <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[var(--bkc-ink)]">
                          {tpv('EMI #{n}', { n: row.installment_number })}
                        </span>
                        <span className="text-xs text-[var(--bkc-muted)] font-mono">
                          {row.loan_id}
                        </span>
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            isPaid
                              ? 'bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]'
                              : isOverdue
                              ? 'bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]'
                              : isDue
                              ? 'bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]'
                              : 'bg-[var(--bkc-surface-alt)] text-[var(--bkc-muted)]'
                          }`}
                        >
                          {isPaid
                            ? tp('Paid')
                            : isOverdue
                            ? tp('Overdue')
                            : isDue
                            ? tp('Due')
                            : tp(humanizeCode(row.status))}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--bkc-muted)]">
                        {tpv('Due {date}', { date: formatIndiaDate(row.due_date) })} ·{' '}
                        {tpv('{p} principal · {i} interest', { p: formatInr(pRupees), i: formatInr(iRupees) })}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <Amount paise={row.total_installment_paise || '0'} size="sm" tone={isPaid ? 'credit' : isOverdue ? 'debit' : 'default'} />
                      {isPending && (
                        <button
                          type="button"
                          onClick={goToPayPanel}
                          className="rounded-lg bg-[var(--bkc-primary-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--bkc-primary)] hover:bg-[var(--bkc-primary)] hover:text-white transition-colors"
                        >
                          {tp('Pay')}
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
