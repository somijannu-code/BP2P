'use client';

// =============================================================================
// Bankscart Institutional P2P Lending Platform
// Borrower Servicing & Repayment Schedule Dashboard
// Phase 26: Model A Servicing, Installment Tracking & Co-Lender Privacy
// =============================================================================

import React, { useState } from 'react';

export interface BorrowerInstallment {
  id: string;
  installment_number: number;
  due_date: string;
  opening_principal_paise: string;
  scheduled_principal_paise: string;
  scheduled_interest_paise: string;
  total_installment_paise: string;
  closing_principal_paise: string;
  paid_total_paise: string;
  outstanding_total_paise: string;
  status: string;
  dpd: number;
  dpd_bucket: string;
  last_payment_date?: string;
}

export interface BorrowerSchedule {
  agreementId: string;
  agreementNumber: string;
  totalPrincipalPaise: string;
  totalInterestPaise: string;
  totalRepayablePaise: string;
  paidTotalPaise: string;
  outstandingTotalPaise: string;
  status: string;
  installments: BorrowerInstallment[];
  recentPayments: Array<{
    id: string;
    amount_paise: string;
    payment_date: string;
    payment_reference: string;
    status: string;
  }>;
}

export interface BorrowerDashboardProps {
  borrowerId: string;
  initialData?: {
    simulationNotice: string;
    activeSchedulesCount: number;
    totalOutstandingPrincipalPaise: string;
    totalOutstandingInterestPaise: string;
    totalOutstandingPaise: string;
    totalOverduePaise: string;
    currentDpd: number;
    dpdBucket: string;
    nextInstallment?: {
      agreementNumber: string;
      installmentNumber: number;
      dueDate: string;
      amountPaise: string;
      principalPaise: string;
      interestPaise: string;
      status: string;
    };
    schedules: BorrowerSchedule[];
  };
}

