'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { formatRupees } from '@/lib/utils';
import { 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  Info, 
  ArrowRight, 
  ArrowLeft, 
  Lock, 
  FileCheck2, 
  Coins, 
  TrendingUp, 
  Calendar, 
  CheckSquare, 
  Square,
  AlertCircle,
  Copy,
  ExternalLink
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export interface LenderCommitmentWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  listing: any;
  onCommitmentSuccess?: () => void;
}

function getCsrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const match = document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
                document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  return match ? { 'x-csrf-token': match[1] } : {};
}

export function LenderCommitmentWorkflowModal({
  isOpen,
  onClose,
  listing,
  onCommitmentSuccess,
}: LenderCommitmentWorkflowModalProps) {
  const [step, setStep] = useState<number>(1);
  const [amountRupees, setAmountRupees] = useState<number>(10000);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Preview Result State
  const [previewData, setPreviewData] = useState<any | null>(null);

  // Mandatory Un-Prechecked Affirmative Consents (Model A Paragraph 34 & 46)
  const [consentModelA, setConsentModelA] = useState<boolean>(false);
  const [consentRiskDisclosure, setConsentRiskDisclosure] = useState<boolean>(false);
  const [consentSingleBorrowerCap, setConsentSingleBorrowerCap] = useState<boolean>(false);
  const [consentAggregateCap, setConsentAggregateCap] = useState<boolean>(false);

  // Confirmed Commitment State
  const [confirmedCommitment, setConfirmedCommitment] = useState<any | null>(null);
  const [copiedHash, setCopiedHash] = useState<boolean>(false);

  // Reset the workflow each time the modal is opened for a listing. Done while rendering (React's
  // "adjust state when a prop changes" pattern) instead of in an effect, so stale steps never flash.
  const openKey = isOpen && listing ? String(listing.id ?? '') : null;
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  if (openKey !== openedFor) {
    setOpenedFor(openKey);
    if (openKey !== null) {
      setStep(1);
      setError(null);
      setPreviewData(null);
      setConfirmedCommitment(null);
      setConsentModelA(false);
      setConsentRiskDisclosure(false);
      setConsentSingleBorrowerCap(false);
      setConsentAggregateCap(false);
      const remaining = Number(listing?.remainingPrincipalAmount || 0);
      setAmountRupees(Math.min(10000, Math.max(1000, remaining)));
    }
  }

  if (!listing) return null;

  const targetPrincipal = Number(listing.targetPrincipalAmount || Number(listing.targetPrincipalPaise || 0) / 100);
  const remainingPrincipal = Number(listing.remainingPrincipalAmount || Number(listing.remainingPrincipalPaise || 0) / 100);
  const interestRate = Number(listing.interestRatePercent || (Number(listing.interestRateBps || 0) / 100));
  const tenureMonths = Number(listing.tenureMonths || 12);
  const borrowerCode = listing.anonymizedBorrowerCode || listing.anonymizedBorrowerId || `Opportunity #${listing.id}`;

  // Fetch Preview from Backend
  const handleFetchPreview = async () => {
    if (amountRupees <= 0) {
      setError('Please enter a valid commitment amount greater than zero.');
      return;
    }
    if (amountRupees > 50000) {
      setError('Commitment cannot exceed ₹50,000 single borrower statutory cap (Paragraph 28).');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const amountPaise = BigInt(Math.round(amountRupees * 100));
      const res = await fetch('/api/v1/lender/commitments/preview', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          marketplaceListingId: listing.id,
          amountPaise: amountPaise.toString(),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || 'Failed to preview commitment calculations.');
        setLoading(false);
        return;
      }

      setPreviewData(json.data);
      if (!json.data.isEligible && json.data.ineligibilityReasons?.length > 0) {
        setError(json.data.ineligibilityReasons.join(' '));
      } else {
        setStep(3);
      }
    } catch (err: any) {
      setError(friendlyErrorMessage(err, 'Network error fetching commitment preview.'));
    } finally {
      setLoading(false);
    }
  };

  // Submit Commitment (Draft + Affirmative Confirmation)
  const handleConfirmCommitment = async () => {
    if (!consentModelA || !consentRiskDisclosure || !consentSingleBorrowerCap || !consentAggregateCap) {
      setError('You must affirmatively acknowledge all statutory declarations and risk disclosures to proceed.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const amountPaise = BigInt(Math.round(amountRupees * 100));
      const idempotencyKey = `commit_${listing.id}_${Date.now()}`;

      // 1. Create draft
      const draftRes = await fetch('/api/v1/lender/commitments', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'X-Idempotency-Key': idempotencyKey,
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          marketplaceListingId: listing.id,
          commitmentAmountPaise: amountPaise.toString(),
          idempotencyKey,
        }),
      });

      const draftJson = await draftRes.json();
      if (!draftRes.ok || !draftJson.success) {
        throw new Error(draftJson.error || 'Failed to initiate investment commitment draft.');
      }

      const commitmentId = draftJson.commitment?.id || draftJson.data?.id;

      // 2. Affirmative Confirmation with Consents
      const confirmRes = await fetch(`/api/v1/lender/commitments/${commitmentId}/confirm`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'X-Idempotency-Key': `${idempotencyKey}_confirm`,
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          affirmativeBorrowerSelectionConsent: true,
          statutoryRiskDisclosureAcknowledged: true,
          singleBorrowerCapAcknowledged: true,
          aggregateExposureCapAcknowledged: true,
        }),
      });

      const confirmJson = await confirmRes.json();
      if (!confirmRes.ok || !confirmJson.success) {
        throw new Error(confirmJson.error || 'Failed to confirm investment commitment.');
      }

      setConfirmedCommitment(confirmJson.commitment || confirmJson.data);
      setStep(5);
      if (onCommitmentSuccess) {
        onCommitmentSuccess();
      }
    } catch (err: any) {
      setError(friendlyErrorMessage(err, 'Failed to finalize commitment.'));
    } finally {
      setLoading(false);
    }
  };

  const handleCopyHash = () => {
    if (confirmedCommitment?.consentHash) {
      navigator.clipboard.writeText(confirmedCommitment.consentHash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 2000);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Individual Investment Commitment (Model A)"
      description={`Step ${step} of 5 • Explicit Individual Lender Selection & Statutory Disclosures`}
      maxWidth="2xl"
    >
      <div className="space-y-4 text-xs">
        {/* Step Indicator */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          {[
            { num: 1, title: 'Inspect' },
            { num: 2, title: 'Amount' },
            { num: 3, title: 'Yield' },
            { num: 4, title: 'Consents' },
            { num: 5, title: 'Confirmed' },
          ].map((s) => (
            <div key={s.num} className="flex items-center gap-1.5">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                  step === s.num
                    ? 'bg-brand-600 text-white'
                    : step > s.num
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                {step > s.num ? <CheckCircle2 className="w-3.5 h-3.5" /> : s.num}
              </div>
              <span
                className={`hidden sm:inline text-[11px] font-medium ${
                  step === s.num
                    ? 'text-brand-600 dark:text-brand-400'
                    : 'text-slate-500'
                }`}
              >
                {s.title}
              </span>
            </div>
          ))}
        </div>

        {/* Global Error Banner */}
        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1">{error}</div>
          </div>
        )}

        {/* STEP 1: Opportunity Inspection & Limits */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-semibold block">Opportunity Code</span>
                  <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">{borrowerCode}</span>
                </div>
                <Badge variant="success" size="sm" dot>Active Listing</Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase">Target Principal</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">₹{formatRupees(targetPrincipal, false)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase">Remaining Capacity</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{formatRupees(remainingPrincipal, false)}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase">Tenure</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{tenureMonths} Months</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase">Annual Rate</span>
                  <span className="font-bold text-brand-600 dark:text-brand-400">{interestRate}% p.a.</span>
                </div>
              </div>
            </div>

            {/* Model A Statutory Protection Notice */}
            <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-blue-900 dark:text-blue-200 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                <span>Model A Regulatory Compliance (RBI Paragraph 34):</span>
              </div>
              <p className="text-[11px] leading-relaxed text-blue-800 dark:text-blue-300">
                You are explicitly reviewing an individual borrower opportunity. In compliance with RBI Master Directions 2025, Bankscart enforces manual selection only. Automatic sweeps, algorithmic pooling, and fractional syndication are strictly disabled.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStep(2)}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Proceed to Amount Selection
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: Commitment Amount Entry */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Enter Investment Commitment Amount (₹)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-400 font-bold">₹</span>
                <input
                  type="number"
                  min="100"
                  max="50000"
                  step="100"
                  value={amountRupees}
                  onChange={(e) => {
                    setAmountRupees(Number(e.target.value));
                    setError(null);
                  }}
                  className="w-full pl-8 pr-4 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 font-mono"
                />
              </div>
              <span className="text-[11px] text-slate-500">
                Minimum: ₹100 • Maximum per borrower: ₹50,000 (Statutory limit under Paragraph 28)
              </span>
            </div>

            {/* Quick Amount Chips */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-medium text-slate-500">Quick Select:</span>
              <div className="flex flex-wrap gap-2">
                {[1000, 5000, 10000, 25000, 50000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setAmountRupees(amt);
                      setError(null);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors ${
                      amountRupees === amt
                        ? 'bg-brand-600 text-white font-bold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
                    }`}
                  >
                    ₹{formatRupees(amt, false)}
                  </button>
                ))}
              </div>
            </div>

            {/* Real-time Limits Feedback Card */}
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-500">Single-Borrower Statutory Cap (Para 28):</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  ₹{formatRupees(amountRupees, false)} / ₹50,000
                </span>
              </div>
              <div className="w-full bg-slate-200 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                <div
                  className={`h-full ${amountRupees > 50000 ? 'bg-rose-500' : 'bg-emerald-500'}`}
                  style={{ width: `${Math.min(100, (amountRupees / 50000) * 100)}%` }}
                />
              </div>
              {amountRupees > 50000 && (
                <p className="text-[10px] text-rose-600 font-medium">
                  Amount exceeds the RBI statutory single-borrower cap of ₹50,000 across all P2P platforms.
                </p>
              )}
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="ghost" size="sm" onClick={() => setStep(1)} leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Back
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleFetchPreview}
                disabled={loading || amountRupees <= 0 || amountRupees > 50000}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                {loading ? 'Evaluating Limits...' : 'Calculate Indicative Yield'}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: Transparent Calculations & Indicative Yield */}
        {step === 3 && previewData && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider">
                  Transparent Indicative Calculations
                </span>
                <Badge variant="info" size="sm">Estimate Only</Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-400 block uppercase">Commitment Principal</span>
                  <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                    ₹{formatRupees(amountRupees, false)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-400 block uppercase">Annual Interest Rate</span>
                  <span className="text-sm font-bold font-mono text-brand-600 dark:text-brand-400">
                    {previewData.indicativeAnnualRatePercent}% p.a.
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-400 block uppercase">Indicative Total Interest</span>
                  <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400">
                    ₹{formatRupees(Number(previewData.indicativeTotalInterestPaise) / 100, false)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-[10px] text-slate-400 block uppercase">Indicative Total Receivable</span>
                  <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                    ₹{formatRupees(Number(previewData.indicativeTotalReceivablePaise) / 100, false)}
                  </span>
                </div>
              </div>

              <div className="p-2 rounded bg-slate-100 dark:bg-slate-800/80 text-[11px] flex justify-between items-center font-mono">
                <span className="text-slate-500">Indicative Monthly Installment (EMI):</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  ₹{formatRupees(Number(previewData.indicativeMonthlyEmiPaise) / 100, false)} / month
                </span>
              </div>
            </div>

            {/* Mandatory Disclaimers Alert */}
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-300 text-[11px] leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Statutory Risk Disclaimer (RBI Paragraph 46):</span>
              </div>
              <p>
                {previewData.simulationDisclaimer ||
                  'Indicative Yield: Estimate only under sandbox simulation. Not guaranteed under RBI Master Direction 2025 Paragraph 46.'}
              </p>
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="ghost" size="sm" onClick={() => setStep(2)} leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Back
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStep(4)}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Review Statutory Consents
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: Model A Statutory Disclosures & Affirmative Consents */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="p-3 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-600 dark:text-slate-400">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                Mandatory Regulatory Acknowledgment (Model A)
              </span>
              Under RBI Master Direction – NBFC-P2P Directions, 2025, each declaration below must be affirmatively and un-ambiguously accepted before your sandbox commitment record is created.
            </div>

            {/* Un-prechecked Checkboxes */}
            <div className="space-y-3">
              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentModelA(!consentModelA)}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentModelA ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-[11px] leading-relaxed">
                  <strong className="text-slate-900 dark:text-slate-100 block">
                    1. Model A Explicit Affirmative Selection (RBI Paragraph 34)
                  </strong>
                  I confirm that I have independently reviewed and affirmatively selected this specific individual borrower opportunity. I understand that automated portfolio pooling, auto-invest sweeps, and blind allocation are strictly prohibited.
                </div>
              </label>

              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentRiskDisclosure(!consentRiskDisclosure)}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentRiskDisclosure ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-[11px] leading-relaxed">
                  <strong className="text-slate-900 dark:text-slate-100 block">
                    2. Statutory Risk & Zero Guarantee Disclosure (RBI Paragraph 46)
                  </strong>
                  I acknowledge that peer-to-peer lending does not provide an assured return product and involves the risk of total loss of principal. Bankscart does NOT assure or guarantee return of principal or interest.
                </div>
              </label>

              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentSingleBorrowerCap(!consentSingleBorrowerCap)}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentSingleBorrowerCap ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-[11px] leading-relaxed">
                  <strong className="text-slate-900 dark:text-slate-100 block">
                    3. Single-Borrower Exposure Cap Certification (RBI Paragraph 28)
                  </strong>
                  I certify that my aggregate exposure to this borrower across all P2P platforms does not exceed ₹50,000 including this proposed commitment.
                </div>
              </label>

              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentAggregateCap(!consentAggregateCap)}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentAggregateCap ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-[11px] leading-relaxed">
                  <strong className="text-slate-900 dark:text-slate-100 block">
                    4. Aggregate Exposure Cap Certification (RBI Paragraph 26)
                  </strong>
                  I certify that my aggregate P2P exposure across all platforms does not exceed ₹50,00,000, and does not exceed ₹10,00,000 without a practicing CA net-worth certificate.
                </div>
              </label>
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="ghost" size="sm" onClick={() => setStep(3)} leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Back
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmCommitment}
                disabled={
                  loading ||
                  !consentModelA ||
                  !consentRiskDisclosure ||
                  !consentSingleBorrowerCap ||
                  !consentAggregateCap
                }
                rightIcon={<Lock className="w-3.5 h-3.5" />}
              >
                {loading ? 'Recording Commitment...' : `Confirm Commitment of ₹${formatRupees(amountRupees, false)}`}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 5: Confirmed Commitment & Financial Isolation Notice */}
        {step === 5 && confirmedCommitment && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/80 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                Commitment Confirmed Successfully
              </h3>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                Your Model A affirmative investment commitment for <strong className="font-mono">₹{formatRupees(amountRupees, false)}</strong> has been recorded in the platform audit ledger.
              </p>
            </div>

            {/* Audit Details Card */}
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Commitment UUID:</span>
                <span className="font-mono font-bold text-[11px] text-slate-800 dark:text-slate-200">
                  {confirmedCommitment.commitmentUuid || confirmedCommitment.id}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500">Status:</span>
                <Badge variant="success" size="sm" dot>COMMITTED</Badge>
              </div>
              {confirmedCommitment.consentHash && (
                <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Cryptographic Consent Hash:</span>
                    <button
                      type="button"
                      onClick={handleCopyHash}
                      className="text-[10px] text-brand-600 hover:underline flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedHash ? 'Copied!' : 'Copy Hash'}
                    </button>
                  </div>
                  <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[9px] text-slate-600 dark:text-slate-400 break-all select-all">
                    {confirmedCommitment.consentHash}
                  </div>
                </div>
              )}
            </div>

            {/* STRICT FINANCIAL ISOLATION NOTICE */}
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Sandbox Financial Isolation Notice:</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                Sandbox commitment record created. No money has been transferred, reserved, deposited, or disbursed. This is not a production loan or real-money investment.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="primary"
                size="sm"
                onClick={onClose}
              >
                Close & View Portfolio
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
