'use client';

// =============================================================================
// Bankscart Institutional P2P Lending Platform
// Loan Agreement Management & Pre-Disbursement Console
// Phase 25: Model A Manual Marketplace & Explicit Agreement Acceptance
// =============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { useI18n } from '@/lib/i18n/client';
import { formatIndiaDate } from '@/lib/ui/format';

export interface AgreementData {
  id: string;
  agreement_uuid: string;
  agreement_number: string;
  loan_request_id: string;
  borrower_id: string;
  current_version_number: number;
  status: string;
  principal_amount_paise: string;
  interest_rate_bps: number;
  tenure_months: number;
  monthly_emi_paise: string;
  total_repayment_paise: string;
  origination_fee_paise: string;
  participating_lenders_count: number;
  accepted_lenders_count: number;
  borrower_accepted: boolean;
  all_parties_accepted: boolean;
  is_pre_disbursement_ready: boolean;
  expires_at: string;
}

export interface VersionData {
  id: string;
  version_number: number;
  content_hash: string;
  agreement_terms: any;
  rendered_agreement_text: string;
  status: string;
  invalidation_reason?: string;
  created_at: string;
}

export interface GateResult {
  gateId: string;
  gateName: string;
  regulatoryReference: string;
  status: 'PASS' | 'FAIL' | 'BLOCKED';
  summary: string;
  evidenceReference: string;
  evaluatedAt: string;
}

