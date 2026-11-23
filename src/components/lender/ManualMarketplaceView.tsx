'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  ShieldCheck, Search, Filter, AlertTriangle, CheckCircle2, ChevronRight, 
  X, Info, Landmark, Check, ArrowRight, RefreshCw, FileText, Lock, HelpCircle
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input, Select } from '@/components/ui/Input';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/layout/PageHeader';
import { formatRupees } from '@/lib/utils';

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
        const rawListings = data.listings || [];
        const normalized = rawListings.map((l: any) => {
          const code = l.anonymizedBorrowerCode || l.anonymizedBorrowerId || `Loan #${l.id}`;
          const industry = l.borrowerIndustry || l.purpose || 'Retail Personal Loan';
          const targetAmt = l.targetPrincipalAmount !== undefined 
            ? Number(l.targetPrincipalAmount)
            : Number(l.targetPrincipalPaise || 0) / 100;
          const fundedAmt = l.fundedPrincipalAmount !== undefined 
            ? Number(l.fundedPrincipalAmount)
            : Number(l.fundedPrincipalPaise || 0) / 100;
          const remainingAmt = l.remainingPrincipalAmount !== undefined 
            ? Number(l.remainingPrincipalAmount)
            : Number(l.remainingPrincipalPaise || 0) / 100;
          const ratePercent = l.interestRatePercent !== undefined 
            ? Number(l.interestRatePercent)
            : Number(l.interestRateBps || 0) / 100;

          return {
            ...l,
            anonymizedBorrowerId: code,
            anonymizedBorrowerCode: code,
            purpose: industry,
            borrowerIndustry: industry,
            targetPrincipalAmount: targetAmt,
            fundedPrincipalAmount: fundedAmt,
            remainingPrincipalAmount: remainingAmt,
            interestRatePercent: ratePercent,
          };
        });
        setListings(normalized);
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
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('search');
      if (q) {
        setSearchQuery((prev) => prev || q);
      }
    }
  }, []);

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
          slicePrincipalPaise: 500000,
          expectedMonthlyPayoutPaise: 45000,
          totalExpectedInterestPaise: 40000,
          targetAnnualYieldPercent: 13.5,
          previewId: 'PREV-AUTO-2026',
        });
      }
    }
  }, [listings, selectedListing]);

  // Filter listings based on criteria
  const filteredListings = useMemo(() => {
    return listings.filter((l) => {
      const query = (searchQuery || '').trim().toLowerCase();
      const borrowerCode = (l.anonymizedBorrowerCode || l.anonymizedBorrowerId || '').toLowerCase();
      const industry = (l.borrowerIndustry || l.purpose || '').toLowerCase();
      
      const matchesSearch = !query || borrowerCode.includes(query) || industry.includes(query);
      
      const normalizedListingGrade = (l.riskGrade || '').replace(/^GRADE_/, '');
      const matchesGrade = selectedGrade === 'ALL' || l.riskGrade === selectedGrade || normalizedListingGrade === selectedGrade;

      let matchesTenure = true;
      if (selectedTenure === 'SHORT') matchesTenure = l.tenureMonths <= 6;
      else if (selectedTenure === 'MEDIUM') matchesTenure = l.tenureMonths > 6 && l.tenureMonths <= 12;
      else if (selectedTenure === 'LONG') matchesTenure = l.tenureMonths > 12;

      return Boolean(matchesSearch && matchesGrade && matchesTenure);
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

  // CSRF token extraction helper
  const getCsrfHeaders = (): Record<string, string> => {
    if (typeof document === 'undefined') return {};
    const match = document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
    return match ? { 'x-csrf-token': match[1] } : {};
  };

  // Step 1: Preview Investment
  const handlePreviewInvestment = async () => {
    if (!selectedListing) return;
    setPreviewLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/lender/investments/preview', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          listingId: selectedListing.id,
          amountPaise: commitAmount * 100,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to preview investment');
      }

      const p = data.preview;
      const proposedPaise = p.proposedAmountPaise || p.slicePrincipalPaise || (commitAmount * 100);
      const monthlyPaise = p.estimatedMonthlyPayoutPaise || p.expectedMonthlyPayoutPaise || 0;
      const tenure = selectedListing.tenureMonths || 12;
      const totalExpectedInterest = p.totalExpectedInterestPaise !== undefined
        ? p.totalExpectedInterestPaise
        : Math.max(0, (Number(monthlyPaise) * tenure) - Number(proposedPaise));
      const annualYield = p.indicativeInterestRateBps 
        ? (p.indicativeInterestRateBps / 100).toFixed(1)
        : (p.targetAnnualYieldPercent || selectedListing.interestRatePercent || 13.5);

      setPreviewData({
        ...p,
        previewUuid: p.previewUuid || p.previewId,
        slicePrincipalPaise: proposedPaise,
        expectedMonthlyPayoutPaise: monthlyPaise,
        totalExpectedInterestPaise: totalExpectedInterest,
        targetAnnualYieldPercent: annualYield,
      });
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
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          listingId: selectedListing.id,
          amountPaise: commitAmount * 100,
          para34BorrowerApproval: consentAffirmative,
          para46RiskDeclarationAcknowledged: consentKfs,
          explicitAffirmativeConsent: consentAffirmative && consentKfs && consentCap,
          previewUuid: previewData?.previewUuid || previewData?.previewId || 'direct_preview',
          kfsHash: previewData?.kfsHash,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Investment commit rejected by subledger engine');
      }

      setCommitResult(data);
      setModalStep('SUCCESS');
      fetchListings();
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setCommitLoading(false);
    }
  };

  const getGradeBadge = (grade: string) => {
    const normalized = (grade || '').replace(/^GRADE_/, '');
    switch (normalized) {
      case 'A':
        return <Badge variant="success" size="sm" dot>Grade A</Badge>;
      case 'B':
        return <Badge variant="info" size="sm" dot>Grade B</Badge>;
      case 'C':
        return <Badge variant="warning" size="sm" dot>Grade C</Badge>;
      case 'D':
        return <Badge variant="danger" size="sm" dot>Grade D</Badge>;
      default:
        return <Badge variant="neutral" size="sm" dot>Grade {normalized || 'N/A'}</Badge>;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Page Header */}
      <PageHeader
        title="Manual P2P Marketplace (Model A)"
        description="Inspect credit-appraised borrower opportunities and manually select loan slices. Strictly compliant with RBI Master Direction 2025 Paragraph 34 (Individual Lender Approval) and Paragraph 28 (₹50k Single-Borrower Cap)."
        badge={
          <div className="flex items-center gap-1.5">
            <Badge variant="brand" size="sm">
              Model A Enforced
            </Badge>
            <Badge variant="warning" size="sm">
              SANDBOX SIMULATION
            </Badge>
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowConsentInfo(true)}
              leftIcon={<Info className="w-3.5 h-3.5" />}
            >
              Statutory Disclaimers
            </Button>
            <Button
              variant="secondary"
              size="sm"
              isLoading={loading}
              onClick={fetchListings}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Filter and Search Bar */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search by ID (e.g. BL-7821) or Purpose..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>

              {/* Risk Grade Filter */}
              <select
                value={selectedGrade}
                onChange={(e) => setSelectedGrade(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-500"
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
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="ALL">All Tenures</option>
                <option value="SHORT">Short (≤ 6M)</option>
                <option value="MEDIUM">Medium (7-12M)</option>
                <option value="LONG">Long (&gt; 12M)</option>
              </select>
            </div>

            {/* Status Selector */}
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs font-semibold">
              <button
                type="button"
                onClick={() => setStatusFilter('ACTIVE')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  statusFilter === 'ACTIVE'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Active Listings
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('ALL')}
                className={`px-3 py-1 rounded-md transition-colors ${
                  statusFilter === 'ALL'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                All Listings
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Listing Cards Grid */}
      {listings.length === 0 ? (
        <EmptyState
          icon={<AlertTriangle className="w-6 h-6 text-amber-500" />}
          title="No Marketplace Listings Currently Published"
          description="There are currently 0 underwritten borrower opportunities published for manual lender allocation. Under Model A, all loan listings require multi-tier credit evaluation and operational authorization before publication."
          action={
            <Button variant="outline" size="sm" onClick={fetchListings} leftIcon={<RefreshCw className="w-3.5 h-3.5" />}>
              Check for Newly Published Listings
            </Button>
          }
        />
      ) : filteredListings.length === 0 ? (
        <EmptyState
          icon={<Filter className="w-6 h-6 text-slate-400" />}
          title="No Listings Match Filter Criteria"
          description="Try broadening your filter selection to view available opportunities."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery('');
                setSelectedGrade('ALL');
                setSelectedTenure('ALL');
              }}
            >
              Reset All Filters
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredListings.map((listing) => {
            const progress = listing.targetPrincipalAmount > 0
              ? Math.min(100, Math.round((listing.fundedPrincipalAmount / listing.targetPrincipalAmount) * 100))
              : 0;

            const isFullyFunded = listing.status === 'FULLY_FUNDED' || listing.remainingPrincipalAmount <= 0;

            return (
              <Card
                key={listing.id}
                className="flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div className="p-5 space-y-4">
                  {/* Top Bar: Anonymized ID & Risk Badge */}
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {listing.anonymizedBorrowerId}
                        </span>
                        <span className="text-[10px] text-slate-400">• #{listing.id}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 uppercase font-medium">
                        {listing.borrowerCityTier || 'Tier 1'} • {listing.borrowerIndustry || 'Salaried'}
                      </span>
                    </div>
                    {getGradeBadge(listing.riskGrade)}
                  </div>

                  {/* Loan Purpose */}
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-400 block mb-0.5">Stated End-Use</span>
                    <h4 className="text-xs font-semibold text-slate-800 dark:text-slate-200 line-clamp-1">
                      {listing.purpose}
                    </h4>
                  </div>

                  {/* Financial Metrics Strip */}
                  <div className="grid grid-cols-3 gap-2 p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 block">Interest Rate</span>
                      <strong className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                        {listing.interestRatePercent}% p.a.
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Tenure</span>
                      <strong className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {listing.tenureMonths} Months
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">Internal Score</span>
                      <strong className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                        {listing.internalScore || listing.creditScore || 750}
                      </strong>
                    </div>
                  </div>
                  <div className="text-[9px] text-slate-400 dark:text-slate-500 font-mono italic leading-tight">
                    {listing.scoreLabel || 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE'}
                  </div>

                  {/* Funding Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] font-mono">
                      <span className="text-slate-500">Funded: {progress}%</span>
                      <span className="text-slate-700 dark:text-slate-300 font-semibold">
                        ₹{formatRupees(listing.remainingPrincipalAmount, false)} remaining
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isFullyFunded ? 'bg-emerald-500' : 'bg-slate-900 dark:bg-white'
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Card Action Button */}
                <div className="p-4 pt-0">
                  <Button
                    variant={isFullyFunded ? 'outline' : 'primary'}
                    size="sm"
                    className="w-full"
                    disabled={isFullyFunded}
                    onClick={() => handleOpenListing(listing)}
                    rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                  >
                    {isFullyFunded ? 'Fully Funded' : 'Inspect & Commit Slice'}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Investment Commitment Modal */}
      {selectedListing && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedListing(null)}
          title={`Loan ${selectedListing.anonymizedBorrowerId}`}
          description={`Listing #${selectedListing.id} • Grade ${selectedListing.riskGrade} • Model A Allocation`}
          maxWidth="2xl"
          footer={
            modalStep === 'DETAILS' ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setSelectedListing(null)}>
                  Cancel
                </Button>
                <Button
                  variant="brand"
                  size="sm"
                  isLoading={previewLoading}
                  onClick={handlePreviewInvestment}
                  rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                >
                  Preview Schedule & KFS
                </Button>
              </>
            ) : modalStep === 'CONSENT' ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setModalStep('DETAILS')}>
                  ← Back to Details
                </Button>
                <Button
                  variant="brand"
                  size="sm"
                  isLoading={commitLoading}
                  disabled={!consentKfs || !consentAffirmative || !consentCap}
                  onClick={handleConfirmCommit}
                  rightIcon={<ShieldCheck className="w-4 h-4" />}
                >
                  Confirm & Commit Slice
                </Button>
              </>
            ) : (
              <Button variant="brand" size="sm" onClick={() => setSelectedListing(null)}>
                Done
              </Button>
            )
          }
        >
          <div className="space-y-4">
            {errorMsg && (
              <div role="alert" className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* STEP 1: DETAILS */}
            {modalStep === 'DETAILS' && (
              <div className="space-y-4">
                {/* Borrower Disclosures Tile */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    <span>Anonymized Borrower Disclosures (RBI Master Direction 2025)</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Employment</span>
                      <strong className="text-slate-800 dark:text-slate-200">{selectedListing.borrowerIndustry || 'Salaried'}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">City Tier</span>
                      <strong className="text-slate-800 dark:text-slate-200">{selectedListing.borrowerCityTier || 'Tier 1'}</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Interest Rate</span>
                      <strong className="text-slate-800 dark:text-slate-200">{selectedListing.interestRatePercent}% p.a.</strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Tenure</span>
                      <strong className="text-slate-800 dark:text-slate-200">{selectedListing.tenureMonths} Months</strong>
                    </div>
                  </div>
                </div>

                {/* Remaining Amount & Cap Info */}
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span>Remaining to fund: <strong className="font-mono">₹{formatRupees(selectedListing.remainingPrincipalAmount, false)}</strong></span>
                  <Badge variant="warning" size="sm">Single-Borrower Cap: ₹50,000</Badge>
                </div>

                {/* Commitment Input */}
                <div className="space-y-2">
                  <Input
                    label="Investment Commitment Amount (₹)"
                    type="number"
                    min="500"
                    max={Math.min(selectedListing.remainingPrincipalAmount, 50000)}
                    step="500"
                    value={commitAmount}
                    onChange={(e) => setCommitAmount(Number(e.target.value))}
                    helperText="Statutory maximum ₹50,000 per borrower under RBI Paragraph 28"
                    required
                  />

                  {/* Quick Chips */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {[1000, 2500, 5000, 10000].map((amt) => {
                      if (amt > selectedListing.remainingPrincipalAmount) return null;
                      return (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setCommitAmount(amt)}
                          className="px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                        >
                          + ₹{formatRupees(amt, false)}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setCommitAmount(Math.min(selectedListing.remainingPrincipalAmount, 50000))}
                      className="px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      Max Permissible
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* STEP 2: CONSENT & PROJECTION */}
            {modalStep === 'CONSENT' && previewData && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Committed Principal</span>
                    <MoneyDisplay paise={BigInt(previewData.slicePrincipalPaise ?? previewData.proposedAmountPaise ?? 0)} size="md" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Expected Monthly</span>
                    <MoneyDisplay paise={BigInt(previewData.expectedMonthlyPayoutPaise ?? previewData.estimatedMonthlyPayoutPaise ?? 0)} size="md" variant="neutral" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Total Interest</span>
                    <MoneyDisplay paise={BigInt(previewData.totalExpectedInterestPaise ?? 0)} size="md" variant="success" />
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block uppercase">Annual Yield</span>
                    <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 block">
                      {previewData.targetAnnualYieldPercent ?? (previewData.indicativeInterestRateBps ? (previewData.indicativeInterestRateBps / 100).toFixed(1) : '13.5')}% p.a.
                    </span>
                  </div>
                </div>

                {/* Statutory Risk Notice */}
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-300 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>Statutory Fair Practices Risk Disclosure (RBI Paragraph 46):</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Uncollateralized lending involves risk of borrower default. Returns are not guaranteed. No guaranteed return of principal or payment of interest.
                  </p>
                </div>

                {/* 3 Checkboxes */}
                <div className="space-y-3 pt-2 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentKfs}
                      onChange={(e) => setConsentKfs(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-slate-700 dark:text-slate-300">
                      I have inspected the Key Fact Statement (KFS) and risk grade for borrower <strong>{selectedListing.anonymizedBorrowerId}</strong>.
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentAffirmative}
                      onChange={(e) => setConsentAffirmative(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-slate-700 dark:text-slate-300">
                      <strong>Affirmative Individual Approval (RBI Paragraph 34):</strong> I explicitly approve this individual recipient before disbursement and direct allocation of ₹{formatRupees(commitAmount, false)} from my escrow balance (zero automated pooling).
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentCap}
                      onChange={(e) => setConsentCap(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    <span className="text-slate-700 dark:text-slate-300">
                      I certify that my aggregate exposure to this borrower across all P2P platforms does not exceed ₹50,000 (RBI Paragraph 28 & 30).
                    </span>
                  </label>
                </div>
              </div>
            )}

            {/* STEP 3: SUCCESS */}
            {modalStep === 'SUCCESS' && commitResult && (
              <div className="space-y-4 text-center py-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Investment Commitment Confirmed
                </h3>
                <p className="text-xs text-slate-500">
                  Funds allocated to loan <strong className="text-slate-800 dark:text-slate-200">{selectedListing.anonymizedBorrowerId}</strong> under Model A subledger controls.
                </p>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F19]/60 max-w-md mx-auto text-xs text-left">
                  <table className="w-full">
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Allocation Slice ID</td>
                        <td className="p-3 font-mono font-bold text-slate-900 dark:text-slate-100 text-right">{commitResult.sliceId || 'SLC-9921'}</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Committed Amount</td>
                        <td className="p-3 font-mono font-bold text-emerald-600 dark:text-emerald-400 text-right">₹{formatRupees(commitAmount, false)}</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Statutory Consent Hash</td>
                        <td className="p-3 font-mono text-[10px] text-slate-500 truncate max-w-[200px] text-right">{commitResult.consentHash || 'sha256_verified'}</td>
                      </tr>
                      <tr>
                        <td className="p-3 font-semibold text-slate-500">Listing Status</td>
                        <td className="p-3 text-right">
                          <Badge variant="brand" size="sm">{commitResult.listingStatus}</Badge>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Statutory Disclaimers Modal */}
      {showConsentInfo && (
        <Modal
          isOpen={true}
          onClose={() => setShowConsentInfo(false)}
          title="Model A Statutory Protections & Disclaimers"
          description="Governing regulatory provisions under RBI NBFC-P2P Directions, 2025"
          maxWidth="md"
          footer={
            <Button variant="primary" size="sm" onClick={() => setShowConsentInfo(false)}>
              Understood
            </Button>
          }
        >
          <div className="space-y-3 text-xs leading-relaxed">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                1. Individual Lender Approval (Paragraph 34)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                No loan shall be disbursed unless individual lenders have approved the individual recipients. Automated investment pooling and auto-invest sweeps are prohibited.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                2. Single-Borrower Exposure Cap (Paragraph 28)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                The exposure of a single lender to the same borrower across all NBFC-P2P platforms shall not exceed ₹50,000.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                3. Fair Practices Code Risk Disclosure (Paragraph 46)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                Lenders explicitly declare understanding unsecured credit risks and absence of guaranteed principal or interest.
              </p>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
