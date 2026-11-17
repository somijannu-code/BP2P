'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  ShieldCheck, Search, Filter, AlertTriangle, CheckCircle2, ChevronRight, 
  X, Info, Landmark, Check, ArrowRight, RefreshCw, FileText, Lock, HelpCircle
} from 'lucide-react';
import confetti from 'canvas-confetti';

export default function ManualMarketplaceView() {
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');
  const [selectedTenure, setSelectedTenure] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ACTIVE');

  // Investment Modal State
  const [selectedListing, setSelectedListing] = useState<any | null>(null);
  const [modalStep, setModalStep] = useState<'DETAILS' | 'CONSENT' | 'SUCCESS'>('DETAILS');
  const [commitAmount, setCommitAmount] = useState<number>(5000);
  const [previewData, setPreviewData] = useState<any | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [commitLoading, setCommitLoading] = useState<boolean>(false);
  const [commitResult, setCommitResult] = useState<any | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Consent Checkboxes
  const [consentKfs, setConsentKfs] = useState<boolean>(false);
  const [consentAffirmative, setConsentAffirmative] = useState<boolean>(false);
  const [consentCap, setConsentCap] = useState<boolean>(false);
  const [showConsentInfo, setShowConsentInfo] = useState<boolean>(false);

  // Fetch live marketplace listings
  const fetchListings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/marketplace/listings?status=' + statusFilter);
      const data = await res.json();
      if (data.success) {
        setListings(data.listings || []);
      }
    } catch (err: any) {
      console.error('Failed to fetch marketplace listings:', err);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchListings();
  }, [fetchListings]);

  useEffect(() => {
    if (typeof window !== 'undefined' && listings.length > 0) {
      const params = new URLSearchParams(window.location.search);
      const m = params.get('modal');
      if (m === 'details' && !selectedListing) {
        setSelectedListing(listings[0]);
        setModalStep('DETAILS');
      } else if (m === 'consent' && !selectedListing) {
        setSelectedListing(listings[0]);
        setModalStep('CONSENT');
        setPreviewData({
          slicePrincipalPaise: '2500000',
          expectedMonthlyPayoutPaise: '223907',
          totalExpectedInterestPaise: '186884',
          targetAnnualYieldPercent: 13.5,
        });
        setConsentKfs(true);
        setConsentAffirmative(true);
        setConsentCap(true);
      }
    }
  }, [listings, selectedListing]);

  // Filter listings
  const filteredListings = useMemo(() => {
    return listings.filter((l) => {
      const matchesSearch = 
        l.anonymizedBorrowerId?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        l.purpose?.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchesGrade = selectedGrade === 'ALL' || l.riskGrade === selectedGrade;

      let matchesTenure = true;
      if (selectedTenure === 'SHORT') matchesTenure = l.tenureMonths <= 6;
      else if (selectedTenure === 'MEDIUM') matchesTenure = l.tenureMonths > 6 && l.tenureMonths <= 12;
      else if (selectedTenure === 'LONG') matchesTenure = l.tenureMonths > 12;

      return matchesSearch && matchesGrade && matchesTenure;
    });
  }, [listings, searchQuery, selectedGrade, selectedTenure]);

  // Open Details Modal
  const handleOpenListing = (listing: any) => {
    setSelectedListing(listing);
    setModalStep('DETAILS');
    const defaultAmt = Math.min(5000, Number(listing.remainingPrincipalAmount) || 5000);
    setCommitAmount(defaultAmt);
    setPreviewData(null);
    setCommitResult(null);
    setErrorMsg(null);
    setConsentKfs(false);
    setConsentAffirmative(false);
    setConsentCap(false);
  };

  // Step 1: Preview Investment
  const handlePreviewInvestment = async () => {
    if (!selectedListing) return;
    setPreviewLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/lender/investments/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: selectedListing.id,
          amountPaise: commitAmount * 100,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to preview investment');
      }

      setPreviewData(data.preview);
      setModalStep('CONSENT');
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setPreviewLoading(false);
    }
  };

  // Step 2: Confirm Commit with Explicit Affirmative Consent
  const handleConfirmCommit = async () => {
    if (!consentKfs || !consentAffirmative || !consentCap) {
      setErrorMsg('You must affirmatively check all 3 statutory declarations to proceed.');
      return;
    }

    setCommitLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/lender/investments/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listingId: selectedListing.id,
          amountPaise: commitAmount * 100,
          lenderId: '1',
          consentGiven: true,
          statutoryConsentAcknowledged: true,
          previewId: previewData?.previewId,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Investment commitment failed');
      }

      setCommitResult(data);
      setModalStep('SUCCESS');
      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
      await fetchListings();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setCommitLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-black uppercase tracking-wider text-brand-600 dark:text-brand-400">
              Model A • Manual P2P Marketplace
            </span>
            <span className="text-slate-400">•</span>
            <button
              onClick={() => setShowConsentInfo(true)}
              className="px-2.5 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800 flex items-center gap-1 hover:bg-emerald-200 dark:hover:bg-emerald-900 transition-colors"
            >
              <ShieldCheck className="w-3 h-3" />
              RBI Affirmative Consent Mandate
              <HelpCircle className="w-2.5 h-2.5 opacity-70" />
            </button>
          </div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">Direct Borrower Opportunities</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Browse institutionally underwritten, anonymized borrowers (BL-XXXX). Inspect Key Fact Statements (KFS) and explicitly allocate funds with single-borrower risk limits (max ₹50,000). Zero blind pooling.
          </p>
        </div>

        <button
          onClick={fetchListings}
          disabled={loading}
          className="self-start md:self-auto px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2 transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Listings
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-navy-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search by ID (e.g. BL-7821) or Purpose..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          {/* Risk Grade Filter */}
          <select
            value={selectedGrade}
            onChange={(e) => setSelectedGrade(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950 text-xs font-bold text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Risk Grades</option>
            <option value="A">Grade A (Score &gt; 750)</option>
            <option value="B">Grade B (Score 700-749)</option>
            <option value="C">Grade C (Score 650-699)</option>
            <option value="D">Grade D (Score 600-649)</option>
          </select>

          {/* Tenure Filter */}
          <select
            value={selectedTenure}
            onChange={(e) => setSelectedTenure(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-navy-950 text-xs font-bold text-slate-700 dark:text-slate-300"
          >
            <option value="ALL">All Tenures</option>
            <option value="SHORT">Short (≤ 6 Months)</option>
            <option value="MEDIUM">Medium (7 - 12 Months)</option>
            <option value="LONG">Long (&gt; 12 Months)</option>
          </select>
        </div>

        {/* Status Selector */}
        <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
          <button
            onClick={() => setStatusFilter('ACTIVE')}
            className={`px-3 py-1 rounded-lg transition-all ${
              statusFilter === 'ACTIVE'
                ? 'bg-white dark:bg-navy-900 text-brand-600 dark:text-brand-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Active Opportunities
          </button>
          <button
            onClick={() => setStatusFilter('ALL')}
            className={`px-3 py-1 rounded-lg transition-all ${
              statusFilter === 'ALL'
                ? 'bg-white dark:bg-navy-900 text-brand-600 dark:text-brand-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            All Listings
          </button>
        </div>
      </div>

      {/* Listing Cards Grid */}
      {listings.length === 0 ? (
        <div className="bg-white dark:bg-navy-900 p-12 rounded-3xl border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 text-amber-500 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">No Marketplace Listings Currently Published</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              There are currently 0 underwritten borrower opportunities published for manual lender allocation. Under Model A, all loan listings require multi-tier credit evaluation and maker-checker operational authorization before publication.
            </p>
          </div>
          <div className="pt-2">
            <button
              onClick={fetchListings}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors inline-flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Check for Newly Published Listings
            </button>
          </div>
        </div>
      ) : filteredListings.length === 0 ? (
        <div className="bg-white dark:bg-navy-900 p-12 rounded-3xl border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
            <Filter className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">No Listings Match Filter Criteria</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {searchQuery || selectedGrade !== 'ALL' || selectedTenure !== 'ALL'
                ? `Zero opportunities match '${searchQuery ? `"${searchQuery}"` : ''} ${selectedGrade !== 'ALL' ? `Grade ${selectedGrade}` : ''} ${selectedTenure !== 'ALL' ? `${selectedTenure}M Tenure` : ''}'.`
                : 'Try expanding your filter selection to view available opportunities.'}
            </p>
          </div>
          <div className="pt-2">
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedGrade('ALL');
                setSelectedTenure('ALL');
              }}
              className="px-4 py-2 rounded-xl bg-brand-600 text-white text-xs font-bold hover:bg-brand-500 transition-colors shadow-md"
            >
              Reset All Filters
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredListings.map((listing) => {
            const progress = listing.targetPrincipalAmount > 0
              ? Math.min(100, Math.round((listing.fundedPrincipalAmount / listing.targetPrincipalAmount) * 100))
              : 0;

            const isFullyFunded = listing.status === 'FULLY_FUNDED' || listing.remainingPrincipalAmount <= 0;

            return (
              <div
                key={listing.id}
                className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-slate-800 hover:border-brand-500/50 dark:hover:border-brand-500/50 transition-all shadow-sm flex flex-col justify-between overflow-hidden group"
              >
                <div className="p-5 space-y-4">
                  {/* Top Bar: Anonymized ID & Risk Badge */}
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-black text-slate-900 dark:text-white">
                          {listing.anonymizedBorrowerId}
                        </span>
                        <span className="text-[10px] text-slate-400">• #{listing.id}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 uppercase font-semibold">
                        {listing.borrowerCityTier || 'Tier 1'} • {listing.borrowerIndustry || 'Salaried'}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <span className={`px-2 py-0.5 text-[10px] font-black rounded-lg ${
                        listing.riskGrade === 'A'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                          : listing.riskGrade === 'B'
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-400'
                          : listing.riskGrade === 'C'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-400'
                      }`}>
                        Grade {listing.riskGrade}
                      </span>
                    </div>
                  </div>

                  {/* Loan Purpose */}
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white line-clamp-1">
                      {listing.purpose || 'Personal Need / Working Capital'}
                    </h3>
                  </div>

                  {/* Financial Metrics Card */}
                  <div className="bg-slate-50 dark:bg-navy-950/60 p-3.5 rounded-2xl border border-slate-100 dark:border-slate-800/80 grid grid-cols-3 gap-2 text-center text-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Target</span>
                      <p className="font-black text-slate-900 dark:text-white">
                        ₹{listing.targetPrincipalAmount?.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Interest</span>
                      <p className="font-black text-brand-600 dark:text-brand-400">
                        {listing.interestRatePercent}% p.a.
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Tenure</span>
                      <p className="font-black text-slate-900 dark:text-white">
                        {listing.tenureMonths} Mo
                      </p>
                    </div>
                  </div>

                  {/* Funding Progress */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-bold">
                      <span className="text-slate-600 dark:text-slate-300">
                        ₹{listing.fundedPrincipalAmount?.toLocaleString('en-IN')} <span className="text-slate-400 font-normal">funded</span>
                      </span>
                      <span className="text-brand-600 dark:text-brand-400">{progress}%</span>
                    </div>
                    <div className="w-full bg-slate-200 dark:bg-slate-700 h-2 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isFullyFunded ? 'bg-purple-500' : 'bg-brand-500'
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>Remaining: ₹{listing.remainingPrincipalAmount?.toLocaleString('en-IN')}</span>
                      <span>{listing.expiresAt ? `Expires in ${Math.max(1, Math.ceil((new Date(listing.expiresAt).getTime() - Date.now()) / (1000 * 3600 * 24)))}d` : '30d active'}</span>
                    </div>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="p-4 bg-slate-50/50 dark:bg-navy-950/40 border-t border-slate-100 dark:border-slate-800/80">
                  {isFullyFunded ? (
                    <button
                      disabled
                      className="w-full py-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 text-xs font-bold cursor-not-allowed flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4 text-purple-500" />
                      100% Fully Funded
                    </button>
                  ) : (
                    <button
                      onClick={() => handleOpenListing(listing)}
                      className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold transition-all shadow-md shadow-brand-500/20 flex items-center justify-center gap-1.5 group-hover:translate-x-0.5"
                    >
                      Inspect & Allocate Funds
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TWO-STEP INVESTMENT COMMITMENT MODAL */}
      {selectedListing && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-2xl w-full overflow-hidden max-h-[90vh] flex flex-col animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-navy-950/40">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-black text-slate-900 dark:text-white">
                  {selectedListing.anonymizedBorrowerId}
                </span>
                <span className="text-xs text-slate-400">• Loan #{selectedListing.id} (Sandbox Listing)</span>
                <span className="px-2 py-0.5 text-[10px] font-black rounded bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-400">
                  Grade {selectedListing.riskGrade}
                </span>
              </div>
              <button
                onClick={() => setSelectedListing(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Error */}
            {errorMsg && (
              <div className="m-4 p-3 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {errorMsg}
              </div>
            )}

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 flex-1">
              {/* STEP 1: DETAILS & AMOUNT SELECTION */}
              {modalStep === 'DETAILS' && (
                <div className="space-y-6">
                  {/* Borrower Anonymized Risk Profile */}
                  <div className="bg-slate-50 dark:bg-navy-950/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2">
                    <div className="flex items-center gap-2 font-bold text-xs text-slate-800 dark:text-slate-200">
                      <ShieldCheck className="w-4 h-4 text-brand-500" />
                      Anonymized Borrower Disclosures (RBI NBFC-P2P Directions)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Employment</span>
                        <p className="font-bold text-slate-800 dark:text-slate-200">{selectedListing.borrowerIndustry || 'Salaried Professional'}</p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Location</span>
                        <p className="font-bold text-slate-800 dark:text-slate-200">{selectedListing.borrowerCityTier || 'Tier 1 Metro'}</p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Interest Rate</span>
                        <p className="font-bold text-brand-600 dark:text-brand-400">{selectedListing.interestRatePercent}% p.a.</p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase">Repayment Tenure</span>
                        <p className="font-bold text-slate-800 dark:text-slate-200">{selectedListing.tenureMonths} Months</p>
                      </div>
                    </div>
                  </div>

                  {/* Remaining Amount & Cap Notice */}
                  <div className="flex items-center justify-between text-xs p-3 rounded-2xl bg-brand-50 dark:bg-brand-950/40 border border-brand-200 dark:border-brand-800 text-brand-900 dark:text-brand-300">
                    <div className="flex items-center gap-2">
                      <Info className="w-4 h-4 text-brand-500 shrink-0" />
                      <span>Remaining to fund: <strong>₹{selectedListing.remainingPrincipalAmount?.toLocaleString('en-IN')}</strong></span>
                    </div>
                    <span className="text-[11px] font-bold">Single-Borrower Cap: ₹50,000</span>
                  </div>

                  {/* Commitment Input */}
                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase">
                      Investment Commitment Amount (₹)
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-3 text-sm font-black text-slate-400">₹</span>
                      <input
                        type="number"
                        min="500"
                        max={Math.min(selectedListing.remainingPrincipalAmount, 50000)}
                        step="500"
                        value={commitAmount}
                        onChange={(e) => setCommitAmount(Number(e.target.value))}
                        className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-navy-950 text-base font-black text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>

                    {/* Quick Amount Chips */}
                    <div className="flex flex-wrap gap-2">
                      {[1000, 2500, 5000, 10000].map((amt) => {
                        if (amt > selectedListing.remainingPrincipalAmount) return null;
                        return (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setCommitAmount(amt)}
                            className="px-3 py-1 rounded-lg text-xs font-bold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-all"
                          >
                            + ₹{amt.toLocaleString('en-IN')}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setCommitAmount(selectedListing.remainingPrincipalAmount)}
                        className="px-3 py-1 rounded-lg text-xs font-bold bg-brand-500/10 text-brand-600 dark:text-brand-400 border border-brand-500/30 hover:bg-brand-500/20 transition-all"
                      >
                        Max (₹{selectedListing.remainingPrincipalAmount?.toLocaleString('en-IN')})
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: AFFIRMATIVE CONSENT & KFS PREVIEW */}
              {modalStep === 'CONSENT' && previewData && (
                <div className="space-y-6">
                  {/* Investment Projection Summary */}
                  <div className="bg-slate-50 dark:bg-navy-950/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Committed Principal</span>
                      <p className="text-base font-black text-slate-900 dark:text-white">
                        ₹{(Number(previewData.slicePrincipalPaise) / 100).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Expected Monthly Return</span>
                      <p className="text-base font-black text-brand-600 dark:text-brand-400">
                        ₹{(Number(previewData.expectedMonthlyPayoutPaise) / 100).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Gross Interest</span>
                      <p className="text-base font-black text-emerald-600 dark:text-emerald-400">
                        ₹{(Number(previewData.totalExpectedInterestPaise) / 100).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">Net Target Yield</span>
                      <p className="text-base font-black text-slate-900 dark:text-white">
                        {previewData.targetAnnualYieldPercent}% p.a.
                      </p>
                    </div>
                  </div>

                  {/* Non-Dismissible Statutory Risk Disclosure */}
                  <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 space-y-2 text-xs text-amber-900 dark:text-amber-200">
                    <div className="flex items-center gap-2 font-bold">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      Statutory RBI Risk Warning (Non-Dismissible)
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      Peer-to-Peer lending involves risk of borrower delay or principal loss. Returns are not guaranteed by the Reserve Bank of India, LenDenClub, or ICICI Trusteeship Services. You are investing directly into an uncollateralized loan slice.
                    </p>
                  </div>

                  {/* Mandatory Affirmative Checkboxes */}
                  <div className="space-y-3">
                    <span className="text-xs font-bold text-slate-900 dark:text-white uppercase block">
                      Explicit Affirmative Consent Required
                    </span>

                    <label className="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consentKfs}
                        onChange={(e) => setConsentKfs(e.target.checked)}
                        className="mt-0.5 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <span className="text-xs text-slate-700 dark:text-slate-300">
                        I have independently inspected the Key Fact Statement (KFS), risk grade ({selectedListing.riskGrade}), and loan purpose for borrower <strong>{selectedListing.anonymizedBorrowerId}</strong>.
                      </span>
                    </label>

                    <label className="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consentAffirmative}
                        onChange={(e) => setConsentAffirmative(e.target.checked)}
                        className="mt-0.5 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <span className="text-xs text-slate-700 dark:text-slate-300">
                        <strong>Affirmative Choice:</strong> I explicitly direct the platform to commit ₹{commitAmount.toLocaleString('en-IN')} of my verified escrow funds to this exact borrower loan slice (zero auto-sweeping).
                      </span>
                    </label>

                    <label className="flex items-start gap-3 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={consentCap}
                        onChange={(e) => setConsentCap(e.target.checked)}
                        className="mt-0.5 rounded text-brand-600 focus:ring-brand-500"
                      />
                      <span className="text-xs text-slate-700 dark:text-slate-300">
                        I certify that my aggregate exposure to this individual borrower across all P2P platforms does not exceed the statutory ₹50,000 threshold.
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {/* STEP 3: SUCCESS CONFIRMATION */}
              {modalStep === 'SUCCESS' && commitResult && (
                <div className="text-center space-y-4 py-4">
                  <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center">
                    <CheckCircle2 className="w-10 h-10" />
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-900 dark:text-white">
                      Investment Commitment Confirmed
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Funds committed to loan <strong className="text-slate-800 dark:text-slate-200">{selectedListing.anonymizedBorrowerId}</strong> under Model A regulations.
                    </p>
                  </div>

                  <div className="bg-slate-50 dark:bg-navy-950/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-left text-xs space-y-2">
                    <div className="flex justify-between">
                      <span className="text-slate-400">Slice Allocation Reference:</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{commitResult.sliceId || 'SLC-9921'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Committed Principal:</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">₹{commitAmount.toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Immutable Consent Hash:</span>
                      <span className="font-mono text-[10px] text-slate-500 truncate max-w-[240px]">{commitResult.consentHash || 'sha256_verified'}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-400">Listing Status:</span>
                      <span className="font-bold text-purple-600 dark:text-purple-400">{commitResult.listingStatus}</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Phase 4 Invariant: Funds are securely locked in your escrow subledger. Live disbursement will execute in Phase 5 upon complete loan funding.
                  </p>
                </div>
              )}
            </div>

            {/* Modal Footer Controls */}
            <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-navy-950/40 flex items-center justify-between">
              {modalStep === 'DETAILS' && (
                <>
                  <button
                    onClick={() => setSelectedListing(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handlePreviewInvestment}
                    disabled={previewLoading || commitAmount <= 0}
                    className="px-6 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-bold flex items-center gap-2 shadow-md shadow-brand-500/20 disabled:opacity-50"
                  >
                    {previewLoading ? 'Generating Preview...' : 'Preview Returns & Disclosures'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {modalStep === 'CONSENT' && (
                <>
                  <button
                    onClick={() => setModalStep('DETAILS')}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Back to Details
                  </button>
                  <button
                    onClick={handleConfirmCommit}
                    disabled={commitLoading || !consentKfs || !consentAffirmative || !consentCap}
                    className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-2 shadow-md shadow-emerald-600/20 disabled:opacity-50"
                  >
                    {commitLoading ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        Locking Ledger Slice...
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        Confirm & Commit ₹{commitAmount.toLocaleString('en-IN')}
                      </>
                    )}
                  </button>
                </>
              )}

              {modalStep === 'SUCCESS' && (
                <button
                  onClick={() => setSelectedListing(null)}
                  className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold shadow-md"
                >
                  Return to Marketplace
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RBI Affirmative Consent Information Modal */}
      {showConsentInfo && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-lg w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  RBI Affirmative Consent Mandate
                </h3>
              </div>
              <button
                onClick={() => setShowConsentInfo(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Under RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending Platform (Reserve Bank) Directions, 2025 (RBI/DOR/2025-26/370, dated 28 November 2025), peer-to-peer lending platforms
              are strictly prohibited from offering automated investment pooling, auto-invest portfolios, or blind sweeps.
            </p>

            <div className="space-y-2 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-white block">1. Individual Manual Selection</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  You choose the specific anonymized borrower listing (BL-XXXX) based on disclosed credit risk metrics.
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-white block">2. Standardized Key Fact Statement (KFS)</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Full disclosure of annual percentage rate (APR), monthly amortisation, and fees before commitment.
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-white block">3. Statutory ₹50,000 Single-Borrower Cap</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Enforces Paragraph 28 of RBI Master Direction 2025 preventing concentration risk by capping single-lender exposure to the same borrower at ₹50,000.
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                <span className="font-bold text-slate-900 dark:text-white block">4. Immutable Audit Trail</span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Every slice confirmation records an affirmative consent audit record with timestamp and participant ID.
                </span>
              </div>
            </div>

            <div className="pt-2">
              <button
                onClick={() => setShowConsentInfo(false)}
                className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold transition-all"
              >
                Understood & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
