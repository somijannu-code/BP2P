'use client';

// =============================================================================
// Bankscart Borrower Loan Request & Lifecycle Portal Flow
// Phase 20: Pre-flight Eligibility Checklist, Loan Request Builder,
//           EMI Disclosures, Affirmative Statutory Consent, Status Tracking & Resubmission
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 30: Borrower Self-Certification
//                      Model A: Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  AlertCircle,
  Clock,
  CheckCircle2,
  XCircle,
  HelpCircle,
  ArrowRight,
  ArrowLeft,
  FileText,
  FileCheck,
  Send,
  RotateCcw,
  Ban,
  DollarSign,
  Calendar,
  Info,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import { EligibilityGateResult, BorrowerLoanRequest, LoanRequestLifecycleEvent } from '@/lib/loan-request/types';

interface BorrowerLoanRequestFlowProps {
  onBackToDashboard?: () => void;
  onNavigateToFinancialProfile?: () => void;
  onNavigateToKyc?: () => void;
}

export default function BorrowerLoanRequestFlow({
  onBackToDashboard,
  onNavigateToFinancialProfile,
  onNavigateToKyc,
}: BorrowerLoanRequestFlowProps) {
  // Step state: 0 = Checklist / Applications List, 1 = Loan Details, 2 = Disclosures & Preview, 3 = Confirmation / Tracking
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [eligibility, setEligibility] = useState<EligibilityGateResult | null>(null);
  const [activeRequests, setActiveRequests] = useState<BorrowerLoanRequest[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<BorrowerLoanRequest | null>(null);
  const [events, setEvents] = useState<LoanRequestLifecycleEvent[]>([]);

  // Form inputs
  const [requestedAmountRupees, setRequestedAmountRupees] = useState<number>(150000);
  const [requestedTenureMonths, setRequestedTenureMonths] = useState<number>(12);
  const [loanPurpose, setLoanPurpose] = useState<string>('DEBT_CONSOLIDATION');
  const [loanDescription, setLoanDescription] = useState<string>('');
  const [consentAccepted, setConsentAccepted] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Remediation / Response inputs
  const [infoResponseText, setInfoResponseText] = useState<string>('');
  const [correctionExplanation, setCorrectionExplanation] = useState<string>('');

  const getCsrfHeader = (): Record<string, string> => {
    if (typeof document === 'undefined') return {};
    const match =
      document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
      document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
    return match ? { 'x-csrf-token': match[1] } : {};
  };

  // Fetch eligibility & active requests
  const loadData = async () => {
    setLoading(true);
    try {
      const [eligRes, listRes] = await Promise.all([
        fetch('/api/v1/loan-requests/eligibility'),
        fetch('/api/v1/loan-requests'),
      ]);
      const eligData = await eligRes.json();
      const listData = await listRes.json();

      if (eligData.success) {
        setEligibility(eligData.eligibility);
      }
      if (listData.success) {
        setActiveRequests(listData.loanRequests || []);
        if (listData.loanRequests && listData.loanRequests.length > 0) {
          // If a request exists, pick the most relevant one
          setSelectedRequest(listData.loanRequests[0]);
        }
      }
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: 'Failed to load borrower data: ' + err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Fetch timeline events when selectedRequest changes
  useEffect(() => {
    if (selectedRequest?.id) {
      fetch(`/api/v1/loan-requests/${selectedRequest.id}/events`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success) {
            setEvents(data.events || []);
          }
        })
        .catch(() => {});
    } else {
      setEvents([]);
    }
  }, [selectedRequest?.id, selectedRequest?.status]);

  // EMI & Repayment Calculation (Illustrative 13.5% Benchmark APR)
  const calculation = useMemo(() => {
    const principal = requestedAmountRupees;
    const months = requestedTenureMonths;
    const annualRate = 13.5;
    const monthlyRate = annualRate / 12 / 100;
    const emi =
      monthlyRate === 0
        ? principal / months
        : (principal * monthlyRate * Math.pow(1 + monthlyRate, months)) /
          (Math.pow(1 + monthlyRate, months) - 1);
    const totalPayable = emi * months;
    const totalInterest = totalPayable - principal;

    return {
      principal,
      months,
      annualRate,
      emi: Math.round(emi),
      totalPayable: Math.round(totalPayable),
      totalInterest: Math.round(totalInterest),
    };
  }, [requestedAmountRupees, requestedTenureMonths]);

  // Create Draft Handler
  const handleCreateDraft = async () => {
    setIsSubmitting(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/v1/loan-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({
          requestedAmountPaise: requestedAmountRupees * 100,
          requestedTenureMonths,
          loanPurpose,
          loanDescription,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create draft');
      }

      setSelectedRequest(data.loanRequest);
      setCurrentStep(2); // Proceed to preview/disclosures
      setStatusMessage({ type: 'success', text: 'Draft loan request created. Review terms and disclosures.' });
      loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Submit Request Handler
  const handleSubmitRequest = async () => {
    if (!selectedRequest) return;
    if (!consentAccepted) {
      setStatusMessage({ type: 'error', text: 'Please accept the mandatory statutory consent declaration.' });
      return;
    }

    setIsSubmitting(true);
    setStatusMessage(null);
    try {
      const res = await fetch(`/api/v1/loan-requests/${selectedRequest.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({
          consentAccepted: true,
          consentVersion: 'BANKSCART-LOAN-DISCLOSURE-2025-V1',
          consentText:
            'I solemnly certify that all details submitted are accurate and that my total borrowings across all P2P platforms do not exceed ₹10,00,000 as prescribed under RBI NBFC-P2P Directions, 2025 Paragraph 27 & 30.',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Submission failed');
      }

      setSelectedRequest(data.loanRequest);
      setCurrentStep(3); // Confirmation & Tracking view
      setStatusMessage({
        type: 'success',
        text: 'Loan request submitted successfully! Your application is in the operations review queue.',
      });
      loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Withdraw Handler
  const handleWithdraw = async () => {
    if (!selectedRequest) return;
    if (!window.confirm('Are you sure you want to withdraw this loan application? This action cannot be undone.')) {
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/loan-requests/${selectedRequest.id}/withdraw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({ reason: 'Withdrawn by borrower.' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Withdrawal failed');

      setSelectedRequest(data.loanRequest);
      setStatusMessage({ type: 'info', text: 'Loan request has been withdrawn.' });
      loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Respond to Info Request Handler
  const handleRespondInfo = async () => {
    if (!selectedRequest || !infoResponseText.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/loan-requests/${selectedRequest.id}/respond-info`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({ responseNotes: infoResponseText.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Response failed');

      setSelectedRequest(data.loanRequest);
      setInfoResponseText('');
      setStatusMessage({ type: 'success', text: 'Additional information submitted; review resumed.' });
      loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Resubmit Returned Request Handler
  const handleResubmit = async () => {
    if (!selectedRequest || !correctionExplanation.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/loan-requests/${selectedRequest.id}/resubmit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({
          requestedAmountPaise: requestedAmountRupees * 100,
          requestedTenureMonths,
          loanPurpose,
          correctionExplanation: correctionExplanation.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Resubmission failed');

      setSelectedRequest(data.loanRequest);
      setCorrectionExplanation('');
      setStatusMessage({ type: 'success', text: 'Corrections submitted; application returned to operations review.' });
      loadData();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-slate-400 flex flex-col items-center justify-center space-y-3">
        <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm">Loading borrower application lifecycle...</p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800">
              Model A Borrower Lifecycle
            </span>
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
              RBI Paragraph 27 & 29 Cap Compliant
            </span>
          </div>
          <h1 className="text-2xl font-black text-slate-100 mt-1">Borrower Loan Request Workspace</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            End-to-end loan application builder, eligibility verification, disclosures, and tracking.
          </p>
        </div>

        {onBackToDashboard && (
          <button
            onClick={onBackToDashboard}
            className="self-start sm:self-auto text-xs px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
          >
            ← Back to Borrower Dashboard
          </button>
        )}
      </div>

      {/* Status Messages */}
      {statusMessage && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${
            statusMessage.type === 'error'
              ? 'bg-rose-950/40 border-rose-800 text-rose-300'
              : statusMessage.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
              : 'bg-blue-950/40 border-blue-800 text-blue-300'
          }`}
        >
          {statusMessage.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{statusMessage.text}</span>
        </div>
      )}

      {/* Navigation Stepper */}
      <div className="grid grid-cols-4 gap-2 text-xs font-medium">
        {[
          { step: 0, label: '1. Readiness Checklist' },
          { step: 1, label: '2. Loan Terms' },
          { step: 2, label: '3. Review & Consent' },
          { step: 3, label: '4. Status & Tracking' },
        ].map((s) => (
          <button
            key={s.step}
            onClick={() => setCurrentStep(s.step)}
            className={`p-2.5 rounded-lg border text-left transition ${
              currentStep === s.step
                ? 'border-cyan-500 bg-cyan-950/30 text-cyan-200'
                : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="text-[10px] font-mono text-slate-500">STEP {s.step + 1}</div>
            <div className="truncate">{s.label}</div>
          </button>
        ))}
      </div>

      {/* STEP 0: ELIGIBILITY & READINESS CHECKLIST */}
      {currentStep === 0 && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-100">Borrower Readiness & Eligibility Gates</h2>
                <p className="text-xs text-slate-400">
                  All statutory and platform prerequisites must be verified prior to loan request submission.
                </p>
              </div>
              <span
                className={`text-xs font-mono font-bold px-3 py-1 rounded-full border ${
                  eligibility?.isEligible
                    ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                    : 'bg-amber-950 text-amber-300 border-amber-800'
                }`}
              >
                {eligibility?.isEligible ? 'FULLY ELIGIBLE' : 'ACTION REQUIRED'}
              </span>
            </div>

            <div className="space-y-2.5">
              {eligibility?.gates.map((g) => (
                <div
                  key={g.id}
                  className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                    g.passed
                      ? 'bg-slate-950/60 border-slate-800/80 text-slate-300'
                      : 'bg-amber-950/20 border-amber-900/50 text-amber-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {g.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{g.name}</span>
                        {g.classification === 'STATUTORY_REQUIREMENT' && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-950/80 text-purple-300 border border-purple-800">
                            STATUTORY
                          </span>
                        )}
                        {g.classification === 'VERIFICATION_PREREQUISITE' && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-950/80 text-blue-300 border border-blue-800">
                            VERIFICATION
                          </span>
                        )}
                        {g.classification === 'OPERATIONAL_CONTROL' && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-indigo-950/80 text-indigo-300 border border-indigo-800">
                            OPERATIONAL CONTROL
                          </span>
                        )}
                        {g.classification === 'INTERNAL_UNDERWRITING' && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-800">
                            INTERNAL POLICY
                          </span>
                        )}
                        {g.classification === 'PLATFORM_SECURITY' && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                            SECURITY
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 mt-0.5">Authority: {g.authority}</div>
                      <div className="text-[11px] text-slate-400 mt-1">{g.message}</div>
                      {g.actionableStep && (
                        <div className="text-[11px] font-mono text-cyan-400 mt-1">
                          Required action: {g.actionableStep}
                        </div>
                      )}
                    </div>
                  </div>

                  {!g.passed && (
                    <div className="shrink-0">
                      {g.id === 'GATE-KYC-001' || g.id === 'GATE-BNK-001' ? (
                        <button
                          onClick={onNavigateToKyc}
                          className="px-2.5 py-1 text-[11px] rounded bg-cyan-900/50 text-cyan-200 border border-cyan-700 hover:bg-cyan-800/50"
                        >
                          Complete Verification
                        </button>
                      ) : g.id === 'GATE-FIN-001' || g.id === 'GATE-REG-001' || g.id === 'GATE-UW-001' ? (
                        <button
                          onClick={onNavigateToFinancialProfile}
                          className="px-2.5 py-1 text-[11px] rounded bg-cyan-900/50 text-cyan-200 border border-cyan-700 hover:bg-cyan-800/50"
                        >
                          Complete Profile
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Cross-Platform Aggregate Exposure Tracking Box */}
            {eligibility?.aggregateExposure && (
              <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 space-y-2.5 text-xs">
                <div className="flex items-center justify-between text-slate-300 font-semibold border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-cyan-400" />
                    <span>Statutory Cross-Platform Exposure Tracking</span>
                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-purple-950 text-purple-300 border border-purple-800">
                      RBI PARA 27 & 30
                    </span>
                  </div>
                  <span className="font-mono text-slate-400 text-[11px]">
                    Statutory Cap: ₹{(Number(eligibility.aggregateExposure.statutoryLimitPaise) / 100).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <span className="text-slate-500 text-[10px] block uppercase">Declared Other P2P</span>
                    <span className="font-mono font-bold text-slate-200">
                      ₹{(Number(eligibility.aggregateExposure.declaredOtherP2pExposurePaise) / 100).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] block uppercase">Bankscart Active Facilities</span>
                    <span className="font-mono font-bold text-slate-200">
                      ₹{((Number(eligibility.aggregateExposure.onPlatformActiveLoansPaise) + Number(eligibility.aggregateExposure.onPlatformActiveRequestsPaise)) / 100).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] block uppercase">Available Headroom</span>
                    <span className={`font-mono font-bold ${Number(eligibility.aggregateExposure.remainingExposureHeadroomPaise) > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ₹{(Number(eligibility.aggregateExposure.remainingExposureHeadroomPaise) / 100).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] block uppercase">Declaration Status</span>
                    <span className="font-mono font-semibold text-cyan-300 text-[11px]">
                      {eligibility.aggregateExposure.p2pBorrowingDeclarationStatus}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-slate-800 flex justify-between items-center">
              <span className="text-xs text-slate-400">
                Statutory cap: ₹10,00,000 (Paragraph 27) • Max tenure: 36 months (Paragraph 29)
              </span>
              <button
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs flex items-center gap-1.5 transition"
              >
                Proceed to Loan Request <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Active Applications History Summary */}
          {activeRequests.length > 0 && (
            <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 space-y-3">
              <h3 className="text-sm font-bold text-slate-200">Your Existing Loan Applications</h3>
              <div className="space-y-2">
                {activeRequests.map((req) => (
                  <div
                    key={req.id}
                    onClick={() => {
                      setSelectedRequest(req);
                      setCurrentStep(3); // Go to tracking view
                    }}
                    className="p-3 rounded-lg border border-slate-800 bg-slate-950/80 flex items-center justify-between text-xs hover:border-slate-700 cursor-pointer transition"
                  >
                    <div>
                      <div className="font-mono text-cyan-400 font-bold">{req.referenceNumber}</div>
                      <div className="text-slate-400 mt-0.5">
                        ₹{(Number(req.requestedAmountPaise) / 100).toLocaleString('en-IN')} • {req.requestedTenureMonths} Months • {req.loanPurpose}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-300 border border-slate-700">
                        {req.status}
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-500" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 1: LOAN SPECIFICATIONS BUILDER */}
      {currentStep === 1 && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-100">Step 2: Enter Loan Request Parameters</h2>
              <p className="text-xs text-slate-400">
                Customize your requested loan amount, tenure, and purpose under RBI statutory guidelines.
              </p>
            </div>

            <div className="space-y-5">
              {/* Amount input & slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <label className="text-slate-300 font-semibold">Requested Loan Amount (₹)</label>
                  <span className="font-mono font-bold text-cyan-400 text-sm">
                    ₹{requestedAmountRupees.toLocaleString('en-IN')}
                  </span>
                </div>
                <input
                  type="range"
                  min="10000"
                  max="1000000"
                  step="5000"
                  value={requestedAmountRupees}
                  onChange={(e) => setRequestedAmountRupees(Number(e.target.value))}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-500">
                  <span>Min ₹10,000</span>
                  <span>Statutory Cap: ₹10,00,000 (Paragraph 27)</span>
                </div>
              </div>

              {/* Tenure input & slider */}
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <label className="text-slate-300 font-semibold">Requested Loan Tenure (Months)</label>
                  <span className="font-mono font-bold text-cyan-400 text-sm">{requestedTenureMonths} Months</span>
                </div>
                <input
                  type="range"
                  min="3"
                  max="36"
                  step="1"
                  value={requestedTenureMonths}
                  onChange={(e) => setRequestedTenureMonths(Number(e.target.value))}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] font-mono text-slate-500">
                  <span>Min 3 Months</span>
                  <span>Statutory Maximum: 36 Months (Paragraph 29)</span>
                </div>
              </div>

              {/* Purpose selection */}
              <div className="space-y-1.5 text-xs">
                <label className="text-slate-300 font-semibold">Loan Purpose</label>
                <select
                  value={loanPurpose}
                  onChange={(e) => setLoanPurpose(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  <option value="DEBT_CONSOLIDATION">Debt Consolidation & Credit Card Payoff</option>
                  <option value="MEDICAL_EMERGENCY">Medical & Emergency Healthcare</option>
                  <option value="HOME_IMPROVEMENT">Home Improvement & Renovation</option>
                  <option value="BUSINESS_EXPANSION">Small Business Working Capital</option>
                  <option value="EDUCATION">Higher Education & Professional Certification</option>
                  <option value="VEHICLE_PURCHASE">Two-Wheeler or Used Vehicle Purchase</option>
                  <option value="PERSONAL_USE">Other Personal Requirement</option>
                </select>
              </div>

              {/* Description Narrative */}
              <div className="space-y-1.5 text-xs">
                <label className="text-slate-300 font-semibold">Borrower Description & Repayment Plan</label>
                <textarea
                  rows={3}
                  value={loanDescription}
                  onChange={(e) => setLoanDescription(e.target.value)}
                  placeholder="Provide brief context regarding your funding requirement and repayment capacity..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 focus:outline-none focus:border-cyan-500 text-xs"
                />
                <span className="text-[10px] text-slate-500">
                  This narrative will be reviewed by Bankscart operations under Model A anonymous marketplace standards.
                </span>
              </div>
            </div>

            {/* Live Illustrative EMI Preview Box */}
            <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-200">Repayment Preview</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold">
                    ILLUSTRATIVE BENCHMARK
                  </span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  Assumed Rate: 13.50% p.a. (Reducing Balance)
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Principal</span>
                  <span className="font-mono font-bold text-slate-200 text-sm">
                    ₹{calculation.principal.toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Tenure</span>
                  <span className="font-mono font-bold text-slate-200 text-sm">{calculation.months} Mos</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Estimated EMI</span>
                  <span className="font-mono font-bold text-emerald-400 text-sm">
                    ₹{calculation.emi.toLocaleString('en-IN')} / mo
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px] uppercase">Est. Total Interest</span>
                  <span className="font-mono font-bold text-slate-200 text-sm">
                    ₹{calculation.totalInterest.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-slate-400 leading-relaxed border-t border-slate-800/80 pt-2">
                <strong>Model A Disclosure:</strong> The above calculation is purely illustrative based on a 13.50% p.a. benchmark using monthly reducing balance amortization. Actual interest rate, monthly EMI, and repayment schedule are determined solely by participating individual lenders upon loan listing. Bankscart does not guarantee any specific rate or funding.
              </p>
            </div>

            <div className="pt-4 border-t border-slate-800 flex justify-between items-center">
              <button
                onClick={() => setCurrentStep(0)}
                className="px-4 py-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 text-xs hover:bg-slate-700 transition"
              >
                Back to Checklist
              </button>
              <button
                onClick={handleCreateDraft}
                disabled={isSubmitting}
                className="px-5 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition"
              >
                {isSubmitting ? 'Creating Draft...' : 'Review Disclosures & Terms'} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: TERMS DISCLOSURE & STATUTORY CONSENT */}
      {currentStep === 2 && (
        <div className="space-y-6">
          <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 space-y-6">
            <div>
              <h2 className="text-base font-bold text-slate-100">Step 3: Review Disclosures & Affirmative Consent</h2>
              <p className="text-xs text-slate-400">
                Please carefully review statutory disclosures before final application submission.
              </p>
            </div>

            {/* Application Summary Box */}
            <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <span className="text-slate-400">Application Reference</span>
                <span className="font-mono font-bold text-cyan-400">
                  {selectedRequest?.referenceNumber || 'DRAFT-IN-PROGRESS'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <span className="text-slate-500 text-[10px] block">REQUESTED PRINCIPAL</span>
                  <span className="font-mono font-bold text-slate-200">
                    ₹{requestedAmountRupees.toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">TENURE</span>
                  <span className="font-mono font-bold text-slate-200">{requestedTenureMonths} Months</span>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">PURPOSE</span>
                  <span className="text-slate-200">{loanPurpose}</span>
                </div>
              </div>
            </div>

            {/* Mandatory Disclosures */}
            <div className="p-4 rounded-xl border border-amber-900/40 bg-amber-950/20 space-y-2 text-xs text-amber-200">
              <div className="flex items-center gap-2 font-bold">
                <AlertCircle className="w-4 h-4 text-amber-400" />
                <span>Regulatory Disclosures (Model A Marketplace & RBI Directions)</span>
              </div>
              <ul className="list-disc list-inside space-y-1 text-[11px] text-amber-300/90 leading-relaxed">
                <li>
                  <strong>No Guarantee of Funding:</strong> Submitting a loan request does not guarantee lender availability, approval, or loan funding.
                </li>
                <li>
                  <strong>Model A Individual Selection:</strong> Under RBI NBFC-P2P Directions, individual peer lenders manually and explicitly select loan allocations. No auto-pooling or platform credit guarantee is provided.
                </li>
                <li>
                  <strong>Statutory Cross-Platform Exposure:</strong> Aggregate borrowings across all P2P platforms must never exceed ₹10,00,000 under Paragraph 27.
                </li>
                <li>
                  <strong>Disbursement Prerequisite:</strong> Dual-escrow disbursement requires KYC verification, penny-drop bank account confirmation, and operations Maker-Checker signoff.
                </li>
              </ul>
            </div>

            {/* Projected Cross-Platform Aggregate Exposure Review */}
            <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-300 font-semibold border-b border-slate-800 pb-2">
                <span>Statutory Exposure Headroom Accounting</span>
                <span className="font-mono text-purple-400">RBI NBFC-P2P Directions, 2025 Paragraph 27</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-slate-500 text-[10px] block uppercase">Requested This Application</span>
                  <span className="font-mono font-bold text-cyan-400">
                    ₹{requestedAmountRupees.toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block uppercase">Declared External Borrowings</span>
                  <span className="font-mono font-bold text-slate-200">
                    ₹{(Number(eligibility?.aggregateExposure?.declaredOtherP2pExposurePaise || 0) / 100).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block uppercase">Total Projected Exposure</span>
                  <span className="font-mono font-bold text-slate-200">
                    ₹{(requestedAmountRupees + Number(eligibility?.aggregateExposure?.declaredOtherP2pExposurePaise || 0) / 100).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block uppercase">Statutory Ceiling</span>
                  <span className="font-mono font-bold text-slate-300">
                    ₹10,00,000
                  </span>
                </div>
              </div>
            </div>

            {/* Affirmative Consent Checkbox */}
            <div className="p-4 rounded-xl border border-cyan-900/50 bg-cyan-950/20 flex items-start gap-3">
              <input
                type="checkbox"
                id="loan-consent"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-1 rounded border-slate-700 text-cyan-600 focus:ring-0 cursor-pointer"
              />
              <label htmlFor="loan-consent" className="text-xs text-slate-300 leading-relaxed cursor-pointer">
                <strong>Affirmative Statutory Declaration (DPDP Act & RBI Directions Paragraph 30):</strong> I hereby solemnly certify that all details submitted in this request are truthful and accurate. I explicitly declare that my total borrowings across all P2P platforms (including this request) do not exceed the statutory limit of ₹10,00,000. I authorize Bankscart to process my application under Model A operating guidelines.
              </label>
            </div>

            <div className="pt-4 border-t border-slate-800 flex justify-between items-center">
              <button
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 text-xs hover:bg-slate-700 transition"
              >
                Back to Edit Terms
              </button>
              <button
                onClick={handleSubmitRequest}
                disabled={isSubmitting || !consentAccepted}
                className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 transition"
              >
                {isSubmitting ? 'Submitting...' : 'Affirmatively Consent & Submit Request'} <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: APPLICATION STATUS TRACKING & AUDIT TIMELINE */}
      {currentStep === 3 && (
        <div className="space-y-6">
          {selectedRequest ? (
            <div className="space-y-6">
              {/* Status Banner */}
              <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-2">
                  <div>
                    <span className="text-[10px] font-mono text-slate-500 uppercase">Application Reference</span>
                    <h2 className="text-lg font-black text-cyan-400 font-mono">{selectedRequest.referenceNumber}</h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono px-3 py-1 rounded-full font-bold bg-slate-800 text-slate-200 border border-slate-700">
                      Status: {selectedRequest.status}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                  <div>
                    <span className="text-slate-500 text-[10px] uppercase block">Requested Amount</span>
                    <span className="font-mono font-bold text-slate-200 text-sm">
                      ₹{(Number(selectedRequest.requestedAmountPaise) / 100).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] uppercase block">Tenure</span>
                    <span className="font-mono font-bold text-slate-200 text-sm">
                      {selectedRequest.requestedTenureMonths} Months
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] uppercase block">Purpose</span>
                    <span className="font-semibold text-slate-300">{selectedRequest.loanPurpose}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] uppercase block">Submitted At</span>
                    <span className="font-mono text-slate-400 text-[11px]">
                      {selectedRequest.submittedAt
                        ? new Date(selectedRequest.submittedAt).toLocaleDateString()
                        : 'Draft'}
                    </span>
                  </div>
                </div>

                {/* Status Guidance Alerts */}
                {selectedRequest.status === 'SUBMITTED' && (
                  <div className="p-3.5 rounded-lg bg-blue-950/30 border border-blue-900/60 text-xs text-blue-200 flex items-start gap-2.5">
                    <Clock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <strong>Application Under Review:</strong> Your loan request has been submitted and is queued for Maker review by Bankscart operations.
                    </div>
                  </div>
                )}

                {selectedRequest.status === 'ADDITIONAL_INFORMATION_REQUIRED' && (
                  <div className="p-4 rounded-lg bg-amber-950/30 border border-amber-900/60 text-xs text-amber-200 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <strong>Additional Information Requested:</strong> The operations underwriter requested further clarification or documents.
                        {selectedRequest.informationRequestedItems.length > 0 && (
                          <ul className="list-disc list-inside mt-1 font-mono text-[11px] text-amber-300">
                            {selectedRequest.informationRequestedItems.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-amber-900/40">
                      <label className="block text-slate-300 font-semibold">Your Response / Clarification:</label>
                      <textarea
                        rows={3}
                        value={infoResponseText}
                        onChange={(e) => setInfoResponseText(e.target.value)}
                        placeholder="Provide requested details..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-slate-200 text-xs focus:outline-none focus:border-amber-500"
                      />
                      <button
                        onClick={handleRespondInfo}
                        disabled={isSubmitting || !infoResponseText.trim()}
                        className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-medium text-xs transition"
                      >
                        Submit Response & Resume Review
                      </button>
                    </div>
                  </div>
                )}

                {selectedRequest.status === 'RETURNED_TO_BORROWER' && (
                  <div className="p-4 rounded-lg bg-rose-950/30 border border-rose-900/60 text-xs text-rose-200 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <RotateCcw className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <strong>Application Returned for Correction:</strong> The underwriter returned your request.
                        {selectedRequest.returnReason && (
                          <p className="mt-1 text-slate-300 italic">Reason: &ldquo;{selectedRequest.returnReason}&rdquo;</p>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-rose-900/40">
                      <label className="block text-slate-300 font-semibold">Correction Explanation & Adjustments:</label>
                      <textarea
                        rows={3}
                        value={correctionExplanation}
                        onChange={(e) => setCorrectionExplanation(e.target.value)}
                        placeholder="Explain the adjustments made to your application..."
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg p-2.5 text-slate-200 text-xs focus:outline-none focus:border-rose-500"
                      />
                      <button
                        onClick={handleResubmit}
                        disabled={isSubmitting || !correctionExplanation.trim()}
                        className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white font-medium text-xs transition"
                      >
                        Resubmit Corrected Application
                      </button>
                    </div>
                  </div>
                )}

                {selectedRequest.status === 'APPROVED_FOR_NEXT_STAGE' && (
                  <div className="p-4 rounded-lg bg-emerald-950/30 border border-emerald-900/60 text-xs text-emerald-200 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <strong>Application Approved for Next Stage:</strong> Both Maker and Checker dual controls have verified and approved your loan request for marketplace listing preparation.
                      {selectedRequest.decisionReason && (
                        <p className="mt-1 text-slate-300">Decision details: &ldquo;{selectedRequest.decisionReason}&rdquo;</p>
                      )}
                    </div>
                  </div>
                )}

                {selectedRequest.status === 'REJECTED' && (
                  <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 text-xs text-slate-300 flex items-start gap-2.5">
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <strong className="text-rose-400">Application Declined:</strong> Your loan request could not be approved at this time.
                      {selectedRequest.decisionReason && (
                        <p className="mt-1 text-slate-400">Recorded reason: &ldquo;{selectedRequest.decisionReason}&rdquo;</p>
                      )}
                    </div>
                  </div>
                )}

                {/* Actions: Withdraw */}
                {selectedRequest.status !== 'APPROVED_FOR_NEXT_STAGE' &&
                  selectedRequest.status !== 'REJECTED' &&
                  selectedRequest.status !== 'WITHDRAWN' && (
                    <div className="pt-3 border-t border-slate-800 flex justify-end">
                      <button
                        onClick={handleWithdraw}
                        disabled={isSubmitting}
                        className="px-3 py-1.5 rounded border border-rose-900/50 bg-rose-950/20 text-rose-300 text-xs hover:bg-rose-900/40 transition flex items-center gap-1.5"
                      >
                        <Ban className="w-3.5 h-3.5" /> Withdraw Application
                      </button>
                    </div>
                  )}
              </div>

              {/* Immutable Timeline Events */}
              <div className="p-6 rounded-xl border border-slate-800 bg-slate-900/60 space-y-4">
                <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" /> Application Lifecycle Audit History
                </h3>

                {events.length === 0 ? (
                  <p className="text-xs text-slate-500">No events recorded yet.</p>
                ) : (
                  <div className="relative border-l border-slate-800 ml-3 space-y-4 text-xs">
                    {events.map((evt) => (
                      <div key={evt.id} className="relative pl-5">
                        <div className="absolute -left-1.5 top-1 w-3 h-3 rounded-full bg-slate-700 border border-slate-900" />
                        <div className="flex items-center justify-between text-slate-400">
                          <span className="font-mono text-cyan-400 font-bold">{evt.eventType}</span>
                          <span className="font-mono text-[10px]">
                            {new Date(evt.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-slate-300 mt-0.5">{evt.notes || 'Status updated.'}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-8 text-center text-slate-400 border border-slate-800 rounded-xl bg-slate-900/40">
              <p>No active loan request selected.</p>
              <button
                onClick={() => setCurrentStep(0)}
                className="mt-3 px-4 py-2 rounded-lg bg-cyan-600 text-white text-xs font-semibold"
              >
                Start New Request
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
