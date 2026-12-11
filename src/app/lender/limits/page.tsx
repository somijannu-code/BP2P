'use client';

// =============================================================================
// Bankscart Statutory Investment Limits & CA Net Worth Certification Page
// Route: /lender/limits
// Phase 20: Complete Lender Portal Modernization
// Regulatory: RBI NBFC-P2P Master Directions 2025 Paragraphs 26, 27, 28
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  StatutoryExposureMeter,
  LenderErrorState,
  ModelABanner,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  Coins,
  ShieldCheck,
  UploadCloud,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileCheck2,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function InvestmentLimitsPage() {
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  // CA Certification Maker-Checker submission form state
  const [caMembershipNumber, setCaMembershipNumber] = useState('');
  const [caUdin, setCaUdin] = useState('');
  const [netWorthRupees, setNetWorthRupees] = useState('5500000');
  const [issueDate, setIssueDate] = useState('');
  const [submittingCa, setSubmittingCa] = useState(false);
  const [caSubmitSuccess, setCaSubmitSuccess] = useState<string | null>(null);
  const [caSubmitError, setCaSubmitError] = useState<string | null>(null);

  const fetchLimitsRequest = () => {
    fetch('/api/v1/lender/limits', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch statutory limits.`);
        return res.json();
      })
      .then((payload) => {
        if (!payload.success) throw new Error(payload.error || 'Failed to load limits');
        setData(payload.limits);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchLimits = () => {
    setLoading(true);
    setError(null);
    return fetchLimitsRequest();
  };

  useEffect(() => {
    fetchLimitsRequest();
  }, []);

  const handleSubmitCaCase = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingCa(true);
    setCaSubmitSuccess(null);
    setCaSubmitError(null);

    try {
      const nwPaise = BigInt(Math.round(parseFloat(netWorthRupees || '0') * 100));
      const res = await fetch('/api/v1/operations/ca-certifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          caMembershipNumber: caMembershipNumber.trim(),
          caUdin: caUdin.trim().toUpperCase(),
          caCertifiedNetWorthPaise: nwPaise.toString(),
          issueDate,
          documentId: data?.caCertDocumentId || undefined,
        }),
      });

      const payload = await res.json();
      if (!res.ok || !payload.success) {
        throw new Error(payload.error || 'Failed to submit CA certificate verification case.');
      }

      setCaSubmitSuccess(
        payload.message ||
          'CA Certificate submitted for dual-control Operations Maker-Checker review. Standard ₹10 Lakh cap remains active until approval.'
      );
      setCaMembershipNumber('');
      setCaUdin('');
      fetchLimits();
    } catch (err: any) {
      setCaSubmitError(err.message);
    } finally {
      setSubmittingCa(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="h-48 bg-slate-200 dark:bg-slate-800 rounded-xl" />
        <div className="h-64 bg-slate-200 dark:bg-slate-800 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <LenderErrorState
        title="Failed to load investment limits"
        message={error || 'Unable to retrieve statutory exposure data.'}
        onRetry={fetchLimits}
      />
    );
  }

  const { statutoryAggregateCapPaise, hasCaNetWorthCert, caVerificationStatus, caCases, utilization } = data;
  const totalUtilizedRupees = Number(utilization.totalUtilizedPaise) / 100;
  const remainingHeadroomRupees = Number(utilization.remainingHeadroomPaise) / 100;

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="Statutory Investment Limits & Net Worth Governance"
        description="RBI NBFC-P2P Master Directions 2025 mandated exposure limits, single borrower concentration caps, and Maker-Checker CA Net Worth certificate verification."
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
            <Coins className="w-3 h-3" /> Headroom: {formatRupees(remainingHeadroomRupees)}
          </span>
        }
        actions={
          <Link
            href="/lender/documents"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-2xs flex items-center gap-1.5"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            Upload CA Certificate PDF
          </Link>
        }
        breadcrumbs={[{ label: 'Investment Limits' }]}
      />

      <ModelABanner />

      {/* Exposure Progress Meter */}
      <StatutoryExposureMeter
        utilizedPaise={utilization.totalUtilizedPaise}
        maxCapPaise={statutoryAggregateCapPaise}
        hasCaCert={hasCaNetWorthCert}
      />

      {/* Two Columns: Limit Breakdown & Regulatory Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Limit Breakdown */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Coins className="w-4 h-4 text-indigo-600" />
            Current Exposure Breakdown
          </h2>

          <div className="space-y-3 text-xs">
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Active Platform Investments</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatRupees(Number(utilization.activePlatformPaise) / 100)}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">In-Flight Commitments (Pending & Committed)</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatRupees(Number(utilization.inFlightCommitmentsPaise) / 100)}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800">
              <span className="text-slate-500">Declared Outside P2P Exposure (Self-Declaration)</span>
              <span className="font-bold text-slate-900 dark:text-white">
                {formatRupees(Number(utilization.declaredOutsideP2pExposurePaise) / 100)}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800 font-bold">
              <span className="text-slate-800 dark:text-slate-200">Total Aggregated P2P Exposure</span>
              <span className="text-indigo-600 dark:text-indigo-400">
                {formatRupees(totalUtilizedRupees)}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-50 dark:border-slate-800 text-emerald-600 dark:text-emerald-400 font-bold">
              <span>Remaining Statutory Headroom</span>
              <span>{formatRupees(remainingHeadroomRupees)}</span>
            </div>
            <div className="flex justify-between pt-1">
              <span className="text-slate-500">CA Net-Worth Certification State</span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {hasCaNetWorthCert ? 'VERIFIED (₹50L Cap Active)' : `${caVerificationStatus || 'UNVERIFIED'} (₹10L Cap)`}
              </span>
            </div>
          </div>
        </div>

        {/* Regulatory Governance Guidelines */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            RBI NBFC-P2P Master Directions 2025 Rules
          </h2>

          <div className="space-y-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Paragraph 26 — Aggregate Lender Exposure Cap
              </span>
              <p>
                The aggregate exposure of a lender across all NBFC-P2P platforms is capped at <strong>₹10,00,000 (₹10 Lakhs)</strong> by default, and cannot exceed <strong>₹50,00,000 (₹50 Lakhs)</strong> at any point in time even with net-worth certification.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Paragraph 26 — Practicing CA Net Worth Certificate (&gt; ₹10 Lakhs)
              </span>
              <p>
                Lenders investing more than <strong>₹10,00,000 (₹10 Lakhs)</strong> across all P2P platforms must submit a valid certificate from a practicing Chartered Accountant (with ICAI UDIN) certifying a minimum net worth of <strong>₹50,00,000 (₹50 Lakhs)</strong>. Dual-control Operations Maker-Checker approval unlocks up to the <strong>₹50,00,000 (₹50 Lakhs)</strong> statutory limit.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1">
              <span className="font-bold text-slate-800 dark:text-slate-200 block">
                Paragraph 28 — Single Lender-to-Borrower Exposure Cap
              </span>
              <p>
                The total exposure of an individual lender to the same borrower across all NBFC-P2P platforms must never exceed <strong>₹50,000</strong>.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 space-y-1 text-amber-900 dark:text-amber-200">
              <span className="font-bold block">
                Regulatory Approval &amp; Pre-Registration Boundary
              </span>
              <p>
                Displayed thresholds use canonical platform configuration ({data.regulatoryApprovalBoundary?.configSource || 'STATUTORY_LIMITS'}). Production activation and external regulatory disclosures remain subject to formal Legal/Compliance sign-off and RBI Certificate of Registration (CoR).
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* CA Net Worth Verification Submission & Audit Cases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <FileCheck2 className="w-4 h-4 text-indigo-600" />
            Submit CA Net-Worth Certificate for Maker-Checker Approval
          </h2>

          {caSubmitSuccess && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{caSubmitSuccess}</span>
            </div>
          )}

          {caSubmitError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{caSubmitError}</span>
            </div>
          )}

          <form onSubmit={handleSubmitCaCase} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">CA Membership No.</label>
                <input
                  type="text"
                  placeholder="6-digit ICAI number"
                  value={caMembershipNumber}
                  onChange={(e) => setCaMembershipNumber(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">ICAI UDIN (18 chars)</label>
                <input
                  type="text"
                  placeholder="18-character UDIN"
                  value={caUdin}
                  onChange={(e) => setCaUdin(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Certified Net Worth (₹)</label>
                <input
                  type="number"
                  min={5000000}
                  value={netWorthRupees}
                  onChange={(e) => setNetWorthRupees(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Certificate Issue Date</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingCa}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors disabled:opacity-50"
            >
              {submittingCa ? 'Submitting Verification Case...' : 'Submit for Dual-Control Verification'}
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <Clock className="w-4 h-4 text-indigo-600" />
            CA Certification Audit Queue ({(caCases || []).length})
          </h2>

          {!caCases || caCases.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No CA Net-Worth verification cases submitted yet. Upload your CA certificate in Document Vault and submit metadata above to request an enhancement from ₹10L to ₹50L.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {caCases.map((c: any) => (
                <div
                  key={c.id}
                  className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between"
                >
                  <div>
                    <div className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      UDIN: {c.ca_udin}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Net Worth: {formatRupees(Number(c.ca_certified_net_worth_paise || 0) / 100)} • Issued {String(c.ca_cert_issue_date).slice(0, 10)}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300">
                    {c.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
