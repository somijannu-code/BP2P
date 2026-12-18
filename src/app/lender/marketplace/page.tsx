'use client';

// =============================================================================
// Bankscart lender marketplace — Route: /lender/marketplace
// Phase 20; Phase 66 plain-language pass.
// Model A (RBI NBFC-P2P Directions 2025, paras 26, 28, 29, 40, 46): lenders browse and choose
// each loan themselves; nothing is matched or invested automatically.
// =============================================================================

import { useLenderKycVerified } from '@/lib/client/use-lender-kyc';
import { PRICING_POLICY_NOTICE } from '@/lib/pricing/draft-pricing-policy';
import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  RiskGradeBadge,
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
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import { humanizeCode } from '@/lib/ui/format';

export default function LenderMarketplacePage() {
  const [listings, setListings] = useState<any[]>([]);
  const kycVerified = useLenderKycVerified();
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
        if (!data.success) throw new Error(data.error || "Couldn't load open loans. Please try again.");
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

  const filtersActive = search !== '' || riskGrade !== 'ALL' || tenure !== 'ALL';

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
        title="Browse loans"
        description={`Loans checked by our credit team. Choose the ones you want to fund. Interest rates: ${PRICING_POLICY_NOTICE.toLowerCase()}`}
        badge={
          <span className="inline-flex items-center gap-1 rounded-full bg-credit-soft px-2.5 py-0.5 text-xs font-semibold text-credit">
            {listings.length} open
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={fetchListings}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="Refresh"
              aria-label="Refresh loans"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
            <Link
              href="/lender/commitments"
              className="rounded-lg border border-rule bg-white px-3.5 py-2 text-sm font-medium text-ink-soft hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              My commitments
            </Link>
          </div>
        }
        breadcrumbs={[{ label: 'Browse loans' }]}
      />


      {/* Filter and Search Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label htmlFor="mk-search" className="block text-sm font-medium text-ink-soft mb-1">Search by purpose or code</label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              id="mk-search"
              placeholder="e.g. Debt consolidation"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white focus:outline-hidden focus:ring-2 focus:ring-brand-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="mk-grade" className="block text-sm font-medium text-ink-soft mb-1">Risk grade</label>
          <select
            id="mk-grade"
            value={riskGrade}
            onChange={(e) => setRiskGrade(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white focus:outline-hidden focus:ring-2 focus:ring-brand-500"
          >
            <option value="ALL">All grades</option>
            <option value="GRADE_A">Grade A (lowest risk)</option>
            <option value="GRADE_B">Grade B (low risk)</option>
            <option value="GRADE_C">Grade C (moderate risk)</option>
            <option value="GRADE_D">Grade D (higher risk)</option>
          </select>
        </div>

        <div>
          <label htmlFor="mk-tenure" className="block text-sm font-medium text-ink-soft mb-1">Length</label>
          <select
            id="mk-tenure"
            value={tenure}
            onChange={(e) => setTenure(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white focus:outline-hidden focus:ring-2 focus:ring-brand-500"
          >
            <option value="ALL">Any length</option>
            <option value="12">12 months</option>
            <option value="24">24 months</option>
            <option value="36">36 months</option>
          </select>
        </div>

        <div>
          <label htmlFor="mk-sort" className="block text-sm font-medium text-ink-soft mb-1">Sort by</label>
          <select
            id="mk-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white focus:outline-hidden focus:ring-2 focus:ring-brand-500"
          >
            <option value="created_at">Newest first</option>
            <option value="interest_rate_bps">Highest interest rate</option>
            <option value="target_principal_paise">Loan amount</option>
            <option value="tenure_months">Loan length</option>
          </select>
        </div>
      </div>

      {/* Error state */}
      {error && <LenderErrorState title="Couldn't load open loans" message={error} onRetry={fetchListings} />}

      {/* Loading state */}
      {loading && !error && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-pulse">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      )}

      {/* Empty state: say plainly whether nothing is open, or the filters hide everything */}
      {!loading && !error && listings.length === 0 &&
        (filtersActive ? (
          <EmptyState
            icon={<Filter className="w-6 h-6" />}
            title="No loans match these filters"
            description="Try a different grade or length, or clear the filters to see every open loan."
            action={{ label: 'Clear filters', onClick: clearFilters }}
          />
        ) : (
          <EmptyState
            icon={<Search className="w-6 h-6" />}
            title="No loans are open for funding right now"
            description="New loans appear here after our credit team approves them. Check back soon."
          />
        ))}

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
            const purpose = l.purposeCategory ? humanizeCode(l.purposeCategory) : 'Loan';

            return (
              <div
                key={l.id}
                className="flex flex-col justify-between space-y-4 rounded-xl border border-rule bg-white p-5 hover:border-brand-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-brand-800"
              >
                <div className="space-y-3">
                  {/* Top Bar: Grade & Anonymized Code */}
                  <div className="flex items-center justify-between">
                    <RiskGradeBadge grade={grade} />
                    <span className="text-xs font-medium text-ink-muted">
                      {borrowerCode}
                    </span>
                  </div>

                  {/* Title & Purpose */}
                  <div>
                    <h3 className="text-lg font-semibold text-ink dark:text-white">
                      {purpose}
                    </h3>
                    <p className="text-sm text-ink-muted mt-0.5">
                      {tenureMonths > 0 ? `${tenureMonths} months · ` : ''}repaid in monthly EMIs
                    </p>
                    <p className="text-sm text-ink-muted mt-0.5">
                      {l.borrowerIndustry || 'Industry not disclosed'} · {l.borrowerIncomeBracket || 'Income not assessed'}
                    </p>
                  </div>

                  {/* Key Financial Badges */}
                  <div className="grid grid-cols-2 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="text-xs font-medium text-ink-muted block">Loan amount</span>
                      <Money rupees={targetPrincipal} size="md" />
                    </div>
                    <div>
                      <span className="text-xs font-medium text-ink-muted block">Interest</span>
                      <span className="money text-lg text-credit">
                        {interestRate.toFixed(2)}% a year
                      </span>
                    </div>
                  </div>

                  {/* Funding Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-ink-muted">{fundingPercent.toFixed(1)}% funded</span>
                      <span className="font-semibold text-ink-soft dark:text-slate-300">
                        ₹{formatRupees(remainingPrincipal)} still needed
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                      <div
                        className="bg-brand-600 h-2 rounded-full transition-all duration-300"
                        style={{ width: `${Math.min(fundingPercent, 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Privacy Disclosure Notice */}
                  <div className="flex items-center gap-1.5 text-xs text-slate-400">
                    <ShieldCheck className="w-3.5 h-3.5 text-brand-600 shrink-0" aria-hidden="true" />
                    <span>
                      Borrower identity kept private · Internal score {l.internalScore ?? 'not assessed'}
                      {l.assessedAt ? ` (assessed ${String(l.assessedAt).slice(0, 10)})` : ''}
                    </span>
                  </div>
                </div>

                {/* Actions: View Details / Commit */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <Link
                    href={`/lender/marketplace/${l.id}`}
                    className="flex-1 rounded-lg border border-rule px-3 py-2 text-center text-sm font-medium text-ink-soft hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    See details and key facts
                  </Link>
                  {kycVerified === false ? (
                    <Link
                      href="/lender/kyc"
                      className="rounded-lg border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                    >
                      Finish your identity check to fund loans
                    </Link>
                  ) : (
                  <button
                    onClick={() =>
                      setCommitmentListing({
                        ...l,
                        targetPrincipalAmount: targetPrincipal,
                        remainingPrincipalAmount: remainingPrincipal,
                        interestRatePercent: interestRate,
                      })
                    }
                    className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
                  >
                    Fund this loan
                  </button>
                  )}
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
            // Keep the window open on its "Done" step; just refresh funding progress behind it.
            fetchListings();
          }}
        />
      )}
    </div>
  );
}