export const BorrowerServicingDashboard: React.FC<BorrowerDashboardProps> = ({
  borrowerId,
  initialData,
}) => {
  const [data] = useState(initialData);
  const [selectedAgreementId, setSelectedAgreementId] = useState<string>(
    initialData?.schedules[0]?.agreementId || ''
  );

  const formatRupees = (paiseStr: string | number | bigint) => {
    const paise = BigInt(paiseStr || 0);
    const rupees = Number(paise) / 100;
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(rupees);
  };

  const selectedSchedule = data?.schedules.find((s) => s.agreementId === selectedAgreementId) || data?.schedules[0];

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PAID':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-800 border border-emerald-200">PAID</span>;
      case 'PARTIALLY_PAID':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-800 border border-amber-200">PARTIAL</span>;
      case 'OVERDUE':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800 border border-rose-200">OVERDUE</span>;
      case 'DUE':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800 border border-blue-200">DUE TODAY</span>;
      default:
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">SCHEDULED</span>;
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Prominent Sandbox Regulatory Banner */}
      <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded-r-lg shadow-sm">
        <div className="flex items-start">
          <div className="flex-shrink-0">
            <span className="text-amber-600 font-bold text-lg">⚠️</span>
          </div>
          <div className="ml-3">
            <p className="text-sm font-semibold text-amber-800">
              SANDBOX PRE-REGISTRATION ENVIRONMENT — ZERO REAL MONEY MOVED
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              All loan schedules, repayments, and delinquency states are simulated for RBI NBFC-P2P regulatory verification.
              Actual bank or escrow debits are prohibited. Co-lender individual identities remain confidential under Model A privacy rules.
            </p>
          </div>
        </div>
      </div>

      {/* Header & KPI Summary */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Borrower Loan Servicing</h1>
          <p className="text-sm text-slate-500 mt-1">
            Participant ID: <span className="font-mono font-medium text-slate-700">#{borrowerId}</span> &bull; Model A Transparent Repayments
          </p>
        </div>

        {data?.nextInstallment && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-right">
            <div className="text-xs font-medium text-blue-600 uppercase tracking-wider">Next EMI Due</div>
            <div className="text-xl font-bold text-blue-900 mt-0.5">
              {formatRupees(data.nextInstallment.amountPaise)}
            </div>
            <div className="text-xs text-blue-700 mt-0.5">
              Due Date: <span className="font-semibold">{data.nextInstallment.dueDate}</span> &bull; {getStatusBadge(data.nextInstallment.status)}
            </div>
          </div>
        )}
      </div>

      {/* Aggregate Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Total Outstanding Balance</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {formatRupees(data?.totalOutstandingPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Principal: {formatRupees(data?.totalOutstandingPrincipalPaise || '0')}
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Total Overdue</div>
          <div className={`text-2xl font-bold mt-1 ${BigInt(data?.totalOverduePaise || '0') > 0n ? 'text-rose-600' : 'text-slate-900'}`}>
            {formatRupees(data?.totalOverduePaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Current DPD: <span className="font-semibold">{data?.currentDpd || 0} Days</span> ({data?.dpdBucket || 'NOT_DUE'})
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Outstanding Interest</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {formatRupees(data?.totalOutstandingInterestPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Contractual Interest Component
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Active P2P Schedules</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {data?.activeSchedulesCount || 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Approved Loan Agreements
          </div>
        </div>
      </div>

      {/* Schedule Tabs */}
      {data?.schedules && data.schedules.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="border-b border-slate-200 px-6 py-4 flex flex-wrap items-center justify-between gap-4 bg-slate-50">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-700">Select Agreement:</span>
              <div className="flex gap-2">
                {data.schedules.map((s) => (
                  <button
                    key={s.agreementId}
                    onClick={() => setSelectedAgreementId(s.agreementId)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                      selectedSchedule?.agreementId === s.agreementId
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {s.agreementNumber}
                  </button>
                ))}
              </div>
            </div>

            {selectedSchedule && (
              <div className="text-xs text-slate-600">
                Total Repayable: <span className="font-semibold">{formatRupees(selectedSchedule.totalRepayablePaise)}</span> &bull;
                Paid: <span className="font-semibold text-emerald-600">{formatRupees(selectedSchedule.paidTotalPaise)}</span> &bull;
                Remaining: <span className="font-semibold text-slate-900">{formatRupees(selectedSchedule.outstandingTotalPaise)}</span>
              </div>
            )}
          </div>

          {/* Installment Table */}
          {selectedSchedule && (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-100 text-slate-600 font-semibold uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3">#</th>
                    <th className="px-4 py-3">Due Date</th>
                    <th className="px-4 py-3">Opening Principal</th>
                    <th className="px-4 py-3">Principal</th>
                    <th className="px-4 py-3">Interest</th>
                    <th className="px-4 py-3">Total EMI</th>
                    <th className="px-4 py-3">Paid Total</th>
                    <th className="px-4 py-3">Outstanding</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">DPD</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white text-slate-700">
                  {selectedSchedule.installments.map((inst) => (
                    <tr key={inst.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3 font-semibold text-slate-900">{inst.installment_number}</td>
                      <td className="px-4 py-3 whitespace-nowrap font-medium">{inst.due_date}</td>
                      <td className="px-4 py-3 font-mono">{formatRupees(inst.opening_principal_paise)}</td>
                      <td className="px-4 py-3 font-mono">{formatRupees(inst.scheduled_principal_paise)}</td>
                      <td className="px-4 py-3 font-mono">{formatRupees(inst.scheduled_interest_paise)}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-slate-900">{formatRupees(inst.total_installment_paise)}</td>
                      <td className="px-4 py-3 font-mono text-emerald-600">{formatRupees(inst.paid_total_paise)}</td>
                      <td className="px-4 py-3 font-mono text-slate-900">{formatRupees(inst.outstanding_total_paise)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{getStatusBadge(inst.status)}</td>
                      <td className="px-4 py-3 font-medium">
                        {inst.dpd > 0 ? (
                          <span className="text-rose-600 font-semibold">{inst.dpd} DPD</span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Recent Simulated Repayments for this Agreement */}
          {selectedSchedule && selectedSchedule.recentPayments.length > 0 && (
            <div className="border-t border-slate-200 p-6 bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Recent Simulated Repayments</h3>
              <div className="bg-white rounded-lg border border-slate-200 overflow-hidden">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Reference</th>
                      <th className="px-4 py-2.5">Simulated Amount</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {selectedSchedule.recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-medium">{p.payment_date}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">{p.payment_reference}</td>
                        <td className="px-4 py-2.5 font-mono font-bold text-emerald-700">{formatRupees(p.amount_paise)}</td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded text-xs font-medium ${p.status === 'RECORDED' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                            {p.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
