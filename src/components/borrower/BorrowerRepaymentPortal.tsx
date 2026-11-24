'use client';

import React, { useState, useEffect } from 'react';
import {
  Calendar, ShieldCheck, AlertCircle, CheckCircle2, Clock,
  ArrowRight, Download, DollarSign, FileText, RefreshCw, XCircle
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatINR, formatRupees } from '@/lib/utils';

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
      <div className="flex items-center justify-center p-12 text-slate-500 text-xs">
        <RefreshCw className="w-5 h-5 text-brand-600 animate-spin mr-2" />
        <span>Loading loan servicing schedule...</span>
      </div>
    );
  }

  const acc = data?.servicingAccount;
  const schedule = data?.repaymentSchedule || [];

  const getDpdBadge = (bucket: string, dpd: number) => {
    switch (bucket) {
      case 'CURRENT':
      case 'NOT_DUE':
        return <Badge variant="success" size="sm" dot>Current (0 DPD)</Badge>;
      case 'DUE_TODAY':
        return <Badge variant="warning" size="sm" dot>Due Today</Badge>;
      case 'SMA_0':
      case 'OVERDUE_1_7_DAYS':
      case 'OVERDUE_8_30_DAYS':
        return <Badge variant="warning" size="sm" dot>Overdue (1–30 DPD)</Badge>;
      case 'SMA_1':
      case 'OVERDUE_31_60_DAYS':
        return <Badge variant="warning" size="sm" dot>Overdue (31–60 DPD)</Badge>;
      case 'SMA_2':
      case 'OVERDUE_61_90_DAYS':
        return <Badge variant="danger" size="sm" dot>Overdue (61–90 DPD)</Badge>;
      case 'NPA_PROXY':
      case 'OVERDUE_90_PLUS_DAYS':
        return <Badge variant="danger" size="sm" dot>NPA Proxy ({dpd} DPD)</Badge>;
      case 'SETTLED':
        return <Badge variant="success" size="sm">Settled</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{bucket}</Badge>;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Toast Notification */}
      {notification && (
        <div
          role="status"
          className={`p-3.5 rounded-xl flex items-center gap-2.5 text-xs font-semibold shadow-md transition-all ${
            notification.type === 'success'
              ? 'bg-emerald-600 text-white'
              : 'bg-rose-600 text-white'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Page Header */}
      <PageHeader
        title="Borrower Repayments & Servicing Ledger"
        description={`Account: ${acc?.account_number || 'N/A'} • Loan Reference: #${acc?.loan_id || loanId} • Core Banking: Apache Fineract 1.10 GL`}
        badge={
          <Badge variant="warning" size="sm" dot>
            SANDBOX SIMULATION
          </Badge>
        }
        actions={
          acc?.status !== 'CLOSED' && acc?.status !== 'SETTLED' ? (
            <div className="flex items-center gap-2">
              <Button
                variant="brand"
                size="sm"
                leftIcon={<DollarSign className="w-3.5 h-3.5" />}
                onClick={() => setShowPayModal(true)}
              >
                Pay Installment
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleGenerateQuote}
              >
                Payoff Quote
              </Button>
              {acc?.current_dpd > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Clock className="w-3.5 h-3.5" />}
                  onClick={() => setShowPtpModal(true)}
                >
                  Promise to Pay
                </Button>
              )}
            </div>
          ) : (
            <Badge variant="success" size="md" dot>
              Loan Fully Paid & Settled
            </Badge>
          )
        }
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Outstanding Principal
            </span>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              <MoneyDisplay paise={BigInt(acc?.current_principal_outstanding_paise || 0)} size="lg" />
            </div>
            <span className="text-[10px] text-slate-400 block">Excluding future unaccrued interest</span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Delinquency Aging
            </span>
            <div className="pt-1">
              {getDpdBadge(acc?.dpd_bucket || 'CURRENT', acc?.current_dpd || 0)}
            </div>
            <span className="text-[10px] text-slate-400 block pt-1">Lifecycle Status: {acc?.status || 'ACTIVE'}</span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Next Due Installment
            </span>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              <MoneyDisplay paise={BigInt(acc?.next_installment_amount_paise || 0)} size="lg" />
            </div>
            <span className="text-[10px] text-slate-400 block">Due Date: {acc?.next_installment_due_date || 'None Pending'}</span>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5 space-y-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
              Overdue Obligations
            </span>
            <div className="text-xl font-bold font-mono">
              <MoneyDisplay
                paise={BigInt(acc?.total_overdue_paise || 0)}
                size="lg"
                variant={Number(acc?.total_overdue_paise || 0) > 0 ? 'danger' : 'neutral'}
              />
            </div>
            <span className="text-[10px] text-slate-400 block">Overdue Principal + Penal Fees</span>
          </CardContent>
        </Card>
      </div>

      {/* Waterfall Allocation Receipt (if recently paid) */}
      {waterfallReceipt && (
        <Card className="border-brand-200 dark:border-brand-900 bg-brand-50/30 dark:bg-brand-950/20">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <CardTitle>Repayment Allocation Receipt (Waterfall Order of Appropriation)</CardTitle>
              </div>
              <Badge variant="success" size="sm">
                Allocated
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-400 block text-[10px]">Payment Amount</span>
                <MoneyDisplay paise={BigInt(waterfallReceipt.allocation?.payment_amount_paise || 0)} size="sm" variant="success" />
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-400 block text-[10px]">Fees / Penal Paid</span>
                <MoneyDisplay paise={BigInt(waterfallReceipt.breakdown?.chargesPaidPaise || 0)} size="sm" />
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-400 block text-[10px]">Interest Paid</span>
                <MoneyDisplay paise={BigInt(waterfallReceipt.breakdown?.interestPaidPaise || 0)} size="sm" />
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-slate-400 block text-[10px]">Principal Cleared</span>
                <MoneyDisplay paise={BigInt(waterfallReceipt.breakdown?.principalPaidPaise || 0)} size="sm" />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Amortization Repayment Schedule Table */}
      <Card>
        <CardHeader>
          <CardTitle>Amortization Repayment Schedule</CardTitle>
          <CardDescription>
            Bilateral loan installments tracked under double-entry subledger accounting.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B0F19]/60 text-slate-500 dark:text-slate-400 text-[10px] font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4">Inst #</th>
                  <th className="py-2.5 px-4">Due Date</th>
                  <th className="py-2.5 px-4 text-right">Principal</th>
                  <th className="py-2.5 px-4 text-right">Interest</th>
                  <th className="py-2.5 px-4 text-right">Penal</th>
                  <th className="py-2.5 px-4 text-right">Total Due</th>
                  <th className="py-2.5 px-4 text-center">Status</th>
                  <th className="py-2.5 px-4 text-right">Paid Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {schedule.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No schedule installments generated yet.
                    </td>
                  </tr>
                ) : (
                  schedule.map((row: any) => {
                    const isPaid = row.status === 'PAID';
                    const isOverdue = row.status === 'OVERDUE';
                    return (
                      <tr key={row.installment_number} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-700 dark:text-slate-300">
                          #{row.installment_number}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.due_date}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          {formatINR(BigInt(row.principal_due_paise || 0))}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          {formatINR(BigInt(row.interest_due_paise || 0))}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono">
                          {formatINR(BigInt(row.penal_due_paise || 0))}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                          {formatINR(BigInt(row.total_due_paise || 0))}
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <Badge
                            variant={isPaid ? 'success' : isOverdue ? 'danger' : 'neutral'}
                            size="sm"
                            dot
                          >
                            {row.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-500 whitespace-nowrap">
                          {row.paid_date || '—'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Pay Installment Modal */}
      {showPayModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowPayModal(false)}
          title="Make Loan Repayment (Escrow 2 Simulator)"
          description="Remit installment through NPCI e-NACH or UPI into Trustee-Supervised Escrow 2."
          maxWidth="md"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setShowPayModal(false)} disabled={paying}>
                Cancel
              </Button>
              <Button
                variant="brand"
                size="sm"
                onClick={handleMakeRepayment}
                isLoading={paying}
              >
                Confirm Payment
              </Button>
            </>
          }
        >
          <form onSubmit={handleMakeRepayment} className="space-y-4">
            <Input
              label="Repayment Amount (₹)"
              type="number"
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
              placeholder={`Suggested: ₹${formatRupees(Number(acc?.next_installment_amount_paise || 0) / 100, false)}`}
              helperText="Appropriated in strict statutory waterfall order: Fees -> Penal -> Interest -> Principal"
              required
            />

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 space-y-1">
              <span className="font-semibold text-slate-700 dark:text-slate-300 block">Bank Rail Adapter:</span>
              <p>Sandbox ICICI Escrow 2 Collection Simulator. Funds settle to lender subledgers automatically.</p>
            </div>
          </form>
        </Modal>
      )}

      {/* Early Settlement Quote Modal */}
      {showQuoteModal && settlementQuote && (
        <Modal
          isOpen={true}
          onClose={() => setShowQuoteModal(false)}
          title="Early Loan Payoff Quote"
          description="Prepayment without foreclosure penalties pursuant to RBI Directions."
          maxWidth="md"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setShowQuoteModal(false)} disabled={paying}>
                Cancel
              </Button>
              <Button
                variant="brand"
                size="sm"
                onClick={handleExecuteSettlement}
                isLoading={paying}
              >
                Execute Full Payoff
              </Button>
            </>
          }
        >
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Principal Outstanding:</span>
                <MoneyDisplay paise={BigInt(settlementQuote.principal_outstanding_paise || 0)} size="sm" />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Accrued Interest:</span>
                <MoneyDisplay paise={BigInt(settlementQuote.interest_accrued_paise || 0)} size="sm" />
              </div>
              <div className="flex justify-between font-bold pt-2 border-t border-slate-200 dark:border-slate-800">
                <span>Total Settlement Amount:</span>
                <MoneyDisplay paise={BigInt(settlementQuote.total_settlement_paise || 0)} size="md" variant="success" />
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Upon successful full settlement, a digitally signed No Objection Certificate (NOC) will be issued.
            </p>
          </div>
        </Modal>
      )}

      {/* Promise to Pay Modal */}
      {showPtpModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowPtpModal(false)}
          title="Register Promise-to-Pay (PTP)"
          description="Record a committed repayment date under fair collections practices."
          maxWidth="md"
          footer={
            <>
              <Button variant="outline" size="sm" onClick={() => setShowPtpModal(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" onClick={handlePtpSubmit}>
                Register PTP
              </Button>
            </>
          }
        >
          <form onSubmit={handlePtpSubmit} className="space-y-4">
            <Input
              label="Promised Amount (₹)"
              type="number"
              value={ptpAmount}
              onChange={(e) => setPtpAmount(e.target.value)}
              placeholder="e.g. 5000"
              required
            />
            <Input
              label="Promised Repayment Date"
              type="date"
              value={ptpDate}
              onChange={(e) => setPtpDate(e.target.value)}
              required
            />
            <Input
              label="Borrower Notes / Reason"
              value={ptpNotes}
              onChange={(e) => setPtpNotes(e.target.value)}
              placeholder="e.g. Salary credited on 5th"
            />
          </form>
        </Modal>
      )}
    </div>
  );
}
