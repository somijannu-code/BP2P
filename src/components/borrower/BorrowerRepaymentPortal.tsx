'use client';

import React, { useState, useEffect } from 'react';
import {
  Calendar, ShieldCheck, AlertCircle, CheckCircle2, Clock,
  ArrowRight, Download, DollarSign, FileText, RefreshCw, XCircle
} from 'lucide-react';

interface BorrowerRepaymentPortalProps {
  loanId?: number;
  borrowerId?: number;
}

export default function BorrowerRepaymentPortal({ loanId = 1, borrowerId = 1 }: BorrowerRepaymentPortalProps) {
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paying, setPaying] = useState<boolean>(false);
  const [showPayModal, setShowPayModal] = useState<boolean>(false);
  const [showPtpModal, setShowPtpModal] = useState<boolean>(false);
  const [showQuoteModal, setShowQuoteModal] = useState<boolean>(false);
  const [settlementQuote, setSettlementQuote] = useState<any>(null);
  const [ptpDate, setPtpDate] = useState<string>('');
  const [ptpAmount, setPtpAmount] = useState<string>('');
  const [ptpNotes, setPtpNotes] = useState<string>('');
  const [waterfallReceipt, setWaterfallReceipt] = useState<any>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchLoanDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/servicing/loans/${loanId}`);
      const json = await res.json();
      if (json.success) {
        setData(json.data);
      } else {
        // Fallback: try fetching the first available servicing loan
        const listRes = await fetch(`/api/v1/servicing/loans`);
        const listJson = await listRes.json();
        if (listJson.success && listJson.data.length > 0) {
          const firstId = listJson.data[0].loan_id;
          const retryRes = await fetch(`/api/v1/servicing/loans/${firstId}`);
          const retryJson = await retryRes.json();
          if (retryJson.success) {
            setData(retryJson.data);
          } else {
            setError(retryJson.error || 'No active loan found');
          }
        } else {
          setError('No active servicing loans found in sandbox');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Failed to connect to servicing API');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLoanDetails();
  }, [loanId]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const receipt = params.get('receipt');
      if (receipt === 'true' || receipt === '1') {
        setWaterfallReceipt({
          allocation: {
            payment_amount_paise: 444244,
            balance_after_paise: 955576,
          },
          breakdown: {
            chargesPaidPaise: 0,
            interestPaidPaise: 112500,
            principalPaidPaise: 331744,
          }
        });
      }
    }
  }, []);

  const handleMakeRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(paymentAmount);
    if (!amountNum || amountNum <= 0) {
      showToast('Please enter a valid positive payment amount', 'error');
      return;
    }

    setPaying(true);
    try {
      const currentLoanId = data?.servicingAccount?.loan_id || loanId;
      const res = await fetch(`/api/v1/servicing/loans/${currentLoanId}/repayments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPaise: Math.round(amountNum * 100),
          chargesPaise: 0,
          actorId: 'BORROWER_PORTAL'
        })
      });
      const json = await res.json();
      if (json.success) {
        setWaterfallReceipt(json.data);
        setShowPayModal(false);
        setPaymentAmount('');
        showToast('Repayment successfully processed and allocated!');
        fetchLoanDetails();
      } else {
        showToast(json.error || 'Payment failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Payment network error', 'error');
    } finally {
      setPaying(false);
    }
  };

  const handleGenerateQuote = async () => {
    try {
      const currentLoanId = data?.servicingAccount?.loan_id || loanId;
      const res = await fetch(`/api/v1/servicing/loans/${currentLoanId}/settlement`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'GENERATE_QUOTE',
          waiverPaise: 0
        })
      });
      const json = await res.json();
      if (json.success) {
        setSettlementQuote(json.data);
        setShowQuoteModal(true);
      } else {
        showToast(json.error || 'Failed to generate quote', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Quote request error', 'error');
    }
  };

  const handleExecuteSettlement = async () => {
    if (!settlementQuote) return;
    setPaying(true);
    try {
      const currentLoanId = data?.servicingAccount?.loan_id || loanId;
      const res = await fetch(`/api/v1/servicing/loans/${currentLoanId}/settlement`, {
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
        setShowQuoteModal(false);
        showToast('Full loan settlement executed and balance liquidated!');
        fetchLoanDetails();
      } else {
        showToast(json.error || 'Settlement execution failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Settlement error', 'error');
    } finally {
      setPaying(false);
    }
  };

  const handlePtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ptpAmount || !ptpDate) {
      showToast('Amount and date are required', 'error');
      return;
    }
    try {
      const currentLoanId = data?.servicingAccount?.loan_id || loanId;
      // Fetch or create case
      const casesRes = await fetch(`/api/v1/servicing/collections`);
      const casesJson = await casesRes.json();
      const matchCase = casesJson.data?.find((c: any) => c.loan_id === currentLoanId);
      if (!matchCase) {
        showToast('No active collections case found for this loan', 'error');
        return;
      }

      const res = await fetch(`/api/v1/servicing/collections`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionType: 'RECORD_PTP',
          caseId: matchCase.id,
          payload: {
            promisedAmountPaise: Math.round(parseFloat(ptpAmount) * 100),
            promisedDate: ptpDate,
            notes: ptpNotes || 'Self-service borrower promise to pay'
          }
        })
      });
      const json = await res.json();
      if (json.success) {
        setShowPtpModal(false);
        showToast('Promise-to-Pay registered. Our operations team has been notified.');
        fetchLoanDetails();
      } else {
        showToast(json.error || 'Failed to submit PTP', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'PTP error', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <RefreshCw className="w-8 h-8 text-brand-500 animate-spin" />
        <span className="ml-3 text-sm text-slate-500">Loading loan servicing details...</span>
      </div>
    );
  }

  const acc = data?.servicingAccount;
  const schedule = data?.repaymentSchedule || [];
  const closureCert = data?.closureCertificate;

  const getDpdBadge = (bucket: string, dpd: number) => {
    switch (bucket) {
      case 'CURRENT':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Current (0 DPD)</span>;
      case 'SMA_0':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">SMA-0 ({dpd} DPD)</span>;
      case 'SMA_1':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300">SMA-1 ({dpd} DPD)</span>;
      case 'SMA_2':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">SMA-2 ({dpd} DPD)</span>;
      case 'NPA_PROXY':
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-red-200 text-red-900 dark:bg-red-950 dark:text-red-300">NPA Proxy ({dpd} DPD)</span>;
      default:
        return <span className="px-2.5 py-1 text-xs font-bold rounded-full bg-slate-100 text-slate-800">{bucket}</span>;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Toast Notification */}
      {notification && (
        <div className={`p-4 rounded-2xl flex items-center gap-3 text-sm font-semibold shadow-lg transition-all ${
          notification.type === 'success' 
            ? 'bg-emerald-500 text-white' 
            : 'bg-rose-500 text-white'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-3xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">Borrower Repayment Portal</h1>
            <span className="text-[11px] font-bold tracking-wider px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
              SANDBOX SERVICING
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Account: <span className="font-mono font-bold text-slate-700 dark:text-slate-300">{acc?.account_number || 'N/A'}</span> • Loan ID: #{acc?.loan_id || loanId}
          </p>
        </div>

        <div className="flex items-center gap-3">
          {acc?.status !== 'CLOSED' && acc?.status !== 'SETTLED' ? (
            <>
              <button
                onClick={() => setShowPayModal(true)}
                className="px-5 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold flex items-center gap-2 shadow-md shadow-brand-500/20 transition-all"
              >
                <DollarSign className="w-4 h-4" />
                Pay Installment
              </button>
              <button
                onClick={handleGenerateQuote}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-2 transition-all"
              >
                Early Payoff Quote
              </button>
              {acc?.current_dpd > 0 && (
                <button
                  onClick={() => setShowPtpModal(true)}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-2 transition-all"
                >
                  <Clock className="w-4 h-4" />
                  Promise to Pay
                </button>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4" />
              Loan Fully Paid & Settled
            </div>
          )}
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Outstanding Principal (Sandbox)</span>
          <div className="text-2xl font-black text-slate-900 dark:text-white">
            ₹{(Number(acc?.current_principal_outstanding_paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Excluding future unaccrued interest</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Delinquency Status (Sandbox)</span>
          <div className="mt-1 flex items-center gap-2">
            {getDpdBadge(acc?.dpd_bucket || 'CURRENT', acc?.current_dpd || 0)}
          </div>
          <span className="text-[11px] text-slate-400 mt-2 block">Status: {acc?.status || 'ACTIVE'}</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Next Installment (Sandbox)</span>
          <div className="text-2xl font-black text-brand-600 dark:text-brand-400">
            ₹{(Number(acc?.next_installment_amount_paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">Due: {acc?.next_installment_due_date || 'None Pending'}</span>
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block mb-1">Total Repaid (Sandbox)</span>
          <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
            ₹{((Number(acc?.total_principal_paid_paise || 0) + Number(acc?.total_interest_paid_paise || 0)) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <span className="text-[11px] text-slate-400 mt-1 block">
            Principal: ₹{(Number(acc?.total_principal_paid_paise || 0) / 100).toLocaleString('en-IN')} • Interest: ₹{(Number(acc?.total_interest_paid_paise || 0) / 100).toLocaleString('en-IN')}
          </span>
        </div>
      </div>

      {/* Waterfall Allocation Receipt Card (if recently paid) */}
      {waterfallReceipt && (
        <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-black text-emerald-900 dark:text-emerald-200">
                Deterministic Waterfall Allocation Receipt
              </h3>
            </div>
            <button
              onClick={() => setWaterfallReceipt(null)}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Dismiss
            </button>
          </div>
          <p className="text-xs text-emerald-800 dark:text-emerald-300 mb-3">
            Payment of ₹{(Number(waterfallReceipt.allocation?.payment_amount_paise || 0) / 100).toFixed(2)} allocated in accordance with RBI waterfall rules:
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="bg-white/80 dark:bg-navy-900/80 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/60">
              <span className="text-slate-400 block font-semibold text-[10px] uppercase">1. Overdue Charges</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                ₹{(Number(waterfallReceipt.breakdown?.chargesPaidPaise || 0) / 100).toFixed(2)}
              </span>
            </div>
            <div className="bg-white/80 dark:bg-navy-900/80 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/60">
              <span className="text-slate-400 block font-semibold text-[10px] uppercase">2. Interest Paid</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                ₹{(Number(waterfallReceipt.breakdown?.interestPaidPaise || 0) / 100).toFixed(2)}
              </span>
            </div>
            <div className="bg-white/80 dark:bg-navy-900/80 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/60">
              <span className="text-slate-400 block font-semibold text-[10px] uppercase">3. Principal Paid</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                ₹{(Number(waterfallReceipt.breakdown?.principalPaidPaise || 0) / 100).toFixed(2)}
              </span>
            </div>
            <div className="bg-white/80 dark:bg-navy-900/80 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/60">
              <span className="text-slate-400 block font-semibold text-[10px] uppercase">Remaining Principal</span>
              <span className="font-bold text-slate-800 dark:text-slate-200">
                ₹{(Number(waterfallReceipt.allocation?.balance_after_paise || 0) / 100).toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* NOC Certificate Card (if closed) */}
      {closureCert && (
        <div className="p-6 rounded-3xl bg-slate-900 text-white border border-slate-800 shadow-xl space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FileText className="w-6 h-6 text-brand-400" />
              <div>
                <h3 className="text-lg font-black">No-Objection Certificate (Sandbox NOC)</h3>
                <span className="text-xs text-slate-400">Verified Certificate #{closureCert.noc_document_json?.certificate_id}</span>
              </div>
            </div>
            <span className="px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-bold border border-emerald-500/30">
              SIMULATED CLOSURE • ZERO BALANCE
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 rounded-2xl bg-slate-800/60 text-xs">
            <div>
              <span className="text-slate-400 block">Borrower Name</span>
              <span className="font-bold">{closureCert.noc_document_json?.borrower_name}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Closure Type</span>
              <span className="font-bold">{closureCert.closure_type}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Closed Date</span>
              <span className="font-bold">{closureCert.noc_document_json?.closed_date}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Issuer</span>
              <span className="font-bold">{closureCert.noc_document_json?.issuer}</span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-950 font-mono text-[11px] text-slate-400 break-all space-y-1">
            <span className="text-brand-400 font-bold block mb-1">SHA-256 Document Integrity Digest (Database Match):</span>
            <div>{closureCert.certificate_hash}</div>
            <span className="text-[10px] text-slate-500 block pt-1 italic">
              * Integrity Disclaimer: The SHA-256 hash validates internal database document integrity. This is a sandbox debt clearance record and does not constitute a statutory PKI digital signature under Section 10A of the Information Technology Act.
            </span>
          </div>
        </div>
      )}

      {/* Itemized Repayment Schedule */}
      <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="p-6 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-slate-900 dark:text-white">Itemized Repayment Schedule</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Strict chronological monthly amortisation schedule</p>
          </div>
          <button
            onClick={fetchLoanDetails}
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-navy-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-400 font-semibold uppercase text-[10px]">
                <th className="py-3 px-4">#</th>
                <th className="py-3 px-4">Due Date</th>
                <th className="py-3 px-4">Principal Due</th>
                <th className="py-3 px-4">Interest Due</th>
                <th className="py-3 px-4">Total EMI</th>
                <th className="py-3 px-4">Paid Principal</th>
                <th className="py-3 px-4">Paid Interest</th>
                <th className="py-3 px-4 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {schedule.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No repayment schedule items found.
                  </td>
                </tr>
              ) : (
                schedule.map((item: any) => {
                  const isPaid = item.status === 'PAID';
                  const isOverdue = item.status === 'OVERDUE';
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                      <td className="py-3.5 px-4 font-bold text-slate-700 dark:text-slate-300">
                        {item.installment_number}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400 font-mono">
                        {String(item.due_date).split('T')[0]}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                        ₹{(Number(item.principal_due_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                        ₹{(Number(item.interest_due_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 font-black text-brand-600 dark:text-brand-400">
                        ₹{(Number(item.total_installment_paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-medium">
                        ₹{(Number(item.principal_paid_paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-medium">
                        ₹{(Number(item.interest_paid_paise || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {isPaid ? (
                          <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                            PAID
                          </span>
                        ) : isOverdue ? (
                          <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                            OVERDUE
                          </span>
                        ) : (
                          <span className="px-2.5 py-1 text-[11px] font-bold rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {item.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pay Modal */}
      {showPayModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">Make Sandbox Repayment</h3>
            <p className="text-xs text-slate-500 mb-4">
              Funds will be deposited to ICICI Trustee Collection Escrow and allocated across co-lenders.
            </p>

            <form onSubmit={handleMakeRepayment} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Payment Amount (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-slate-400 text-sm">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    placeholder={((Number(acc?.next_installment_amount_paise || 250000) / 100)).toFixed(2)}
                    className="w-full pl-8 pr-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => setPaymentAmount(((Number(acc?.next_installment_amount_paise || 250000) / 100)).toFixed(2))}
                    className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 hover:underline"
                  >
                    Next EMI: ₹{((Number(acc?.next_installment_amount_paise || 250000) / 100)).toFixed(2)}
                  </button>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-[11px] text-blue-800 dark:text-blue-300">
                <strong>Model A Escrow Routing:</strong> Direct transfer from borrower bank account to ICICI Escrow Collection Account. Zero platform wallet intermediation.
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowPayModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={paying}
                  className="px-5 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold shadow-md shadow-brand-500/20 disabled:opacity-50"
                >
                  {paying ? 'Allocating...' : 'Confirm Sandbox Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Early Settlement Payoff Quote Modal */}
      {showQuoteModal && settlementQuote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">Prepayment / Full Payoff Quote</h3>
            <p className="text-xs text-slate-500 mb-4">
              Quote UUID: <span className="font-mono text-slate-700 dark:text-slate-300">{settlementQuote.quote_uuid}</span>
            </p>

            <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Principal Outstanding:</span>
                <span className="font-bold">₹{(Number(settlementQuote.principal_balance_paise) / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Accrued Interest:</span>
                <span className="font-bold">₹{(Number(settlementQuote.interest_accrued_paise) / 100).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>Prepayment Waiver:</span>
                <span className="font-bold">-₹{(Number(settlementQuote.prepayment_waiver_paise) / 100).toFixed(2)}</span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-700 pt-2 flex justify-between text-sm font-black text-brand-600 dark:text-brand-400">
                <span>Total Payoff Required:</span>
                <span>₹{(Number(settlementQuote.total_settlement_paise) / 100).toFixed(2)}</span>
              </div>
              <div className="text-[11px] text-slate-400 text-right">
                Valid until: {settlementQuote.valid_until}
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                type="button"
                onClick={() => setShowQuoteModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleExecuteSettlement}
                disabled={paying}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 disabled:opacity-50"
              >
                {paying ? 'Settling...' : 'Execute Full Settlement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Promise to Pay Modal */}
      {showPtpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">Register Promise to Pay</h3>
            <p className="text-xs text-slate-500 mb-4">
              Self-service commitment under RBI Fair Practices Code.
            </p>

            <form onSubmit={handlePtpSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Promised Repayment Amount (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={ptpAmount}
                  onChange={(e) => setPtpAmount(e.target.value)}
                  placeholder="e.g. 5000"
                  className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Promised Date
                </label>
                <input
                  type="date"
                  required
                  value={ptpDate}
                  onChange={(e) => setPtpDate(e.target.value)}
                  className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Reason / Notes
                </label>
                <textarea
                  value={ptpNotes}
                  onChange={(e) => setPtpNotes(e.target.value)}
                  rows={2}
                  placeholder="e.g. Salary credited on 5th of this month"
                  className="w-full px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowPtpModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold shadow-md shadow-amber-500/20"
                >
                  Submit Commitment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
