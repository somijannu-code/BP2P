'use client';

// =============================================================================
// Bankscart Borrower Offers & Marketplace Listings Page
// Phase 19: Complete Borrower Portal Modernization
// Model A: Explicit Individual Lender Allocations & Formation Readiness
// =============================================================================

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
  id: string | number;
  referenceNumber?: string;
  requestedAmountPaise: string;
  requestedTenureMonths: number;
  loanPurpose: string;
  status: string;
  createdAt: string;
  listingId?: string;
  listingReference?: string;
  fundedAmountPaise?: string;
  listingStatus?: string;
  minInterestRateBps?: number;
  maxInterestRateBps?: number;
  readinessStatus?: string;
  isFormationReady?: boolean;
  eligibleCommittedPaise?: string;
  commitmentProgressBps?: number;
  eligibleLenderCount?: number;
}

export default function BorrowerOffersPage() {
  const [offers, setOffers] = useState<MarketplaceOfferItem[]>([]);
  const [agreements, setAgreements] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchOffersRequest = (isRefresh = false) => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/borrower/offers', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to fetch marketplace listings.');
      }
      setOffers(data.loanRequests || []);
      setAgreements(data.agreements || []);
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
        title="Marketplace Listings & Investor Commitments"
        description="Monitor individual lender commitments under Model A manual marketplace operations. Zero pooling; lenders manually commit funds to your request."
        breadcrumbs={[{ label: 'Offers & Listings' }]}
        actions={
          <button
            onClick={() => fetchOffers(true)}
            disabled={refreshing || loading}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        }
      />

      {error && <ErrorState title="Failed to load offers" message={error} onRetry={() => fetchOffers(false)} />}

      {/* Model A Explainer Card */}
      <div className="p-4 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 rounded-xl text-xs space-y-1.5">
        <div className="flex items-center gap-2 font-bold text-blue-900 dark:text-blue-200">
          <ShieldCheck className="w-4 h-4 text-blue-600" />
          <span>Model A Decentralized Funding Transparency</span>
        </div>
        <p className="text-blue-800/90 dark:text-blue-300 leading-relaxed text-[11px]">
          Under Reserve Bank of India NBFC-P2P Directions, Bankscart enforces Model A (Manual Marketplace & Explicit Individual Lender Selection). Each lender individually reviews your loan profile and voluntarily pledges their capital. When commitments reach 100%, loan formation readiness is verified and a tri-party agreement is published for digital signature.
        </p>
      </div>

      {loading ? (
        <div className="p-12 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-blue-600 mb-2" />
          <p className="text-xs font-semibold">Retrieving marketplace listings & commitments...</p>
        </div>
      ) : offers.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <TrendingUp className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">No active marketplace listings</h4>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            You do not currently have any loan requests listed on the marketplace. Complete an application to list your requirement.
          </p>
          <div className="mt-4">
            <Link
              href="/borrower/apply"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors shadow-xs"
            >
              <span>Create New Loan Request</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {offers.map((offer) => {
            const requestedRupees = Number(offer.requestedAmountPaise) / 100;
            const fundedRupees = Number(offer.fundedAmountPaise || offer.eligibleCommittedPaise || 0) / 100;
            const progressPercent = Math.min(
              100,
              offer.commitmentProgressBps
                ? offer.commitmentProgressBps / 100
                : requestedRupees > 0
                ? Math.round((fundedRupees / requestedRupees) * 100)
                : 0
            );
            const isFullyFunded = progressPercent >= 100 || offer.isFormationReady;

            return (
              <div
                key={offer.id}
                className="p-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div>
                    <span className="text-[11px] font-mono font-semibold text-slate-500">
                      Listing #{offer.listingReference || `LR-${offer.id}`}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                      {offer.loanPurpose}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                        isFullyFunded
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                      }`}
                    >
                      {isFullyFunded ? '100% Funded - Ready' : 'Funding in Progress'}
                    </span>
                  </div>
                </div>

                {/* Progress Bar & Commitment Metrics */}
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold">
                    <span className="text-slate-700 dark:text-slate-300">
                      Funded: ₹{fundedRupees.toLocaleString('en-IN')} of ₹{requestedRupees.toLocaleString('en-IN')}
                    </span>
                    <span className="text-blue-600 dark:text-blue-400">{progressPercent}%</span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-500 ${
                        isFullyFunded ? 'bg-emerald-500' : 'bg-blue-600'
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      {offer.eligibleLenderCount || 0} Individual Investors Committed
                    </span>
                    <span>Tenure: {offer.requestedTenureMonths} Months</span>
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <div className="text-slate-500 text-[11px]">
                    {isFullyFunded
                      ? 'Loan formation readiness verified. Execute agreement to disburse.'
                      : 'Marketplace listing active. Lenders are reviewing your loan request.'}
                  </div>

                  {isFullyFunded ? (
                    <Link
                      href="/borrower/agreements"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
                    >
                      <span>Review & Sign Agreement</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  ) : (
                    <Link
                      href={`/borrower/applications/${offer.id}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 transition-colors"
                    >
                      <span>View Application</span>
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
