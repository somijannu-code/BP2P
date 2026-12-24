'use client';

// =============================================================================
// Bankscart loan details and the lender's own funding decision — Route: /lender/marketplace/[id]
// Phase 20; Phase 66 plain-language pass. Real data only (no default tenure or industry).
// Regulatory: RBI NBFC-P2P Master Directions 2025 paras 26, 28, 29, 40, 46 (Model A).
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { useLenderKycVerified } from '@/lib/client/use-lender-kyc';
import { PRICING_POLICY_NOTICE } from '@/lib/pricing/draft-pricing-policy';
import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { WatchlistProvider, WatchToggle } from '@/components/lender/MarketplaceSaved';
import {
  LenderPageHeader,
  RiskGradeBadge,
  ModelABanner,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  ShieldCheck,
  Coins,
  ArrowLeft,
  CheckCircle2,
  FileCheck2,
} from 'lucide-react';
import { LenderCommitmentWorkflowModal } from '@/components/lender/LenderCommitmentWorkflowModal';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { Money } from '@/components/ui/Money';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';
import { IncomeBasisNote } from '@/components/lender/IncomeBasisNote';
import { ListingInsightsPanels } from '@/components/lender/ListingInsightsPanels';
import { useI18n } from '@/lib/i18n/client';
import { LenderLoanTerms } from '@/components/lender/LenderLoanTerms';
import { InfoTooltip } from '@/components/ui/InfoTooltip';

