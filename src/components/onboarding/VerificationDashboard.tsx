'use client';

// =============================================================================
// Bankscart KYC, Identity & Bank Verification Sandbox Dashboard
// Phase 18: Provider-Independent Verification Experience with Explicit Consent,
// Synthetic Sandbox Scenarios, Maker-Checker Review Previews & Strict Safeguards
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RotateCw,
  FileText,
  Building,
  CreditCard,
  UserCheck,
  Lock,
  ArrowRight,
  Info,
  Check,
  X,
  FileCheck2,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

interface VerificationCase {
  id: string;
  verificationType: string;
  providerName: string;
  providerReference: string;
  status: string;
  inputIdentifierMasked: string;
  matchScore?: number;
  retryCount: number;
  maxRetries: number;
  reviewStatus: string;
  normalizedResult: Record<string, any>;
  isSimulated: boolean;
  createdAt: string;
  completedAt?: string;
}

interface VerificationOverviewData {
  overallStatus: string;
  onboardingState: string;
  selectedRole: 'BORROWER' | 'LENDER';
  cases: VerificationCase[];
  consents: Record<string, boolean>;
  nextStep: string;
  disclaimer: string;
}

interface VerificationDashboardProps {
  onBack?: () => void;
  onComplete?: () => void;
}

// Helper to extract CSRF token from browser cookies
const getCsrfHeader = (): Record<string, string> => {
  if (typeof document === 'undefined') return {};
  const match =
    document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
    document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  return match ? { 'x-csrf-token': match[1] } : {};
};

