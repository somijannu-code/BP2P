'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

import React, { useState } from 'react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Amount } from '@/components/ui/Amount';
import { SuccessIllustration } from '@/components/ui/Illustrations';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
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
  AlertCircle,
  Copy,
  ExternalLink
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { AgreeToTerms, TermsLink } from '@/components/ui/TermsConsent';
import { formatInr } from '@/lib/ui/format';

export interface LenderCommitmentWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  listing: any;
  initialAmountRupees?: number;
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
  initialAmountRupees,
  onCommitmentSuccess,
}: LenderCommitmentWorkflowModalProps) {
  const { tp, tpv } = useI18n();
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
      const preferred =
        typeof initialAmountRupees === 'number' && initialAmountRupees >= 100
          ? initialAmountRupees
          : 10000;
      const cap = remaining > 0 ? Math.min(50000, remaining) : 50000;
      setAmountRupees(Math.max(100, Math.min(preferred, cap)));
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
        throw apiError(draftJson, 'Failed to initiate investment commitment draft.');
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
        throw apiError(confirmJson, 'Failed to confirm investment commitment.');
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
    const hash = confirmedCommitment?.consentHash;
    if (!hash || typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    navigator.clipboard
      .writeText(hash)
      .then(() => {
        setCopiedHash(true);
        setTimeout(() => setCopiedHash(false), 2000);
      })
      .catch(() => {
        // Clipboard permission denied or unavailable; hash remains selectable below.
      });
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title={tp('Fund this loan')}
      description={tpv('Step {step} of 5 · You choose this loan and the amount yourself', { step })}
      maxWidth="2xl"
    >
      <div className="space-y-4 text-sm">
        {/* Step Indicator */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
          {[
            { num: 1, title: tp('Loan') },
            { num: 2, title: tp('Amount') },
            { num: 3, title: tp('Returns') },
            { num: 4, title: tp('Agree') },
            { num: 5, title: tp('Done') },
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
                  <span className="text-xs text-ink-muted font-medium block">{tp('Loan code')}</span>
                  <span className="text-sm font-semibold text-ink dark:text-slate-100">{borrowerCode}</span>
                </div>
                <Badge variant="success" size="sm" dot>{tp('Open for funding')}</Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <span className="text-xs text-ink-muted block">{tp('Loan amount')}</span>
                  <span className="money text-ink dark:text-slate-200">{formatInr(targetPrincipal)}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">{tp('Still needed')}</span>
                  <span className="money text-credit">{formatInr(remainingPrincipal)}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">{tp('Length')}</span>
                  <span className="money text-ink dark:text-slate-200">{tenureMonths} {tp('months')}</span>
                </div>
                <div>
                  <span className="text-xs text-ink-muted block">{tp('Interest')}</span>
                  <span className="money text-brand-700 dark:text-brand-400">{interestRate}{tp('% a year')}</span>
                </div>
              </div>
            </div>

            {/* Model A Statutory Protection Notice */}
            <div className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/30 border border-brand-200 dark:border-brand-900/50 text-ink dark:text-brand-100 text-sm space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className="w-4 h-4 text-brand-600" aria-hidden="true" />
                <span>{tp('You choose this loan yourself')}</span>
              </div>
              <p className="leading-relaxed text-ink-soft dark:text-brand-200">
                {tp('Nothing is invested for you automatically, and money is never pooled across loans.')}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <a
                href={`/lender/marketplace/${listing.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--bkc-primary)] hover:underline"
              >
                <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                {tp('Key facts & loan details')}
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <Button
                variant="gradient"
                size="sm"
                onClick={() => setStep(2)}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                {tp("Next: choose an amount")}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: Commitment Amount Entry */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="commit-amount" className="block text-sm font-semibold text-ink dark:text-slate-300">
                {tp("How much do you want to lend? (₹)")}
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
                {tp('Minimum ₹100. Up to ₹50,000 per borrower across all P2P platforms.')}
              </span>
            </div>

            {/* Pill Quick Amount Chips */}
            <div className="space-y-2">
              <span className="text-xs font-semibold text-[var(--bkc-muted)]">{tp('Quick amounts')}</span>
              <div className="flex flex-wrap gap-2">
                {[500, 1000, 5000].map((amt) => {
                  const disabled = remainingPrincipal > 0 && amt > remainingPrincipal;
                  return (
                    <button
                      key={amt}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setAmountRupees(amt);
                        setError(null);
                      }}
                      aria-pressed={amountRupees === amt}
                      className={`rounded-full px-4 py-2 text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${
                        amountRupees === amt
                          ? 'bg-[var(--bkc-primary)] text-white shadow-[0_2px_10px_rgba(11,99,128,0.28)]'
                          : 'border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)]/50 hover:bg-[var(--bkc-primary-soft)]'
                      }`}
                    >
                      {formatInr(amt)}
                    </button>
                  );
                })}
                <span className="inline-flex items-center rounded-full border border-dashed border-[var(--bkc-rule-strong)] px-3.5 py-2 text-xs font-medium text-[var(--bkc-muted)]">
                  {tp('Or enter custom above')}
                </span>
              </div>
            </div>

            {/* Real-time Limits Feedback Card */}
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between text-xs">
                <span className="text-ink-muted">{tp('Your amount against the ₹50,000 per-borrower limit')}</span>
                <span className="font-semibold text-ink dark:text-slate-200">
                  {formatInr(amountRupees)} / ₹50,000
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
                {tp('Back')}
              </Button>
              <Button
                variant="gradient"
                size="sm"
                onClick={handleFetchPreview}
                disabled={loading || amountRupees <= 0 || amountRupees > 50000}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                {loading ? tp('Checking your limits…') : tp('Check limits & preview')}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 3: Transparent Calculations & Indicative Yield */}
        {step === 3 && previewData && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--bkc-ink)]">
                  {tp('Indicative schedule (not guaranteed)')}
                </span>
                <Badge variant="info" size="sm">{tp('Estimate only')}</Badge>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[var(--bkc-rule)]">
                <div className="p-2.5 rounded-xl bg-[var(--bkc-surface)] border border-[var(--bkc-rule)]">
                  <span className="text-xs text-[var(--bkc-muted)] block">{tp('You lend')}</span>
                  <Amount rupees={amountRupees} size="sm" />
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bkc-surface)] border border-[var(--bkc-rule)]">
                  <span className="text-xs text-[var(--bkc-muted)] block">{tp('Contractual rate')}</span>
                  <span className="bkc-money text-sm font-bold text-[var(--bkc-primary)]">
                    {previewData.indicativeAnnualRatePercent}{tp('% a year')}
                  </span>
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bkc-surface)] border border-[var(--bkc-rule)]">
                  <span className="text-xs text-[var(--bkc-muted)] block">{tp('Scheduled interest')}</span>
                  <Amount paise={previewData.indicativeTotalInterestPaise} size="sm" tone="credit" />
                </div>
                <div className="p-2.5 rounded-xl bg-[var(--bkc-surface)] border border-[var(--bkc-rule)]">
                  <span className="text-xs text-[var(--bkc-muted)] block">{tp('Scheduled total')}</span>
                  <Amount paise={previewData.indicativeTotalReceivablePaise} size="sm" />
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--bkc-surface-alt)] flex justify-between items-center">
                <span className="text-[var(--bkc-muted)]">{tp('Scheduled monthly instalment')}</span>
                <span className="bkc-money font-semibold text-[var(--bkc-ink)]">
                  {formatInr(Number(previewData.indicativeMonthlyEmiPaise) / 100)} {tp('/ month')}
                </span>
              </div>
              <p className="text-xs text-[var(--bkc-muted)]">
                {tp('P2P lending carries risk, including loss of principal.')}
              </p>
            </div>

            {/* Mandatory Disclaimers Alert */}
            <div className="p-3 rounded-lg bg-caution-soft border border-caution/30 text-ink dark:text-amber-300 leading-relaxed space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4 text-caution shrink-0" aria-hidden="true" />
                <span>{tp('Returns are not guaranteed')}</span>
              </div>
              <div>
                These figures are estimates. If the borrower doesn&apos;t repay, you can lose some or all of your money.{' '}
                {previewData.simulationDisclaimer && (
                  <TermsLink label={tp('Read the full notice')} title={tp('About these estimates')}>
                    <p>{previewData.simulationDisclaimer}</p>
                  </TermsLink>
                )}
              </div>
            </div>

            <div className="flex justify-between items-center pt-2">
              <Button variant="ghost" size="sm" onClick={() => setStep(2)} leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                {tp('Back')}
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setStep(4)}
                rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
              >
                {tp("Next: review and agree")}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: one consent covering the four lender declarations (full text in the popup) */}
        {step === 4 && (
          <div className="space-y-4">
            <AgreeToTerms
              checked={consentModelA && consentRiskDisclosure && consentSingleBorrowerCap && consentAggregateCap}
              onChange={(v) => {
                setConsentModelA(v);
                setConsentRiskDisclosure(v);
                setConsentSingleBorrowerCap(v);
                setConsentAggregateCap(v);
              }}
              linkLabel="lending terms"
              title={tp('Lending terms')}
              suffix="for this commitment."
            >
              <p><LegalPhrase text={"By agreeing, you confirm each of the following for this commitment. RBI NBFC-P2P Directions, 2025 require you to accept them yourself; nothing is ticked for you."} /></p>
              <h3>1. You chose this loan yourself (Model A, para 34)</h3>
              <p><LegalPhrase text={'I have independently reviewed and affirmatively selected this specific individual borrower. I understand that automated portfolio pooling, auto-invest and blind allocation are not allowed.'} /></p>
              <h3>2. Risk and no guarantee (para 46)</h3>
              <p><LegalPhrase text={'Peer-to-peer lending is not an assured-return product and I may lose all of my principal. Bankscart does not assure or guarantee return of principal or interest.'} /></p>
              <h3>3. Limit per borrower (para 28)</h3>
              <p><LegalPhrase text={'My total exposure to this borrower across all P2P platforms, including this commitment, does not exceed ₹50,000.'} /></p>
              <h3>4. Overall limit (para 26)</h3>
              <p><LegalPhrase text={'My total P2P exposure across all platforms does not exceed ₹50,00,000, and does not exceed ₹10,00,000 without a certificate from a practising Chartered Accountant confirming my net worth.'} /></p>
            </AgreeToTerms>

            <div className="flex justify-between items-center pt-2">
              <Button variant="ghost" size="sm" onClick={() => setStep(3)} leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                {tp('Back')}
              </Button>
              <Button
                variant="gradient"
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
                {loading ? tp('Recording your commitment…') : tpv('Commit {amount}', { amount: formatInr(amountRupees) })}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 5: Confirmed Commitment & Financial Isolation Notice */}
        {step === 5 && confirmedCommitment && (
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-[var(--bkc-credit-soft)] border border-[#b4e0cc] text-center space-y-2">
              <div className="flex justify-center">
                <SuccessIllustration size={120} />
              </div>
              <h3 className="text-lg font-bold text-[var(--bkc-credit)]">
                {tp('Commitment recorded')}
              </h3>
              <p className="text-sm text-[var(--bkc-ink)]">
                {tp('You committed')} <strong className="bkc-money">{formatInr(amountRupees)}</strong> {tp("to this loan. It's saved in the platform's audit record.")}
              </p>
            </div>

            {/* Audit Details Card */}
            <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-ink-muted">{tp('Commitment ID')}</span>
                <span className="font-mono font-bold text-xs text-slate-800 dark:text-slate-200">
                  {confirmedCommitment.commitmentUuid || confirmedCommitment.id}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-ink-muted">{tp('Status')}</span>
                <Badge variant="success" size="sm" dot>{tp('Committed')}</Badge>
              </div>
              {confirmedCommitment.consentHash && (
                <div className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between items-center">
                    <span className="text-ink-muted">{tp('Record of your agreement')}</span>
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
                <span>{tp('Sandbox: no money has moved')}</span>
              </div>
              <p className="leading-relaxed">
                {tp('This is a test commitment. No money was transferred or reserved.')}
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <Button
                variant="primary"
                size="sm"
                onClick={onClose}
              >
                {tp("Close")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
