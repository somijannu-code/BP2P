'use client';

// =============================================================================
// Bankscart Marketplace Single Listing Details & Explicit Commitment View
// Route: /lender/marketplace/[id]
// Phase 20: Complete Lender Portal Modernization
// Regulatory: RBI NBFC-P2P Master Directions 2025 Paragraphs 26, 28, 29, 40, 46
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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
import { formatRupees } from '@/lib/utils';
import { LenderCommitmentWorkflowModal } from '@/components/lender/LenderCommitmentWorkflowModal';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function OpportunityDetailPage() {
  const params = useParams();
  const id = params?.id as string;

  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isCommitModalOpen, setIsCommitModalOpen] = useState<boolean>(false);

  const fetchDetailsRequest = useCallback(() => {
    fetch(`/api/v1/marketplace/listings/${id}`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Opportunity not found or access restricted.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw new Error(payload.error || 'Failed to load opportunity');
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
      <div className="space-y-6 animate-pulse">
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl md:col-span-2" />
          <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <LenderErrorState
        title="Failed to load opportunity"
        message={error || 'Unable to retrieve opportunity details.'}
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
  const tenureMonths = Number(opp.tenureMonths || 24);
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
        title={`Loan Opportunity #${opp.anonymizedBorrowerCode || opp.id}`}
        description={`${opp.purposeCategory || 'Personal Loan'} • Explicit selection under RBI NBFC-P2P Directions 2025 Model A.`}
        badge={<RiskGradeBadge grade={opp.riskGrade || ''} />}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/lender/marketplace"
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Marketplace
            </Link>
            <button
              onClick={() => setIsCommitModalOpen(true)}
              className="px-4 py-2 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs"
            >
              Commit Funds →
            </button>
          </div>
        }
        breadcrumbs={[
          { label: 'Marketplace', href: '/lender/marketplace' },
          { label: `Opportunity #${opp.id}` },
        ]}
      />

      <ModelABanner />

      {/* Main Grid: Details + Commitment Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (2 cols): Loan terms & Borrower Profile */}
        <div className="lg:col-span-2 space-y-6">
          {/* Commercial & Key Fact Statement (KFS) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-indigo-600" />
              Key Fact Statement (KFS) & Pricing Terms
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Target Loan</span>
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {formatRupees(targetPrincipal)}
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Contractual Rate</span>
                <span className="text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {interestRate.toFixed(2)}% p.a.
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Tenure</span>
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {tenureMonths} Months
                </span>
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Borrower EMI</span>
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {monthlyEmi > 0 ? formatRupees(monthlyEmi) : kfs.monthlyEMI || 'Calculated'}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex justify-between py-1">
                <span>Repayment Frequency</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">Monthly Reducing Balance</span>
              </div>
              <div className="flex justify-between py-1">
                <span>Total Contractual Repayment</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {totalRepayment > 0 ? formatRupees(totalRepayment) : kfs.totalRepaymentAmount || 'Calculated'}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span>Effective APR (Including Facilitation Fees)</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {pricing.effectiveAnnualizedCostPercent || kfs.annualPercentageRate || 'Per KFS'}
                </span>
              </div>
              <div className="flex justify-between py-1">
                <span>Statutory Single Borrower Limit (RBI Para 28)</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">Max ₹50,000 per lender</span>
              </div>
            </div>
          </div>

          {/* Anonymized Borrower Assessment & Underwriting */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                Borrower Disclosure & Risk Profile
              </h2>
              <span className="text-xs font-mono font-semibold text-slate-500">
                Code: {opp.anonymizedBorrowerCode || `B-${opp.id}`}
              </span>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              In accordance with RBI NBFC-P2P Master Directions 2025 Paragraph 46 and the Digital Personal Data Protection Act 2023, borrower personally identifiable information (PAN, Aadhaar, contact details, residence address) is redacted to protect consumer privacy. {opp.scoreLabel || ''}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
              <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Industry Segment</span>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {opp.borrowerIndustry || 'Verified Salaried / Services'}
                </span>
              </div>
              <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Income Band / City</span>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {opp.borrowerIncomeBracket || 'Income not assessed'} ({opp.borrowerCityTier || 'Not disclosed'})
                </span>
              </div>
              <div className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                <span className="text-[10px] font-bold text-slate-400 uppercase block">Internal Sandbox Score</span>
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  {opp.internalScore ?? 'Not assessed'} (Not Bureau Rating{opp.assessedAt ? `; assessed ${String(opp.assessedAt).slice(0, 10)}` : ''})
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column (1 col): Commitment Action Card */}
        <div className="space-y-6">
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xs">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400 block mb-1">
                Funding Progress
              </span>
              <div className="text-2xl font-bold text-slate-900 dark:text-white">
                {formatRupees(fundedPrincipal)}
              </div>
              <p className="text-xs text-slate-500 mt-1">
                of {formatRupees(targetPrincipal)} target ({fundingPercent.toFixed(1)}%)
              </p>
            </div>

            <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-indigo-600 h-2.5 rounded-full transition-all duration-300"
                style={{ width: `${Math.min(fundingPercent, 100)}%` }}
              />
            </div>

            <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-xs text-indigo-900 dark:text-indigo-200 space-y-1">
              <div className="flex justify-between font-semibold">
                <span>Available to Commit:</span>
                <span className="text-indigo-700 dark:text-indigo-300">{formatRupees(remainingPrincipal)}</span>
              </div>
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Single Lender Cap:</span>
                <span>₹50,000 (RBI Para 28)</span>
              </div>
            </div>

            <button
              onClick={() => setIsCommitModalOpen(true)}
              className="w-full py-3 rounded-xl text-sm font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-sm flex items-center justify-center gap-2"
            >
              <Coins className="w-4 h-4" />
              Make Explicit Commitment
            </button>

            <div className="text-[11px] text-slate-400 space-y-1">
              <p className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Model A: Explicit individual selection
              </p>
              <p className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Multi-party agreement acceptance required
              </p>
              <p className="flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Zero real money movement in sandbox
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Commitment Workflow Modal */}
      {isCommitModalOpen && (
        <LenderCommitmentWorkflowModal
          isOpen={isCommitModalOpen}
          onClose={() => setIsCommitModalOpen(false)}
          listing={{
            ...opp,
            targetPrincipalAmount: targetPrincipal,
            remainingPrincipalAmount: remainingPrincipal,
            interestRatePercent: interestRate,
          }}
          onCommitmentSuccess={() => {
            setIsCommitModalOpen(false);
            fetchDetails();
          }}
        />
      )}
    </div>
  );
}