export default function VerificationDashboard({ onBack, onComplete }: VerificationDashboardProps) {
  // Navigation tabs
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'PAN' | 'BANK' | 'CKYC' | 'REVIEW' | 'HISTORY'>('OVERVIEW');

  // Overview data
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<VerificationOverviewData | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // PAN Sandbox Form States
  const [panInput, setPanInput] = useState('');
  const [panDeclaredName, setPanDeclaredName] = useState('');
  const [panSubmitting, setPanSubmitting] = useState(false);
  const [panConsentChecked, setPanConsentChecked] = useState(false);

  // Bank Sandbox Form States
  const [accountNumberInput, setAccountNumberInput] = useState('');
  const [ifscInput, setIfscInput] = useState('');
  const [bankDeclaredName, setBankDeclaredName] = useState('');
  const [bankSubmitting, setBankSubmitting] = useState(false);
  const [bankConsentChecked, setBankConsentChecked] = useState(false);

  // CKYC Sandbox Form States
  const [ckycIdentifier, setCkycIdentifier] = useState('');
  const [ckycName, setCkycName] = useState('');
  const [ckycSubmitting, setCkycSubmitting] = useState(false);
  const [ckycConsentChecked, setCkycConsentChecked] = useState(false);

  // Manual Review Simulation Form States
  const [reviewCaseId, setReviewCaseId] = useState('');
  const [reviewRecommendation, setReviewRecommendation] = useState<'APPROVE' | 'REJECT' | 'ESCALATE'>('APPROVE');
  const [reviewDecision, setReviewDecision] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [reviewNotes, setReviewNotes] = useState('Verified identity documents in sandbox.');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);


  // Fetch overview on mount
  const fetchOverviewRequest = useCallback(() => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/onboarding/verification/overview', {
        method: 'GET',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setOverview(data.overview);
      }
    })
      .catch((err: any) => {
      console.error('Failed to fetch verification overview:', err);
    })
      .finally(() => {
      setLoading(false);
    });
  }, []);
  const fetchOverview = () => {
    setLoading(true);
    return fetchOverviewRequest();
  };

  useEffect(() => {
    fetchOverviewRequest();
  }, [fetchOverviewRequest]);

  // F65-33: the server records its own versioned consent text; only the purpose and an explicit
  // affirmative flag are sent.
  const handleGrantConsent = async (purposeCode: string) => {
    try {
      const res = await fetch('/api/v1/onboarding/verification/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        credentials: 'same-origin',
        body: JSON.stringify({
          purposeCode,
          affirmative: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedbackMessage({ type: 'success', text: `Consent recorded for ${purposeCode}.` });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Failed to record consent.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message });
    }
  };

  const handleExecutePAN = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackMessage(null);
    setPanSubmitting(true);
    try {
      // Ensure consent recorded first if not already
      if (!overview?.consents?.PAN_VERIFICATION) {
        await handleGrantConsent('PAN_VERIFICATION');
      }

      const res = await fetch('/api/v1/onboarding/verification/pan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        credentials: 'same-origin',
        body: JSON.stringify({
          pan: panInput,
          declaredName: panDeclaredName,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedbackMessage({ type: 'success', text: `PAN verification completed with status: ${data.case.status}` });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'PAN verification failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message });
    } finally {
      setPanSubmitting(false);
    }
  };

  const handleExecuteBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackMessage(null);
    setBankSubmitting(true);
    try {
      if (!overview?.consents?.BANK_VERIFICATION) {
        await handleGrantConsent('BANK_VERIFICATION');
      }

      const res = await fetch('/api/v1/onboarding/verification/bank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        credentials: 'same-origin',
        body: JSON.stringify({
          accountNumber: accountNumberInput,
          ifscCode: ifscInput,
          declaredName: bankDeclaredName,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedbackMessage({ type: 'success', text: `Bank verification completed with status: ${data.case.status}` });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Bank verification failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message });
    } finally {
      setBankSubmitting(false);
    }
  };

  const handleExecuteCKYC = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackMessage(null);
    setCkycSubmitting(true);
    try {
      if (!overview?.consents?.CKYC_PROCESSING) {
        await handleGrantConsent('CKYC_PROCESSING');
      }

      const res = await fetch('/api/v1/onboarding/verification/ckyc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        credentials: 'same-origin',
        body: JSON.stringify({
          identifier: ckycIdentifier,
          identifierType: 'PAN',
          fullName: ckycName,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedbackMessage({ type: 'success', text: `CKYC search completed with status: ${data.case.status}` });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'CKYC search failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message });
    } finally {
      setCkycSubmitting(false);
    }
  };

  const handleRetryCase = async (caseId: string) => {
    setFeedbackMessage(null);
    try {
      const res = await fetch('/api/v1/onboarding/verification/retry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        credentials: 'same-origin',
        body: JSON.stringify({ caseId }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setFeedbackMessage({ type: 'success', text: 'Verification case reset for retry.' });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Retry request failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: err.message });
    }
  };

  const panCase = overview?.cases?.find((c) => c.verificationType === 'PAN');
  const bankCase = overview?.cases?.find((c) => c.verificationType === 'BANK_ACCOUNT');
  const ckycCase = overview?.cases?.find((c) => c.verificationType === 'CKYC');

  return (
    <div className="space-y-6 max-w-4xl mx-auto py-4">
      {/* Statutory & Sandbox Notice Banner */}
      <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-xl flex items-start gap-3 text-xs">
        <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
        <div className="space-y-0.5">
          <span className="font-bold text-amber-900 dark:text-amber-200 tracking-wide uppercase">
            SANDBOX / SIMULATED VERIFICATION ENVIRONMENT
          </span>
          <p className="text-amber-800 dark:text-amber-300">
            This module evaluates verification lifecycle workflows using synthetic test data only. No live queries are dispatched to NSDL, UIDAI, CERSAI, or payment gateways. Zero real money is transferred.
          </p>
        </div>
      </div>

      {/* Global Feedback Alert */}
      {feedbackMessage && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center justify-between ${
            feedbackMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-rose-800 dark:text-rose-300'
          }`}
        >
          <span>{feedbackMessage.text}</span>
          <button onClick={() => setFeedbackMessage(null)} className="font-bold ml-2">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-1 overflow-x-auto text-xs font-semibold">
        <button
          onClick={() => setActiveTab('OVERVIEW')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'OVERVIEW'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> Overview & Tracker
        </button>

        <button
          onClick={() => setActiveTab('PAN')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'PAN'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <FileText className="w-4 h-4" /> PAN Sandbox
          {panCase?.status === 'VERIFIED' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
        </button>

        <button
          onClick={() => setActiveTab('BANK')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'BANK'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Building className="w-4 h-4" /> Bank Penny-Drop
          {bankCase?.status === 'VERIFIED' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
        </button>

        <button
          onClick={() => setActiveTab('CKYC')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'CKYC'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CreditCard className="w-4 h-4" /> CKYC Registry
          {ckycCase?.status === 'VERIFIED' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
        </button>

        <button
          onClick={() => setActiveTab('HISTORY')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'HISTORY'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Clock className="w-4 h-4" /> Case History ({overview?.cases?.length || 0})
        </button>
      </div>

      {/* TAB 1: OVERVIEW & TRACKER */}
      {activeTab === 'OVERVIEW' && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Identity & Verification Progress</CardTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Stage 5 of 6: Statutory Customer Identification Procedures (RBI KYC Directions 2025)
                  </p>
                </div>
                <Badge
                  variant={
                    overview?.overallStatus === 'VERIFIED'
                      ? 'success'
                      : overview?.overallStatus === 'MANUAL_REVIEW'
                      ? 'warning'
                      : overview?.overallStatus === 'FAILED'
                      ? 'danger'
                      : 'neutral'
                  }
                  size="sm"
                  dot
                >
                  {overview?.overallStatus || 'NOT_STARTED'}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="p-5 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {/* PAN Verification Tile */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-brand-600" /> PAN Coordinate
                    </span>
                    <Badge variant={panCase?.status === 'VERIFIED' ? 'success' : 'neutral'} size="sm">
                      {panCase?.status || 'PENDING'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                    {panCase?.inputIdentifierMasked || 'Not Submitted'}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {panCase?.status === 'VERIFIED'
                      ? `Format valid. Score: ${panCase.matchScore}%`
                      : 'Income Tax §139A validation & name matching.'}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full text-xs mt-2"
                    onClick={() => setActiveTab('PAN')}
                  >
                    {panCase?.status === 'VERIFIED' ? 'View Details' : 'Execute PAN Sandbox'}
                  </Button>
                </div>

                {/* Bank Penny-Drop Tile */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Building className="w-4 h-4 text-emerald-600" /> Bank Penny-Drop
                    </span>
                    <Badge variant={bankCase?.status === 'VERIFIED' ? 'success' : 'neutral'} size="sm">
                      {bankCase?.status || 'PENDING'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                    {bankCase?.inputIdentifierMasked || 'Not Submitted'}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {bankCase?.status === 'VERIFIED'
                      ? `IMPS validated. Score: ${bankCase.matchScore}%`
                      : 'Dual escrow disbursal & repayment ownership.'}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full text-xs mt-2"
                    onClick={() => setActiveTab('BANK')}
                  >
                    {bankCase?.status === 'VERIFIED' ? 'View Details' : 'Execute Bank Sandbox'}
                  </Button>
                </div>

                {/* CKYC Tile */}
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <CreditCard className="w-4 h-4 text-blue-600" /> CKYC Registry
                    </span>
                    <Badge variant={ckycCase?.status === 'VERIFIED' ? 'success' : 'neutral'} size="sm">
                      {ckycCase?.status || 'OPTIONAL'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                    {ckycCase?.normalizedResult?.ckycRecord?.ckycNumber || 'Not Looked Up'}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {ckycCase?.status === 'VERIFIED'
                      ? 'CERSAI 14-digit record downloaded.'
                      : 'CERSAI centralized KYC repository lookup.'}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full text-xs mt-2"
                    onClick={() => setActiveTab('CKYC')}
                  >
                    {ckycCase?.status === 'VERIFIED' ? 'View Record' : 'Execute CKYC Lookup'}
                  </Button>
                </div>
              </div>

              {/* Critical Invariant Callout */}
              <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 space-y-1">
                <span className="font-bold text-slate-800 dark:text-slate-200 block">
                  Statutory Rule: Verification ≠ Final Credit or Platform Approval
                </span>
                <p>
                  Under Model A guidelines and platform policy, completing PAN or Bank verification validates identity attributes only. Credit approval, underwriting limits, and marketplace participation require separate risk scoring and administrator sign-off.
                </p>
              </div>

              <div className="flex justify-between items-center pt-2">
                {onBack && (
                  <Button variant="ghost" size="sm" onClick={onBack}>
                    Back to Onboarding
                  </Button>
                )}
                {onComplete && panCase?.status === 'VERIFIED' && bankCase?.status === 'VERIFIED' && (
                  <Button variant="brand" size="sm" onClick={onComplete}>
                    Proceed to Next Stage <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: PAN VERIFICATION SANDBOX */}
      {activeTab === 'PAN' && (
        <Card>
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <FileText className="w-5 h-5 text-brand-600" />
              PAN Verification Sandbox (Income Tax Act §139A)
            </CardTitle>
            <p className="text-xs text-slate-500">
              Validates 10-character alphanumeric PAN format, entity classification, and fuzzy name matching.
            </p>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            {/* Quick Test Scenarios */}
            <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                Quick Synthetic Test Presets
              </span>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setPanInput('ABCDE1234F');
                    setPanDeclaredName('Rajesh Kumar');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-brand-500 text-slate-700 dark:text-slate-200"
                >
                  Match (ABCDE1234F)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPanInput('ABCDE1234F');
                    setPanDeclaredName('MISMATCHED NAME PERSON');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-brand-500 text-slate-700 dark:text-slate-200"
                >
                  Name Mismatch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPanInput('ABCDE8888M');
                    setPanDeclaredName('Rajesh Kumar');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-brand-500 text-slate-700 dark:text-slate-200"
                >
                  Manual Review (8888M)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPanInput('ABCDE9999X');
                    setPanDeclaredName('Rajesh Kumar');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-brand-500 text-slate-700 dark:text-slate-200"
                >
                  Simulated Timeout (9999X)
                </button>
              </div>
            </div>

            <form onSubmit={handleExecutePAN} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Permanent Account Number (PAN)
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={panInput}
                    onChange={(e) => setPanInput(e.target.value.toUpperCase())}
                    placeholder="ABCDE1234F"
                    className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    required
                  />
                  <p className="text-[10px] text-slate-400">Never logged in plaintext; stored encrypted with AES-256-GCM.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Declared Full Name
                  </label>
                  <input
                    type="text"
                    value={panDeclaredName}
                    onChange={(e) => setPanDeclaredName(e.target.value)}
                    placeholder="Full Legal Name"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    required
                  />
                </div>
              </div>

              {/* Explicit Consent Requirement */}
              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  id="panConsentCheck"
                  checked={panConsentChecked || Boolean(overview?.consents?.PAN_VERIFICATION)}
                  onChange={(e) => setPanConsentChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <label htmlFor="panConsentCheck" className="text-slate-600 dark:text-slate-300 text-[11px] leading-tight">
                  <span className="font-bold">Affirmative Statutory Consent (DPDP Act §6):</span> I authorize Bankscart to verify my PAN coordinates against the issuing registry for Customer Identification Procedures.
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="submit"
                  variant="brand"
                  size="sm"
                  disabled={panSubmitting || (!panConsentChecked && !overview?.consents?.PAN_VERIFICATION)}
                >
                  {panSubmitting ? 'Simulating Verification...' : 'Execute PAN Verification'}
                </Button>
              </div>
            </form>

            {/* Display Active PAN Case Result */}
            {panCase && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Active PAN Case Result</span>
                  <Badge
                    variant={
                      panCase.status === 'VERIFIED'
                        ? 'success'
                        : panCase.status === 'MANUAL_REVIEW'
                        ? 'warning'
                        : 'danger'
                    }
                    size="sm"
                  >
                    {panCase.status}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Masked PAN</span>
                    <span className="font-bold">{panCase.inputIdentifierMasked}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Match Score</span>
                    <span className="font-bold">{panCase.matchScore ?? 0}%</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Entity Type</span>
                    <span className="font-bold">{panCase.normalizedResult?.entityType || 'INDIVIDUAL'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Provider Ref</span>
                    <span className="font-bold text-[10px]">{panCase.providerReference}</span>
                  </div>
                </div>

                {panCase.status !== 'VERIFIED' && panCase.retryCount < panCase.maxRetries && (
                  <div className="pt-2 flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRetryCase(panCase.id)}
                      className="text-xs flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Retry PAN Case ({panCase.retryCount}/{panCase.maxRetries})
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: BANK VERIFICATION SANDBOX */}
      {activeTab === 'BANK' && (
        <Card>
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Building className="w-5 h-5 text-emerald-600" />
              Bank Account Penny-Drop Verification Sandbox
            </CardTitle>
            <p className="text-xs text-slate-500">
              Simulates ₹1.00 IMPS penny-drop credit instruction without moving actual platform funds.
            </p>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            {/* Quick Test Presets */}
            <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider block">
                Quick Synthetic Test Presets
              </span>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setAccountNumberInput('123456789012');
                    setIfscInput('HDFC0001234');
                    setBankDeclaredName('Rajesh Kumar');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-slate-700 dark:text-slate-200"
                >
                  IMPS Match
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountNumberInput('123456780000');
                    setIfscInput('HDFC0001234');
                    setBankDeclaredName('Rajesh Kumar');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-slate-700 dark:text-slate-200"
                >
                  Name Mismatch (ends in 0000)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountNumberInput('123456789999');
                    setIfscInput('HDFC0001234');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-slate-700 dark:text-slate-200"
                >
                  Account Blocked (ends in 9999)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAccountNumberInput('123456789012');
                    setIfscInput('HDFC0001999');
                  }}
                  className="px-2.5 py-1 bg-white dark:bg-slate-800 rounded border border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-slate-700 dark:text-slate-200"
                >
                  Bank CBS Timeout (IFSC 999)
                </button>
              </div>
            </div>

            <form onSubmit={handleExecuteBank} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Bank Account Number
                  </label>
                  <input
                    type="password"
                    maxLength={18}
                    value={accountNumberInput}
                    onChange={(e) => setAccountNumberInput(e.target.value)}
                    placeholder="9-18 digits"
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                  <p className="text-[10px] text-slate-400">Masked on display (XXXX-XXXX-1234).</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Bank IFSC Code
                  </label>
                  <input
                    type="text"
                    maxLength={11}
                    value={ifscInput}
                    onChange={(e) => setIfscInput(e.target.value.toUpperCase())}
                    placeholder="HDFC0001234"
                    className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Account Holder Legal Name
                  </label>
                  <input
                    type="text"
                    value={bankDeclaredName}
                    onChange={(e) => setBankDeclaredName(e.target.value)}
                    placeholder="Account Holder Name"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>

              {/* Explicit Bank Consent */}
              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  id="bankConsentCheck"
                  checked={bankConsentChecked || Boolean(overview?.consents?.BANK_VERIFICATION)}
                  onChange={(e) => setBankConsentChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <label htmlFor="bankConsentCheck" className="text-slate-600 dark:text-slate-300 text-[11px] leading-tight">
                  <span className="font-bold">Affirmative Statutory Consent (DPDP Act §6):</span> I authorize Bankscart to execute an automated penny-drop validation instruction to confirm my bank account ownership for dual escrow servicing.
                </label>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="submit"
                  variant="brand"
                  size="sm"
                  disabled={bankSubmitting || (!bankConsentChecked && !overview?.consents?.BANK_VERIFICATION)}
                >
                  {bankSubmitting ? 'Simulating Penny-Drop...' : 'Execute Bank Verification'}
                </Button>
              </div>
            </form>

            {/* Display Active Bank Case Result */}
            {bankCase && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">Active Bank Case Result</span>
                  <Badge
                    variant={
                      bankCase.status === 'VERIFIED'
                        ? 'success'
                        : bankCase.status === 'MANUAL_REVIEW'
                        ? 'warning'
                        : 'danger'
                    }
                    size="sm"
                  >
                    {bankCase.status}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Masked Account</span>
                    <span className="font-bold">{bankCase.inputIdentifierMasked}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Name Match</span>
                    <span className="font-bold">{bankCase.matchScore ?? 0}%</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Simulated UTR</span>
                    <span className="font-bold text-[10px]">{bankCase.normalizedResult?.pennyDropUtr || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] uppercase block">Provider Ref</span>
                    <span className="font-bold text-[10px]">{bankCase.providerReference}</span>
                  </div>
                </div>

                {bankCase.status !== 'VERIFIED' && bankCase.retryCount < bankCase.maxRetries && (
                  <div className="pt-2 flex justify-end">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRetryCase(bankCase.id)}
                      className="text-xs flex items-center gap-1.5"
                    >
                      <RotateCw className="w-3.5 h-3.5" /> Retry Bank Case ({bankCase.retryCount}/{bankCase.maxRetries})
                    </Button>
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 4: CKYC REGISTRY SANDBOX */}
      {activeTab === 'CKYC' && (
        <Card>
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-blue-600" />
              Central KYC Registry (CKYCR) Search Sandbox
            </CardTitle>
            <p className="text-xs text-slate-500">
              Simulates query to CERSAI registry to retrieve pre-verified KYC identifier and OVD records.
            </p>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            <form onSubmit={handleExecuteCKYC} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Search Identifier (PAN)
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={ckycIdentifier}
                    onChange={(e) => setCkycIdentifier(e.target.value.toUpperCase())}
                    placeholder="ABCDE1234F"
                    className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                  <p className="text-[10px] text-slate-400">Use identifier containing &apos;0000&apos; to simulate record not found.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Full Legal Name
                  </label>
                  <input
                    type="text"
                    value={ckycName}
                    onChange={(e) => setCkycName(e.target.value)}
                    placeholder="Full Legal Name"
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  id="ckycConsentCheck"
                  checked={ckycConsentChecked || Boolean(overview?.consents?.CKYC_PROCESSING)}
                  onChange={(e) => setCkycConsentChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor="ckycConsentCheck" className="text-slate-600 dark:text-slate-300 text-[11px] leading-tight">
                  <span className="font-bold">Affirmative Statutory Consent (DPDP Act §6):</span> I authorize Bankscart to search CERSAI Central KYC Registry to retrieve my verified KYC records.
                </label>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="brand"
                  size="sm"
                  disabled={ckycSubmitting || (!ckycConsentChecked && !overview?.consents?.CKYC_PROCESSING)}
                >
                  {ckycSubmitting ? 'Searching CKYCR...' : 'Search Central KYC Registry'}
                </Button>
              </div>
            </form>

            {ckycCase && (
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">CKYC Record Details</span>
                  <Badge variant={ckycCase.status === 'VERIFIED' ? 'success' : 'danger'} size="sm">
                    {ckycCase.status}
                  </Badge>
                </div>

                {ckycCase.normalizedResult?.ckycRecord ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase block">14-Digit CKYC Number</span>
                      <span className="font-mono font-bold">{ckycCase.normalizedResult.ckycRecord.ckycNumber}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase block">OVD Document</span>
                      <span className="font-bold">{ckycCase.normalizedResult.ckycRecord.ovdType}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px] uppercase block">Reporting Bank</span>
                      <span className="font-bold">{ckycCase.normalizedResult.ckycRecord.reportingEntity}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No CKYC record found for provided identifier.</p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 5: CASE HISTORY & AUDIT TRAIL */}
      {activeTab === 'HISTORY' && (
        <Card>
          <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Clock className="w-5 h-5 text-slate-600" />
              Verification Case Audit History
            </CardTitle>
            <p className="text-xs text-slate-500">
              Immutable server records for all verification attempts, retry counts, and compliance review states.
            </p>
          </CardHeader>

          <CardContent className="p-5">
            {(!overview?.cases || overview.cases.length === 0) ? (
              <p className="text-xs text-slate-500 text-center py-6">No verification cases recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {overview.cases.map((c) => (
                  <div
                    key={c.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{c.verificationType}</span>
                        <Badge
                          variant={
                            c.status === 'VERIFIED'
                              ? 'success'
                              : c.status === 'MANUAL_REVIEW'
                              ? 'warning'
                              : 'danger'
                          }
                          size="sm"
                        >
                          {c.status}
                        </Badge>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {new Date(c.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-2 font-mono">
                        <span>ID: {c.inputIdentifierMasked}</span>
                        <span>•</span>
                        <span>Ref: {c.providerReference}</span>
                        <span>•</span>
                        <span>Retries: {c.retryCount}/{c.maxRetries}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {c.status !== 'VERIFIED' && c.retryCount < c.maxRetries && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleRetryCase(c.id)}
                          className="text-xs"
                        >
                          Retry
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
