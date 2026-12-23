'use client';
import { statusLabel } from '@/lib/ui/format';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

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
import { AgreeToTerms } from '@/components/ui/TermsConsent';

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
  const { tp, tpv, lang } = useI18n();
  // Navigation tabs
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'PAN' | 'BANK' | 'CKYC' | 'REVIEW' | 'HISTORY'>('OVERVIEW');

  // Overview data
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<VerificationOverviewData | null>(null);
  const [showTestPresets, setShowTestPresets] = useState(false);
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
        // Sandbox test presets only when the checks are simulated (never against live Deepvue).
        setShowTestPresets(data.liveChecksActive === false);
      }
    })
      .catch(() => {
      // Keep the current verification state visible if the background refresh fails.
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
        setFeedbackMessage({ type: 'success', text: tpv('Consent recorded for {purpose}.', { purpose: purposeCode }) });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Failed to record consent.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: errorTextInUiLang(err) });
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
        setFeedbackMessage({ type: 'success', text: tpv('PAN verification completed with status: {status}', { status: lang === 'hi' ? statusLabel(data.case.status, 'hi') : data.case.status }) });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'PAN verification failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: errorTextInUiLang(err) });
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
        setFeedbackMessage({ type: 'success', text: tpv('Bank verification completed with status: {status}', { status: lang === 'hi' ? statusLabel(data.case.status, 'hi') : data.case.status }) });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Bank verification failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: errorTextInUiLang(err) });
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
        setFeedbackMessage({ type: 'success', text: tpv('CKYC search completed with status: {status}', { status: lang === 'hi' ? statusLabel(data.case.status, 'hi') : data.case.status }) });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'CKYC search failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: errorTextInUiLang(err) });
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
        setFeedbackMessage({ type: 'success', text: tp('Verification case reset for retry.') });
        await fetchOverview();
      } else {
        setFeedbackMessage({ type: 'error', text: data.error || 'Retry request failed.' });
      }
    } catch (err: any) {
      setFeedbackMessage({ type: 'error', text: errorTextInUiLang(err) });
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
          <span className="font-bold text-amber-900 dark:text-amber-200">
            {tp('Test mode')}
          </span>
          <p className="text-amber-800 dark:text-amber-300">
            {tp('These checks use test data only. No real money moves.')}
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
          <button type="button" onClick={() => setFeedbackMessage(null)} className="font-bold ml-2">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-1 overflow-x-auto text-xs font-semibold">
        <button type="button"
          onClick={() => setActiveTab('OVERVIEW')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'OVERVIEW'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> Overview & Tracker
        </button>

        <button type="button"
          onClick={() => setActiveTab('PAN')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'PAN'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <FileText className="w-4 h-4" /> {tp('PAN Sandbox')}
          {panCase?.status === 'VERIFIED' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
        </button>

        <button type="button"
          onClick={() => setActiveTab('BANK')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'BANK'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <Building className="w-4 h-4" /> {tp('Bank Penny-Drop')}
          {bankCase?.status === 'VERIFIED' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
        </button>

        <button type="button"
          onClick={() => setActiveTab('CKYC')}
          className={`px-4 py-2.5 border-b-2 transition-colors flex items-center gap-2 whitespace-nowrap ${
            activeTab === 'CKYC'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          <CreditCard className="w-4 h-4" /> {tp('CKYC Registry')}
          {ckycCase?.status === 'VERIFIED' && <Check className="w-3.5 h-3.5 text-emerald-600" />}
        </button>

        <button type="button"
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
                  <CardTitle className="text-base font-bold">{tp("Identity & Verification Progress")}</CardTitle>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {tp('Step 5 of 6: confirm your identity')}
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
                      <FileText className="w-4 h-4 text-brand-600" /> {tp('PAN Coordinate')}
                    </span>
                    <Badge variant={panCase?.status === 'VERIFIED' ? 'success' : 'neutral'} size="sm">
                      {panCase?.status || 'PENDING'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                    {panCase?.inputIdentifierMasked || 'Not Submitted'}
                  </div>
                  <p className="text-xs text-slate-500">
                    {panCase?.status === 'VERIFIED'
                      ? tpv('Format valid. Score: {score}%', { score: panCase.matchScore })
                      : 'Checks your PAN and the name on it.'}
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
                      <Building className="w-4 h-4 text-emerald-600" /> {tp('Bank Penny-Drop')}
                    </span>
                    <Badge variant={bankCase?.status === 'VERIFIED' ? 'success' : 'neutral'} size="sm">
                      {bankCase?.status || 'PENDING'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                    {bankCase?.inputIdentifierMasked || 'Not Submitted'}
                  </div>
                  <p className="text-xs text-slate-500">
                    {bankCase?.status === 'VERIFIED'
                      ? tpv('IMPS validated. Score: {score}%', { score: bankCase.matchScore })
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
                      <CreditCard className="w-4 h-4 text-[var(--bkc-primary)]" /> {tp('CKYC Registry')}
                    </span>
                    <Badge variant={ckycCase?.status === 'VERIFIED' ? 'success' : 'neutral'} size="sm">
                      {ckycCase?.status || 'OPTIONAL'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                    {ckycCase?.normalizedResult?.ckycRecord?.ckycNumber || 'Not Looked Up'}
                  </div>
                  <p className="text-xs text-slate-500">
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
                  {tp('Verification is not loan approval')}
                </span>
                <p>
                  {tp('These checks confirm who you are. Credit approval and limits are decided separately.')}
                </p>
              </div>

              <div className="flex justify-between items-center pt-2">
                {onBack && (
                  <Button variant="ghost" size="sm" onClick={onBack}>
                    {tp('Back to Onboarding')}
                  </Button>
                )}
                {onComplete && panCase?.status === 'VERIFIED' && bankCase?.status === 'VERIFIED' && (
                  <Button variant="brand" size="sm" onClick={onComplete}>
                    {tp('Proceed to Next Stage')} <ArrowRight className="w-4 h-4 ml-1" />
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
              {tp('PAN verification')}
            </CardTitle>
            <p className="text-xs text-slate-500">
              {tp('Validates 10-character alphanumeric PAN format, entity classification, and fuzzy name matching.')}
            </p>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            {/* Quick Test Scenarios */}
            {showTestPresets && (
            <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                {tp('Quick Synthetic Test Presets')}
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
                  {tp("Name Mismatch")}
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
            )}

            <form onSubmit={handleExecutePAN} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp("Permanent Account Number (PAN)")}
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={panInput}
                    onChange={(e) => setPanInput(e.target.value.toUpperCase())}
                    placeholder={tp('ABCDE1234F')}
                    className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    required
                  />
                  <p className="text-xs text-slate-400">{tp("Never logged in plaintext; stored encrypted with AES-256-GCM.")}</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp('Declared Full Name')}
                  </label>
                  <input
                    type="text"
                    value={panDeclaredName}
                    onChange={(e) => setPanDeclaredName(e.target.value)}
                    placeholder={tp('Full Legal Name')}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                    required
                  />
                </div>
              </div>

              {/* Explicit Consent Requirement */}
              <AgreeToTerms
                checked={panConsentChecked || Boolean(overview?.consents?.PAN_VERIFICATION)}
                onChange={setPanConsentChecked}
                prefix="I agree to the"
                linkLabel="PAN check consent"
                title={tp('PAN check consent')}
              >
                <p><LegalPhrase text={'I authorise Bankscart to verify my PAN details with the issuing registry as part of customer identification.'} /></p>
                <p><LegalPhrase text={'This consent is given under Section 6 of the Digital Personal Data Protection Act, 2023. You can withdraw it at any time.'} /></p>
              </AgreeToTerms>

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
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{tp('Active PAN Case Result')}</span>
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
                    <span className="text-slate-400 text-xs block">{tp('Masked PAN')}</span>
                    <span className="font-bold">{panCase.inputIdentifierMasked}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-xs block">{tp('Match Score')}</span>
                    <span className="font-bold">{panCase.matchScore ?? 0}%</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-xs block">{tp('Entity Type')}</span>
                    <span className="font-bold">{panCase.normalizedResult?.entityType || 'INDIVIDUAL'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-xs block">{tp('Provider Ref')}</span>
                    <span className="font-bold text-xs">{panCase.providerReference}</span>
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
              {tp('Bank Account Penny-Drop Verification Sandbox')}
            </CardTitle>
            <p className="text-xs text-slate-500">
              {tp('Simulates ₹1.00 IMPS penny-drop credit instruction without moving actual platform funds.')}
            </p>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            {/* Quick Test Presets */}
            {showTestPresets && (
            <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 space-y-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                {tp('Quick Synthetic Test Presets')}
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
                  {tp("IMPS Match")}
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
            )}

            <form onSubmit={handleExecuteBank} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp('Bank Account Number')}
                  </label>
                  <input
                    type="password"
                    maxLength={18}
                    value={accountNumberInput}
                    onChange={(e) => setAccountNumberInput(e.target.value)}
                    placeholder={tp('9-18 digits')}
                    className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                  <p className="text-xs text-slate-400">{tp("Masked on display (XXXX-XXXX-1234).")}</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp('Bank IFSC Code')}
                  </label>
                  <input
                    type="text"
                    maxLength={11}
                    value={ifscInput}
                    onChange={(e) => setIfscInput(e.target.value.toUpperCase())}
                    placeholder={tp('HDFC0001234')}
                    className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp('Account Holder Legal Name')}
                  </label>
                  <input
                    type="text"
                    value={bankDeclaredName}
                    onChange={(e) => setBankDeclaredName(e.target.value)}
                    placeholder={tp('Account Holder Name')}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    required
                  />
                </div>
              </div>

              {/* Explicit Bank Consent */}
              <AgreeToTerms
                checked={bankConsentChecked || Boolean(overview?.consents?.BANK_VERIFICATION)}
                onChange={setBankConsentChecked}
                prefix="I agree to the"
                linkLabel="bank check consent"
                title={tp('Bank account check consent')}
              >
                <p><LegalPhrase text={'I authorise Bankscart to send a small automated penny-drop test to confirm that I own this bank account, so it can be used for escrow payments.'} /></p>
                <p><LegalPhrase text={'This consent is given under Section 6 of the Digital Personal Data Protection Act, 2023. You can withdraw it at any time.'} /></p>
              </AgreeToTerms>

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
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{tp('Active Bank Case Result')}</span>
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
                    <span className="text-slate-400 text-xs block">{tp('Masked Account')}</span>
                    <span className="font-bold">{bankCase.inputIdentifierMasked}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-xs block">{tp('Name Match')}</span>
                    <span className="font-bold">{bankCase.matchScore ?? 0}%</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-xs block">{tp('Simulated UTR')}</span>
                    <span className="font-bold text-xs">{bankCase.normalizedResult?.pennyDropUtr || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-xs block">{tp('Provider Ref')}</span>
                    <span className="font-bold text-xs">{bankCase.providerReference}</span>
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
              <CreditCard className="w-5 h-5 text-[var(--bkc-primary)]" />
              {tp("Central KYC Registry (CKYCR) Search Sandbox")}
            </CardTitle>
            <p className="text-xs text-slate-500">
              {tp('Simulates query to CERSAI registry to retrieve pre-verified KYC identifier and OVD records.')}
            </p>
          </CardHeader>

          <CardContent className="p-5 space-y-5">
            <form onSubmit={handleExecuteCKYC} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp("Search Identifier (PAN)")}
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={ckycIdentifier}
                    onChange={(e) => setCkycIdentifier(e.target.value.toUpperCase())}
                    placeholder={tp('ABCDE1234F')}
                    className="w-full px-3 py-2 text-xs font-mono uppercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                  <p className="text-xs text-slate-400">{tp("Use identifier containing '0000' to simulate record not found.")}</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {tp('Full Legal Name')}
                  </label>
                  <input
                    type="text"
                    value={ckycName}
                    onChange={(e) => setCkycName(e.target.value)}
                    placeholder={tp('Full Legal Name')}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>
              </div>

              <AgreeToTerms
                checked={ckycConsentChecked || Boolean(overview?.consents?.CKYC_PROCESSING)}
                onChange={setCkycConsentChecked}
                prefix="I agree to the"
                linkLabel="CKYC search consent"
                title={tp('CKYC search consent')}
              >
                <p><LegalPhrase text={'I authorise Bankscart to search the CERSAI Central KYC Registry and retrieve my verified KYC records.'} /></p>
                <p><LegalPhrase text={'This consent is given under Section 6 of the Digital Personal Data Protection Act, 2023. You can withdraw it at any time.'} /></p>
              </AgreeToTerms>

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
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{tp('CKYC Record Details')}</span>
                  <Badge variant={ckycCase.status === 'VERIFIED' ? 'success' : 'danger'} size="sm">
                    {ckycCase.status}
                  </Badge>
                </div>

                {ckycCase.normalizedResult?.ckycRecord ? (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 text-xs block">{tp('14-Digit CKYC Number')}</span>
                      <span className="font-mono font-bold">{ckycCase.normalizedResult.ckycRecord.ckycNumber}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-xs block">{tp('OVD Document')}</span>
                      <span className="font-bold">{ckycCase.normalizedResult.ckycRecord.ovdType}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 text-xs block">{tp('Reporting Bank')}</span>
                      <span className="font-bold">{ckycCase.normalizedResult.ckycRecord.reportingEntity}</span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">{tp('No CKYC record found for provided identifier.')}</p>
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
              {tp('Verification Case Audit History')}
            </CardTitle>
            <p className="text-xs text-slate-500">
              {tp('Immutable server records for all verification attempts, retry counts, and compliance review states.')}
            </p>
          </CardHeader>

          <CardContent className="p-5">
            {(!overview?.cases || overview.cases.length === 0) ? (
              <p className="text-xs text-slate-500 text-center py-6">{tp('No verification cases recorded yet.')}</p>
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
                        <span className="text-xs text-slate-400 font-mono">
                          {new Date(c.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-2 font-mono">
                        <span>{tp('ID:')} {c.inputIdentifierMasked}</span>
                        <span>•</span>
                        <span>{tp('Ref:')} {c.providerReference}</span>
                        <span>•</span>
                        <span>{tp('Retries:')} {c.retryCount}/{c.maxRetries}</span>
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
                          {tp("Retry")}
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
