'use client';

// =============================================================================
// Bankscart Borrower Single Loan Account Details Page
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { formatIndiaDate, statusLabel, formatInr } from '@/lib/ui/format';
import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  CreditCard,
  IndianRupee,
  Calendar,
  Clock,
  CheckCircle2,
  ChevronRight,
  TrendingUp,
  Percent,
  RefreshCw,
  ArrowRight,
  ShieldCheck,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { LoanCoolingOffAndStatement } from '@/components/borrower/LoanCoolingOffAndStatement';
import { PaymentHelpCard } from '@/components/borrower/PaymentHelpCard';
import { useI18n } from '@/lib/i18n/client';
import { AddToCalendar, isTodayOrLater } from '@/components/calendar/AddToCalendar';

export default function BorrowerLoanDetailPage() {
  const { t, lang, tp, tpv } = useI18n();
  const params = useParams();
  const loanId = params?.loanId as string;

  const [loanData, setLoanData] = useState<any | null>(null);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLoanDetailsRequest = useCallback(() => {
    if (!loanId) return;
    return Promise.resolve()
      .then(async () => {
      const res = await fetch(`/api/v1/borrower/loans/${loanId}`, { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        throw apiError(data, 'Failed to load loan details.');
      }
      // Response: { success, loan, schedule } from the borrower's disbursed P2P loan.
      const l = data.loan || {};
      setLoanData({
        servicingAccount: {
          currentPrincipalOutstandingPaise: l.current_principal_outstanding_paise,
          totalPrincipalPaidPaise: l.total_principal_paid_paise,
          status: l.status,
          currentDpd: l.dpd ?? 0,
        },
        loan: l,
      });
      setSchedules(Array.isArray(data.schedule) ? data.schedule : []);
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
    });
  }, [loanId]);
  const fetchLoanDetails = () => {
    setLoading(true);
    setError(null);
    return fetchLoanDetailsRequest();
  };

  useEffect(() => {
    fetchLoanDetailsRequest();
  }, [fetchLoanDetailsRequest]);

  if (loading) {
    return (
      <div aria-busy="true" className="p-16 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
        <RefreshCw className="w-8 h-8 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
        <p className="text-xs font-semibold">{tp('Loading loan account #')}{loanId}...</p>
      </div>
    );
  }

  if (error || !loanData) {
    return (
      <div className="space-y-4">
        <BorrowerPageHeader
          title={t('b.loan.title')}
          breadcrumbs={[{ label: tp('Loans'), href: '/borrower/loans' }, { label: `#${loanId}` }]}
        />
        <ErrorState
          title={t('b.loan.notFound')}
          message={error || 'Loan record not found or inaccessible.'}
          onRetry={fetchLoanDetails}
        />
      </div>
    );
  }

  const servicing = loanData.servicingAccount || {};
  const outstandingRupees = Number(servicing.currentPrincipalOutstandingPaise || '0') / 100;
  const paidRupees = Number(servicing.totalPrincipalPaidPaise || '0') / 100;
  const hasDatesLeft = schedules.some((r: any) => !['PAID', 'WAIVED', 'CANCELLED'].includes(r.status) && isTodayOrLater(r.due_date));

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={t('b.loan.titleRef', { ref: loanId })}
        description={t('b.loan.description')}
        breadcrumbs={[{ label: tp('Loans'), href: '/borrower/loans' }, { label: `#${loanId}` }]}
        actions={
          <Link
            href="/borrower/repayments"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white shadow-xs transition-colors"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>{tp('Pay EMI / Repayments')}</span>
          </Link>
        }
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <BorrowerStatCard
          label={tp('Principal Outstanding')}
          value={formatInr(outstandingRupees)}
          subtext={tp('Remaining principal')}
          icon={<IndianRupee className="w-5 h-5 text-[var(--bkc-primary)]" />}
        />
        <BorrowerStatCard
          label={tp('Total Principal Paid')}
          value={formatInr(paidRupees)}
          subtext={tp('Amortized so far')}
          icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
        />
        <BorrowerStatCard
          label={tp('Servicing Status')}
          value={statusLabel(servicing.status || 'ACTIVE', lang)}
          subtext={servicing.currentDpd ? tpv('{n} days overdue', { n: servicing.currentDpd }) : tp('Up to date')}
          icon={<ShieldCheck className="w-5 h-5 text-emerald-600" />}
          highlight={true}
        />
        <BorrowerStatCard
          label={tp('Total Installments')}
          value={schedules.length.toString()}
          subtext={tp('Scheduled installments')}
          icon={<Calendar className="w-5 h-5 text-slate-600" />}
        />
      </div>

      <LoanCoolingOffAndStatement loanId={loanId} />
      <PaymentHelpCard loanId={loanId} />

      {/* Amortization Schedule Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-500">
            {tp('Reducing Balance Repayment Schedule')}
          </h4>
          <span className="text-xs text-ink-muted">{tp('Each lender funded their share individually')}</span>
        </div>
        {hasDatesLeft && <AddToCalendar kind="borrower" href={`/api/v1/borrower/loans/${encodeURIComponent(loanId)}/calendar`} />}

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-xs font-semibold">
                <th className="py-2.5 px-3">#</th>
                <th className="py-2.5 px-3">{tp('Due date')}</th>
                <th className="py-2.5 px-3">{tp('Principal')}</th>
                <th className="py-2.5 px-3">{tp('Interest')}</th>
                <th className="py-2.5 px-3">{tp('Total EMI')}</th>
                <th className="py-2.5 px-3">{tp('Status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {schedules.map((row: any) => {
                const isPaid = row.status === 'PAID';
                const pRupees = Number(row.principal_due_paise || '0') / 100;
                const iRupees = Number(row.interest_due_paise || '0') / 100;
                const tRupees = Number(row.total_installment_paise || '0') / 100;

                return (
                  <tr key={row.installment_number} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/40">
                    <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                      #{row.installment_number}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                      {formatIndiaDate(row.due_date)}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                      {formatInr(pRupees, { always: true })}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                      {formatInr(iRupees, { always: true })}
                    </td>
                    <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                      {formatInr(tRupees, { always: true })}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                          isPaid
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {statusLabel(row.status, lang)}
                      </span>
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
