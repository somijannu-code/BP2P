'use client';

// =============================================================================
// Bankscart Loan Request Operations Review Queue & Workspace
// Phase 20: Operations Review Queue, Maker-Checker Dual Control,
//           Underwriting Lineage Review, Information Requests & Audit Trail
// Regulatory Baseline: RBI Master Direction – NBFC-P2P Directions, 2025
//                      Paragraph 27: ₹10,00,000 Borrower Aggregate Exposure Cap
//                      Paragraph 29: 36 Months Maximum Loan Tenure Cap
//                      Paragraph 30: Borrower Self-Certification
//                      Model A: Manual Marketplace & Explicit Individual Lender Selection
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  RotateCcw,
  UserCheck,
  FileText,
  Filter,
  Search,
  ArrowRight,
  Eye,
  Lock,
  MessageSquare,
  AlertTriangle,
} from 'lucide-react';
import { BorrowerLoanRequest, LoanRequestStatus, LoanRequestLifecycleEvent } from '@/lib/loan-request/types';

export default function LoanRequestOperationsQueue() {
  const [requests, setRequests] = useState<BorrowerLoanRequest[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRequest, setSelectedRequest] = useState<BorrowerLoanRequest | null>(null);
  const [events, setEvents] = useState<LoanRequestLifecycleEvent[]>([]);

  // Action states
  const [reviewAction, setReviewAction] = useState<
    'START_REVIEW' | 'MAKER_RECOMMENDATION' | 'CHECKER_DECISION' | null
  >(null);
  const [makerRec, setMakerRec] = useState<string>('APPROVE_RECOMMENDATION');
  const [checkerDec, setCheckerDec] = useState<string>('APPROVE_FOR_NEXT_STAGE');
  const [notes, setNotes] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [requestedItems, setRequestedItems] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const getCsrfHeader = (): Record<string, string> => {
    if (typeof document === 'undefined') return {};
    const match =
      document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
      document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
    return match ? { 'x-csrf-token': match[1] } : {};
  };

  // Load operations requests
  const loadRequests = async () => {
    setLoading(true);
    try {
      const url = statusFilter !== 'ALL'
        ? `/api/v1/loan-requests?status=${statusFilter}`
        : '/api/v1/loan-requests';
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setRequests(data.loanRequests || []);
        if (selectedRequest) {
          const updated = (data.loanRequests || []).find((r: any) => r.id === selectedRequest.id);
          if (updated) setSelectedRequest(updated);
        }
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: 'Failed to load operations queue: ' + err.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
  }, [statusFilter]);

  // Load lifecycle events for selected request
  useEffect(() => {
    if (selectedRequest?.id) {
      fetch(`/api/v1/loan-requests/${selectedRequest.id}/events`)
        .then((res) => res.json())
        .then((data) => {
          if (data.success) {
            setEvents(data.events || []);
          }
        })
        .catch(() => {});
    } else {
      setEvents([]);
    }
  }, [selectedRequest?.id, selectedRequest?.status]);

  // Execute Review Action
  const handleExecuteAction = async () => {
    if (!selectedRequest || !reviewAction) return;

    if (!notes || notes.trim().length < 5) {
      setFeedback({ type: 'error', text: 'Comprehensive review notes (minimum 5 characters) are required.' });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    try {
      const payload: any = {
        action: reviewAction,
        notes: notes.trim(),
      };

      if (reviewAction === 'MAKER_RECOMMENDATION') {
        payload.recommendation = makerRec;
        if (makerRec === 'REQUEST_MORE_INFORMATION' && requestedItems.trim()) {
          payload.requestedItems = requestedItems.split('\n').map((s) => s.trim()).filter(Boolean);
        }
        if (makerRec === 'RETURN_TO_BORROWER') {
          payload.returnReason = reason || notes.trim();
        }
      } else if (reviewAction === 'CHECKER_DECISION') {
        payload.decision = checkerDec;
        payload.decisionReason = reason || notes.trim();
      }

      const res = await fetch(`/api/v1/loan-requests/${selectedRequest.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getCsrfHeader() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Action failed');
      }

      setFeedback({ type: 'success', text: data.message || 'Review action recorded successfully.' });
      setSelectedRequest(data.loanRequest);
      setReviewAction(null);
      setNotes('');
      setReason('');
      setRequestedItems('');
      loadRequests();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    return (
      r.referenceNumber.toLowerCase().includes(query) ||
      r.loanPurpose.toLowerCase().includes(query) ||
      r.authUserId.toString().includes(query)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-slate-800 gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800">
              Operations Servicing
            </span>
            <span className="text-xs font-mono px-2 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800">
              Maker-Checker Dual Control Active
            </span>
          </div>
          <h1 className="text-2xl font-black text-slate-100 mt-1">Loan Request Review Queue</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Evaluate submitted borrower loan requests, verify eligibility lineage, and enforce Maker-Checker segregation.
          </p>
        </div>

        <button
          onClick={loadRequests}
          className="self-start sm:self-auto text-xs px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
        >
          Refresh Queue
        </button>
      </div>

      {/* Feedback Alert */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${
            feedback.type === 'error'
              ? 'bg-rose-950/40 border-rose-800 text-rose-300'
              : 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
          <input
            type="text"
            placeholder="Search by Reference, Purpose, or User ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500 font-mono"
          />
        </div>

        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-500" />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Statuses</option>
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="UNDER_OPERATIONS_REVIEW">UNDER REVIEW</option>
            <option value="ADDITIONAL_INFORMATION_REQUIRED">INFO REQUIRED</option>
            <option value="RETURNED_TO_BORROWER">RETURNED</option>
            <option value="RESUBMITTED">RESUBMITTED</option>
            <option value="APPROVED_FOR_NEXT_STAGE">APPROVED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="WITHDRAWN">WITHDRAWN</option>
          </select>
        </div>
      </div>

      {/* Main Grid: Queue Table (left) & Selected Request Review Drawer (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Queue Table */}
        <div className={`${selectedRequest ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
          {loading ? (
            <div className="p-8 text-center text-slate-400">Loading queue...</div>
          ) : filteredRequests.length === 0 ? (
            <div className="p-8 text-center text-slate-500 border border-slate-800 rounded-xl bg-slate-900/40">
              No loan requests found matching criteria.
            </div>
          ) : (
            <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-900/60">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-950/80 border-b border-slate-800 text-[11px] text-slate-400 uppercase tracking-wider">
                    <tr>
                      <th className="p-3">Reference</th>
                      <th className="p-3">Borrower</th>
                      <th className="p-3">Requested</th>
                      <th className="p-3">Tenure</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono text-slate-300">
                    {filteredRequests.map((req) => (
                      <tr
                        key={req.id}
                        className={`hover:bg-slate-800/40 transition cursor-pointer ${
                          selectedRequest?.id === req.id ? 'bg-cyan-950/20 border-l-2 border-cyan-500' : ''
                        }`}
                        onClick={() => setSelectedRequest(req)}
                      >
                        <td className="p-3 font-bold text-cyan-400">{req.referenceNumber}</td>
                        <td className="p-3">User #{req.authUserId}</td>
                        <td className="p-3 font-bold text-slate-100">
                          ₹{(Number(req.requestedAmountPaise) / 100).toLocaleString('en-IN')}
                        </td>
                        <td className="p-3">{req.requestedTenureMonths}m</td>
                        <td className="p-3">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              req.status === 'APPROVED_FOR_NEXT_STAGE'
                                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                                : req.status === 'REJECTED'
                                ? 'bg-rose-950 text-rose-300 border border-rose-800'
                                : req.status === 'ADDITIONAL_INFORMATION_REQUIRED' ||
                                  req.status === 'RETURNED_TO_BORROWER'
                                ? 'bg-amber-950 text-amber-300 border border-amber-800'
                                : 'bg-blue-950 text-blue-300 border border-blue-800'
                            }`}
                          >
                            {req.status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRequest(req);
                            }}
                            className="px-2 py-1 rounded bg-slate-800 text-slate-300 hover:bg-slate-700 text-[10px]"
                          >
                            Review
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Right: Review Details & Dual-Control Actions */}
        {selectedRequest && (
          <div className="lg:col-span-5 space-y-4">
            <div className="p-5 rounded-xl border border-slate-800 bg-slate-900/90 space-y-4 text-xs">
              {/* Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div>
                  <span className="text-[10px] font-mono text-slate-500 uppercase">Reviewing Application</span>
                  <div className="font-mono font-bold text-cyan-400 text-sm">{selectedRequest.referenceNumber}</div>
                </div>
                <button
                  onClick={() => setSelectedRequest(null)}
                  className="text-slate-500 hover:text-slate-300 text-xs"
                >
                  ✕ Close
                </button>
              </div>

              {/* Terms Overview */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-slate-950 border border-slate-800">
                <div>
                  <span className="text-[10px] text-slate-500 block uppercase">Requested Principal</span>
                  <span className="font-mono font-bold text-slate-200">
                    ₹{(Number(selectedRequest.requestedAmountPaise) / 100).toLocaleString('en-IN')}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 block uppercase">Requested Tenure</span>
                  <span className="font-mono font-bold text-slate-200">
                    {selectedRequest.requestedTenureMonths} Months
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="text-[10px] text-slate-500 block uppercase">Purpose & Category</span>
                  <span className="text-slate-300">{selectedRequest.loanPurpose}</span>
                </div>
                {selectedRequest.loanDescription && (
                  <div className="col-span-2 pt-2 border-t border-slate-800">
                    <span className="text-[10px] text-slate-500 block uppercase">Borrower Narrative</span>
                    <p className="text-slate-400 italic text-[11px] mt-0.5">{selectedRequest.loanDescription}</p>
                  </div>
                )}
              </div>

              {/* Lineage & Statutory Checks */}
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Borrower Account:</span>
                  <span className="font-mono text-slate-300">User #{selectedRequest.authUserId}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Declared External P2P:</span>
                  <span className="font-mono text-slate-300">
                    ₹{(Number(selectedRequest.declaredOtherP2pExposurePaise || 0) / 100).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Total Projected Aggregate Exposure:</span>
                  <span className="font-mono text-emerald-400 font-bold">
                    ₹{(Number(selectedRequest.totalProjectedP2pExposurePaise || selectedRequest.requestedAmountPaise) / 100).toLocaleString('en-IN')} / ₹10L (RBI Para 27)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Statutory Consent Captured:</span>
                  <span className="font-mono text-emerald-400">
                    {selectedRequest.borrowerConsentAccepted ? 'YES (Affirmative)' : 'NO'}
                  </span>
                </div>
                {selectedRequest.makerRecommendation && (
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                    <span className="text-slate-400">Maker Recommendation:</span>
                    <span className="font-mono text-cyan-400">{selectedRequest.makerRecommendation}</span>
                  </div>
                )}
                {selectedRequest.makerNotes && (
                  <div className="pt-1 text-slate-400">
                    <span className="text-[10px] text-slate-500 block uppercase">Maker Reviewer Notes:</span>
                    <p className="italic text-slate-300">{selectedRequest.makerNotes}</p>
                  </div>
                )}
              </div>

              {/* Action Controls */}
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <span className="font-bold text-slate-200 block text-xs">Operations Actions</span>

                {/* Status-based action buttons */}
                {selectedRequest.status === 'SUBMITTED' || selectedRequest.status === 'RESUBMITTED' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setReviewAction('START_REVIEW')}
                      className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs text-center"
                    >
                      Start Operations Review
                    </button>
                    <button
                      onClick={() => setReviewAction('MAKER_RECOMMENDATION')}
                      className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs text-center"
                    >
                      Submit Maker Recommendation
                    </button>
                  </div>
                ) : selectedRequest.status === 'UNDER_OPERATIONS_REVIEW' ? (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => setReviewAction('MAKER_RECOMMENDATION')}
                      className="px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs text-center"
                    >
                      Maker Recommendation
                    </button>
                    <button
                      onClick={() => setReviewAction('CHECKER_DECISION')}
                      className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs text-center"
                    >
                      Checker Final Decision
                    </button>
                  </div>
                ) : selectedRequest.status === 'APPROVED_FOR_NEXT_STAGE' || selectedRequest.status === 'REJECTED' ? (
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-400">
                    Decision finalized. Terminal state protected by immutable audit log.
                  </div>
                ) : (
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-400">
                    Application in &apos;{selectedRequest.status}&apos; state awaiting borrower response.
                  </div>
                )}

                {/* Action Execution Form */}
                {reviewAction && (
                  <div className="p-4 rounded-xl border border-cyan-800 bg-slate-950 space-y-3">
                    <div className="flex items-center justify-between font-bold text-cyan-300">
                      <span>Action: {reviewAction.replace(/_/g, ' ')}</span>
                      <button
                        onClick={() => setReviewAction(null)}
                        className="text-slate-500 hover:text-slate-300 text-xs"
                      >
                        Cancel
                      </button>
                    </div>

                    {reviewAction === 'MAKER_RECOMMENDATION' && (
                      <div className="space-y-2">
                        <label className="block text-slate-300 text-[11px]">Recommendation:</label>
                        <select
                          value={makerRec}
                          onChange={(e) => setMakerRec(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1.5 text-slate-200 text-xs"
                        >
                          <option value="APPROVE_RECOMMENDATION">APPROVE_RECOMMENDATION (Recommend for Checker Approval)</option>
                          <option value="DECLINE_RECOMMENDATION">DECLINE_RECOMMENDATION (Recommend for Decline)</option>
                          <option value="REQUEST_MORE_INFORMATION">REQUEST_MORE_INFORMATION (Hold for clarification)</option>
                          <option value="RETURN_TO_BORROWER">RETURN_TO_BORROWER (Return for terms correction)</option>
                        </select>

                        {makerRec === 'REQUEST_MORE_INFORMATION' && (
                          <div>
                            <label className="block text-slate-300 text-[11px]">Requested Items (one per line):</label>
                            <textarea
                              rows={2}
                              value={requestedItems}
                              onChange={(e) => setRequestedItems(e.target.value)}
                              placeholder="e.g. Latest 3 months salary slip&#10;Clarification on P2P declaration"
                              className="w-full bg-slate-900 border border-slate-800 rounded p-2 text-slate-200 text-xs"
                            />
                          </div>
                        )}

                        {makerRec === 'RETURN_TO_BORROWER' && (
                          <div>
                            <label className="block text-slate-300 text-[11px]">Return Reason (visible to borrower):</label>
                            <input
                              type="text"
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                              placeholder="Reason for returning application..."
                              className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1.5 text-slate-200 text-xs"
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {reviewAction === 'CHECKER_DECISION' && (
                      <div className="space-y-2">
                        <label className="block text-slate-300 text-[11px]">Final Checker Decision:</label>
                        <select
                          value={checkerDec}
                          onChange={(e) => setCheckerDec(e.target.value)}
                          className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1.5 text-slate-200 text-xs"
                        >
                          <option value="APPROVE_FOR_NEXT_STAGE">APPROVE_FOR_NEXT_STAGE (Authorize for listing preparation)</option>
                          <option value="REJECT">REJECT (Decline application)</option>
                        </select>

                        <div>
                          <label className="block text-slate-300 text-[11px]">Definitive Decision Reason:</label>
                          <input
                            type="text"
                            value={reason}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="e.g. Verified eligibility and underwriting criteria met."
                            className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1.5 text-slate-200 text-xs"
                          />
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="block text-slate-300 text-[11px]">Reviewer Notes (Internal Audit Log):</label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Comprehensive investigation notes (min 5 characters)..."
                        className="w-full bg-slate-900 border border-slate-800 rounded p-2 text-slate-200 text-xs"
                      />
                    </div>

                    <button
                      onClick={handleExecuteAction}
                      disabled={isSubmitting}
                      className="w-full py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-semibold text-xs transition"
                    >
                      {isSubmitting ? 'Recording Action...' : 'Record Review Action'}
                    </button>
                  </div>
                )}
              </div>

              {/* Complete Audit Trail */}
              <div className="space-y-2 pt-2 border-t border-slate-800">
                <span className="font-bold text-slate-300 block text-xs">Lifecycle Audit Events</span>
                <div className="space-y-2 max-h-48 overflow-y-auto font-mono text-[11px]">
                  {events.map((evt) => (
                    <div key={evt.id} className="p-2 rounded bg-slate-950 border border-slate-800 text-slate-400">
                      <div className="flex justify-between text-cyan-400 font-bold">
                        <span>{evt.eventType}</span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(evt.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="text-slate-300 mt-0.5">{evt.notes}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
