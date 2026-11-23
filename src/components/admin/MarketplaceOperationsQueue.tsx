'use client';

// =============================================================================
// Bankscart Marketplace Listings Operations Review Queue & Control Desk
// Phase 21: Model A Manual Marketplace, Maker-Checker Dual Control,
//           Opportunity Review Queue, Pause/Resume & Rejection Management
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 28: ₹50,000 Single Lender-to-Borrower Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 40: Identity Redaction & Data Minimization
//                      Paragraph 46: Statutory Risk Disclosures
//                      Model A: Manual Marketplace & Explicit Individual Lender Affirmative Selection
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  PauseCircle,
  PlayCircle,
  UserCheck,
  FileText,
  Search,
  Eye,
  Lock,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';

export default function MarketplaceOperationsQueue() {
  const [activeTab, setActiveTab] = useState<'PENDING_REVIEW' | 'ACTIVE_LISTINGS'>('PENDING_REVIEW');
  const [pendingListings, setPendingListings] = useState<any[]>([]);
  const [activeListings, setActiveListings] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedListing, setSelectedListing] = useState<any | null>(null);

  // Review & Decision state
  const [reviewMode, setReviewMode] = useState<'MAKER_RECOMMEND' | 'CHECKER_DECIDE' | 'PAUSE' | null>(null);
  const [makerRec, setMakerRec] = useState<'APPROVE' | 'DECLINE'>('APPROVE');
  const [checkerDec, setCheckerDec] = useState<'PUBLISH' | 'REJECT'>('PUBLISH');
  const [notes, setNotes] = useState<string>('');
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [pauseReason, setPauseReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const getCsrfHeader = (): Record<string, string> => {
    if (typeof document === 'undefined') return {};
    const match =
      document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
      document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
    return match ? { 'x-csrf-token': match[1] } : {};
  };

  const fetchQueues = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      // 1. Fetch pending listings
      const pendingRes = await fetch('/api/v1/admin/marketplace/listings/pending', {
        headers: { ...getCsrfHeader() },
      });
      const pendingData = await pendingRes.json();
      if (pendingData.success) {
        setPendingListings(pendingData.listings || []);
      }

      // 2. Fetch active listings
      const activeRes = await fetch('/api/v1/marketplace/listings?limit=50', {
        headers: { ...getCsrfHeader() },
      });
      const activeData = await activeRes.json();
      if (activeData.success) {
        setActiveListings(activeData.listings || activeData.data?.listings || []);
      }
    } catch (err: any) {
      console.error('Failed to load marketplace operations queues:', err);
      setFeedback({ type: 'error', text: err.message || 'Failed to load queues' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchQueues();
  }, [fetchQueues]);

  // Handle Maker Recommendation
  const handleMakerSubmit = async () => {
    if (!selectedListing) return;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/admin/marketplace/listings/${selectedListing.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({
          action: 'RECOMMEND',
          recommendation: makerRec,
          notes: notes || 'Maker review recommendation submitted',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Maker submission failed');
      }
      setFeedback({ type: 'success', text: `Maker recommendation (${makerRec}) recorded successfully.` });
      setReviewMode(null);
      setNotes('');
      fetchQueues();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to submit maker recommendation' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Checker Decision
  const handleCheckerSubmit = async () => {
    if (!selectedListing) return;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/admin/marketplace/listings/${selectedListing.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({
          action: 'DECIDE',
          decision: checkerDec,
          notes: notes || 'Checker decision submitted',
          rejectionReason: checkerDec === 'REJECT' ? (rejectionReason || notes) : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Checker decision failed');
      }
      setFeedback({
        type: 'success',
        text: `Checker decision (${checkerDec}) executed. Listing is now ${checkerDec === 'PUBLISH' ? 'ACTIVE' : 'REJECTED'}.`,
      });
      setReviewMode(null);
      setNotes('');
      setRejectionReason('');
      setSelectedListing(null);
      fetchQueues();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to execute checker decision' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Pause
  const handlePauseSubmit = async () => {
    if (!selectedListing) return;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/marketplace/listings/${selectedListing.id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify({ reason: pauseReason || 'Operations temporary pause' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to pause listing');
      setFeedback({ type: 'success', text: `Listing #${selectedListing.id} paused successfully.` });
      setReviewMode(null);
      setPauseReason('');
      fetchQueues();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to pause listing' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Resume
  const handleResumeSubmit = async (listingId: string) => {
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/marketplace/listings/${listingId}/resume`, {
        method: 'POST',
        headers: { ...getCsrfHeader() },
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to resume listing');
      setFeedback({ type: 'success', text: `Listing #${listingId} resumed to ACTIVE status.` });
      fetchQueues();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Failed to resume listing' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredPending = pendingListings.filter((l) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      (l.anonymizedBorrowerCode || '').toLowerCase().includes(q) ||
      (l.loanRequestReference || '').toLowerCase().includes(q) ||
      (l.borrowerIndustry || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-indigo-600" />
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">
                Marketplace Listings Operations & Maker-Checker Queue
              </h1>
            </div>
            <p className="text-sm text-slate-500 mt-1">
              Model A Manual Marketplace • Dual-Control Review • Zero Financial Mutations • DPDP Identity Masking
            </p>
          </div>
          <button
            onClick={() => fetchQueues()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Regulatory Citation Callout */}
        <div className="mt-4 bg-indigo-50 border border-indigo-200 rounded-lg p-3 text-xs text-indigo-900 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-indigo-600 flex-shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">RBI NBFC-P2P Directions 2025 (Paragraph 40 & 46):</span> All listings must
            present standardized, privacy-preserving attributes with zero borrower PII. A listing created by a Maker must
            be independently verified and approved by a distinct Checker prior to publication.
          </div>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            className={`mt-4 p-3 rounded-lg text-sm flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-red-50 text-red-800 border border-red-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 text-red-600 flex-shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-slate-200">
        <button
          onClick={() => {
            setActiveTab('PENDING_REVIEW');
            setSelectedListing(null);
          }}
          className={`px-4 py-2 font-medium text-sm border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'PENDING_REVIEW'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Clock className="h-4 w-4" />
          Pending Maker-Checker Review
          <span className="ml-1 px-2 py-0.5 text-xs rounded-full bg-indigo-100 text-indigo-800 font-semibold">
            {pendingListings.length}
          </span>
        </button>
        <button
          onClick={() => {
            setActiveTab('ACTIVE_LISTINGS');
            setSelectedListing(null);
          }}
          className={`px-4 py-2 font-medium text-sm border-b-2 transition-colors flex items-center gap-2 ${
            activeTab === 'ACTIVE_LISTINGS'
              ? 'border-indigo-600 text-indigo-600'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <PlayCircle className="h-4 w-4" />
          Active Marketplace Listings
          <span className="ml-1 px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700 font-semibold">
            {activeListings.length}
          </span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search by borrower pseudonym, industry, or reference..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Tab 1: Pending Maker-Checker Queue */}
      {activeTab === 'PENDING_REVIEW' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-3">
            {loading ? (
              <div className="p-8 text-center text-slate-400 bg-white border border-slate-200 rounded-xl">
                Loading pending review listings...
              </div>
            ) : filteredPending.length === 0 ? (
              <div className="p-8 text-center text-slate-500 bg-white border border-slate-200 rounded-xl">
                No listings currently awaiting Maker-Checker review.
              </div>
            ) : (
              filteredPending.map((listing) => (
                <div
                  key={listing.id}
                  onClick={() => setSelectedListing(listing)}
                  className={`p-4 bg-white border rounded-xl cursor-pointer transition-all hover:border-indigo-300 ${
                    selectedListing?.id === listing.id
                      ? 'border-indigo-600 ring-2 ring-indigo-100'
                      : 'border-slate-200'
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900 text-sm">
                          {listing.anonymizedBorrowerCode}
                        </span>
                        <span className="px-2 py-0.5 text-xs rounded-full bg-amber-100 text-amber-800 font-medium">
                          PENDING_LISTING_REVIEW
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Ref: {listing.loanRequestReference} • {listing.borrowerIndustry} ({listing.borrowerCityTier})
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-sm font-bold text-slate-900">
                        {formatRupees(Number(listing.targetPrincipalPaise || 0) / 100)}
                      </span>
                      <p className="text-xs text-slate-500">{listing.tenureMonths} Months • {(listing.interestRateBps / 100).toFixed(2)}% p.a.</p>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                    <span>Score: {listing.internalScore || 750} ({listing.riskGrade})</span>
                    <span>Maker: {listing.makerEmail || `User #${listing.makerUserId || 'N/A'}`}</span>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Drawer / Inspection Panel */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Eye className="h-4 w-4 text-indigo-600" />
              Listing Dual-Control Inspection
            </h2>

            {selectedListing ? (
              <div className="space-y-4 text-xs">
                <div className="bg-slate-50 p-3 rounded-lg space-y-1">
                  <div className="font-semibold text-slate-900">
                    Pseudonym: {selectedListing.anonymizedBorrowerCode}
                  </div>
                  <div>Loan Request: {selectedListing.loanRequestReference}</div>
                  <div>Industry: {selectedListing.borrowerIndustry}</div>
                  <div>Income Bracket: {selectedListing.borrowerIncomeBracket}</div>
                  <div>City Tier: {selectedListing.borrowerCityTier}</div>
                  <div>Risk Grade: {selectedListing.riskGrade} ({selectedListing.riskCategory})</div>
                  <div>Internal Score: {selectedListing.internalScore}</div>
                  <div className="text-[10px] text-slate-500 italic mt-1">
                    &quot;BANKSCART INTERNAL SANDBOX ASSESSMENT — NOT A CREDIT BUREAU SCORE&quot;
                  </div>
                </div>

                <div className="bg-slate-50 p-3 rounded-lg space-y-1">
                  <div className="font-semibold text-slate-900">Proposed Loan Terms</div>
                  <div>Target Amount: {formatRupees(Number(selectedListing.targetPrincipalPaise || 0) / 100)}</div>
                  <div>Tenure: {selectedListing.tenureMonths} Months</div>
                  <div>Indicative Interest: {(selectedListing.interestRateBps / 100).toFixed(2)}% p.a.</div>
                  <div>APR Spread: +2.00% standard servicing spread</div>
                </div>

                {/* Maker Notes */}
                {selectedListing.makerNotes && (
                  <div className="bg-amber-50 border border-amber-200 p-3 rounded-lg text-amber-900">
                    <span className="font-semibold">Maker Notes:</span> {selectedListing.makerNotes}
                  </div>
                )}

                {/* Maker Action Buttons */}
                {reviewMode === 'MAKER_RECOMMEND' ? (
                  <div className="space-y-3 p-3 bg-indigo-50 border border-indigo-200 rounded-lg">
                    <div className="font-semibold text-indigo-900">Submit Maker Recommendation</div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setMakerRec('APPROVE')}
                        className={`px-3 py-1.5 rounded text-xs font-semibold ${
                          makerRec === 'APPROVE' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border'
                        }`}
                      >
                        Recommend Approve
                      </button>
                      <button
                        onClick={() => setMakerRec('DECLINE')}
                        className={`px-3 py-1.5 rounded text-xs font-semibold ${
                          makerRec === 'DECLINE' ? 'bg-red-600 text-white' : 'bg-white text-slate-700 border'
                        }`}
                      >
                        Recommend Decline
                      </button>
                    </div>
                    <textarea
                      placeholder="Enter Maker review notes..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full p-2 border rounded text-xs focus:ring-1 focus:ring-indigo-500"
                      rows={2}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setReviewMode(null)}
                        className="px-3 py-1 text-slate-600 border rounded"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleMakerSubmit}
                        disabled={isSubmitting}
                        className="px-3 py-1 bg-indigo-600 text-white rounded font-medium disabled:opacity-50"
                      >
                        {isSubmitting ? 'Submitting...' : 'Confirm Maker Rec'}
                      </button>
                    </div>
                  </div>
                ) : reviewMode === 'CHECKER_DECIDE' ? (
                  <div className="space-y-3 p-3 bg-purple-50 border border-purple-200 rounded-lg">
                    <div className="font-semibold text-purple-900 flex items-center gap-1">
                      <UserCheck className="h-4 w-4 text-purple-700" />
                      Checker Decision (Publish or Reject)
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => setCheckerDec('PUBLISH')}
                        className={`px-3 py-1.5 rounded text-xs font-semibold ${
                          checkerDec === 'PUBLISH' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border'
                        }`}
                      >
                        Publish to Marketplace
                      </button>
                      <button
                        onClick={() => setCheckerDec('REJECT')}
                        className={`px-3 py-1.5 rounded text-xs font-semibold ${
                          checkerDec === 'REJECT' ? 'bg-red-600 text-white' : 'bg-white text-slate-700 border'
                        }`}
                      >
                        Reject Listing
                      </button>
                    </div>
                    {checkerDec === 'REJECT' && (
                      <input
                        type="text"
                        placeholder="Rejection reason (required for reject)..."
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        className="w-full p-2 border rounded text-xs"
                      />
                    )}
                    <textarea
                      placeholder="Checker audit notes..."
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full p-2 border rounded text-xs"
                      rows={2}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setReviewMode(null)}
                        className="px-3 py-1 text-slate-600 border rounded"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleCheckerSubmit}
                        disabled={isSubmitting}
                        className="px-3 py-1 bg-purple-600 text-white rounded font-medium disabled:opacity-50"
                      >
                        {isSubmitting ? 'Executing...' : 'Confirm Decision'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 pt-2">
                    <button
                      onClick={() => setReviewMode('MAKER_RECOMMEND')}
                      className="w-full py-2 px-3 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors"
                    >
                      Step 1: Submit Maker Recommendation
                    </button>
                    <button
                      onClick={() => setReviewMode('CHECKER_DECIDE')}
                      className="w-full py-2 px-3 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg border border-purple-200 transition-colors flex items-center justify-center gap-1.5"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Step 2: Checker Decision (Publish / Reject)
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-12 text-slate-400 text-xs">
                Select a listing from the queue to inspect details and perform Maker-Checker review.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Active Marketplace Listings & Controls */}
      {activeTab === 'ACTIVE_LISTINGS' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex justify-between items-center">
              <h2 className="text-sm font-semibold text-slate-900">Published Active Listings on Manual Marketplace</h2>
              <span className="text-xs text-slate-500">{activeListings.length} listings</span>
            </div>

            {activeListings.length === 0 ? (
              <div className="p-8 text-center text-slate-500">No active marketplace listings currently published.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeListings.map((listing: any) => (
                  <div key={listing.id} className="p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900 text-sm">
                          {listing.anonymizedBorrowerCode || listing.anonymizedBorrowerId}
                        </span>
                        <span className="px-2 py-0.5 text-xs rounded-full bg-emerald-100 text-emerald-800 font-medium">
                          {listing.status}
                        </span>
                        <span className="text-xs text-slate-500">
                          {listing.borrowerIndustry} ({listing.borrowerCityTier || 'TIER_1'})
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        Score: {listing.internalScore || listing.creditScore || 750} • Grade: {listing.riskGrade} •{' '}
                        {listing.tenureMonths} Months @ {(Number(listing.interestRateBps || 0) / 100).toFixed(2)}% p.a.
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="text-sm font-bold text-slate-900">
                          {formatRupees(
                            listing.targetPrincipalAmount !== undefined
                              ? listing.targetPrincipalAmount
                              : Number(listing.targetPrincipalPaise || 0) / 100
                          )}
                        </div>
                        <span className="text-xs text-slate-400">Target Principal</span>
                      </div>

                      {listing.status === 'PAUSED' ? (
                        <button
                          onClick={() => handleResumeSubmit(listing.id)}
                          disabled={isSubmitting}
                          className="px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg flex items-center gap-1"
                        >
                          <PlayCircle className="h-3.5 w-3.5" />
                          Resume
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            setSelectedListing(listing);
                            setReviewMode('PAUSE');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg flex items-center gap-1"
                        >
                          <PauseCircle className="h-3.5 w-3.5" />
                          Pause
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pause Modal */}
          {reviewMode === 'PAUSE' && selectedListing && (
            <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-xl max-w-md w-full p-5 space-y-4">
                <div className="flex items-center gap-2 text-amber-600 font-bold">
                  <PauseCircle className="h-5 w-5" />
                  Pause Marketplace Listing #{selectedListing.id}
                </div>
                <p className="text-xs text-slate-600">
                  Pausing this listing will immediately remove it from active lender discovery. Lenders will not be able to
                  view or pledge commitments until the listing is resumed.
                </p>
                <div>
                  <label className="text-xs font-semibold text-slate-700">Reason for Pausing</label>
                  <input
                    type="text"
                    placeholder="e.g. Borrower requested temporary pause or compliance check"
                    value={pauseReason}
                    onChange={(e) => setPauseReason(e.target.value)}
                    className="w-full mt-1 p-2 border rounded-lg text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    onClick={() => {
                      setReviewMode(null);
                      setPauseReason('');
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 border rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handlePauseSubmit}
                    disabled={isSubmitting}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-lg disabled:opacity-50"
                  >
                    {isSubmitting ? 'Pausing...' : 'Confirm Pause'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
