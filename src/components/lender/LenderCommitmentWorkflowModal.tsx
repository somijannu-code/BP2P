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
      setError('Please read and tick every declaration to continue.');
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
      title="Fund this loan"
      description={`Step ${step} of 5 · You choose this loan and the amount yourself`}
      maxWidth="2xl"
    >
      <div className="space-y-4 text-sm">
        {/* Step Indicator */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          {[
            { num: 1, title: 'Loan' },
            { num: 2, title: 'Amount' },
            { num: 3, title: 'Returns' },
            { num: 4, title: 'Declarations' },
            { num: 5, title: 'Done' },
          ].map((s) => (
            <div key={s.num} className="flex items-center gap-1.5" aria-current={step === s.num ? 'step' : undefined}>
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
                className={`hidden sm:inline text-xs font-medium ${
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
          <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-2">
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
                  <span className="text-xs text-ink-muted font-medium block">Loan code</span>
                  <span className="text-sm font-semibold text-ink dark:text-slate-100">{borrowerCode}</span>
                </div>
                <Badge variant="success" size="sm" dot>Open for funding</Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-xs text-ink-muted block">Loan amount</span>
                  <span className="money text-ink dark:text-slate-200">₹{formatRupees(targetPrincipal, false)}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Still needed</span>
                  <span className="money text-credit">₹{formatRupees(remainingPrincipal, false)}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Length</span>
                  <span className="money text-ink dark:text-slate-200">{tenureMonths} months</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">Interest</span>
                  <span className="money text-brand-700 dark:text-brand-400">{interestRate}% a year</span>
                </div>
              </div>
            </div>

            {/* Model A Statutory Protection Notice */}
            <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900/50 text-ink dark:text-brand-100 text-sm space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="w-4 h-4 text-brand-600" aria-hidden="true" />
                <span>You choose this loan yourself</span>
              </div>
              <p className="leading-relaxed text-ink-soft dark:text-brand-200">
                Bankscart only lets you pick loans one by one. Nothing is invested for you automatically, and money is never
                pooled across loans (RBI NBFC-P2P Directions 2025, para 34).
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStep(2)}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                Next: choose an amount
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: Commitment Amount Entry */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="commit-amount" className="block text-sm font-semibold text-ink dark:text-slate-300">
                How much do you want to lend? (₹)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-400 font-bold">₹</span>
                <input
                  id="commit-amount"
                  aria-describedby="commit-amount-help"
                  type="number"
                  min="100"
                  max="50000"
                  step="100"
                  value={amountRupees}
                  onChange={(e) => {
                    setAmountRupees(Number(e.target.value));
                    setError(null);
                  }}
                  className="money w-full pl-8 pr-4 py-2 bg-white dark:bg-slate-900 border border-rule dark:border-slate-700 rounded-lg text-lg text-ink dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <span id="commit-amount-help" className="text-sm text-ink-muted">
                Minimum ₹100. Up to ₹50,000 per borrower across all P2P platforms (RBI para 28).
              </span>
            </div>

            {/* Quick Amount Chips */}
            <div className="space-y-1.5">
              <span className="text-sm font-medium text-ink-muted">Quick amounts</span>
              <div className="flex flex-wrap gap-2">
                {[1000, 5000, 10000, 25000, 50000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setAmountRupees(amt);
                      setError(null);
                    }}
                    aria-pressed={amountRupees === amt}
                    className={`px-2.5 py-1 rounded-md text-sm font-medium transition-colors ${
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
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-muted">Your amount against the ₹50,000 per-borrower limit</span>
                <span className="font-semibold text-ink dark:text-slate-200">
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
                <p role="alert" className="text-sm text-rose-600 font-medium">
                  That&apos;s more than ₹50,000, the most you can lend to one borrower across all P2P platforms.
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
                {loading ? 'Checking your limits…' : 'See expected returns'}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: Transparent Calculations & Indicative Yield */}
        {step === 3 && previewData && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-ink dark:text-slate-200">
                  Expected returns
                </span>
                <Badge variant="info" size="sm">Estimate only</Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-xs text-ink-muted block">You lend</span>
                  <span className="money text-ink dark:text-slate-100">
                    ₹{formatRupees(amountRupees, false)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-xs text-ink-muted block">Interest rate</span>
                  <span className="money text-brand-700 dark:text-brand-400">
                    {previewData.indicativeAnnualRatePercent}% a year
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-xs text-ink-muted block">Expected interest</span>
                  <span className="money text-credit">
                    ₹{formatRupees(Number(previewData.indicativeTotalInterestPaise) / 100, false)}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <span className="text-xs text-ink-muted block">Expected total back</span>
                  <span className="money text-ink dark:text-slate-100">
                    ₹{formatRupees(Number(previewData.indicativeTotalReceivablePaise) / 100, false)}
                  </span>
                </div>
              </div>

              <div className="p-2 rounded bg-slate-100 dark:bg-slate-800/80 flex justify-between items-center">
                <span className="text-ink-muted">Expected monthly instalment</span>
                <span className="money text-ink dark:text-slate-200">
                  ₹{formatRupees(Number(previewData.indicativeMonthlyEmiPaise) / 100, false)} / month
                </span>
              </div>
            </div>

            {/* Mandatory Disclaimers Alert */}
            <div className="p-3 rounded-lg bg-caution-soft border border-caution/30 text-ink dark:text-amber-300 leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4 text-caution shrink-0" aria-hidden="true" />
                <span>Returns are not guaranteed (RBI para 46)</span>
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
                Next: read the declarations
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: Model A Statutory Disclosures & Affirmative Consents */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="p-3 bg-paper dark:bg-slate-900/60 border border-rule dark:border-slate-800 rounded-lg text-ink-soft dark:text-slate-400">
              <span className="font-semibold text-ink dark:text-slate-100 block mb-1">
                Read and accept each declaration
              </span>
              Under RBI Master Direction – NBFC-P2P Directions, 2025, you must accept each statement below yourself before your
              commitment is recorded. None of them are ticked for you.
            </div>

            {/* Un-prechecked Checkboxes */}
            <div className="space-y-3">
              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentModelA(!consentModelA)}
                role="checkbox"
                aria-checked={consentModelA}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setConsentModelA(!consentModelA);
                  }
                }}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentModelA ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-sm leading-relaxed">
                  <strong className="text-ink dark:text-slate-100 block">
                    1. Model A Explicit Affirmative Selection (RBI Paragraph 34)
                  </strong>
                  I confirm that I have independently reviewed and affirmatively selected this specific individual borrower opportunity. I understand that automated portfolio pooling, auto-invest sweeps, and blind allocation are strictly prohibited.
                </div>
              </label>

              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentRiskDisclosure(!consentRiskDisclosure)}
                role="checkbox"
                aria-checked={consentRiskDisclosure}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setConsentRiskDisclosure(!consentRiskDisclosure);
                  }
                }}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentRiskDisclosure ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-sm leading-relaxed">
                  <strong className="text-ink dark:text-slate-100 block">
                    2. Statutory Risk & Zero Guarantee Disclosure (RBI Paragraph 46)
                  </strong>
                  I acknowledge that peer-to-peer lending does not provide an assured return product and involves the risk of total loss of principal. Bankscart does NOT assure or guarantee return of principal or interest.
                </div>
              </label>

              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentSingleBorrowerCap(!consentSingleBorrowerCap)}
                role="checkbox"
                aria-checked={consentSingleBorrowerCap}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setConsentSingleBorrowerCap(!consentSingleBorrowerCap);
                  }
                }}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentSingleBorrowerCap ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-sm leading-relaxed">
                  <strong className="text-ink dark:text-slate-100 block">
                    3. Single-Borrower Exposure Cap Certification (RBI Paragraph 28)
                  </strong>
                  I certify that my aggregate exposure to this borrower across all P2P platforms does not exceed ₹50,000 including this proposed commitment.
                </div>
              </label>

              <label 
                className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/40 cursor-pointer transition-colors"
                onClick={() => setConsentAggregateCap(!consentAggregateCap)}
                role="checkbox"
                aria-checked={consentAggregateCap}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    setConsentAggregateCap(!consentAggregateCap);
                  }
                }}
              >
                <div className="mt-0.5 text-brand-600">
                  {consentAggregateCap ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </div>
                <div className="text-sm leading-relaxed">
                  <strong className="text-ink dark:text-slate-100 block">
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
                {loading ? 'Recording your commitment…' : `Commit ₹${formatRupees(amountRupees, false)}`}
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
              <h3 className="text-base font-semibold text-emerald-900 dark:text-emerald-200">
                Commitment recorded
              </h3>
              <p className="text-emerald-800 dark:text-emerald-300">
                You committed <strong className="money">₹{formatRupees(amountRupees, false)}</strong> to this loan. It&apos;s saved in
                the platform&apos;s audit record.
              </p>
            </div>

            {/* Audit Details Card */}
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-ink-muted">Commitment ID</span>
                <span className="font-mono font-bold text-xs text-slate-800 dark:text-slate-200">
                  {confirmedCommitment.commitmentUuid || confirmedCommitment.id}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-ink-muted">Status</span>
                <Badge variant="success" size="sm" dot>Committed</Badge>
              </div>
              {confirmedCommitment.consentHash && (
                <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between items-center">
                    <span className="text-ink-muted">Record of your declarations (hash)</span>
                    <button
                      type="button"
                      onClick={handleCopyHash}
                      className="text-xs text-brand-600 hover:underline flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedHash ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="p-1.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-xs text-slate-600 dark:text-slate-400 break-all select-all">
                    {confirmedCommitment.consentHash}
                  </div>
                </div>
              )}
            </div>

            {/* STRICT FINANCIAL ISOLATION NOTICE */}
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                <span>Sandbox: no money has moved</span>
              </div>
              <p className="leading-relaxed">
                Sandbox commitment record created. No money has been transferred, reserved, deposited, or disbursed. This is not a production loan or real-money investment.
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="primary"
                size="sm"
                onClick={onClose}
              >
                Close
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
