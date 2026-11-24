'use client';

// =============================================================================
// Bankscart Institutional P2P Lending Platform
// Operations Servicing, Delinquency & Reconciliation Console
// Phase 26: Servicing Queue, Overdue Tracking, QA Simulation & Reconciliation
// =============================================================================

import React, { useState } from 'react';

export interface OperationsDashboardProps {
  initialData?: {
    simulationNotice: string;
    summary: {
      totalActiveSchedules: number;
      totalActiveAgreementsPaise: string;
      totalPaidPaise: string;
      totalOverduePaise: string;
      totalOpenExceptions: number;
      dpdDistribution: Record<string, number>;
    };
    overdueCases: Array<{
      id: string;
      agreement_id: string;
      borrower_id: string;
      current_dpd: number;
      dpd_bucket: string;
      total_overdue_paise: string;
      oldest_unpaid_due_date?: string;
      case_status: string;
    }>;
    openExceptions: Array<{
      id: string;
      run_id: string;
      agreement_id?: string;
      installment_id?: string;
      exception_type: string;
      severity: string;
      description: string;
      status: string;
    }>;
    recentPaymentEvents: Array<{
      id: string;
      agreement_id: string;
      installment_id: string;
      amount_paise: string;
      payment_date: string;
      payment_reference: string;
      status: string;
      idempotency_key: string;
    }>;
  };
}

