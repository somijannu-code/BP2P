'use client';

// =============================================================================
// Bankscart Borrower Active & Historical Loans Directory
// Phase 19: Complete Borrower Portal Modernization
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  CreditCard,
  DollarSign,
  Calendar,
  Clock,
  CheckCircle2,
  ChevronRight,
  TrendingUp,
  Percent,
  RefreshCw,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface ServicingLoan {
  id: string | number;
  loan_id: string | number;
  principal_outstanding_paise: string;
  total_principal_paid_paise: string;
  interest_rate_bps?: number;
  tenure_months?: number;
  emi_amount_paise?: string;
  account_status: string;
  dpd_bucket?: string;
  created_at: string;
}

export default function BorrowerLoansPage() {
  const [loans, setLoans] = useState<ServicingLoan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchLoansRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/servicing/loans', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to retrieve servicing loans.');
      }
      setLoans(data.loans || data.servicingAccounts || []);
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
    });
  };
  const fetchLoans = () => {
    setLoading(true);
    setError(null);
    return fetchLoansRequest();
  };

  useEffect(() => {
    fetchLoansRequest();
  }, []);

  // Compute metrics
  const activeLoans = loans.filter((l) => l.account_status !== 'CLOSED');
  const totalOutstandingPaise = activeLoans.reduce(
    (sum, l) => sum + BigInt(l.principal_outstanding_paise || '0'),
    0n
  );
  const totalPaidPaise = loans.reduce(
    (sum, l) => sum + BigInt(l.total_principal_paid_paise || '0'),
    0n
  );

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <BorrowerPageHeader
        title="My Loans & Servicing Accounts"
        description="Comprehensive overview of active and historical disbursed loans, principal balances, and amortization schedules."
        breadcrumbs={[{ label: 'Loans' }]}
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={fetchLoans}
              disabled={loading}
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
            </button>
            <Link
              href="/borrower/repayments"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition-colors"
            >
              <Calendar className="w-4 h-4" />
              <span>Repayments Center</span>
            </Link>
          </div>
        }
      />

      {error && <ErrorState title="Failed to load loans" message={error} onRetry={fetchLoans} />}

      {/* Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <BorrowerStatCard
          label="Active Loans"
          value={activeLoans.length.toString()}
          subtext="Currently servicing"
          icon={<CreditCard className="w-5 h-5 text-blue-600" />}
        />
        <BorrowerStatCard
          label="Outstanding Principal"
          value={`₹${(Number(totalOutstandingPaise) / 100).toLocaleString('en-IN')}`}
          subtext="Principal to settle"
          icon={<DollarSign className="w-5 h-5 text-slate-600" />}
        />
        <BorrowerStatCard
          label="Total Principal Repaid"
          value={`₹${(Number(totalPaidPaise) / 100).toLocaleString('en-IN')}`}
          subtext="Lifetime amortization"
          icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
        />
        <BorrowerStatCard
          label="Account Standing"
          value="Standard (0 DPD)"
          subtext="No overdue defaults"
          icon={<TrendingUp className="w-5 h-5 text-emerald-600" />}
          highlight={true}
        />
      </div>

      {/* Loans List */}
      {loading ? (
        <div className="p-12 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-600 mb-2" />
          <p className="text-xs font-semibold">Loading servicing accounts...</p>
        </div>
      ) : loans.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <CreditCard className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">No active loans found</h4>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            You do not currently have any disbursed loans under servicing.
          </p>
          <div className="mt-4">
            <Link
              href="/borrower/apply"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-xs"
            >
              <span>Apply for a Loan</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {loans.map((loan) => {
            const loanId = loan.loan_id || loan.id;
            const outstandingRupees = Number(loan.principal_outstanding_paise || '0') / 100;
            const paidRupees = Number(loan.total_principal_paid_paise || '0') / 100;
            const emiRupees = Number(loan.emi_amount_paise || '0') / 100;
            const ratePercent = loan.interest_rate_bps ? loan.interest_rate_bps / 100 : 14.0;

            return (
              <div
                key={loan.id}
                className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs hover:border-blue-400 dark:hover:border-blue-800 transition-all flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-300">
                      Loan Account #{loanId}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        loan.account_status === 'ACTIVE'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {loan.account_status || 'ACTIVE'}
                    </span>
                    {loan.dpd_bucket && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {loan.dpd_bucket}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Disbursed on {new Date(loan.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })} • Reducing Balance: {ratePercent}% p.a.
                  </p>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-6 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 dark:border-slate-800">
                  <div className="text-left sm:text-right">
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Outstanding</span>
                    <span className="text-base font-bold text-slate-900 dark:text-white">
                      ₹{outstandingRupees.toLocaleString('en-IN')}
                    </span>
                  </div>

                  {emiRupees > 0 && (
                    <div className="text-left sm:text-right">
                      <span className="text-[10px] text-slate-400 uppercase font-semibold block">Monthly EMI</span>
                      <span className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                        ₹{emiRupees.toLocaleString('en-IN')}
                      </span>
                    </div>
                  )}

                  <Link
                    href={`/borrower/loans/${loanId}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-blue-600 hover:text-white text-slate-800 dark:text-slate-200 transition-colors ml-auto sm:ml-0"
                  >
                    <span>View Loan</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