export default function OpportunityDetailPage() {
  const { t, tp, tpv } = useI18n();
  const params = useParams();
  const id = params?.id as string;

  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any | null>(null);
  const kycVerified = useLenderKycVerified();
  const [error, setError] = useState<string | null>(null);
  const [isCommitModalOpen, setIsCommitModalOpen] = useState<boolean>(false);
  const [selectedPreset, setSelectedPreset] = useState<number | undefined>(undefined);
  const [insightsKey, setInsightsKey] = useState<number>(0);

  const fetchDetailsRequest = useCallback(() => {
    fetch(`/api/v1/marketplace/listings/${id}`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Opportunity not found or access restricted.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw apiError(payload, "Couldn't load this loan. Please try again.");
        setData(payload);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [id]);
  const fetchDetails = () => {
    setLoading(true);
    setError(null);
    return fetchDetailsRequest();
  };

  useEffect(() => {
    if (id) fetchDetailsRequest();
  }, [id, fetchDetailsRequest]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-16 bkc-skeleton rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="h-64 bkc-skeleton rounded-xl md:col-span-2" />
          <div className="h-64 bkc-skeleton rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <LenderErrorState
        title={t('l.listing.loadError')}
        message={error || 'This loan may have closed or been removed.'}
        onRetry={fetchDetails}
      />
    );
  }

  const opp = data.opportunity || data.listing || {};
  const pricing = data.pricing || {};
  const kfs = data.kfs || {};

  const targetPrincipal = Number(opp.targetPrincipalPaise || 0) / 100;
  const fundedPrincipal = Number(opp.fundedPrincipalPaise || 0) / 100;
  const remainingPrincipal = Number(opp.remainingPrincipalPaise ?? opp.targetPrincipalPaise ?? 0) / 100;
  const interestRate = Number(opp.interestRateBps || 0) / 100;
  const tenureMonths = Number(opp.tenureMonths || 0);
  const purpose = opp.purposeCategory ? humanizeCode(opp.purposeCategory) : 'Loan';
  const monthlyEmi = Number(pricing.monthlyEmiPaise || 0) / 100;
  const totalRepayment = Number(pricing.totalRepaymentPaise || 0) / 100;
  const fundingPercent =
    typeof opp.fundingPercentage === 'number'
      ? opp.fundingPercentage
      : targetPrincipal > 0
      ? (fundedPrincipal / targetPrincipal) * 100
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <LenderPageHeader
        title={`${tp(purpose)} · ${opp.anonymizedBorrowerCode || tpv('loan {id}', { id: opp.id })}`}
        badge={
          <span className="inline-flex items-center gap-2">
            <RiskGradeBadge grade={opp.riskGrade || ''} />
            <InfoTooltip label={tp('Learn more')} title={tp('Model A · You pick every loan')}>
              <p>{t('l.listing.description')}</p>
            </InfoTooltip>
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <WatchlistProvider><WatchToggle listingId={String(opp.id)} /></WatchlistProvider>
            <Link
              href="/lender/marketplace"
              className="flex items-center gap-1.5 rounded-lg border border-rule bg-white px-3 py-2 text-sm font-medium text-ink-soft hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> {tp('All loans')}
            </Link>
          </div>
        }
        breadcrumbs={[
          { label: tp('Browse loans'), href: '/lender/marketplace' },
          { label: `Loan ${opp.id}` },
        ]}
      />

      <ModelABanner />

      {/* Main Grid: Details + Commitment Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 cols): Loan terms & Borrower Profile */}
        <div className="lg:col-span-2 space-y-6">
          {/* Commercial & Key Fact Statement (KFS) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="text-lg font-semibold text-ink dark:text-white flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-brand-600" aria-hidden="true" />
              {tp('Key facts')}
            </h2>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
              <div className="p-3 rounded-lg bg-paper dark:bg-slate-800/60 border border-rule dark:border-slate-800">
                <span className="text-xs font-medium text-ink-muted block">{tp('Loan amount')}</span>
                <Money rupees={targetPrincipal} size="md" />
              </div>
              <div className="p-3 rounded-lg bg-paper dark:bg-slate-800/60 border border-rule dark:border-slate-800">
                <span className="text-xs font-medium text-ink-muted block">{tp('Interest')}</span>
                <span className="money text-lg text-credit">{interestRate.toFixed(2)}{tp('% a year')}</span>
                <span className="text-xs text-ink-muted block">{PRICING_POLICY_NOTICE}</span>
              </div>
              <div className="p-3 rounded-lg bg-paper dark:bg-slate-800/60 border border-rule dark:border-slate-800">
                <span className="text-xs font-medium text-ink-muted block">{tp('Length')}</span>
                <span className="money text-lg text-ink dark:text-white">{tenureMonths > 0 ? `${tenureMonths} months` : 'Not available'}</span>
              </div>
              <div className="p-3 rounded-lg bg-paper dark:bg-slate-800/60 border border-rule dark:border-slate-800">
                <span className="text-xs font-medium text-ink-muted block">{tp("Borrower's EMI")}</span>
                <span className="money text-lg text-ink dark:text-white">
                  {monthlyEmi > 0 ? `${formatInr(monthlyEmi)}` : kfs.monthlyEMI || 'Not available'}
                </span>
              </div>
            </div>

            <dl className="pt-3 border-t border-rule dark:border-slate-800 space-y-2 text-sm text-ink-soft dark:text-slate-400">
              <div className="flex justify-between py-1">
                <dt>{tp("How it's repaid")}</dt>
                <dd className="font-semibold text-ink dark:text-slate-200">{tp('Monthly EMIs on a reducing balance')}</dd>
              </div>
              <div className="flex justify-between py-1">
                <dt>{tp('Total the borrower repays')}</dt>
                <dd className="font-semibold text-ink dark:text-slate-200">
                  {totalRepayment > 0 ? `${formatInr(totalRepayment)}` : kfs.totalRepaymentAmount || 'Not available'}
                </dd>
              </div>
              <div className="flex justify-between py-1">
                <dt>{tp("Borrower's yearly cost, including fees (APR)")}</dt>
                <dd className="font-semibold text-ink dark:text-slate-200">
                  {pricing.effectiveAnnualizedCostPercent || kfs.annualPercentageRate || 'Not available'}
                </dd>
              </div>
              <div className="flex justify-between py-1">
                <dt>{tp('Most you can lend to one borrower')}</dt>
                <dd className="font-semibold text-ink dark:text-slate-200">{tp('₹50,000 across all P2P platforms')}</dd>
              </div>
            </dl>
          </div>

          <LenderLoanTerms interestRateBps={Number(opp.interestRateBps || 0)} tenureMonths={tenureMonths} />

          {/* Anonymized Borrower Assessment & Underwriting */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-credit" aria-hidden="true" />
                {tp('About the borrower')}
              </h2>
              <span className="text-sm text-ink-muted">
                {tp('Code')} {opp.anonymizedBorrowerCode || `B-${opp.id}`}
              </span>
            </div>

            <p className="text-sm text-ink-muted leading-relaxed">
              The borrower&apos;s PAN, Aadhaar, contact details and address are kept private. {opp.scoreLabel || ''}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-3 rounded-lg border border-rule dark:border-slate-800 bg-paper dark:bg-slate-800/40">
                <span className="text-xs font-medium text-ink-muted block">{tp('Industry')}</span>
                <span className="text-sm font-semibold text-ink dark:text-slate-200">
                  {opp.borrowerIndustry ? tp(opp.borrowerIndustry) : tp('Not given')}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-rule dark:border-slate-800 bg-paper dark:bg-slate-800/40">
                <span className="text-xs font-medium text-ink-muted block">{tp('Income band and city')}</span>
                <span className="text-sm font-semibold text-ink dark:text-slate-200">
                  {opp.borrowerIncomeBracket || tp('Income not assessed')} · {opp.borrowerCityTier ? humanizeCode(opp.borrowerCityTier) : tp('City not given')}
                </span>
                {opp.borrowerIncomeBracket && <IncomeBasisNote basis={opp.borrowerIncomeBasis} />}
              </div>
              <div className="p-3 rounded-lg border border-rule dark:border-slate-800 bg-paper dark:bg-slate-800/40">
                <span className="text-xs font-medium text-ink-muted block">{tp('Our internal score')}</span>
                <span className="text-sm font-semibold text-ink dark:text-slate-200">
                  {opp.internalScore ?? 'Not assessed'}
                </span>
                <span className="block text-xs text-ink-muted">
                  {tp('Not a credit bureau score')}{opp.assessedAt ? tpv('; assessed {date}', { date: formatIndiaDate(opp.assessedAt) }) : ''}
                </span>
              </div>
            </div>
          </div>

          <ListingInsightsPanels listingId={id} refreshKey={insightsKey} />
        </div>

        {/* Right Column (1 col): Commitment Action Card */}
        <div className="space-y-6">
          <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div>
              <span className="text-sm font-medium text-ink-muted block mb-1">
                {tp('Funded so far')}
              </span>
              <Money rupees={fundedPrincipal} size="xl" />
              <p className="text-sm text-ink-muted mt-1">
                of {formatInr(targetPrincipal)} ({fundingPercent.toFixed(1)}%)
              </p>
            </div>

            <div className="w-full bg-slate-200 dark:bg-slate-700 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-brand-600 h-2.5 rounded-full transition-all duration-300"
                style={{ width: `${Math.min(fundingPercent, 100)}%` }}
              />
            </div>

            <dl className="p-3 rounded-lg bg-brand-50 dark:bg-brand-950/40 text-sm text-ink dark:text-brand-100 space-y-1">
              <div className="flex justify-between font-semibold">
                <dt>{tp('Still needed')}</dt>
                <dd>{formatInr(remainingPrincipal)}</dd>
              </div>
              <div className="flex justify-between text-ink-muted">
                <dt>{tp('Most you can lend to this borrower')}</dt>
                <dd>₹50,000</dd>
              </div>
            </dl>

            {kycVerified === false ? (
              <Link
                href="/lender/kyc"
                className="w-full py-3 rounded-xl text-base font-semibold border border-brand-600 text-brand-700 hover:bg-brand-50 flex items-center justify-center"
              >
                {tp("Finish your identity check to fund loans")}
              </Link>
            ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-2">
                {[500, 1000, 5000].map((chip) => {
                  const disabled = remainingPrincipal > 0 && chip > remainingPrincipal;
                  return (
                    <button
                      key={chip}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setSelectedPreset(chip);
                        setIsCommitModalOpen(true);
                      }}
                      className="flex-1 min-w-[76px] rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-3 py-2.5 text-sm font-semibold text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)] disabled:opacity-40 bkc-touch-target"
                    >
                      {formatInr(chip)}
                    </button>
                  );
                })}
              </div>
              <button type="button"
                onClick={() => {
                  setSelectedPreset(undefined);
                  setIsCommitModalOpen(true);
                }}
                className="w-full py-3 rounded-xl text-base font-semibold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] flex items-center justify-center gap-2 bkc-touch-target"
              >
                <Coins className="w-4 h-4" aria-hidden="true" />
                {tp('Lend')}
              </button>
            </div>
            )}

            <ul className="text-sm text-ink-muted space-y-1">
              <li className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-credit" aria-hidden="true" /> {tp('You choose the amount and confirm it yourself')}
              </li>
              <li className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-credit" aria-hidden="true" /> {tp('You and the borrower both sign the agreement')}
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Commitment Workflow Modal */}
      {isCommitModalOpen && (
        <LenderCommitmentWorkflowModal
          isOpen={isCommitModalOpen}
          onClose={() => {
            setIsCommitModalOpen(false);
            setSelectedPreset(undefined);
          }}
          initialAmountRupees={selectedPreset}
          listing={{
            ...opp,
            targetPrincipalAmount: targetPrincipal,
            remainingPrincipalAmount: remainingPrincipal,
            interestRatePercent: interestRate,
          }}
          onCommitmentSuccess={() => {
            // Keep the window open on its "Done" step; just refresh funding progress behind it.
            fetchDetails();
            setInsightsKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}