export const OperationsServicingDashboard: React.FC<OperationsDashboardProps> = ({
  initialData,
}) => {
  const [data, setData] = useState(initialData);
  const [showSimulateModal, setShowSimulateModal] = useState(false);
  const [showReverseModal, setShowReverseModal] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Form states
  const [simAgreementId, setSimAgreementId] = useState('');
  const [simInstallmentId, setSimInstallmentId] = useState('');
  const [simAmountPaise, setSimAmountPaise] = useState('');
  const [simReference, setSimReference] = useState('');
  const [revPaymentId, setRevPaymentId] = useState('');
  const [revReason, setRevReason] = useState('');

  const formatRupees = (paiseStr: string | number | bigint) => {
    const paise = BigInt(paiseStr || 0);
    const rupees = Number(paise) / 100;
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 2,
    }).format(rupees);
  };

  const handleSimulatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch('/api/v1/servicing/payments/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agreementId: simAgreementId,
          installmentId: simInstallmentId,
          amountPaise: simAmountPaise,
          paymentDate: new Date().toISOString().split('T')[0],
          paymentReference: simReference || `SIM-PAY-${Date.now()}`,
          idempotencyKey: `SIM-IDEM-${Date.now()}`,
          notes: 'QA Simulated Repayment via Operations Console',
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Failed to simulate payment');
      setActionMessage(`Simulated payment recorded: ${result.message}`);
      setShowSimulateModal(false);
    } catch (err: any) {
      setActionMessage(`Error: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleReversePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch(`/api/v1/servicing/payments/${revPaymentId}/reverse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: revReason }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Failed to reverse payment');
      setActionMessage(`Payment reversed: ${result.message}`);
      setShowReverseModal(false);
    } catch (err: any) {
      setActionMessage(`Error: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTriggerReconciliation = async () => {
    setIsLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch('/api/v1/servicing/reconciliation/run', { method: 'POST' });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Reconciliation failed');
      setActionMessage(`Reconciliation completed: ${result.message}`);
    } catch (err: any) {
      setActionMessage(`Error: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleTriggerDelinquency = async () => {
    setIsLoading(true);
    setActionMessage(null);
    try {
      const res = await fetch('/api/v1/servicing/delinquency/evaluate', { method: 'POST' });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || 'Delinquency evaluation failed');
      setActionMessage(`Delinquency evaluation completed: ${result.message}`);
    } catch (err: any) {
      setActionMessage(`Error: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Regulatory Banner */}
      <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded-r-lg shadow-sm">
        <div className="flex items-start">
          <div className="flex-shrink-0">
            <span className="text-amber-600 font-bold text-lg">⚠️</span>
          </div>
          <div className="ml-3">
            <p className="text-sm font-semibold text-amber-800">
              OPERATIONS SERVICING CONSOLE — SANDBOX VERIFICATION ENVIRONMENT
            </p>
            <p className="text-xs text-amber-700 mt-0.5">
              All loan accounts, schedules, simulated transactions, and delinquency states are strictly non-disbursed sandboxed artifacts.
              Zero actual money moves across RBI escrow accounts. Coercive collections are strictly prohibited under platform Fair Practices Code.
            </p>
          </div>
        </div>
      </div>

      {/* Action Notification */}
      {actionMessage && (
        <div className={`p-4 rounded-lg text-sm font-medium ${actionMessage.startsWith('Error') ? 'bg-rose-50 text-rose-800 border border-rose-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
          {actionMessage}
        </div>
      )}

      {/* Header & Quick Action Buttons */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Loan Servicing Operations</h1>
          <p className="text-sm text-slate-500 mt-1">
            Maker-Checker Servicing &bull; Overdue Delinquency Queue &bull; 5-Way Reconciliation
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowSimulateModal(true)}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors"
          >
            + Simulate Repayment (Maker)
          </button>
          <button
            onClick={() => setShowReverseModal(true)}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors"
          >
            ↺ Reverse Repayment (Checker)
          </button>
          <button
            onClick={handleTriggerDelinquency}
            disabled={isLoading}
            className="px-3.5 py-2 bg-slate-700 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors"
          >
            Evaluate Delinquency
          </button>
          <button
            onClick={handleTriggerReconciliation}
            disabled={isLoading}
            className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors"
          >
            Run Reconciliation
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Active Portfolio</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {formatRupees(data?.summary.totalActiveAgreementsPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {data?.summary.totalActiveSchedules || 0} Active Schedules
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Simulated Repayments</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {formatRupees(data?.summary.totalPaidPaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Recorded Recoveries
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Total Overdue</div>
          <div className={`text-2xl font-bold mt-1 ${BigInt(data?.summary.totalOverduePaise || '0') > 0n ? 'text-rose-600' : 'text-slate-900'}`}>
            {formatRupees(data?.summary.totalOverduePaise || '0')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Active Delinquent Balance
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="text-xs font-medium text-slate-500 uppercase">Open Exceptions</div>
          <div className={`text-2xl font-bold mt-1 ${(data?.summary.totalOpenExceptions || 0) > 0 ? 'text-amber-600' : 'text-slate-900'}`}>
            {data?.summary.totalOpenExceptions || 0}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Reconciliation Anomalies
          </div>
        </div>
      </div>

      {/* DPD Distribution Breakdown */}
      {data?.summary.dpdDistribution && (
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900 uppercase tracking-wider mb-4">
            Operational Delinquency Ageing Buckets (DPD)
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 text-center">
            {Object.entries(data.summary.dpdDistribution).map(([bucket, count]) => (
              <div key={bucket} className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="text-lg font-bold text-slate-900">{count}</div>
                <div className="text-[10px] font-semibold text-slate-500 uppercase mt-0.5 tracking-tight truncate" title={bucket}>
                  {bucket.replace(/_/g, ' ')}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Overdue Cases Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50">
          <h2 className="text-sm font-semibold text-slate-900">Delinquency Servicing Queue</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
              <tr>
                <th className="px-4 py-3">Agreement ID</th>
                <th className="px-4 py-3">Borrower ID</th>
                <th className="px-4 py-3">Current DPD</th>
                <th className="px-4 py-3">DPD Bucket</th>
                <th className="px-4 py-3">Total Overdue</th>
                <th className="px-4 py-3">Oldest Unpaid Date</th>
                <th className="px-4 py-3">Case Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {(!data?.overdueCases || data.overdueCases.length === 0) ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Zero delinquent accounts. All loans are in standard servicing.
                  </td>
                </tr>
              ) : (
                data.overdueCases.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">#{c.agreement_id}</td>
                    <td className="px-4 py-3 font-mono text-slate-600">Borrower #{c.borrower_id}</td>
                    <td className="px-4 py-3 font-bold text-rose-600">{c.current_dpd} DPD</td>
                    <td className="px-4 py-3 font-medium text-slate-700">{c.dpd_bucket}</td>
                    <td className="px-4 py-3 font-mono font-bold text-slate-900">{formatRupees(c.total_overdue_paise)}</td>
                    <td className="px-4 py-3 font-medium text-slate-600">{c.oldest_unpaid_due_date || 'N/A'}</td>
                    <td className="px-4 py-3">
                      <span className="px-2 py-0.5 rounded text-xs font-semibold bg-rose-100 text-rose-800">
                        {c.case_status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Open Exceptions */}
      {data?.openExceptions && data.openExceptions.length > 0 && (
        <div className="bg-white rounded-xl border border-rose-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-rose-200 bg-rose-50 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-rose-900">Open Reconciliation Exceptions</h2>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-200 text-rose-800">
              {data.openExceptions.length} Anomaly Flagged
            </span>
          </div>
          <div className="divide-y divide-slate-200">
            {data.openExceptions.map((ex) => (
              <div key={ex.id} className="p-4 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                      {ex.exception_type}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-700">
                      Severity: {ex.severity}
                    </span>
                    {ex.agreement_id && (
                      <span className="text-xs text-slate-500 font-mono">
                        Agreement #{ex.agreement_id}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 mt-1 font-medium">{ex.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Simulate Payment Modal */}
      {showSimulateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Simulate Repayment (Maker QA)</h3>
            <p className="text-xs text-slate-500">
              Record a simulated repayment event. Overpayments exceeding installment outstanding balance will be rejected.
            </p>
            <form onSubmit={handleSimulatePayment} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Agreement ID</label>
                <input
                  type="text"
                  required
                  value={simAgreementId}
                  onChange={(e) => setSimAgreementId(e.target.value)}
                  placeholder="e.g. 1"
                  className="w-full text-xs border border-slate-300 rounded-md p-2 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Installment ID</label>
                <input
                  type="text"
                  required
                  value={simInstallmentId}
                  onChange={(e) => setSimInstallmentId(e.target.value)}
                  placeholder="e.g. 1"
                  className="w-full text-xs border border-slate-300 rounded-md p-2 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Amount (in Paise)</label>
                <input
                  type="text"
                  required
                  value={simAmountPaise}
                  onChange={(e) => setSimAmountPaise(e.target.value)}
                  placeholder="e.g. 444244 (₹4,442.44)"
                  className="w-full text-xs border border-slate-300 rounded-md p-2 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Payment Reference</label>
                <input
                  type="text"
                  value={simReference}
                  onChange={(e) => setSimReference(e.target.value)}
                  placeholder="e.g. SIM-BANK-REF-9921"
                  className="w-full text-xs border border-slate-300 rounded-md p-2 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSimulateModal(false)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded-md text-xs font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-semibold"
                >
                  Record Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reverse Payment Modal */}
      {showReverseModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Reverse Repayment (Checker QA)</h3>
            <p className="text-xs text-slate-500">
              Compensating reversal event. Restores installment balance and lender attributions. Substantive reason required.
            </p>
            <form onSubmit={handleReversePayment} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Payment Event ID</label>
                <input
                  type="text"
                  required
                  value={revPaymentId}
                  onChange={(e) => setRevPaymentId(e.target.value)}
                  placeholder="e.g. 1"
                  className="w-full text-xs border border-slate-300 rounded-md p-2 focus:ring-1 focus:ring-amber-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Reversal Reason</label>
                <textarea
                  required
                  rows={3}
                  value={revReason}
                  onChange={(e) => setRevReason(e.target.value)}
                  placeholder="Explain why this payment is being reversed (min 5 chars)..."
                  className="w-full text-xs border border-slate-300 rounded-md p-2 focus:ring-1 focus:ring-amber-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReverseModal(false)}
                  className="px-3 py-1.5 border border-slate-300 text-slate-700 rounded-md text-xs font-medium hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-xs font-semibold"
                >
                  Confirm Reversal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