export function LoanAgreementManagementConsole({
  agreementId,
  userRole = 'OPERATIONS_MAKER',
}: {
  agreementId: string;
  userRole?: string;
}) {
  const { tp } = useI18n();
  const [agreement, setAgreement] = useState<AgreementData | null>(null);
  const [activeVersion, setActiveVersion] = useState<VersionData | null>(null);
  const [versionHistory, setVersionHistory] = useState<VersionData[]>([]);
  const [participations, setParticipations] = useState<any[]>([]);
  const [acceptances, setAcceptances] = useState<any[]>([]);
  const [gateResults, setGateResults] = useState<GateResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'document' | 'acceptances' | 'readiness' | 'versions'>('overview');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Revision state
  const [reviseRateBps, setReviseRateBps] = useState('');
  const [reviseReason, setReviseReason] = useState('');

  // Rejection state
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectModal, setShowRejectModal] = useState<{ role: 'BORROWER' | 'LENDER'; label: string } | null>(null);

  const fetchAgreementDetailsRequest = useCallback(() => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch(`/api/v1/agreements/${agreementId}`);
      const data = await res.json();
      if (data.success) {
        setAgreement(data.agreement);
        setActiveVersion(data.activeVersion);
        setVersionHistory(data.versionHistory || []);
        setParticipations(data.participations || []);
        setAcceptances(data.acceptances || []);
      } else {
        setMessage({ type: 'error', text: data.error || 'Failed to load agreement.' });
      }
    })
      .catch((err: any) => {
      setMessage({ type: 'error', text: err.message });
    })
      .finally(() => {
      setLoading(false);
    });
  }, [agreementId]);
  const fetchAgreementDetails = () => {
    setLoading(true);
    return fetchAgreementDetailsRequest();
  };

  useEffect(() => {
    if (agreementId) {
      fetchAgreementDetailsRequest();
    }
  }, [agreementId, fetchAgreementDetailsRequest]);

  const handlePublish = async () => {
    try {
      setActionLoading(true);
      const res = await fetch(`/api/v1/agreements/${agreementId}/publish`, { method: 'POST', headers: { ...csrfHeaders() } });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: 'success', text: 'Agreement successfully published for participant acceptances.' });
        fetchAgreementDetails();
      } else {
        setMessage({ type: 'error', text: data.error });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleAccept = async (role: 'BORROWER' | 'LENDER', commitmentId?: string) => {
    if (!activeVersion) return;
    try {
      setActionLoading(true);
      const res = await fetch(`/api/v1/agreements/${agreementId}/accept`, {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          expectedContentHash: activeVersion.content_hash,
          commitmentId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: 'success', text: `Explicit acceptance recorded successfully for ${role}.` });
        fetchAgreementDetails();
      } else {
        setMessage({ type: 'error', text: data.error });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async (role: 'BORROWER' | 'LENDER') => {
    if (!rejectReason.trim()) {
      setMessage({ type: 'error', text: 'A rejection reason is required.' });
      return;
    }
    try {
      setActionLoading(true);
      const res = await fetch(`/api/v1/agreements/${agreementId}/reject`, {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ rejectionReason: rejectReason.trim() }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: 'success', text: `Agreement successfully rejected by ${role}. Status updated to REJECTED.` });
        setShowRejectModal(null);
        setRejectReason('');
        fetchAgreementDetails();
      } else {
        setMessage({ type: 'error', text: data.error });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleEvaluateReadiness = async () => {
    try {
      setActionLoading(true);
      const res = await fetch(`/api/v1/agreements/${agreementId}/readiness`, { method: 'POST', headers: { ...csrfHeaders() } });
      const data = await res.json();
      if (data.success) {
        setGateResults(data.report.gateResults);
        setMessage({
          type: 'success',
          text: data.report.isPreDisbursementReady
            ? 'All 10 gates PASSED! Status: PRE-DISBURSEMENT READY (Sandbox only).'
            : 'Readiness evaluation completed with blockers.',
        });
        fetchAgreementDetails();
      } else {
        setMessage({ type: 'error', text: data.error });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevise = async () => {
    try {
      setActionLoading(true);
      const res = await fetch(`/api/v1/agreements/${agreementId}/revise`, {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          interestRateBps: reviseRateBps ? parseInt(reviseRateBps, 10) : undefined,
          reason: reviseReason.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: 'success', text: `Agreement revised to v${data.newVersion.version_number}. Prior acceptances invalidated.` });
        setReviseReason('');
        setReviseRateBps('');
        fetchAgreementDetails();
      } else {
        setMessage({ type: 'error', text: data.error });
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setActionLoading(false);
    }
  };

  const formatRupees = (paiseStr?: string) => {
    if (!paiseStr) return '₹0.00';
    const num = Number(paiseStr) / 100;
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(num);
  };

  const getStatusBadge = (status?: string) => {
    switch (status) {
      case 'AGREEMENT_DRAFT':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-gray-100 text-gray-800 border border-gray-300">DRAFT</span>;
      case 'AGREEMENT_PENDING_ACCEPTANCE':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-amber-50 text-amber-800 border border-amber-300">PENDING ACCEPTANCE</span>;
      case 'PARTIAL_ACCEPTANCE':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-blue-50 text-blue-800 border border-blue-300">PARTIALLY ACCEPTED</span>;
      case 'ALL_PARTIES_ACCEPTED':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-indigo-50 text-indigo-800 border border-indigo-300">ALL PARTIES ACCEPTED</span>;
      case 'PRE_DISBURSEMENT_READY':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-emerald-100 text-emerald-800 border border-emerald-400">PRE-DISBURSEMENT READY — SANDBOX ONLY</span>;
      case 'REJECTED':
      case 'CANCELLED':
      case 'EXPIRED':
      case 'INVALIDATED':
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-rose-50 text-rose-800 border border-rose-300">{status}</span>;
      default:
        return <span className="px-2.5 py-1 text-xs font-semibold rounded bg-gray-100 text-gray-600">{status}</span>;
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-gray-500 font-mono">Loading Agreement Console...</div>;
  }

  if (!agreement) {
    return <div className="p-8 text-center text-rose-600 font-mono">Agreement not found.</div>;
  }

  return (
    <div className="max-w-7xl mx-auto p-6 space-y-6 bg-gray-50 min-h-screen">
      {/* Header Banner */}
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-gray-900 tracking-tight">{agreement.agreement_number}</h1>
            {getStatusBadge(agreement.status)}
            <span className="text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-mono">v{agreement.current_version_number}</span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Borrower {agreement.borrower_id}. Signing open until {formatIndiaDate(agreement.expires_at)}.
          </p>
        </div>

        {/* Global Action Bar */}
        <div className="flex items-center gap-3">
          {agreement.status === 'AGREEMENT_DRAFT' && (
            <button type="button"
              onClick={handlePublish}
              disabled={actionLoading}
              className="px-4 py-2 bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white text-sm font-medium rounded shadow-sm transition disabled:opacity-50"
            >
              {tp('Publish for Acceptance')}
            </button>
          )}

          {['ALL_PARTIES_ACCEPTED', 'PARTIAL_ACCEPTANCE', 'PRE_DISBURSEMENT_READY'].includes(agreement.status) && (
            <button type="button"
              onClick={handleEvaluateReadiness}
              disabled={actionLoading}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium rounded shadow-sm transition disabled:opacity-50"
            >
              {tp('Evaluate Pre-Disbursement Readiness')}
            </button>
          )}
        </div>
      </div>

      {/* Notifications */}
      {message && (
        <div
          className={`p-4 rounded-md text-sm border flex justify-between items-center ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="text-gray-400 hover:text-gray-600">✕</button>
        </div>
      )}

      {/* Tabs */}
      <div className="border-b border-gray-200 bg-white px-4 sm:px-6 rounded-t-lg shadow-sm">
        <nav className="flex gap-x-6 overflow-x-auto" aria-label="Agreement sections">
          {[
            { id: 'overview', label: 'Terms' },
            { id: 'document', label: 'Agreement' },
            { id: 'acceptances', label: `Signatures (${agreement.accepted_lenders_count + (agreement.borrower_accepted ? 1 : 0)}/${agreement.participating_lenders_count + 1})` },
            { id: 'readiness', label: 'Ready to pay out (10 checks)' },
            { id: 'versions', label: `Versions (${versionHistory.length})` },
          ].map((tab) => (
            <button type="button"
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`whitespace-nowrap py-4 px-1 text-sm font-medium border-b-2 transition ${
                activeTab === tab.id
                  ? 'border-[var(--bkc-primary)] text-[var(--bkc-primary)]'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab 1: Commercial Overview */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-4">
            <h3 className="text-sm font-semibold text-gray-700">Loan Core Terms</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm py-1 border-b border-gray-100">
                <span className="text-gray-500">Principal Amount</span>
                <span className="font-semibold text-gray-900">{formatRupees(agreement.principal_amount_paise)}</span>
              </div>
              <div className="flex justify-between text-sm py-1 border-b border-gray-100">
                <span className="text-gray-500">Interest Rate</span>
                <span className="font-semibold text-gray-900">{(agreement.interest_rate_bps / 100).toFixed(2)}% p.a.</span>
              </div>
              <div className="flex justify-between text-sm py-1 border-b border-gray-100">
                <span className="text-gray-500">Tenure</span>
                <span className="font-semibold text-gray-900">{agreement.tenure_months} Months</span>
              </div>
              <div className="flex justify-between text-sm py-1 border-b border-gray-100">
                <span className="text-gray-500">Monthly EMI</span>
                <span className="font-semibold text-emerald-700">{formatRupees(agreement.monthly_emi_paise)}</span>
              </div>
              <div className="flex justify-between text-sm py-1 border-b border-gray-100">
                <span className="text-gray-500">Total Repayment</span>
                <span className="font-semibold text-gray-900">{formatRupees(agreement.total_repayment_paise)}</span>
              </div>
              <div className="flex justify-between text-sm py-1">
                <span className="text-gray-500">Origination Fee</span>
                <span className="text-gray-700">{formatRupees(agreement.origination_fee_paise)}</span>
              </div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-4">
            <h3 className="text-sm font-semibold text-gray-700">Acceptance Progress</h3>
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs text-gray-500 mb-1">
                  <span>Lender Consents</span>
                  <span>{agreement.accepted_lenders_count} of {agreement.participating_lenders_count} ({((agreement.accepted_lenders_count / agreement.participating_lenders_count) * 100).toFixed(0)}%)</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2">
                  <div
                    className="bg-[var(--bkc-primary)] h-2 rounded-full transition-all"
                    style={{ width: `${(agreement.accepted_lenders_count / agreement.participating_lenders_count) * 100}%` }}
                  />
                </div>
              </div>

              <div className="p-3 bg-gray-50 rounded border border-gray-200 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span>Borrower Acceptance:</span>
                  <span className={`font-semibold ${agreement.borrower_accepted ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {agreement.borrower_accepted ? '✓ ACCEPTED' : 'PENDING'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>All Lenders Accepted:</span>
                  <span className={`font-semibold ${agreement.accepted_lenders_count === agreement.participating_lenders_count ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {agreement.accepted_lenders_count === agreement.participating_lenders_count ? '✓ COMPLETE' : 'INCOMPLETE'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Pre-Disbursement Ready:</span>
                  <span className={`font-semibold ${agreement.is_pre_disbursement_ready ? 'text-emerald-700' : 'text-gray-500'}`}>
                    {agreement.is_pre_disbursement_ready ? '✓ READY' : 'NO'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-4">
            <h3 className="text-sm font-semibold text-gray-700">Terms Revision / Invalidation</h3>
            <p className="text-xs text-gray-500">
              Modifying commercial terms will invalidate all current acceptances and publish version {agreement.current_version_number + 1}.
            </p>
            <div className="space-y-3">
              <div>
                <label htmlFor="revise-rate" className="block text-xs font-medium text-gray-700 mb-1">New interest rate in hundredths of a percent (1400 = 14%)</label>
                <input
                  id="revise-rate"
                  type="number"
                  value={reviseRateBps}
                  onChange={(e) => setReviseRateBps(e.target.value)}
                  placeholder="e.g. 1400"
                  className="w-full text-xs p-2 border border-gray-300 rounded"
                />
              </div>
              <div>
                <label htmlFor="revise-reason" className="block text-xs font-medium text-gray-700 mb-1">Why the terms are changing</label>
                <input
                  id="revise-reason"
                  type="text"
                  value={reviseReason}
                  onChange={(e) => setReviseReason(e.target.value)}
                  placeholder="Your reason, in your own words (at least 10 characters)"
                  className="w-full text-xs p-2 border border-gray-300 rounded"
                />
              </div>
              <button type="button"
                onClick={handleRevise}
                disabled={actionLoading || reviseReason.trim().length < 10}
                className="w-full py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-medium rounded transition disabled:opacity-50"
              >
                {tp('Invalidate & Generate New Version')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Document Preview */}
      {activeTab === 'document' && activeVersion && (
        <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="text-md font-bold text-gray-900">Canonical Agreement Document (v{activeVersion.version_number})</h3>
              <p className="text-xs text-gray-500 font-mono mt-0.5">SHA-256: {activeVersion.content_hash}</p>
            </div>
            <span className="text-xs bg-emerald-50 text-emerald-800 px-2 py-1 rounded border border-emerald-200">
              CRYPTOGRAPHICALLY BINDING
            </span>
          </div>
          <pre className="p-4 bg-gray-900 text-gray-100 rounded text-xs font-mono whitespace-pre-wrap overflow-x-auto leading-relaxed">
            {activeVersion.rendered_agreement_text}
          </pre>
        </div>
      )}

      {/* Tab 3: Acceptances Dashboard */}
      {activeTab === 'acceptances' && (
        <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-6">
          <div className="flex justify-between items-center border-b pb-3">
            <h3 className="text-md font-bold text-gray-900">Participant Acceptances (Version {agreement.current_version_number})</h3>
            <span className="text-xs text-gray-500">Model A Affirmative Consent Log</span>
          </div>

          {/* Quick Simulation Buttons for QA */}
          <div className="p-4 bg-blue-50 border border-blue-200 rounded-lg space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-blue-900">Sandbox Acceptance Actions:</span>
              {!agreement.borrower_accepted && (
                <button type="button"
                  onClick={() => handleAccept('BORROWER')}
                  disabled={actionLoading}
                  className="px-3 py-1.5 bg-[var(--bkc-primary)] hover:bg-blue-800 text-white text-xs rounded transition"
                >
                  Record Electronic Acceptance as Borrower ({agreement.borrower_id})
                </button>
              )}
              {participations.map((p, idx) => (
                <button type="button"
                  key={p.id}
                  onClick={() => handleAccept('LENDER', p.commitment_id)}
                  disabled={actionLoading}
                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white text-xs rounded transition"
                >
                  Record Electronic Acceptance as Lender #{idx + 1} ({p.lender_id})
                </button>
              ))}
            </div>

            {/* Sandbox Explicit Rejection Actions */}
            {!['CANCELLED', 'EXPIRED', 'REJECTED', 'SUPERSEDED'].includes(agreement.status) && (
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-blue-200">
                <span className="text-xs font-semibold text-rose-900">Sandbox Rejection Actions:</span>
                <button type="button"
                  onClick={() => setShowRejectModal({ role: 'BORROWER', label: `Borrower (${agreement.borrower_id})` })}
                  disabled={actionLoading}
                  className="px-3 py-1 bg-rose-700 hover:bg-rose-800 text-white text-xs rounded transition"
                >
                  Reject Agreement as Borrower
                </button>
                {participations.map((p, idx) => (
                  <button type="button"
                    key={`reject-${p.id}`}
                    onClick={() => setShowRejectModal({ role: 'LENDER', label: `Lender #${idx + 1} (${p.lender_id})` })}
                    disabled={actionLoading}
                    className="px-3 py-1 bg-rose-800 hover:bg-rose-900 text-white text-xs rounded transition"
                  >
                    Reject Agreement as Lender #{idx + 1}
                  </button>
                ))}
              </div>
            )}

            {/* Rejection Modal / Prompt */}
            {showRejectModal && (
              <div className="p-3 bg-rose-50 border border-rose-300 rounded space-y-2 mt-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-rose-900">
                    Explicit Rejection by {showRejectModal.label}
                  </span>
                  <button type="button"
                    onClick={() => { setShowRejectModal(null); setRejectReason(''); }}
                    className="text-xs text-gray-500 hover:text-gray-700"
                  >
                    ✕ Cancel
                  </button>
                </div>
                <p className="text-xs text-rose-800">
                  Rejecting this agreement immediately transitions it to <strong>REJECTED</strong>, revokes pre-disbursement readiness, and terminates the loan formation process.
                </p>
                <textarea
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Enter statutory reason for rejection (e.g. Terms dispute, unaffordable EMI, withdrawal of interest)..."
                  rows={2}
                  className="w-full text-xs p-2 border border-rose-300 rounded focus:ring-1 focus:ring-rose-500"
                />
                <div className="flex justify-end gap-2">
                  <button type="button"
                    onClick={() => { setShowRejectModal(null); setRejectReason(''); }}
                    className="px-2.5 py-1 text-xs border border-gray-300 rounded text-gray-700 hover:bg-gray-100"
                  >
                    Cancel
                  </button>
                  <button type="button"
                    onClick={() => handleReject(showRejectModal.role)}
                    disabled={actionLoading || !rejectReason.trim()}
                    className="px-3 py-1 text-xs bg-rose-700 text-white font-medium rounded hover:bg-rose-800 disabled:opacity-50"
                  >
                    Confirm Rejection & Terminate
                  </button>
                </div>
              </div>
            )}

            <p className="text-xs text-blue-800 leading-relaxed">
              <strong>Statutory Boundary Notice (IT Act, 2000):</strong> This action records an <em>authenticated electronic acceptance record</em> binding the participant session identity to the SHA-256 agreement terms digest. It does not constitute a Section 3 Digital Signature (requiring a licensed CA DSC token) or a Section 3A Electronic Signature (requiring a licensed eSign ESP such as Aadhaar eSign), which are reserved as future production requirements.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left text-gray-600">
              <thead className="bg-gray-100 text-gray-700 font-semibold">
                <tr>
                  <th className="p-3">Participant</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Method</th>
                  <th className="p-3">Content Hash</th>
                  <th className="p-3">Accepted At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {acceptances.map((acc) => (
                  <tr key={acc.id} className="hover:bg-gray-50">
                    <td className="p-3 font-medium text-gray-900">Participant #{acc.participant_id}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded text-xs font-semibold ${acc.participant_role === 'BORROWER' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'}`}>
                        {acc.participant_role}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="text-emerald-700 font-semibold">✓ {acc.acceptance_status}</span>
                    </td>
                    <td className="p-3 font-mono text-xs">{acc.acceptance_method}</td>
                    <td className="p-3 font-mono text-xs text-gray-500">{acc.content_hash.substring(0, 16)}...</td>
                    <td className="p-3">{new Date(acc.accepted_at).toLocaleString()}</td>
                  </tr>
                ))}
                {acceptances.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-4 text-center text-gray-400">No acceptances recorded yet for version {agreement.current_version_number}.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Pre-Disbursement Checklist (10 Gates) */}
      {activeTab === 'readiness' && (
        <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-4">
          <div className="flex justify-between items-center border-b pb-3">
            <div>
              <h3 className="text-md font-bold text-gray-900">Pre-Disbursement Readiness Gates (10 Mandatory Conditions)</h3>
              <p className="text-xs text-gray-500">RBI NBFC-P2P Directions 2025 Verification</p>
            </div>
            <button type="button"
              onClick={handleEvaluateReadiness}
              disabled={actionLoading}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded"
            >
              {tp('Run Evaluation Now')}
            </button>
          </div>

          <div className="space-y-3">
            {gateResults.map((gate) => (
              <div
                key={gate.gateId}
                className={`p-4 rounded-lg border flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                  gate.status === 'PASS' ? 'bg-emerald-50/50 border-emerald-200' : 'bg-rose-50/50 border-rose-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${gate.status === 'PASS' ? 'bg-emerald-200 text-emerald-900' : 'bg-rose-200 text-rose-900'}`}>
                      {gate.status}
                    </span>
                    <h4 className="text-sm font-semibold text-gray-900">{gate.gateName}</h4>
                  </div>
                  <p className="text-xs text-gray-600">{gate.summary}</p>
                  <p className="text-xs text-gray-400 font-mono">Reference: {gate.regulatoryReference} | Evidence: {gate.evidenceReference}</p>
                </div>
                <div className="text-right text-xs text-gray-400 whitespace-nowrap">
                  {new Date(gate.evaluatedAt).toLocaleTimeString()}
                </div>
              </div>
            ))}
            {gateResults.length === 0 && (
              <div className="p-8 text-center text-gray-400">
                Click &quot;Run Evaluation Now&quot; to inspect all 10 statutory and governance readiness gates.
              </div>
            )}
          </div>

          <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-800">
            <strong>Statutory Notice:</strong> Pre-disbursement readiness establishes contract execution and regulatory gate clearance. It does NOT authorize or trigger money movement, escrow transfer, or loan disbursement.
          </div>
        </div>
      )}

      {/* Tab 5: Version History */}
      {activeTab === 'versions' && (
        <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200 space-y-4">
          <h3 className="text-md font-bold text-gray-900 border-b pb-3">Immutable Agreement Version History</h3>
          <div className="space-y-3">
            {versionHistory.map((ver) => (
              <div key={ver.id} className="p-4 border rounded-lg bg-gray-50 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-gray-900">Version {ver.version_number}</span>
                    <span className={`px-2 py-0.5 rounded text-xs font-semibold ${ver.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-700'}`}>
                      {ver.status}
                    </span>
                  </div>
                  <p className="text-xs font-mono text-gray-500 mt-1">SHA-256 Digest: {ver.content_hash}</p>
                  {ver.invalidation_reason && (
                    <p className="text-xs text-rose-600 mt-1">Invalidated: {ver.invalidation_reason}</p>
                  )}
                </div>
                <div className="text-xs text-gray-400">
                  Created: {new Date(ver.created_at).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
