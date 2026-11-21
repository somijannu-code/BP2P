'use client';

// =============================================================================
// Bankscart Underwriter Review Workspace (Maker-Checker & Dual Control)
// Phase 19: Borrower Underwriting, Credit Assessment & Rule Engine Foundation
// Privileged Workspace for Operations Underwriters & Compliance Officers
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  CheckSquare,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  UserCheck,
  Clock,
  RefreshCw,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  Eye,
  FileText,
  Lock,
  ArrowRight,
  Info,
} from 'lucide-react';
import { UnderwritingAssessmentView } from '../borrower/UnderwritingAssessmentView';

interface ApplicationSummary {
  id: string;
  authUserId: number;
  requestedAmountPaise: string;
  requestedTenureMonths: number;
  loanPurpose: string;
  status: string;
  decisionOutcome?: string;
  existingP2pOutstandingPaise?: string;
  declaredOtherP2pOutstandingPaise?: string;
  totalProjectedP2pExposurePaise?: string;
  p2pCrossPlatformVerified?: boolean;
  p2pDeclarationStatus?: string;
  createdAt: string;
}

export const UnderwriterReviewDashboard: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'ALL' | 'MANUAL_REVIEW' | 'RECOMMENDED' | 'DECIDED'>('ALL');
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Review Form States
  const [makerRec, setMakerRec] = useState<'APPROVE_RECOMMENDATION' | 'DECLINE_RECOMMENDATION' | 'REQUEST_MORE_INFORMATION'>('APPROVE_RECOMMENDATION');
  const [makerNotes, setMakerNotes] = useState('');
  const [checkerDecision, setCheckerDecision] = useState<'APPROVED_ELIGIBLE' | 'DECLINED'>('APPROVED_ELIGIBLE');
  const [checkerNotes, setCheckerNotes] = useState('');

  // Override States
  const [showOverride, setShowOverride] = useState(false);
  const [overrideOutcome, setOverrideOutcome] = useState('APPROVE_RECOMMENDATION');
  const [overrideReason, setOverrideReason] = useState('');

  useEffect(() => {
    fetchApplications();
  }, [activeTab]);

  const fetchApplications = async () => {
    setLoading(true);
    try {
      let queryUrl = '/api/v1/underwriting/applications';
      if (activeTab === 'MANUAL_REVIEW') queryUrl += '?status=MANUAL_REVIEW';
      else if (activeTab === 'RECOMMENDED') queryUrl += '?status=UNDERWRITER_RECOMMENDED';
      else if (activeTab === 'DECIDED') queryUrl += '?status=DECISION_RECORDED';

      const res = await fetch(queryUrl);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.applications)) {
          setApplications(data.applications);
          if (data.applications.length > 0 && !selectedAppId) {
            setSelectedAppId(data.applications[0].id);
          }
        }
      }
    } catch {
      // In sandbox fallback cleanly
    } finally {
      setLoading(false);
    }
  };

  const handleMakerSubmit = async () => {
    if (!selectedAppId) return;
    if (!makerNotes || makerNotes.trim().length < 5) {
      setStatusMessage({ type: 'error', text: 'Maker reviewer notes (minimum 5 characters) are required.' });
      return;
    }

    setActionLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/v1/underwriting/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'MAKER_RECOMMENDATION',
          applicationId: selectedAppId,
          recommendation: makerRec,
          notes: makerNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to submit Maker recommendation');
      }

      setStatusMessage({ type: 'success', text: 'Maker recommendation recorded successfully.' });
      setMakerNotes('');
      await fetchApplications();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Maker recommendation submission error' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleCheckerSubmit = async () => {
    if (!selectedAppId) return;
    if (!checkerNotes || checkerNotes.trim().length < 5) {
      setStatusMessage({ type: 'error', text: 'Checker decision notes (minimum 5 characters) are required.' });
      return;
    }

    setActionLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/v1/underwriting/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CHECKER_DECISION',
          applicationId: selectedAppId,
          decision: checkerDecision,
          notes: checkerNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to submit Checker decision');
      }

      setStatusMessage({ type: 'success', text: 'Checker final decision recorded successfully.' });
      setCheckerNotes('');
      await fetchApplications();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Checker decision submission error' });
    } finally {
      setActionLoading(false);
    }
  };

  const handleOverrideSubmit = async () => {
    if (!selectedAppId) return;
    if (!overrideReason || overrideReason.trim().length < 10) {
      setStatusMessage({ type: 'error', text: 'A substantive override reason (minimum 10 characters) is required.' });
      return;
    }

    setActionLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/v1/underwriting/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'OVERRIDE',
          applicationId: selectedAppId,
          newRecommendation: overrideOutcome,
          reason: overrideReason.trim(),
          notes: overrideReason.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to record override');
      }

      setStatusMessage({ type: 'success', text: 'Underwriting override recorded successfully.' });
      setShowOverride(false);
      setOverrideReason('');
      await fetchApplications();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Override recording error' });
    } finally {
      setActionLoading(false);
    }
  };

  const selectedApp = applications.find((a) => a.id === selectedAppId);

  const fmtInr = (paiseVal: any) => {
    const num = Math.round(Number(paiseVal || 0) / 100);
    return `₹${num.toLocaleString('en-IN')}`;
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-5 rounded-xl border border-slate-700 bg-slate-900/80">
        <div>
          <div className="flex items-center gap-2.5">
            <CheckSquare className="w-5 h-5 text-cyan-400" />
            <h2 className="text-base font-bold text-slate-100">Underwriting Operations & Review Desk</h2>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
              DUAL CONTROL
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Maker-Checker workflow for borrower credit assessment, risk verification, and non-disbursing eligibility decisions.
          </p>
        </div>

        <button
          onClick={fetchApplications}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-lg flex items-center gap-3 text-xs ${
            statusMessage.type === 'success'
              ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-300'
              : 'bg-rose-950/60 border border-rose-500/40 text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Main Workspace Layout: Left Queue (1/3) & Right Detail (2/3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Queue Column */}
        <div className="space-y-4">
          {/* Filter Tabs */}
          <div className="flex rounded-lg bg-slate-950 p-1 border border-slate-800 text-[11px] font-medium">
            <button
              onClick={() => setActiveTab('ALL')}
              className={`flex-1 py-1.5 rounded-md transition ${
                activeTab === 'ALL' ? 'bg-slate-800 text-cyan-300 shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              All ({applications.length})
            </button>
            <button
              onClick={() => setActiveTab('MANUAL_REVIEW')}
              className={`flex-1 py-1.5 rounded-md transition ${
                activeTab === 'MANUAL_REVIEW' ? 'bg-slate-800 text-amber-300 shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Review
            </button>
            <button
              onClick={() => setActiveTab('RECOMMENDED')}
              className={`flex-1 py-1.5 rounded-md transition ${
                activeTab === 'RECOMMENDED' ? 'bg-slate-800 text-purple-300 shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Checker
            </button>
            <button
              onClick={() => setActiveTab('DECIDED')}
              className={`flex-1 py-1.5 rounded-md transition ${
                activeTab === 'DECIDED' ? 'bg-slate-800 text-emerald-300 shadow' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Decided
            </button>
          </div>

          {/* Applications List */}
          <div className="p-3 rounded-xl border border-slate-800 bg-slate-900/60 space-y-2 max-h-[600px] overflow-y-auto">
            {loading ? (
              <div className="py-8 text-center text-xs text-slate-500">Loading applications...</div>
            ) : applications.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">No applications found in this queue.</div>
            ) : (
              applications.map((app) => (
                <div
                  key={app.id}
                  onClick={() => setSelectedAppId(app.id)}
                  className={`p-3 rounded-lg border text-xs cursor-pointer transition ${
                    selectedAppId === app.id
                      ? 'border-cyan-500/60 bg-cyan-950/20'
                      : 'border-slate-800 bg-slate-950/40 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-mono font-semibold text-slate-200">{fmtInr(app.requestedAmountPaise)}</span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                        app.status === 'DECISION_RECORDED'
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : app.status === 'UNDERWRITER_RECOMMENDED'
                          ? 'bg-purple-950 text-purple-300 border border-purple-800'
                          : 'bg-amber-950 text-amber-300 border border-amber-800'
                      }`}
                    >
                      {app.status}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-400 line-clamp-1">{app.loanPurpose}</div>

                  <div className="flex items-center justify-between mt-2 pt-2 border-t border-slate-800/60 text-[10px] text-slate-500 font-mono">
                    <span>Tenure: {app.requestedTenureMonths}m</span>
                    <span>User #{app.authUserId}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Application Detail & Review Action Desk */}
        <div className="lg:col-span-2 space-y-6">
          {selectedApp ? (
            <>
              {/* Statutory Aggregate P2P Exposure Summary */}
              <div className="p-4 rounded-xl border border-blue-900/60 bg-blue-950/20 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-blue-400" />
                    <span className="text-xs font-semibold text-blue-200">
                      RBI Cross-Platform Statutory P2P Exposure (Paragraph 27)
                    </span>
                  </div>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded ${
                      selectedApp.p2pDeclarationStatus === 'CERTIFIED_BY_BORROWER'
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                        : 'bg-amber-950 text-amber-300 border border-amber-800'
                    }`}
                  >
                    Declaration: {selectedApp.p2pDeclarationStatus || 'PENDING_DECLARATION'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Requested Loan</span>
                    <span className="font-mono font-medium text-slate-200">
                      {fmtInr(selectedApp.requestedAmountPaise)}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Declared Other P2P</span>
                    <span className="font-mono font-medium text-slate-200">
                      {fmtInr(selectedApp.declaredOtherP2pOutstandingPaise || '0')}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Total Aggregate P2P</span>
                    <span
                      className={`font-mono font-semibold ${
                        Number(selectedApp.totalProjectedP2pExposurePaise || selectedApp.requestedAmountPaise) <=
                        100000000
                          ? 'text-cyan-300'
                          : 'text-rose-400'
                      }`}
                    >
                      {fmtInr(selectedApp.totalProjectedP2pExposurePaise || selectedApp.requestedAmountPaise)}
                    </span>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-slate-500 block text-[10px]">Statutory Limit</span>
                    <span className="font-mono font-medium text-slate-300">₹10,00,000</span>
                  </div>
                </div>
              </div>

              {/* Underwriting Assessment Display */}
              <UnderwritingAssessmentView applicationId={selectedApp.id} onReassessmentRequested={fetchApplications} />

              {/* Dual Control Privileged Actions */}
              <div className="p-6 rounded-xl border border-slate-700 bg-slate-900/90 shadow-xl space-y-6">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-cyan-400" />
                    <h3 className="font-semibold text-sm text-slate-100">
                      Maker-Checker Privileged Review Desk
                    </h3>
                  </div>
                  <button
                    onClick={() => setShowOverride(!showOverride)}
                    className="text-xs text-amber-400 hover:text-amber-300 font-medium"
                  >
                    {showOverride ? 'Hide Risk Override' : 'Authorized Override'}
                  </button>
                </div>

                {/* Overwrite Protection Banner */}
                {selectedApp.status === 'DECISION_RECORDED' && (
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 flex items-center gap-2.5 text-xs text-slate-300">
                    <Lock className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>
                      <strong className="text-emerald-300">Decision Finalized:</strong> This underwriting application has
                      been finalized by Checker ({selectedApp.decisionOutcome}). Immutability locks prevent further
                      mutations.
                    </span>
                  </div>
                )}

                {/* 1. Maker Recommendation Panel */}
                {selectedApp.status !== 'DECISION_RECORDED' && selectedApp.status !== 'UNDERWRITER_RECOMMENDED' && (
                  <div className="p-4 rounded-lg border border-slate-800 bg-slate-950/60 space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-900 text-cyan-200">
                        STEP 1
                      </span>
                      <h4 className="text-xs font-semibold text-slate-200">Maker Underwriter Recommendation</h4>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1">Recommendation</label>
                        <select
                          value={makerRec}
                          onChange={(e: any) => setMakerRec(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                        >
                          <option value="APPROVE_RECOMMENDATION">Approve Recommendation</option>
                          <option value="DECLINE_RECOMMENDATION">Decline Recommendation</option>
                          <option value="REQUEST_MORE_INFORMATION">Request More Information</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1">Maker Review Notes (Mandatory)</label>
                        <input
                          type="text"
                          value={makerNotes}
                          onChange={(e) => setMakerNotes(e.target.value)}
                          placeholder="e.g. Verified income and verified bank account, acceptable DTI."
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-cyan-500"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        onClick={handleMakerSubmit}
                        disabled={actionLoading}
                        className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        {actionLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                        <span>Submit Maker Recommendation</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 2. Checker Final Decision Panel */}
                {selectedApp.status === 'UNDERWRITER_RECOMMENDED' && (
                  <div className="p-4 rounded-lg border border-purple-800/60 bg-purple-950/20 space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-900 text-purple-200">
                        STEP 2 — DUAL CONTROL
                      </span>
                      <h4 className="text-xs font-semibold text-purple-200">
                        Checker Compliance Decision (Maker != Checker Enforced)
                      </h4>
                    </div>

                    <p className="text-[11px] text-slate-400">
                      A Maker recommendation has been recorded. As an independent Checker, review the findings and
                      record the final eligibility decision.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1">Final Decision</label>
                        <select
                          value={checkerDecision}
                          onChange={(e: any) => setCheckerDecision(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-purple-500"
                        >
                          <option value="APPROVED_ELIGIBLE">Approve Borrower as Eligible</option>
                          <option value="DECLINED">Decline Application</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1">Checker Decision Notes (Mandatory)</label>
                        <input
                          type="text"
                          value={checkerNotes}
                          onChange={(e) => setCheckerNotes(e.target.value)}
                          placeholder="e.g. Dual-control verified. Approved for Model A listing eligibility."
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-purple-500"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        onClick={handleCheckerSubmit}
                        disabled={actionLoading}
                        className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        {actionLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                        <span>Record Final Checker Decision</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* 3. Authorized Risk Override Panel */}
                {showOverride && (
                  <div className="p-4 rounded-lg border border-amber-800/60 bg-amber-950/20 space-y-3">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                      <h4 className="text-xs font-semibold text-amber-300">Authorized Risk Policy Override</h4>
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Overrides must be supported by verifiable compensatory factors and are permanently logged in the
                      immutable audit trail.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-slate-400 mb-1">Target Override Outcome</label>
                        <select
                          value={overrideOutcome}
                          onChange={(e) => setOverrideOutcome(e.target.value)}
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-amber-500"
                        >
                          <option value="APPROVE_RECOMMENDATION">Approve Recommendation</option>
                          <option value="DECLINE_RECOMMENDATION">Decline Recommendation</option>
                          <option value="MANUAL_REVIEW_REQUIRED">Require Manual Committee Review</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-slate-400 mb-1">
                          Compensatory Reason & Justification (Min 10 chars)
                        </label>
                        <input
                          type="text"
                          value={overrideReason}
                          onChange={(e) => setOverrideReason(e.target.value)}
                          placeholder="e.g. Compensatory liquid assets verified; overriding short employment."
                          className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <button
                        onClick={handleOverrideSubmit}
                        disabled={actionLoading}
                        className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        {actionLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : null}
                        <span>Record Privileged Override</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="p-8 rounded-xl border border-slate-800 bg-slate-900/40 text-center text-xs text-slate-500">
              Select an underwriting application from the queue to view assessment and Maker-Checker desk.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
