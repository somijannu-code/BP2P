'use client';
import { apiError } from '@/lib/client/api-error';
import { formatInr } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Borrower Offers & Marketplace Listings Page
// Phase 19: Complete Borrower Portal Modernization
// Model A: each lender chooses individually; this page shows their commitments to the borrower's listing.
// =============================================================================

import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  BorrowerPageHeader,
  BorrowerStatCard,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  TrendingUp,
  Percent,
  CheckCircle2,
  Clock,
  ShieldCheck,
  FileText,
  Users,
  ArrowRight,
  ExternalLink,
  RefreshCw,
  Award,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface MarketplaceOfferItem {
  // Shape returned by GET /api/v1/borrower/offers
  loanRequestId: string;
  referenceNumber?: string;
  requestedAmountPaise: string;
  requestedTenureMonths: number;
  purpose: string;
  requestStatus?: string;
  listingReference?: string | null;
  listingStatus?: string | null;
  fundingProgressPercent: number;
  committedAmountPaise: string;
  lenderCount: number;
  formationReady: boolean;
  readinessStatus?: string;
  agreement: { id: string; agreementNumber: string; status: string } | null;
}

export default function BorrowerOffersPage() {
  const { tp } = useI18n();
  const [offers, setOffers] = useState<MarketplaceOfferItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchOffersRequest = (isRefresh = false) => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/borrower/offers', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to fetch marketplace listings.');
      }
      // Only requests lenders can see (or have funded) belong on this page.
      const all: any[] = Array.isArray(data.offers) ? data.offers : [];
      setOffers(all.filter((o) => o.listingStatus && ['ACTIVE', 'PAUSED', 'FULLY_FUNDED'].includes(o.listingStatus)));
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err));
    })
      .finally(() => {
      setLoading(false);
      setRefreshing(false);
    });
  };
  const fetchOffers = (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    return fetchOffersRequest(isRefresh);
  };

  useEffect(() => {
    fetchOffersRequest();
  }, []);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('Lender commitments')}
        description={tp('See how much lenders have committed to each of your listed requests.')}
        actions={
          <button type="button"
            onClick={() => fetchOffers(true)}
            disabled={refreshing || loading}
            aria-label={tp('Refresh commitments')}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[var(--bkc-primary)]' : ''}`} />
          </button>
        }
      />

      {error && <ErrorState title={tp('We couldn\'t load lender commitments')} message={error} onRetry={() => fetchOffers(false)} />}

      <RulesDisclosure title={tp('How funding works')}>
        <p>
          {tp("Each lender reviews your request and decides for themselves whether to commit money to it. Nobody is matched to your loan automatically and lenders' money is never pooled.")}
        </p>
        <p>{tp('When commitments reach 100% of your request, we confirm the loan is ready and send you the loan agreement to sign.')}</p>
      </RulesDisclosure>

      {loading ? (
        <div aria-busy="true" className="p-12 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
          <p className="text-xs font-semibold">{tp('Loading lender commitments…')}</p>
        </div>
      ) : offers.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <TrendingUp className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-ink dark:text-slate-200">{tp('None of your requests is open to lenders yet')}</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {tp('Once your application is approved, it is shown to lenders and their commitments appear here.')}
          </p>
          <div className="mt-4">
            <Link
              href="/borrower/apply"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] transition-colors shadow-xs"
            >
              <span>{tp('Apply for a loan')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {offers.map((offer) => {
            const requestedRupees = Number(offer.requestedAmountPaise) / 100;
            const fundedRupees = Number(offer.committedAmountPaise || 0) / 100;
            const progressPercent = Math.min(100, Number(offer.fundingProgressPercent || 0));
            const isFullyFunded = progressPercent >= 100 || offer.formationReady || offer.listingStatus === 'FULLY_FUNDED';

            return (
              <div
                key={offer.loanRequestId}
                className="p-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <span className="text-xs font-semibold text-slate-500">
                      {tp('Listing')} {offer.listingReference || offer.referenceNumber}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                      {offer.purpose}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        isFullyFunded
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-300'
                      }`}
                    >
                      {isFullyFunded ? 'Fully funded' : 'Funding in progress'}
                    </span>
                  </div>
                </div>

                {/* Progress Bar & Commitment Metrics */}
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold">
                    <span className="text-slate-700 dark:text-slate-300">
                      {tp('Funded:')} {formatInr(fundedRupees)} of {formatInr(requestedRupees)}
                    </span>
                    <span className="text-[var(--bkc-primary)] dark:text-brand-400">{progressPercent}%</span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${
                        isFullyFunded ? 'bg-emerald-500' : 'bg-[var(--bkc-primary)]'
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {offer.lenderCount || 0} {Number(offer.lenderCount) === 1 ? 'lender has' : 'lenders have'} {tp('committed')}
                    </span>
                    <span>{offer.requestedTenureMonths} {tp('months')}</span>
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="text-slate-500 text-xs">
                    {offer.agreement
                      ? tp('Your loan agreement is ready. Sign it to receive the money.')
                      : isFullyFunded
                      ? tp("Fully funded. We're preparing your loan agreement.")
                      : tp('Open to lenders. They are reviewing your request.')}
                  </div>

                  {offer.agreement ? (
                    <Link
                      href="/borrower/agreements"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
                    >
                      <span>{tp('Review and sign agreement')}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  ) : (
                    <Link
                      href={`/borrower/applications/${offer.loanRequestId}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 transition-colors"
                    >
                      <span>{tp('View application')}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
