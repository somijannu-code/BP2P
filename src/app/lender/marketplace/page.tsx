'use client';

// =============================================================================
// Bankscart lender marketplace — Route: /lender/marketplace
// Phase 20; Phase 66 plain-language pass.
// Model A (RBI NBFC-P2P Directions 2025, paras 26, 28, 29, 40, 46): lenders browse and choose
// each loan themselves; nothing is matched or invested automatically.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { useLenderKycVerified } from '@/lib/client/use-lender-kyc';
import { PRICING_POLICY_NOTICE } from '@/lib/pricing/draft-pricing-policy';
import React, { useState, useEffect, useCallback } from 'react';
import { SelectField } from '@/components/ui/SelectField';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import Link from 'next/link';
import {
  LenderPageHeader,
  RiskGradeBadge,
  LenderErrorState,
} from '@/components/lender/LenderComponents';
import {
  Search,
  SlidersHorizontal,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { LenderCommitmentWorkflowModal } from '@/components/lender/LenderCommitmentWorkflowModal';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { EmptyState } from '@/components/ui/EmptyState';
import { Money } from '@/components/ui/Money';
import { Amount } from '@/components/ui/Amount';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { SkeletonList } from '@/components/ui/Skeleton';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';
import { CompareProvider, CompareToggle } from '@/components/lender/CompareLoans';
import { IncomeBasisNote } from '@/components/lender/IncomeBasisNote';
import { INCOME_BRACKETS } from '@/lib/marketplace/taxonomy';
import { useI18n } from '@/lib/i18n/client';
import { InfoTooltip } from '@/components/ui/InfoTooltip';
import { SavedSearchesBar, WatchlistProvider, WatchToggle, type SavedCriteria } from '@/components/lender/MarketplaceSaved';

// Phase 73: same purposes the borrower chooses from on the application form.
const PURPOSES: Array<[string, string]> = [
  ['Debt Consolidation', 'Paying off other debts'],
  ['Medical Emergency', 'Medical emergency'],
  ['Home Improvement', 'Home repairs or improvement'],
  ['Higher Education', 'Education or a course'],
  ['Business Working Capital', 'Running a business'],
  ['Wedding Expenses', 'Wedding or family event'],
  ['Major Purchase', 'Appliance or vehicle down payment'],
  ['Other Personal Needs', 'Something else'],
];
const FUNDING_RANGES: Record<string, [number, number] | null> = {
  ALL: null,
  NEW: [0, 25],
  MID: [25, 75],
  NEAR: [75, 99.99],
};

export default function LenderMarketplacePage() {
  const { t, tp, tpv } = useI18n();
  const [listings, setListings] = useState<any[]>([]);
  const kycVerified = useLenderKycVerified();
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters matching MarketplaceDiscoveryFilter contract
  const [search, setSearch] = useState<string>('');
  const [riskGrade, setRiskGrade] = useState<string>('ALL');
  const [tenure, setTenure] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<string>('created_at');
  const [minRate, setMinRate] = useState<string>('');
  const [maxRate, setMaxRate] = useState<string>('');
  const [minAmount, setMinAmount] = useState<string>('');
  const [maxAmount, setMaxAmount] = useState<string>('');
  const [incomeBand, setIncomeBand] = useState<string>('ALL');
  const [purpose, setPurpose] = useState<string>('ALL');
  const [funding, setFunding] = useState<string>('ALL');
  const [filterSheetOpen, setFilterSheetOpen] = useState<boolean>(false);
  const [draftTenure, setDraftTenure] = useState<string>('ALL');
  const [draftSortBy, setDraftSortBy] = useState<string>('created_at');
  const [draftMinRate, setDraftMinRate] = useState<string>('');
  const [draftMaxRate, setDraftMaxRate] = useState<string>('');
  const [draftMinAmount, setDraftMinAmount] = useState<string>('');
  const [draftMaxAmount, setDraftMaxAmount] = useState<string>('');
  const [draftIncomeBand, setDraftIncomeBand] = useState<string>('ALL');
  const [draftFunding, setDraftFunding] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');

  // Modal commitment workflow
  const [commitmentListing, setCommitmentListing] = useState<any | null>(null);
  const [initialAmount, setInitialAmount] = useState<number | undefined>(undefined);

  const fetchListingsRequest = useCallback(() => {
    const params = new URLSearchParams();
    if (search) params.append('search', search);
    if (riskGrade !== 'ALL') params.append('riskGrade', riskGrade);
    if (tenure !== 'ALL') {
      params.append('minTenureMonths', tenure);
      params.append('maxTenureMonths', tenure);
    }
    const num = (v: string) => (v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
    const rLo = num(minRate), rHi = num(maxRate), aLo = num(minAmount), aHi = num(maxAmount);
    if (rLo !== null) params.append('minInterestBps', String(Math.round(rLo * 100)));
    if (rHi !== null) params.append('maxInterestBps', String(Math.round(rHi * 100)));
    if (aLo !== null) params.append('minAmountPaise', String(Math.round(aLo * 100)));
    if (aHi !== null) params.append('maxAmountPaise', String(Math.round(aHi * 100)));
    if (incomeBand !== 'ALL') params.append('incomeBracket', incomeBand);
    if (purpose !== 'ALL') params.append('purposeCategory', purpose);
    const fr = FUNDING_RANGES[funding];
    if (fr) {
      params.append('minFundingPct', String(fr[0]));
      params.append('maxFundingPct', String(fr[1]));
    }
    params.append('sortBy', sortBy);
    params.append('sortOrder', sortBy === 'created_at' || sortBy === 'interest_rate_bps' || sortBy === 'funding_pct' || sortBy === 'internal_score' ? 'DESC' : 'ASC');

    fetch(`/api/v1/marketplace/listings?${params.toString()}`, { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch marketplace opportunities.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw apiError(data, "Couldn't load open loans. Please try again.");
        setListings(data.listings || []);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [search, riskGrade, tenure, sortBy, minRate, maxRate, minAmount, maxAmount, incomeBand, purpose, funding]);
  const fetchListings = useCallback(() => {
    setLoading(true);
    setError(null);
    return fetchListingsRequest();
  }, [fetchListingsRequest]);

  useEffect(() => {
    fetchListingsRequest();
  }, [fetchListingsRequest]);

  const sheetFilterCount =
    (tenure !== 'ALL' ? 1 : 0) +
    (sortBy !== 'created_at' ? 1 : 0) +
    (minRate !== '' || maxRate !== '' ? 1 : 0) +
    (minAmount !== '' || maxAmount !== '' ? 1 : 0) +
    (incomeBand !== 'ALL' ? 1 : 0) +
    (funding !== 'ALL' ? 1 : 0);

  const openFilterSheet = () => {
    setDraftTenure(tenure);
    setDraftSortBy(sortBy);
    setDraftMinRate(minRate);
    setDraftMaxRate(maxRate);
    setDraftMinAmount(minAmount);
    setDraftMaxAmount(maxAmount);
    setDraftIncomeBand(incomeBand);
    setDraftFunding(funding);
    setFilterSheetOpen(true);
  };

  const applyFilterSheet = () => {
    setTenure(draftTenure);
    setSortBy(draftSortBy);
    setMinRate(draftMinRate);
    setMaxRate(draftMaxRate);
    setMinAmount(draftMinAmount);
    setMaxAmount(draftMaxAmount);
    setIncomeBand(draftIncomeBand);
    setFunding(draftFunding);
    setFilterSheetOpen(false);
  };

  const clearDraftFilters = () => {
    setDraftTenure('ALL');
    setDraftSortBy('created_at');
    setDraftMinRate('');
    setDraftMaxRate('');
    setDraftMinAmount('');
    setDraftMaxAmount('');
    setDraftIncomeBand('ALL');
    setDraftFunding('ALL');
  };

  const filtersActive = search !== '' || riskGrade !== 'ALL' || purpose !== 'ALL' || sheetFilterCount > 0;

  // Phase 84: the filters above as a saved-search criteria object, and back again.
  const currentCriteria: SavedCriteria = (() => {
    const c: SavedCriteria = {};
    const num = (v: string) => (v.trim() !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
    if (riskGrade !== 'ALL') c.riskGrade = riskGrade;
    if (tenure !== 'ALL') c.tenureMonths = Number(tenure);
    const rLo = num(minRate), rHi = num(maxRate), aLo = num(minAmount), aHi = num(maxAmount);
    if (rLo !== null) c.minRateBps = Math.round(rLo * 100);
    if (rHi !== null) c.maxRateBps = Math.round(rHi * 100);
    if (aLo !== null) c.minAmountPaise = Math.round(aLo * 100);
    if (aHi !== null) c.maxAmountPaise = Math.round(aHi * 100);
    if (incomeBand !== 'ALL') c.incomeBracket = incomeBand;
    if (purpose !== 'ALL') c.purposeCategory = purpose;
    return c;
  })();
  const applySavedCriteria = (c: SavedCriteria) => {
    setRiskGrade(c.riskGrade || 'ALL');
    setTenure(c.tenureMonths ? String(c.tenureMonths) : 'ALL');
    setMinRate(c.minRateBps !== undefined ? String(c.minRateBps / 100) : '');
    setMaxRate(c.maxRateBps !== undefined ? String(c.maxRateBps / 100) : '');
    setMinAmount(c.minAmountPaise !== undefined ? String(c.minAmountPaise / 100) : '');
    setMaxAmount(c.maxAmountPaise !== undefined ? String(c.maxAmountPaise / 100) : '');
    setIncomeBand(c.incomeBracket || 'ALL');
    setPurpose(c.purposeCategory || 'ALL');
  };

  const clearFilters = () => {
    setSearch('');
    setRiskGrade('ALL');
    setTenure('ALL');
    setSortBy('created_at');
    setMinRate('');
    setMaxRate('');
    setMinAmount('');
    setMaxAmount('');
    setIncomeBand('ALL');
    setPurpose('ALL');
    setFunding('ALL');
  };

  return (
    <WatchlistProvider>
    <CompareProvider>
    <div className="space-y-6">
      {/* Page Header */}
      <LenderPageHeader
        title={t('l.mkt.title')}
        badge={
          <span className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-credit-soft px-2.5 py-0.5 text-xs font-semibold text-credit">
              {listings.length} {tp('open')}
            </span>
            <InfoTooltip label={tp('Learn more')} title={tp('Model A · You pick every loan')}>
              <p>{tpv('Loans checked by our credit team. Choose the ones you want to fund. Interest rates: {notice}', { notice: tp(PRICING_POLICY_NOTICE).toLowerCase() })}</p>
            </InfoTooltip>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl<'list' | 'card'>
              ariaLabel={tp('View mode')}
              size="sm"
              value={viewMode}
              onChange={setViewMode}
              options={[
                { value: 'list', label: tp('List') },
                { value: 'card', label: tp('Cards') },
              ]}
            />
            <button type="button"
              onClick={fetchListings}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={t('common.refresh')}
              aria-label={tp('Refresh loans')}
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        }
      />


      {/* Compact Search + Filters button (keeps loans visible above the fold on 390×844) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--bkc-muted)]" aria-hidden="true" />
          <label htmlFor="mk-search" className="sr-only">{tp('Search by purpose or code')}</label>
          <input
            type="text"
            id="mk-search"
            placeholder={tp('Search purpose or code')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(10,34,57,0.04)]"
          />
        </div>
        <button
          type="button"
          onClick={openFilterSheet}
          className="inline-flex shrink-0 items-center gap-2 min-h-[42px] rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3.5 py-2 text-sm font-semibold text-[var(--bkc-ink)] shadow-[0_1px_2px_rgba(10,34,57,0.04)] hover:border-[var(--bkc-primary)]/60"
        >
          <SlidersHorizontal className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
          <span>{tp('Filters')}</span>
          {sheetFilterCount > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--bkc-primary)] px-1.5 text-[11px] font-bold text-white">
              {sheetFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Quick chip rows: Grade & Purpose only (hidden scrollbars + edge fade hint) */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 overflow-x-auto pr-6 pb-0.5 snap-x snap-proximity bkc-no-scrollbar bkc-scroll-fade" role="group" aria-label={tp('Grade')}>
          {[
            ['ALL', tp('All grades')],
            ['GRADE_A', tp('Grade A')],
            ['GRADE_B', tp('Grade B')],
            ['GRADE_C', tp('Grade C')],
            ['GRADE_D', tp('Grade D')],
          ].map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setRiskGrade(val)}
              aria-pressed={riskGrade === val}
              className={`shrink-0 snap-start rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                riskGrade === val
                  ? 'bg-[var(--bkc-primary)] text-white shadow-[0_2px_8px_rgba(11,99,128,0.28)]'
                  : 'border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-body)] hover:border-[var(--bkc-primary)]/50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 overflow-x-auto pr-6 pb-0.5 snap-x snap-proximity bkc-no-scrollbar bkc-scroll-fade" role="group" aria-label={tp('Purpose')}>
          <button
            type="button"
            onClick={() => setPurpose('ALL')}
            aria-pressed={purpose === 'ALL'}
            className={`shrink-0 snap-start rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              purpose === 'ALL'
                ? 'bg-[var(--bkc-primary)] text-white shadow-[0_2px_8px_rgba(11,99,128,0.28)]'
                : 'border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-body)] hover:border-[var(--bkc-primary)]/50'
            }`}
          >
            {tp('All purposes')}
          </button>
          {PURPOSES.map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPurpose(val)}
              aria-pressed={purpose === val}
              className={`shrink-0 snap-start rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                purpose === val
                  ? 'bg-[var(--bkc-primary)] text-white shadow-[0_2px_8px_rgba(11,99,128,0.28)]'
                  : 'border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-body)] hover:border-[var(--bkc-primary)]/50'
              }`}
            >
              {tp(label)}
            </button>
          ))}
        </div>
      </div>

      {/* Phase 84: saved searches with optional alerts (you still choose every loan) */}
      <SavedSearchesBar current={currentCriteria} onApply={applySavedCriteria} />

      {/* Filters Bottom Sheet (mobile) / Modal (desktop) */}
      <BottomSheet
        isOpen={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        title={tp('Filters')}
        description={tp('Refine loans by tenure, sort order, rate, amount, income and funding progress.')}
        maxWidth="md"
        footer={
          <div className="flex w-full items-center justify-between gap-3">
            <Button variant="ghost" size="sm" onClick={clearDraftFilters}>
              {tp('Clear')}
            </Button>
            <Button variant="gradient" size="sm" onClick={applyFilterSheet}>
              {tp('Apply')}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div>
            <label htmlFor="mk-sort" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Sort by')}</label>
            <SelectField id="mk-sort" value={draftSortBy} onChange={(e) => setDraftSortBy(e.target.value)}>
              <option value="created_at">{tp('Newest first')}</option>
              <option value="interest_rate_bps">{tp('Highest interest rate')}</option>
              <option value="target_principal_paise">{tp('Smallest amount')}</option>
              <option value="tenure_months">{tp('Shortest length')}</option>
              <option value="funding_pct">{tp('Most funded')}</option>
              <option value="internal_score">{tp('Highest platform score')}</option>
            </SelectField>
          </div>

          <div>
            <span className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Tenure')}</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={tp('Tenure')}>
              {[
                ['ALL', tp('Any length')],
                ['3', tp('3 months')],
                ['6', tp('6 months')],
                ['12', tp('12 months')],
                ['24', tp('24 months')],
                ['36', tp('36 months')],
              ].map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  role="radio"
                  aria-checked={draftTenure === val}
                  onClick={() => setDraftTenure(val)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    draftTenure === val
                      ? 'bg-[var(--bkc-primary)] text-white'
                      : 'border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-body)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <fieldset className="min-w-0">
            <legend className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Interest rate (% a year)')}</legend>
            <div className="flex items-center gap-2">
              <input aria-label={tp('Lowest interest rate')} inputMode="decimal" placeholder={tp('From')} value={draftMinRate} onChange={(e) => setDraftMinRate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)]" />
              <span className="text-[var(--bkc-muted)] text-xs">{tp('to')}</span>
              <input aria-label={tp('Highest interest rate')} inputMode="decimal" placeholder={tp('To')} value={draftMaxRate} onChange={(e) => setDraftMaxRate(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)]" />
            </div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Loan amount (₹)')}</legend>
            <div className="flex items-center gap-2">
              <input aria-label={tp('Smallest loan amount')} inputMode="numeric" placeholder={tp('From')} value={draftMinAmount} onChange={(e) => setDraftMinAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)]" />
              <span className="text-[var(--bkc-muted)] text-xs">{tp('to')}</span>
              <input aria-label={tp('Largest loan amount')} inputMode="numeric" placeholder={tp('To')} value={draftMaxAmount} onChange={(e) => setDraftMaxAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-ink)]" />
            </div>
          </fieldset>

          <div>
            <label htmlFor="mk-income" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Borrower monthly income')}</label>
            <SelectField id="mk-income" aria-describedby="mk-income-note" value={draftIncomeBand} onChange={(e) => setDraftIncomeBand(e.target.value)}>
              <option value="ALL">{tp('Any income')}</option>
              {INCOME_BRACKETS.map((b) => <option key={b} value={b}>{b}</option>)}
            </SelectField>
            <p id="mk-income-note" className="mt-1 text-xs text-[var(--bkc-muted)]">{tp('Each loan says whether the income was declared by the borrower or checked by Bankscart.')}</p>
          </div>

          <div>
            <label htmlFor="mk-funding" className="block text-xs font-semibold text-[var(--bkc-ink)] mb-1.5">{tp('Funded so far')}</label>
            <SelectField id="mk-funding" value={draftFunding} onChange={(e) => setDraftFunding(e.target.value)}>
              <option value="ALL">{tp('Any')}</option>
              <option value="NEW">{tp('Under 25%')}</option>
              <option value="MID">{tp('25% to 75%')}</option>
              <option value="NEAR">{tp('Over 75%')}</option>
            </SelectField>
          </div>
        </div>
      </BottomSheet>

      {/* Error state */}
      {error && <LenderErrorState title={t('l.mkt.loadError')} message={error} onRetry={fetchListings} />}

      {/* Loading state */}
      {loading && !error && <SkeletonList rows={4} />}

      {/* Empty state: say plainly whether nothing is open, or the filters hide everything */}
      {!loading && !error && listings.length === 0 &&
        (filtersActive ? (
          <EmptyState
            illustration="loans"
            title={t('l.mkt.noMatchTitle')}
            description={t('l.mkt.noMatchBody')}
            action={{ label: tp('Clear filters'), onClick: clearFilters }}
          />
        ) : (
          <EmptyState
            illustration="loans"
            title={t('l.mkt.noneTitle')}
            description={t('l.mkt.noneBody')}
          />
        ))}

      {/* Risk note beside contractual interest rates */}
      {!loading && !error && listings.length > 0 && (
        <p className="text-xs text-[var(--bkc-muted)] px-1">
          {tp('P2P lending carries risk, including loss of principal.')}
        </p>
      )}

      {/* Listings: Compact sortable List view (xl desktop) or Card view */}
      {!loading && !error && listings.length > 0 && viewMode === 'list' && (
        <div className="hidden xl:block rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[var(--bkc-shadow-sm)] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[var(--bkc-canvas)] border-b border-[var(--bkc-rule)] text-xs font-semibold text-[var(--bkc-muted)]">
                <tr>
                  <th className="px-2.5 py-3">
                    <button type="button" onClick={() => setSortBy('internal_score')} className="hover:text-[var(--bkc-ink)]">
                      {tp('Grade')}
                    </button>
                  </th>
                  <th className="px-2.5 py-3">
                    <button type="button" onClick={() => setSortBy('interest_rate_bps')} className="hover:text-[var(--bkc-ink)]">
                      {tp('Rate')} {sortBy === 'interest_rate_bps' ? '↓' : ''}
                    </button>
                  </th>
                  <th className="px-2.5 py-3">
                    <button type="button" onClick={() => setSortBy('tenure_months')} className="hover:text-[var(--bkc-ink)]">
                      {tp('Tenure')} {sortBy === 'tenure_months' ? '↑' : ''}
                    </button>
                  </th>
                  <th className="px-2.5 py-3">
                    <button type="button" onClick={() => setSortBy('funding_pct')} className="hover:text-[var(--bkc-ink)]">
                      {tp('% funded')} {sortBy === 'funding_pct' ? '↓' : ''}
                    </button>
                  </th>
                  <th className="px-2.5 py-3">{tp('Closes on')}</th>
                  <th className="px-2.5 py-3 text-right">{tp('Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bkc-rule)]">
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
                  const purpose = l.purposeCategory ? humanizeCode(l.purposeCategory) : 'Loan';
                  const openModal = (preset?: number) => {
                    setInitialAmount(preset);
                    setCommitmentListing({
                      ...l,
                      targetPrincipalAmount: targetPrincipal,
                      remainingPrincipalAmount: remainingPrincipal,
                      interestRatePercent: interestRate,
                    });
                  };

                  return (
                    <tr key={l.id} className="hover:bg-[var(--bkc-canvas)]/70">
                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <RiskGradeBadge grade={l.riskGrade || ''} compact />
                          <Link href={`/lender/marketplace/${l.id}`} className="font-bold text-[var(--bkc-ink)] hover:text-[var(--bkc-primary)] hover:underline whitespace-nowrap">
                            {borrowerCode}
                          </Link>
                          <WatchToggle listingId={String(l.id)} compact />
                          <CompareToggle listing={l} />
                        </div>
                        <p className="text-xs text-[var(--bkc-muted)] mt-0.5 whitespace-nowrap">
                          {tp(purpose)} · {formatInr(targetPrincipal)}
                        </p>
                      </td>
                      <td className="px-2.5 py-3.5 bkc-money text-[var(--bkc-credit)] whitespace-nowrap">
                        {interestRate.toFixed(2)}{tp('% a year')}
                      </td>
                      <td className="px-2.5 py-3.5 whitespace-nowrap text-[var(--bkc-ink)]">
                        {tenureMonths > 0 ? tpv('{n} months', { n: tenureMonths }) : '—'}
                      </td>
                      <td className="px-2.5 py-3.5 min-w-[110px]">
                        <div className="text-xs font-semibold text-[var(--bkc-ink)] mb-1">
                          {fundingPercent.toFixed(1)}{tp('% funded')}
                        </div>
                        <div className="w-full bg-[var(--bkc-surface-alt)] rounded-full h-1.5 overflow-hidden">
                          <div className="bg-[var(--bkc-primary)] h-1.5 rounded-full" style={{ width: `${Math.min(fundingPercent, 100)}%` }} />
                        </div>
                      </td>
                      <td className="px-2.5 py-3.5 whitespace-nowrap text-xs text-[var(--bkc-muted)]">
                        {l.expiresAt ? formatIndiaDate(l.expiresAt) : '—'}
                      </td>
                      <td className="px-2.5 py-3.5 text-right">
                        {kycVerified === false ? (
                          <Link href="/lender/kyc" className="inline-flex rounded-lg border border-[var(--bkc-primary)] px-3 py-1.5 text-xs font-semibold text-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)] whitespace-nowrap">
                            {tp('Identity check')}
                          </Link>
                        ) : (
                          <div className="flex flex-wrap xl:flex-nowrap items-center justify-end gap-1.5">
                            {[500, 1000, 5000].map((chip) => {
                              const disabled = remainingPrincipal > 0 && chip > remainingPrincipal;
                              return (
                                <button
                                  key={chip}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => openModal(chip)}
                                  className="rounded-lg border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-2 py-1 text-xs font-semibold text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)] disabled:opacity-40 whitespace-nowrap"
                                >
                                  {formatInr(chip)}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => openModal(undefined)}
                              className="rounded-xl bkc-btn-gradient px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
                            >
                              {tp('Lend')}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Listings Grid (shown below xl always, and on xl when Cards is selected) */}
      {!loading && !error && listings.length > 0 && (
        <div className={`${viewMode === 'list' ? 'xl:hidden ' : ''}grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6`}>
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
                className="bkc-card min-w-0 flex flex-col justify-between space-y-4 p-5 hover:border-[var(--bkc-primary)]/50 hover:shadow-[var(--bkc-shadow-md)]"
              >
                <div className="space-y-3 min-w-0">
                  {/* Top Bar: Grade & Anonymized Code */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <RiskGradeBadge grade={grade} />
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted min-w-0 break-all">
                      {borrowerCode}
                      <WatchToggle listingId={String(l.id)} compact />
                    </span>
                    <CompareToggle listing={l} />
                  </div>

                  {/* Title & Purpose */}
                  <div>
                    <h3 className="text-lg font-semibold text-ink dark:text-white">
                      {tp(purpose)}
                    </h3>
                    <p className="text-sm text-ink-muted mt-0.5">
                      {tenureMonths > 0 ? tpv('{n} months · repaid in monthly EMIs', { n: tenureMonths }) : tp('Repaid in monthly EMIs')}
                    </p>
                    <p className="text-sm text-ink-muted mt-0.5">
                      {l.borrowerIndustry ? tp(l.borrowerIndustry) : tp('Industry not disclosed')} · {l.borrowerIncomeBracket || tp('Income not assessed')}
                      {l.borrowerIncomeBracket && <IncomeBasisNote basis={l.borrowerIncomeBasis} />}
                    </p>
                    {l.expiresAt && (
                      <p className="text-xs text-ink-muted mt-0.5">
                        {tp('Funding closes')} {new Date(l.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
                      </p>
                    )}
                  </div>

                  {/* Key Financial Badges */}
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-ink-muted block">{tp('Loan amount')}</span>
                      <Amount rupees={targetPrincipal} size="md" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-medium text-ink-muted block">{tp('Interest')}</span>
                      <span className="money text-lg text-credit whitespace-nowrap">
                        {interestRate.toFixed(2)}{tp('% a year')}
                      </span>
                    </div>
                  </div>

                  {/* Funding Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                      <span className="text-ink-muted">{fundingPercent.toFixed(1)}{tp('% funded')}</span>
                      <span className="font-semibold text-ink-soft dark:text-slate-300">
                        {formatInr(remainingPrincipal)} {tp('still needed')}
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
                  <div className="flex items-center gap-1.5 text-xs text-[var(--bkc-muted)]">
                    <ShieldCheck className="w-3.5 h-3.5 text-brand-600 shrink-0" aria-hidden="true" />
                    <span>
                      {tp('Borrower identity kept private · Internal score')} {l.internalScore ?? tp('not assessed')}
                      {l.assessedAt ? tpv(' (assessed {date})', { date: formatIndiaDate(l.assessedAt) }) : ''}
                    </span>
                  </div>
                </div>

                {/* Actions: View Details / Commit */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-stretch gap-2">
                  <Link
                    href={`/lender/marketplace/${l.id}`}
                    className="flex-1 min-w-[140px] flex items-center justify-center rounded-lg border border-rule px-3 py-2 text-center text-sm font-medium text-ink-soft hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    {tp('See details and key facts')}
                  </Link>
                  {kycVerified === false ? (
                    <Link
                      href="/lender/kyc"
                      className="flex-1 min-w-[160px] flex items-center justify-center text-center rounded-lg border border-brand-600 px-4 py-2 text-sm font-semibold text-brand-700 hover:bg-brand-50"
                    >
                      {tp('Finish your identity check to fund loans')}
                    </Link>
                  ) : (
                  <div className="flex-1 flex flex-wrap gap-1.5">
                    {[500, 1000, 5000].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={remainingPrincipal > 0 && chip > remainingPrincipal}
                        onClick={() => {
                          setInitialAmount(chip);
                          setCommitmentListing({
                            ...l,
                            targetPrincipalAmount: targetPrincipal,
                            remainingPrincipalAmount: remainingPrincipal,
                            interestRatePercent: interestRate,
                          });
                        }}
                        className="rounded-lg border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-2.5 py-2 text-xs font-semibold text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)] disabled:opacity-40"
                      >
                        {formatInr(chip)}
                      </button>
                    ))}
                    <button type="button"
                      onClick={() => {
                        setInitialAmount(undefined);
                        setCommitmentListing({
                          ...l,
                          targetPrincipalAmount: targetPrincipal,
                          remainingPrincipalAmount: remainingPrincipal,
                          interestRatePercent: interestRate,
                        });
                      }}
                      className="flex-1 min-w-[90px] rounded-xl bkc-btn-gradient px-4 py-2 text-sm font-semibold text-white"
                    >
                      {tp('Lend')}
                    </button>
                  </div>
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
          onClose={() => {
            setCommitmentListing(null);
            setInitialAmount(undefined);
          }}
          listing={commitmentListing}
          initialAmountRupees={initialAmount}
          onCommitmentSuccess={() => {
            // Keep the window open on its "Done" step; just refresh funding progress behind it.
            fetchListings();
          }}
        />
      )}
    </div>
    </CompareProvider>
    </WatchlistProvider>
  );
}
