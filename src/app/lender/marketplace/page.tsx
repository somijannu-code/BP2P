'use client';

// =============================================================================
// Bankscart Lender Marketplace Discovery
// Route: /lender/marketplace
// Phase 20: Complete Lender Portal Modernization
// Model A: Manual marketplace & explicit borrower opportunity discovery
// Regulatory: RBI NBFC-P2P Master Directions 2025 Paragraphs 26, 28, 29, 40, 46
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  RiskGradeBadge,
  ModelABanner,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  Search,
  Filter,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { LenderCommitmentWorkflowModal } from '@/components/lender/LenderCommitmentWorkflowModal';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderMarketplacePage() {
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters matching MarketplaceDiscoveryFilter contract
  const [search, setSearch] = useState<string>('');
  const [riskGrade, setRiskGrade] = useState<string>('ALL');
  const [tenure, setTenure] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('created_at');

  // Modal commitment workflow
  const [commitmentListing, setCommitmentListing] = useState<any | null>(null);

  const fetchListingsRequest = useCallback(() => {
    const params = new URLSearchParams();
    if (search) params.append('search', search);
    if (riskGrade !== 'ALL') params.append('riskGrade', riskGrade);
    if (tenure !== 'ALL') {
      params.append('minTenureMonths', tenure);
      params.append('maxTenureMonths', tenure);
    }
    params.append('sortBy', sortBy);

    fetch(`/api/v1/marketplace/listings?${params.toString()}`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch marketplace opportunities.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw new Error(data.error || 'Failed to load opportunities');
        setListings(data.listings || []);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [search, riskGrade, tenure, sortBy]);
  const fetchListings = useCallback(() => {
    setLoading(true);
    setError(null);
    return fetchListingsRequest();
  }, [fetchListingsRequest]);

  useEffect(() => {
    fetchListingsRequest();
  }, [fetchListingsRequest]);

  const clearFilters = () => {
    setSearch('');
    setRiskGrade('ALL');
    setTenure('ALL');
    setSortBy('created_at');
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <LenderPageHeader
        title="Marketplace Loan Opportunities"
        description="Select individual eligible borrower loan requests for explicit commitment under Model A. Zero algorithmic matching, zero capital pooling."
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
            {listings.length} Active Listings
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={fetchListings}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh Listings"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <Link
              href="/lender/commitments"
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
            >
              My Commitments →
            </Link>
          </div>
        }
        breadcrumbs={[{ label: 'Marketplace' }]}
      />

      <ModelABanner />

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Search Purpose / Code</label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="e.g. Debt Consolidation"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Risk Grade</label>
          <select
            value={riskGrade}
            onChange={(e) => setRiskGrade(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All Risk Grades</option>
            <option value="GRADE_A">Grade A (Prime)</option>
            <option value="GRADE_B">Grade B (Near-Prime)</option>
            <option value="GRADE_C">Grade C (Moderate Risk)</option>
            <option value="GRADE_D">Grade D (High Yield)</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Tenure</label>
          <select
            value={tenure}
            onChange={(e) => setTenure(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          >
            <option value="ALL">All Tenures</option>
            <option value="12">12 Months</option>
            <option value="24">24 Months</option>
            <option value="36">36 Months</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Sort By</label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
          >
            <option value="created_at">Latest Listings</option>
            <option value="interest_rate_bps">Highest Interest Rate</option>
            <option value="target_principal_paise">Target Amount</option>
            <option value="tenure_months">Loan Tenure</option>
          </select>
        </div>
      </div>

      {/* Error state */}
      {error && <LenderErrorState title="Failed to load marketplace listings" message={error} onRetry={fetchListings} />}

      {/* Loading state */}
      {loading && !error && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      )}

      {/* Empty state */}
      {!loading && !error && listings.length === 0 && (
        <div className="text-center py-12 px-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
          <div className="mx-auto w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 mb-3">
            <Filter className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-slate-800 dark:text-slate-200">
            No opportunities match your criteria
          </h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Try broadening your filter criteria or check back shortly as new credit-underwritten loan requests are published.
          </p>
          <button
            onClick={clearFilters}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors"
          >
            Clear Filters
          </button>
        </div>
      )}

      {/* Listings Grid */}
      {!loading && !error && listings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {listings.map((l: any) => {
            const targetPrincipal = Number(l.targetPrincipalPaise || 0) / 100;
            const remainingPrincipal = Number(l.remainingPrincipalPaise ?? l.targetPrincipalPaise ?? 0) / 100;
            const fundingPercent =
              typeof l.fundingPercentage === 'number'
                ? l.fundingPercentage
                : targetPrincipal > 0
                ? ((Number(l.fundedPrincipalPaise || 0) / 100) / targetPrincipal) * 100
                : 0;
            const interestRate = Number(l.interestRateBps || 0) / 100;
            const tenureMonths = Number(l.tenureMonths || 0);
            const borrowerCode = l.anonymizedBorrowerCode || `Opportunity #${l.id}`;
            const grade = l.riskGrade || '';
            const purpose = l.purposeCategory || 'Personal Loan';

            return (
              <div
                key={l.id}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xs hover:border-indigo-300 dark:hover:border-indigo-800 transition-all flex flex-col justify-between"
              >
                <div className="space-y-3">
                  {/* Top Bar: Grade & Anonymized Code */}
                  <div className="flex items-center justify-between">
                    <RiskGradeBadge grade={grade} />
                    <span className="text-[11px] font-mono font-bold text-slate-500">
                      {borrowerCode}
                    </span>
                  </div>

                  {/* Title & Purpose */}
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {purpose}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Tenure: {tenureMonths} Months • Monthly Reducing EMI
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {l.borrowerIndustry || 'Not disclosed'} • {l.borrowerIncomeBracket || 'Income not assessed'}
                    </p>
                  </div>

                  {/* Key Financial Badges */}
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Target Loan</span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {formatRupees(targetPrincipal)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">Contractual Rate</span>
                      <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        {interestRate.toFixed(2)}% p.a.
                      </span>
                    </div>
                  </div>

                  {/* Funding Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500">Funded: {fundingPercent.toFixed(1)}%</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {formatRupees(remainingPrincipal)} left
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-indigo-600 h-2 rounded-full transition-all duration-300"
                        style={{ width: `${Math.min(fundingPercent, 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Privacy Disclosure Notice */}
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                    <span>Zero Borrower PII Exposed • Internal Sandbox Assessment ({l.internalScore ?? 'not assessed'}{l.assessedAt ? `, ${String(l.assessedAt).slice(0, 10)}` : ''})</span>
                  </div>
                </div>

                {/* Actions: View Details / Commit */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <Link
                    href={`/lender/marketplace/${l.id}`}
                    className="flex-1 py-2 px-3 text-center rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                  >
                    View Details & KFS
                  </Link>
                  <button
                    onClick={() =>
                      setCommitmentListing({
                        ...l,
                        targetPrincipalAmount: targetPrincipal,
                        remainingPrincipalAmount: remainingPrincipal,
                        interestRatePercent: interestRate,
                      })
                    }
                    className="py-2 px-4 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs"
                  >
                    Commit Funds
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Commitment Workflow Modal */}
      {commitmentListing && (
        <LenderCommitmentWorkflowModal
          isOpen={Boolean(commitmentListing)}
          onClose={() => setCommitmentListing(null)}
          listing={commitmentListing}
          onCommitmentSuccess={() => {
            setCommitmentListing(null);
            fetchListings();
          }}
        />
      )}
    </div>
  );
}
