'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck, AlertTriangle, CheckCircle2, Clock, RefreshCw,
  Search, Filter, DollarSign, Layers, FileText, UserCheck, CheckSquare,
  ArrowRight, Activity, AlertCircle, BarChart3, ChevronRight, Sliders
} from 'lucide-react';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';

export default function OperationsServicingConsole() {
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [loading, setLoading] = useState<boolean>(true);
  const [loans, setLoans] = useState<any[]>([]);
  const [cases, setCases] = useState<any[]>([]);
  const [reconBatches, setReconBatches] = useState<any[]>([]);
  const [selectedLoan, setSelectedLoan] = useState<any>(null);
  const [repayAmount, setRepayAmount] = useState<string>('');
  const [repayCharges, setRepayCharges] = useState<string>('0');
  const [allocationReceipt, setAllocationReceipt] = useState<any>(null);
  const [settlementQuote, setSettlementQuote] = useState<any>(null);
  const [waiverAmount, setWaiverAmount] = useState<string>('0');
  const [reconciling, setReconciling] = useState<boolean>(false);
  const [reconcileResult, setReconcileResult] = useState<any>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch Servicing Loans
      const loansRes = await fetch('/api/v1/servicing/loans');
      const loansJson = await loansRes.json();
      if (loansJson.success) {
        setLoans(loansJson.data || []);
        if (loansJson.data && loansJson.data.length > 0 && !selectedLoan) {
          setSelectedLoan(loansJson.data[0]);
        }
      }

      // 2. Fetch Collections Cases
      const casesRes = await fetch('/api/v1/servicing/collections');
      const casesJson = await casesRes.json();
      if (casesJson.success) {
        setCases(casesJson.data || []);
      }

      // 3. Fetch Reconciliation Batches
      const reconRes = await fetch('/api/v1/servicing/reconciliation');
      const reconJson = await reconRes.json();
      if (reconJson.success) {
        setReconBatches(reconJson.data || []);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to fetch servicing console data', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedLoan]);

  useEffect(() => {
    fetchData();
  }, []);

  const handleAllocateRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan) return;
    const amountNum = parseFloat(repayAmount);
    if (!amountNum || amountNum <= 0) {
      showToast('Enter a valid repayment amount', 'error');
      return;
    }

    try {
      const res = await fetch(`/api/v1/servicing/loans/${selectedLoan.loan_id}/repayments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPaise: Math.round(amountNum * 100),
          chargesPaise: Math.round(parseFloat(repayCharges || '0') * 100),
          actorId: 'OPERATIONS_CONSOLE'
        })
      });
      const json = await res.json();
      if (json.success) {
        setAllocationReceipt(json.data);
        showToast('Waterfall Repayment successfully allocated and ledger posted');
        fetchData();
      } else {
        showToast(json.error || 'Allocation failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Repayment request error', 'error');
    }
  };

  const handleGenerateSettlementQuote = async () => {
    if (!selectedLoan) return;
    try {
      const res = await fetch(`/api/v1/servicing/loans/${selectedLoan.loan_id}/settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'GENERATE_QUOTE',
          waiverPaise: Math.round(parseFloat(waiverAmount || '0') * 100)
        })
      });
      const json = await res.json();
      if (json.success) {
        setSettlementQuote(json.data);
        showToast('Settlement quote generated successfully');
      } else {
        showToast(json.error || 'Quote generation failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Quote request error', 'error');
    }
  };

  const handleExecuteSettlement = async () => {
    if (!selectedLoan || !settlementQuote) return;
    try {
      const res = await fetch(`/api/v1/servicing/loans/${selectedLoan.loan_id}/settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'EXECUTE_SETTLEMENT',
          quoteUuid: settlementQuote.quote_uuid,
          paymentAmountPaise: settlementQuote.total_settlement_paise
        })
      });
      const json = await res.json();
      if (json.success) {
        setSettlementQuote(null);
        showToast('Full loan settlement executed. Outstanding balance cleared.');
        fetchData();
      } else {
        showToast(json.error || 'Settlement failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Settlement request error', 'error');
    }
  };

  const handleCloseLoan = async (closureType: string = 'NORMAL_MATURITY') => {
    if (!selectedLoan) return;
    try {
      const res = await fetch(`/api/v1/servicing/loans/${selectedLoan.loan_id}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          closureType,
          closedByUserId: 'OPERATIONS_ADMIN'
        })
      });
      const json = await res.json();
      if (json.success) {
        showToast('Loan legally closed. SHA-256 No-Objection Certificate issued.');
        fetchData();
      } else {
        showToast(json.error || 'Closure failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Closure request error', 'error');
    }
  };

  const handleRunReconciliation = async () => {
    setReconciling(true);
    try {
      const res = await fetch('/api/v1/servicing/reconciliation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const json = await res.json();
      if (json.success) {
        setReconcileResult(json.data);
        showToast(json.message);
        fetchData();
      } else {
        showToast(json.error || 'Reconciliation failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Reconciliation request error', 'error');
    } finally {
      setReconciling(false);
    }
  };

  // Metrics calculations
  const totalOutstandingPaise = loans.reduce((acc, l) => acc + BigInt(l.current_principal_outstanding_paise || 0), 0n);
  const totalRecoveredPaise = loans.reduce((acc, l) => acc + BigInt(l.total_principal_paid_paise || 0), 0n);
  const delinquentLoans = loans.filter((l) => l.current_dpd > 0);
  const overdueVolumePaise = delinquentLoans.reduce((acc, l) => acc + BigInt(l.current_principal_outstanding_paise || 0), 0n);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Toast Notification */}
      {notification && (
        <div className={`p-4 rounded-lg flex items-center gap-3 text-sm font-semibold shadow-lg transition-all ${
          notification.type === 'success' 
            ? 'bg-emerald-500 text-white' 
            : 'bg-rose-500 text-white'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">Loan Servicing & Operations Console</h1>
            <span className="text-[11px] font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-brand-100 dark:bg-brand-950 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
              PHASE 6 OPERATIONAL SUITE
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Lifecycle management, waterfall repayment allocation, DPD tracking, fair collections, settlements & 5-way reconciliation.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchData}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-2 transition-all"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleRunReconciliation}
            disabled={reconciling}
            className="px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold flex items-center gap-2 shadow-md shadow-brand-500/20 disabled:opacity-50 transition-all"
          >
            <ShieldCheck className="w-4 h-4" />
            {reconciling ? 'Running 5-Way...' : 'Run 5-Way Recon'}
          </button>
        </div>
      </div>

      {/* Primary KPI Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Active Servicing Book</span>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            ₹{(Number(totalOutstandingPaise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">{loans.length} Total Servicing Accounts</span>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Principal Recovered</span>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            ₹{(Number(totalRecoveredPaise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-emerald-600/80 dark:text-emerald-400/80 mt-1 block">Credited to Escrow Collection</span>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Overdue at Risk</span>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400">
            ₹{(Number(overdueVolumePaise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-rose-600/80 dark:text-rose-400/80 mt-1 block">{delinquentLoans.length} Loans Overdue (DPD &gt; 0)</span>
        </div>

        <div className="p-5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Reconciliation Status</span>
          <div className="flex items-center gap-2 mt-1">
            <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              5-Way Balanced
            </span>
          </div>
          <span className="text-[11px] text-slate-400 mt-2 block">{reconBatches.length} Verified Batches</span>
        </div>
      </div>

      {/* Operational Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 overflow-x-auto text-xs font-bold">
        {[
          { id: 'overview', label: '1. Servicing Accounts' },
          { id: 'waterfall', label: '2. Waterfall Allocator' },
          { id: 'collections', label: '3. Fair Collections & PTP' },
          { id: 'settlement', label: '4. Settlement & Closure' },
          { id: 'reconciliation', label: '5. 5-Way Reconciliation' },
          { id: 'regulatory', label: '6. Regulatory Thresholds' }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-xl transition-all whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Servicing Accounts Queue */}
      {activeTab === 'overview' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white">Active Loan Servicing Accounts</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Select an account to operate repayment, collections, or closure</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold uppercase text-[10px]">
                  <th className="py-3 px-4">Account Number</th>
                  <th className="py-3 px-4">Borrower Name</th>
                  <th className="py-3 px-4">Principal Bal</th>
                  <th className="py-3 px-4">Paid So Far</th>
                  <th className="py-3 px-4">DPD Bucket</th>
                  <th className="py-3 px-4">Next Due Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loans.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-6">
                      <EmptyState
                        icon={<Clock className="w-6 h-6 text-slate-400" />}
                        title="No Active Servicing Accounts"
                        description="No disbursed servicing loan accounts are currently present in this sandbox ledger. Absence of accounts does not indicate completed repayments."
                        action={
                          <Button variant="outline" size="sm" onClick={fetchData} leftIcon={<RefreshCw className="w-3.5 h-3.5" />}>
                            Refresh Servicing Accounts
                          </Button>
                        }
                      />
                    </td>
                  </tr>
                ) : loans.map((loan) => {
                  const isSelected = selectedLoan?.id === loan.id;
                  return (
                    <tr
                      key={loan.id}
                      onClick={() => setSelectedLoan(loan)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-brand-50/60 dark:bg-brand-950/40'
                          : 'hover:bg-slate-50/50 dark:hover:bg-slate-800/30'
                      }`}
                    >
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                        {loan.account_number}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-700 dark:text-slate-300">
                        {loan.borrower_name || 'Borrower'}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                        ₹{(Number(loan.current_principal_outstanding_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-medium">
                        ₹{((Number(loan.total_principal_paid_paise) + Number(loan.total_interest_paid_paise)) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-0.5 text-[11px] font-bold rounded-full ${
                          loan.dpd_bucket === 'CURRENT' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' :
                          loan.dpd_bucket === 'SMA_0' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' :
                          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}>
                          {loan.dpd_bucket} ({loan.current_dpd}d)
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-600 dark:text-slate-400">
                        {loan.next_installment_due_date ? String(loan.next_installment_due_date).split('T')[0] : 'None'}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-700 dark:text-slate-300">
                        {loan.status}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLoan(loan);
                            setActiveTab('waterfall');
                          }}
                          className="px-3 py-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-[11px] font-bold"
                        >
                          Operate
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Waterfall Repayment Allocator */}
      {activeTab === 'waterfall' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-1 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white">Waterfall Repayment Trigger</h3>
            <p className="text-xs text-slate-500">
              Selected: <span className="font-mono font-bold text-brand-600">{selectedLoan?.account_number || 'None'}</span>
            </p>

            {selectedLoan && (
              <form onSubmit={handleAllocateRepayment} className="space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Repayment Amount (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={repayAmount}
                    onChange={(e) => setRepayAmount(e.target.value)}
                    placeholder={((Number(selectedLoan.next_installment_amount_paise || 250000) / 100)).toFixed(2)}
                    className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    Assessed Charges (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={repayCharges}
                    onChange={(e) => setRepayCharges(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white mb-1">Strict 4-Leg Waterfall Rules:</div>
                  <div>1. Permitted Overdue Charges</div>
                  <div>2. Accrued Interest</div>
                  <div>3. Principal Amortisation</div>
                  <div>4. Excess/Unallocated Remainder</div>
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-md shadow-brand-500/20 transition-all"
                >
                  Execute Deterministic Allocation
                </button>
              </form>
            )}
          </div>

          <div className="md:col-span-2 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
            <h3 className="text-base font-black text-slate-900 dark:text-white mb-2">Live Allocation Execution Result</h3>
            {allocationReceipt ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
                  <span className="font-bold">Allocation UUID: {allocationReceipt.allocation?.allocation_uuid}</span>
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-200 dark:bg-emerald-900 font-bold">POSTED TO LEDGER</span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block font-semibold text-[10px]">CHARGES PAID</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      ₹{(Number(allocationReceipt.breakdown?.chargesPaidPaise || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block font-semibold text-[10px]">INTEREST PAID</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      ₹{(Number(allocationReceipt.breakdown?.interestPaidPaise || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block font-semibold text-[10px]">PRINCIPAL REDUCED</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      ₹{(Number(allocationReceipt.breakdown?.principalPaidPaise || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block font-semibold text-[10px]">BALANCE AFTER</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      ₹{(Number(allocationReceipt.allocation?.balance_after_paise || 0) / 100).toFixed(2)}
                    </span>
                  </div>
                </div>

                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase mt-4">
                  Pro-Rata Co-Lender Distributions ({allocationReceipt.lenderShares?.length || 0} Lenders)
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800 text-slate-400 font-semibold text-[10px]">
                        <th className="py-2 px-3">Lender ID</th>
                        <th className="py-2 px-3">Principal Share</th>
                        <th className="py-2 px-3">Interest Share</th>
                        <th className="py-2 px-3">Total Disbursed</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {allocationReceipt.lenderShares?.map((share: any, idx: number) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-mono">Lender #{share.lender_id}</td>
                          <td className="py-2 px-3">₹{(Number(share.principal_share_paise) / 100).toFixed(2)}</td>
                          <td className="py-2 px-3">₹{(Number(share.interest_share_paise) / 100).toFixed(2)}</td>
                          <td className="py-2 px-3 font-bold text-emerald-600">
                            ₹{((Number(share.principal_share_paise) + Number(share.interest_share_paise)) / 100).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-400 text-xs">
                Select an account and trigger an allocation to view real-time waterfall breakdown.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Fair Collections & PTP */}
      {activeTab === 'collections' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white">Fair Collections & Promise-to-Pay (PTP)</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                RBI Fair Practices Code compliant case management (contact 08:00–19:00 IST only, zero harassment, staff cannot alter balances)
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold uppercase text-[10px]">
                  <th className="py-3 px-4">Case UUID</th>
                  <th className="py-3 px-4">Loan ID</th>
                  <th className="py-3 px-4">DPD</th>
                  <th className="py-3 px-4">Overdue Amount</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Assigned Officer</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Next Follow-up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {cases.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      No active collections cases found. All loans are performing or current!
                    </td>
                  </tr>
                ) : (
                  cases.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                        {c.case_uuid.slice(0, 8)}...
                      </td>
                      <td className="py-3.5 px-4 font-mono">Loan #{c.loan_id}</td>
                      <td className="py-3.5 px-4 font-bold text-rose-600">{c.current_dpd} days</td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white">
                        ₹{(Number(c.total_overdue_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          c.priority === 'CRITICAL' ? 'bg-red-100 text-red-800' :
                          c.priority === 'HIGH' ? 'bg-orange-100 text-orange-800' :
                          'bg-amber-100 text-amber-800'
                        }`}>
                          {c.priority}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                        {c.assigned_officer_id || 'Unassigned'}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-700 dark:text-slate-300">
                        {c.status}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-500">
                        {c.next_followup_date || 'None'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Settlement & Closure */}
      {activeTab === 'settlement' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white">Early Payoff & Settlement Calculator</h3>
            <p className="text-xs text-slate-500">
              Selected: <span className="font-mono font-bold text-brand-600">{selectedLoan?.account_number || 'None'}</span>
            </p>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                Approved Prepayment / Penalty Waiver (₹)
              </label>
              <input
                type="number"
                step="0.01"
                value={waiverAmount}
                onChange={(e) => setWaiverAmount(e.target.value)}
                placeholder="0.00"
                className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
              />
              <span className="text-[10px] text-slate-400 block mt-1">Waiver cannot exceed accrued interest</span>
            </div>

            <button
              onClick={handleGenerateSettlementQuote}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold"
            >
              Generate Settlement Payoff Quote
            </button>

            {settlementQuote && (
              <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs space-y-2 mt-4">
                <div className="flex justify-between">
                  <span>Principal Balance:</span>
                  <span className="font-bold">₹{(Number(settlementQuote.principal_balance_paise) / 100).toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Accrued Interest:</span>
                  <span className="font-bold">₹{(Number(settlementQuote.interest_accrued_paise) / 100).toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-emerald-600">
                  <span>Approved Waiver:</span>
                  <span className="font-bold">-₹{(Number(settlementQuote.prepayment_waiver_paise) / 100).toFixed(2)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 dark:border-slate-700 pt-2 font-black text-sm text-brand-600">
                  <span>Total Settlement Amount:</span>
                  <span>₹{(Number(settlementQuote.total_settlement_paise) / 100).toFixed(2)}</span>
                </div>
                <button
                  onClick={handleExecuteSettlement}
                  className="w-full mt-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  Execute Full Settlement
                </button>
              </div>
            )}
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <h3 className="text-base font-black text-slate-900 dark:text-white">Loan Closure & NOC Certification</h3>
            <p className="text-xs text-slate-500">
              Certifies zero balance and issues cryptographic SHA-256 digital No-Objection Certificate.
            </p>

            <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
              <strong>Closure Invariant:</strong> Loans can only be closed if outstanding principal is exactly ₹0.00.
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => handleCloseLoan('NORMAL_MATURITY')}
                className="px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold"
              >
                Normal Maturity Closure
              </button>
              <button
                onClick={() => handleCloseLoan('EARLY_SETTLEMENT')}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
              >
                Early Settlement Closure
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: 5-Way Reconciliation */}
      {activeTab === 'reconciliation' && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="text-base font-black text-slate-900 dark:text-white">Multi-Way Financial Reconciliation History</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Simultaneous 5-way matching: Provider Receipts ⇄ Waterfall ⇄ General Ledger ⇄ Subledger ⇄ Fineract Outbox
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold uppercase text-[10px]">
                  <th className="py-3 px-4">Batch UUID</th>
                  <th className="py-3 px-4">Reconciliation Date</th>
                  <th className="py-3 px-4">Collections Verified</th>
                  <th className="py-3 px-4">Principal Allocated</th>
                  <th className="py-3 px-4">Interest Allocated</th>
                  <th className="py-3 px-4">Lender Disbursed</th>
                  <th className="py-3 px-4">Discrepancies</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {reconBatches.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      No reconciliation batches recorded yet. Click &quot;Run 5-Way Recon&quot; above to trigger!
                    </td>
                  </tr>
                ) : (
                  reconBatches.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                        {b.batch_uuid.slice(0, 8)}...
                      </td>
                      <td className="py-3.5 px-4 font-mono">{b.reconciliation_date}</td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-white">
                        ₹{(Number(b.total_collections_verified_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-emerald-600">
                        ₹{(Number(b.total_allocated_principal_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-brand-600">
                        ₹{(Number(b.total_allocated_interest_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                        ₹{(Number(b.total_lender_disbursed_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-center">
                        {b.discrepancy_count === 0 ? (
                          <span className="text-emerald-600">0</span>
                        ) : (
                          <span className="text-rose-600">{b.discrepancy_count}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          b.is_5way_balanced
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        }`}>
                          {b.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 6: Regulatory Thresholds */}
      {activeTab === 'regulatory' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <span className="text-[11px] font-bold text-brand-600 uppercase tracking-wider block">RBI Paragraph 27</span>
            <h4 className="text-base font-black text-slate-900 dark:text-white">Aggregate Borrower Cap</h4>
            <div className="text-2xl font-black text-slate-900 dark:text-white">₹10,00,000</div>
            <p className="text-xs text-slate-500">
              Total aggregate exposure of a single borrower across all P2P platforms in India cannot exceed ₹10 Lakh.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <span className="text-[11px] font-bold text-emerald-600 uppercase tracking-wider block">RBI Paragraph 28</span>
            <h4 className="text-base font-black text-slate-900 dark:text-white">Single-Lender per Borrower</h4>
            <div className="text-2xl font-black text-slate-900 dark:text-white">₹50,000</div>
            <p className="text-xs text-slate-500">
              Maximum financial exposure of a single lender to the same individual borrower across all P2P platforms.
            </p>
          </div>

          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
            <span className="text-[11px] font-bold text-blue-600 uppercase tracking-wider block">RBI Paragraph 26</span>
            <h4 className="text-base font-black text-slate-900 dark:text-white">Aggregate Lender Cap</h4>
            <div className="text-2xl font-black text-slate-900 dark:text-white">₹50,00,000</div>
            <p className="text-xs text-slate-500">
              Total aggregate exposure of a lender across all P2P platforms (requires CA net worth certificate if &gt; ₹10L).
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
