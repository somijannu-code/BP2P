'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Card, CardHeader, CardContent, CardFooter } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { PageHeader } from '@/components/layout/PageHeader';
import { 
  ShieldCheck, 
  AlertTriangle, 
  Search, 
  Info, 
  ArrowRight, 
  CheckCircle2, 
  Clock, 
  TrendingUp, 
  Percent, 
  RefreshCw,
  Building,
  MapPin,
  Briefcase,
  AlertCircle,
  Coins,
  Lock
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { LenderCommitmentWorkflowModal } from './LenderCommitmentWorkflowModal';
import { LenderCommitmentPortfolioView } from './LenderCommitmentPortfolioView';

export default function ManualMarketplaceView() {
  const [viewTab, setViewTab] = useState<'DISCOVERY' | 'PORTFOLIO'>('DISCOVERY');
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');
  const [selectedTenure, setSelectedTenure] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ACTIVE');

  // Modal States
  const [selectedListing, setSelectedListing] = useState<any | null>(null);
  const [commitmentListing, setCommitmentListing] = useState<any | null>(null);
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

  // Open Details Modal for Inspection
  const handleOpenListing = (listing: any) => {
    setSelectedListing(listing);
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
        description="Explore credit-appraised borrower opportunities under Model A governance. Strictly compliant with RBI Master Direction 2025 Paragraph 34 (Explicit Individual Lender Selection) and Paragraph 27/28 statutory exposure caps. Sandbox marketplace — discovery and inspection only. Lending, investment, commitment, funding, and disbursement are not available in this phase."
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

      {/* Scope Clarification Alert */}
      <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs text-blue-900 dark:text-blue-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
          <span>
            <strong>Phase 22 Model A Manual Commitment:</strong> Explicit individual lender selection, transparent calculations, and statutory exposure limit verification (RBI Master Directions 2025).
          </span>
        </div>
        <Badge variant="brand" size="sm">Phase 22 Model A</Badge>
      </div>

      {/* View Navigation Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-6">
        <button
          type="button"
          onClick={() => setViewTab('DISCOVERY')}
          className={`pb-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            viewTab === 'DISCOVERY'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Search className="w-4 h-4" />
          <span>Discover Opportunities</span>
          <Badge variant="neutral" size="sm">{filteredListings.length}</Badge>
        </button>

        <button
          type="button"
          onClick={() => setViewTab('PORTFOLIO')}
          className={`pb-3 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 ${
            viewTab === 'PORTFOLIO'
              ? 'border-brand-600 text-brand-600 dark:text-brand-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Coins className="w-4 h-4" />
          <span>My Commitments & Portfolio</span>
        </button>
      </div>

      {viewTab === 'PORTFOLIO' ? (
        <LenderCommitmentPortfolioView />
      ) : (
        <>
          {/* Filter and Search Bar */}
          <Card>
        <CardContent className="p-4">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search by ID (e.g. BL-7821) or Industry..."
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

      {/* Listings Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="animate-pulse h-64 bg-slate-100 dark:bg-slate-800/40" />
          ))}
        </div>
      ) : filteredListings.length === 0 ? (
        <Card className="text-center py-12">
          <CardContent className="space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
              <Search className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No borrower opportunities found
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              No active listings match your current search and filter criteria. Try adjusting your filters.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredListings.map((listing) => {
            const isPaused = listing.status === 'PAUSED';
            const isWithdrawn = listing.status === 'WITHDRAWN';
            const isRejected = listing.status === 'REJECTED';

            return (
              <Card 
                key={listing.id} 
                className="flex flex-col justify-between hover:shadow-md transition-shadow border-slate-200 dark:border-slate-800"
              >
                <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800/60">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                          {listing.anonymizedBorrowerCode || listing.anonymizedBorrowerId}
                        </span>
                        {listing.borrowerCityTier && (
                          <Badge variant="neutral" size="sm">
                            {listing.borrowerCityTier}
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                        {listing.borrowerIndustry || listing.purpose}
                      </p>
                    </div>
                    {getGradeBadge(listing.riskGrade)}
                  </div>
                </CardHeader>

                <CardContent className="py-4 space-y-3 text-xs flex-1">
                  {/* Financial Overview Grid */}
                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/30">
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Interest Rate</span>
                      <strong className="text-slate-800 dark:text-slate-200 flex items-center gap-1 text-sm">
                        <TrendingUp className="w-3.5 h-3.5 text-brand-500" />
                        {listing.interestRatePercent}% p.a.
                      </strong>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block uppercase font-medium">Tenure</span>
                      <strong className="text-slate-800 dark:text-slate-200 flex items-center gap-1 text-sm">
                        <Clock className="w-3.5 h-3.5 text-indigo-500" />
                        {listing.tenureMonths} Months
                      </strong>
                    </div>
                  </div>

                  {/* Principal Details */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-500">Requested Principal</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        ₹{formatRupees(listing.targetPrincipalAmount, false)}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-500">Tenure Limit</span>
                      <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        ≤ 36M (RBI Para 29)
                      </span>
                    </div>
                  </div>

                  {/* Internal Credit Assessment Details */}
                  {listing.internalScore && (
                    <div className="p-2 rounded-lg bg-slate-100/70 dark:bg-slate-800/50 space-y-1">
                      <div className="flex justify-between items-center text-[11px]">
                        <span className="text-slate-500">Assessment Score:</span>
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                          {listing.internalScore} / 900
                        </span>
                      </div>
                      <p className="text-[9px] text-slate-400 leading-tight">
                        {listing.scoreLabel || 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE'}
                      </p>
                    </div>
                  )}

                  {/* Status Banner */}
                  {isPaused && (
                    <div className="p-1.5 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300 text-[11px] text-center font-medium">
                      Listing Currently Paused by Operations
                    </div>
                  )}
                  {isWithdrawn && (
                    <div className="p-1.5 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-[11px] text-center font-medium">
                      Withdrawn by Borrower
                    </div>
                  )}
                  {isRejected && (
                    <div className="p-1.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 text-[11px] text-center font-medium">
                      Rejected by Operations Checker
                    </div>
                  )}
                </CardContent>

                <div className="p-4 pt-0">
                  {listing.status === 'ACTIVE' ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenListing(listing)}
                        rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                      >
                        Inspect
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setCommitmentListing(listing)}
                        leftIcon={<Coins className="w-3.5 h-3.5" />}
                      >
                        Commit
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => handleOpenListing(listing)}
                      rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                    >
                      Inspect Opportunity
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
        </>
      )}

      {/* Borrower Opportunity Inspection Modal (READ-ONLY) */}
      {selectedListing && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedListing(null)}
          title={`Borrower Opportunity: ${selectedListing.anonymizedBorrowerId}`}
          description={`Listing #${selectedListing.id} • Risk Grade ${selectedListing.riskGrade || 'A'} • Read-Only Discovery`}
          maxWidth="2xl"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setSelectedListing(null)}>
                Close
              </Button>
              {selectedListing.status === 'ACTIVE' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    const target = selectedListing;
                    setSelectedListing(null);
                    setCommitmentListing(target);
                  }}
                  leftIcon={<Coins className="w-3.5 h-3.5" />}
                >
                  Commit (Model A)
                </Button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            {/* Scope Notice Banner */}
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Sandbox Marketplace — Discovery and Inspection Only</span>
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Lending, investment, commitment, funding, and disbursement are not available in this phase.
              </p>
            </div>

            {/* Borrower Anonymized Disclosures */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Anonymized Borrower Disclosures (RBI Master Direction 2025 Paragraph 40 & DPDP Act 2023)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Pseudonym</span>
                  <strong className="text-slate-800 dark:text-slate-200 font-mono">
                    {selectedListing.anonymizedBorrowerCode || selectedListing.anonymizedBorrowerId}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Employment / Sector</span>
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedListing.borrowerIndustry || 'General Services & Others'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">City Tier</span>
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedListing.borrowerCityTier || 'TIER_1_METRO'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Income Bracket</span>
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedListing.incomeBracket || 'Binned Bracket'}
                  </strong>
                </div>
              </div>
            </div>

            {/* Loan Parameters Overview */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
              <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                <Briefcase className="w-4 h-4 text-brand-600" />
                <span>Loan Parameters & Stated Purpose</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Requested Principal</span>
                  <strong className="text-slate-800 dark:text-slate-200 font-mono text-sm">
                    ₹{formatRupees(selectedListing.targetPrincipalAmount, false)}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Stated Purpose</span>
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedListing.purpose || selectedListing.purposeCategory || 'Working Capital'}
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Loan Tenure</span>
                  <strong className="text-slate-800 dark:text-slate-200">
                    {selectedListing.tenureMonths} Months
                  </strong>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block uppercase font-medium">Indicative Annual Rate</span>
                  <strong className="text-slate-800 dark:text-slate-200 text-brand-600 dark:text-brand-400">
                    {selectedListing.interestRatePercent}% p.a.
                  </strong>
                </div>
              </div>
            </div>

            {/* Credit Assessment Tile */}
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Internal Credit Assessment
                </span>
                {getGradeBadge(selectedListing.riskGrade)}
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-500">Assessment Score:</span>
                <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                  {selectedListing.internalScore || '750'} / 900
                </span>
              </div>
              <div className="p-2 rounded bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 text-[11px] text-amber-800 dark:text-amber-300">
                <strong>Disclaimer:</strong> {selectedListing.scoreLabel || 'BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE'}
              </div>
            </div>

            {/* Statutory Risk Disclosures (Paragraph 46) */}
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-300 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>Statutory Fair Practices Risk Disclosure (RBI Paragraph 46):</span>
              </div>
              <p className="text-[11px] leading-relaxed">
                Peer-to-peer lending is not an assured return investment. The platform does not guarantee return of principal or payment of interest. In the event of borrower default, there exists a possibility of total loss of principal. Model A governs all opportunities — automated pooling and auto-invest sweeps are strictly prohibited under RBI Master Direction Paragraph 34.
              </p>
            </div>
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
                No loan shall be disbursed unless individual lenders have approved the individual recipients. Automated investment pooling and auto-invest sweeps are strictly prohibited.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                2. Borrower Aggregate Exposure Cap (Paragraph 27)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                The aggregate exposure of a borrower across all P2P platforms shall not exceed ₹10,00,000 at any point in time.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                3. Single-Borrower Exposure Cap (Paragraph 28)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                The exposure of a single lender to the same borrower across all NBFC-P2P platforms shall not exceed ₹50,000.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                4. Maximum Loan Maturity (Paragraph 29)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                The maturity of loans originated across the platform shall not exceed 36 months.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                5. Privacy & Data Minimization (Paragraph 40 & DPDP Act 2023)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                Direct identifiers (legal name, PAN, Aadhaar, bank details, phone, email) are withheld from discovery feeds; only coarse quasi-identifiers and credit risk assessment attributes are visible.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-900 dark:text-slate-100 block mb-1">
                6. Fair Practices Code Risk Disclosure (Paragraph 46)
              </span>
              <p className="text-slate-600 dark:text-slate-400 text-[11px]">
                Lenders explicitly declare understanding unsecured credit risks and the absence of guaranteed principal or interest.
              </p>
            </div>
          </div>
        </Modal>
      )}

      {/* Model A Lender Commitment Workflow Modal */}
      {commitmentListing && (
        <LenderCommitmentWorkflowModal
          isOpen={Boolean(commitmentListing)}
          onClose={() => setCommitmentListing(null)}
          listing={commitmentListing}
          onCommitmentSuccess={fetchListings}
        />
      )}
    </div>
  );
}
