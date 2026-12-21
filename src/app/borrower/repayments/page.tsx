'use client';

// =============================================================================
// Bankscart Borrower Servicing & Repayment Center
// Phase 19: Complete Borrower Portal Modernization
// Enforces Model A Escrow Segregation & Reducing Balance Amortization
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { humanizeCode, formatIndiaDate, formatInr } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  Calendar,
  DollarSign,
  CreditCard,
  ShieldCheck,
  Building,
  RefreshCw,
} from 'lucide-react';
import { BorrowerEmiPaymentsPanel } from '@/components/borrower/BorrowerEmiPaymentsPanel';
import { BorrowerPayoffPanel } from '@/components/borrower/BorrowerPayoffPanel';
import { BorrowerNoDuesPanel } from '@/components/borrower/BorrowerNoDuesPanel';
import { LatePaymentChargeNotice } from '@/components/borrower/LatePaymentChargeNotice';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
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
  const { t, tp } = useI18n();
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
      // API: { success, data: { activeSchedulesCount, totalOutstandingPrincipalPaise, nextInstallment,
      //   schedules: [{ agreementNumber, installments: [...] }] } } — adapt it to this page's view.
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

  // Phase 65K: paying goes through the "Pay your EMI" panel (borrower's own payment into the
  // Borrowers' Escrow). The old simulator called an operations-only endpoint and always failed.
  const goToPayPanel = () => document.getElementById('pay-emi')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const nextDue = dashboard?.nextDueInstallment;
  const nextDueRupees = nextDue ? Number(nextDue.totalAmountPaise) / 100 : 0;
  const outstandingRupees = dashboard?.totalOutstandingPrincipalPaise
    ? Number(dashboard.totalOutstandingPrincipalPaise) / 100
    : 0;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={t('b.pay.title')}
        description={t('b.pay.description')}
        breadcrumbs={[{ label: tp('Pay EMI') }]}
        actions={
          <button
            onClick={fetchServicingData}
            disabled={loading}
            aria-label={tp('Refresh')}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        }
      />

      {/* Phase 65K: borrower pays into the Borrowers' Escrow Account */}
      <BorrowerEmiPaymentsPanel />
      <LatePaymentChargeNotice />

      <BorrowerPayoffPanel />

      <BorrowerNoDuesPanel />

      {error && <ErrorState title={t('b.pay.loadError')} message={error} onRetry={fetchServicingData} />}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <BorrowerStatCard
          label={tp('Next EMI')}
          value={nextDue ? formatInr(nextDueRupees) : '₹0'}
          subtext={
            nextDue
              ? `Due ${formatIndiaDate(nextDue.dueDate)}`
              : 'Nothing due right now'
          }
          icon={<Calendar className="w-5 h-5 text-blue-600" />}
          highlight={Boolean(nextDue)}
        />
        <BorrowerStatCard
          label={tp('Still to repay')}
          value={formatInr(outstandingRupees)}
          subtext={tp('Principal across your loans')}
          icon={<DollarSign className="w-5 h-5 text-slate-600" />}
        />
        <BorrowerStatCard
          label={tp('Active loans')}
          value={(dashboard?.activeLoansCount || 0).toString()}
          subtext={tp('Being repaid')}
          icon={<CreditCard className="w-5 h-5 text-slate-600" />}
        />
        <BorrowerStatCard
          label={tp('Overdue EMIs')}
          value={String(dashboard?.overdueInstallmentsCount || 0)}
          subtext={(dashboard?.overdueInstallmentsCount || 0) > 0 ? 'Pay now to avoid late charges' : 'You are up to date'}
          icon={<ShieldCheck className="w-5 h-5 text-emerald-600" />}
        />
      </div>

      {/* Escrow Payment Notice */}
      <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <Building className="w-5 h-5 text-blue-600 shrink-0" />
          <div>
            <h2 className="font-semibold text-ink dark:text-white text-sm">
              {tp('Where your EMI goes')}
            </h2>
            <p className="text-ink-muted text-sm mt-0.5">
              <LegalPhrase text={'Your EMI is paid into an escrow account run by a trustee, then passed to each lender in proportion to what they lent. No escrow bank or trustee has been appointed yet: this is a sandbox payment simulation and no real money moves.'} />
            </p>
          </div>
        </div>

        {nextDue && (
          <button
            onClick={goToPayPanel}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors shrink-0"
          >
            {tp('Pay next EMI')} · {formatInr(nextDueRupees)}
          </button>
        )}
      </div>

      {/* Repayment Schedules Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-ink dark:text-white">
            {tp('All instalments')}
          </h2>
          <span className="text-xs text-ink-muted">{tp('Oldest first')}</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
            <span>{tp('Loading your instalments…')}</span>
          </div>
        ) : !dashboard?.schedules || dashboard.schedules.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">
            <Calendar className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <span>{tp('No instalments yet. Your EMI schedule appears here once a loan is paid out to you.')}</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-xs font-semibold">
                  <th className="py-2.5 px-3">{tp('Loan')}</th>
                  <th className="py-2.5 px-3">{tp('EMI')}</th>
                  <th className="py-2.5 px-3">{tp('Due')}</th>
                  <th className="py-2.5 px-3">{tp('Principal')}</th>
                  <th className="py-2.5 px-3">{tp('Interest')}</th>
                  <th className="py-2.5 px-3">{tp('Total')}</th>
                  <th className="py-2.5 px-3">{tp('Status')}</th>
                  <th className="py-2.5 px-3 text-right"><span className="sr-only">{tp('Action')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dashboard.schedules.map((row: any) => {
                  const isPaid = row.status === 'PAID';
                  const isPending = ['PENDING', 'SCHEDULED', 'DUE', 'PARTIALLY_PAID', 'OVERDUE'].includes(row.status);
                  const pRupees = Number(row.principal_amount_paise || '0') / 100;
                  const iRupees = Number(row.interest_amount_paise || '0') / 100;
                  const tRupees = Number(row.total_installment_paise || '0') / 100;

                  return (
                    <tr key={`${row.loan_id}-${row.installment_number}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/40">
                      <td className="py-3 px-3 font-medium text-ink-soft dark:text-slate-300">
                        {row.loan_id}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                        {row.installment_number}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {formatIndiaDate(row.due_date)}
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        {formatInr(pRupees)}
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        {formatInr(iRupees)}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                        {formatInr(tRupees)}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          }`}
                        >
                          {humanizeCode(row.status)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {isPending && (
                          <button
                            onClick={goToPayPanel}
                            className="px-2.5 py-1 rounded text-xs font-semibold bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300 hover:bg-blue-100"
                          >
                            Pay EMI {row.installment_number}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
}
