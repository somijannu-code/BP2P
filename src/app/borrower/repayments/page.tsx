'use client';

// =============================================================================
// Bankscart Borrower Servicing & Repayment Center
// Phase 19: Complete Borrower Portal Modernization
// Enforces Model A Escrow Segregation & Reducing Balance Amortization
// =============================================================================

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
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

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
        throw new Error(data.error || 'Failed to load servicing repayment dashboard.');
      }
      setDashboard(data.dashboard);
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
        title="Repayment & Servicing Center"
        description="Monitor repayment schedules, upcoming EMIs, and see how dues would be settled into the Borrowers’ Escrow Account (simulated in sandbox; escrow trustee not yet appointed)."
        breadcrumbs={[{ label: 'Repayments' }]}
        actions={
          <button
            onClick={fetchServicingData}
            disabled={loading}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        }
      />

      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300">
        <strong>Sandbox Payment Simulator:</strong> repayments in this environment are simulated — no bank account is debited and no real money moves.
      </div>

      {/* Phase 65K: borrower pays into the Borrowers' Escrow Account */}
      <BorrowerEmiPaymentsPanel />

      {error && <ErrorState title="Servicing Error" message={error} onRetry={fetchServicingData} />}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <BorrowerStatCard
          label="Next EMI Amount"
          value={nextDue ? `₹${nextDueRupees.toLocaleString('en-IN')}` : '₹0'}
          subtext={
            nextDue
              ? `Due: ${new Date(nextDue.dueDate).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                })}`
              : 'No upcoming due'
          }
          icon={<Calendar className="w-5 h-5 text-blue-600" />}
          highlight={Boolean(nextDue)}
        />
        <BorrowerStatCard
          label="Outstanding Principal"
          value={`₹${outstandingRupees.toLocaleString('en-IN')}`}
          subtext="Total across active loans"
          icon={<DollarSign className="w-5 h-5 text-slate-600" />}
        />
        <BorrowerStatCard
          label="Active Facilities"
          value={(dashboard?.activeLoansCount || 0).toString()}
          subtext="Under active repayment"
          icon={<CreditCard className="w-5 h-5 text-slate-600" />}
        />
        <BorrowerStatCard
          label="Delinquency Status"
          value={
            (dashboard?.overdueInstallmentsCount || 0) > 0
              ? `${dashboard?.overdueInstallmentsCount} Overdue`
              : 'Standard (Current)'
          }
          subtext="0 Days Past Due"
          icon={<ShieldCheck className="w-5 h-5 text-emerald-600" />}
        />
      </div>

      {/* Escrow Payment Notice */}
      <div className="p-4 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-3">
          <Building className="w-5 h-5 text-blue-600 shrink-0" />
          <div>
            <h4 className="font-bold text-slate-900 dark:text-white">
              Trustee-Governed Escrow Repayment Route
            </h4>
            <p className="text-slate-500 text-[11px] mt-0.5">
              Once live, repayments will route through a trustee-managed escrow account before being passed to each lender in proportion to their commitment. No escrow bank or trustee has been appointed yet; payments here are simulated.
            </p>
          </div>
        </div>

        {nextDue && (
          <button
            onClick={goToPayPanel}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-colors shrink-0"
          >
            Pay Next EMI (₹{nextDueRupees.toLocaleString('en-IN')})
          </button>
        )}
      </div>

      {/* Repayment Schedules Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wider">
            All Repayment Schedule Installments
          </h4>
          <span className="text-xs text-slate-400">Chronological Installment Sequence</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto text-blue-600 mb-2" />
            <span>Loading repayment schedule ledger...</span>
          </div>
        ) : !dashboard?.schedules || dashboard.schedules.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">
            <Calendar className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <span>No repayment schedule records found. Schedules generate automatically upon loan disbursement.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 uppercase text-[10px] tracking-wider font-semibold">
                  <th className="py-2.5 px-3">Loan ID</th>
                  <th className="py-2.5 px-3">EMI #</th>
                  <th className="py-2.5 px-3">Due Date</th>
                  <th className="py-2.5 px-3">Principal</th>
                  <th className="py-2.5 px-3">Interest</th>
                  <th className="py-2.5 px-3">Total Amount</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {dashboard.schedules.map((row: any) => {
                  const isPaid = row.status === 'PAID';
                  const isPending = row.status === 'PENDING' || row.status === 'OVERDUE';
                  const pRupees = Number(row.principal_amount_paise || '0') / 100;
                  const iRupees = Number(row.interest_amount_paise || '0') / 100;
                  const tRupees = Number(row.total_installment_paise || '0') / 100;

                  return (
                    <tr key={`${row.loan_id}-${row.installment_number}`} className="hover:bg-slate-50/50 dark:hover:bg-slate-900/40">
                      <td className="py-3 px-3 font-mono font-bold text-slate-700 dark:text-slate-300">
                        #{row.loan_id}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                        #{row.installment_number}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-300">
                        {new Date(row.due_date).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        ₹{pRupees.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                        ₹{iRupees.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-white">
                        ₹{tRupees.toLocaleString('en-IN')}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isPaid
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          }`}
                        >
                          {row.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right">
                        {isPending && (
                          <button
                            onClick={goToPayPanel}
                            className="px-2.5 py-1 rounded text-[11px] font-semibold bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300 hover:bg-blue-100"
                          >
                            Pay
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
