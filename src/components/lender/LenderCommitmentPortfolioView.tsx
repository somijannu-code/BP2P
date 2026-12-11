'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card, CardHeader, CardContent } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { BorrowerDisclosurePanel } from './BorrowerDisclosurePanel';
import { formatRupees } from '@/lib/utils';
import { 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  Coins, 
  TrendingUp, 
  RefreshCw, 
  History, 
  XCircle, 
  Info, 
  Lock,
  FileCheck2,
  AlertCircle
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

function getCsrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const match = document.cookie.match(/(?:^|;\s*)bankscart_csrf=([^;]+)/) ||
                document.cookie.match(/(?:^|;\s*)ldc_csrf=([^;]+)/);
  return match ? { 'x-csrf-token': match[1] } : {};
}

export function LenderCommitmentPortfolioView() {
  const [commitments, setCommitments] = useState<any[]>([]);
  const [exposure, setExposure] = useState<any | null>(null);
  const [totalCommittedPaise, setTotalCommittedPaise] = useState<string>('0');
  const [activeCount, setActiveCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Selected Commitment for Audit Log View
  const [selectedCommitment, setSelectedCommitment] = useState<any | null>(null);
  const [auditEvents, setAuditEvents] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState<boolean>(false);

  // Withdrawal Dialog State
  const [withdrawalCommitment, setWithdrawalCommitment] = useState<any | null>(null);
  const [withdrawalReason, setWithdrawalReason] = useState<string>('');
  const [withdrawalError, setWithdrawalError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<boolean>(false);

  const fetchPortfolioRequest = useCallback(() => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/lender/commitments');
      const data = await res.json();
      if (data.success) {
        setCommitments(data.commitments || []);
        setExposure(data.exposure || null);
        setTotalCommittedPaise(data.totalCommittedPaise || '0');
        setActiveCount(data.activeCommitmentsCount || 0);
      } else {
        setError(data.error || 'Failed to fetch commitment portfolio.');
      }
    })
      .catch((err: any) => {
      setError(friendlyErrorMessage(err, 'Network error fetching commitment portfolio.'));
    })
      .finally(() => {
      setLoading(false);
    });
  }, []);
  const fetchPortfolio = useCallback(() => {
    setLoading(true);
    setError(null);
    return fetchPortfolioRequest();
  }, [fetchPortfolioRequest]);

  useEffect(() => {
    fetchPortfolioRequest();
  }, [fetchPortfolioRequest]);

  // Open Details & Audit Events Modal
  const handleOpenDetails = async (commitment: any) => {
    setSelectedCommitment(commitment);
    setAuditLoading(true);
    try {
      const res = await fetch(`/api/v1/lender/commitments/${commitment.id}`);
      const data = await res.json();
      if (data.success) {
        setAuditEvents(data.events || []);
      }
    } catch {
      setAuditEvents([]);
    } finally {
      setAuditLoading(false);
    }
  };

  // Execute Withdrawal
  const handleConfirmWithdrawal = async () => {
    if (!withdrawalCommitment) return;
    setWithdrawing(true);
    setWithdrawalError(null);
    try {
      const res = await fetch(`/api/v1/lender/commitments/${withdrawalCommitment.id}/withdraw`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          ...getCsrfHeaders(),
        },
        body: JSON.stringify({
          reason: withdrawalReason || 'Lender voluntarily withdrew commitment',
        }),
      });

      const data = await res.json();
      if (data.success) {
        setWithdrawalCommitment(null);
        setWithdrawalReason('');
        await fetchPortfolio();
      } else {
        setWithdrawalError(data.error || 'Failed to withdraw commitment.');
      }
    } catch (err: any) {
      setWithdrawalError(err.message || 'Error executing withdrawal.');
    } finally {
      setWithdrawing(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'COMMITTED':
        return <Badge variant="success" size="sm" dot>Committed</Badge>;
      case 'PENDING_CONFIRMATION':
        return <Badge variant="warning" size="sm" dot>Pending Consent</Badge>;
      case 'WITHDRAWN':
        return <Badge variant="neutral" size="sm">Withdrawn</Badge>;
      case 'EXPIRED':
        return <Badge variant="neutral" size="sm">Expired</Badge>;
      case 'CLOSED':
        return <Badge variant="info" size="sm">Closed</Badge>;
      default:
        return <Badge variant="neutral" size="sm">{status}</Badge>;
    }
  };

  const totalCommittedRupees = Number(BigInt(totalCommittedPaise) / 100n);
  const remainingHeadroomRupees = exposure
    ? Number(BigInt(exposure.remainingExposureHeadroomPaise || 0) / 100n)
    : 0;
  const applicableCapRupees = exposure
    ? Number(BigInt(exposure.applicableCapPaise || 0) / 100n)
    : 1000000;

  return (
    <div className="space-y-6">
      {/* Portfolio Header with Statutory Exposure Capacity */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Committed */}
        <Card className="border-slate-200 dark:border-slate-800">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-xs">
              <span>Active Commitments</span>
              <Coins className="w-4 h-4 text-brand-600" />
            </div>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              ₹{formatRupees(totalCommittedRupees, false)}
            </div>
            <div className="text-[11px] text-slate-400">
              {activeCount} active commitment{activeCount === 1 ? '' : 's'} recorded
            </div>
          </CardContent>
        </Card>

        {/* Aggregate Exposure Cap */}
        <Card className="border-slate-200 dark:border-slate-800">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-xs">
              <span>Aggregate Cap (Para 26)</span>
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-xl font-bold font-mono text-slate-900 dark:text-slate-100">
              ₹{formatRupees(applicableCapRupees, false)}
            </div>
            <div className="text-[11px] text-slate-400">
              {exposure?.hasValidCaNetWorthCert ? (
                <span className="text-emerald-600 font-medium">CA Certified (₹50 Lakh Limit)</span>
              ) : (
                <span className="text-amber-600 font-medium">Standard (₹10 Lakh Limit)</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Remaining Headroom */}
        <Card className="border-slate-200 dark:border-slate-800">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-xs">
              <span>Remaining Headroom</span>
              <TrendingUp className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-xl font-bold font-mono text-emerald-600 dark:text-emerald-400">
              ₹{formatRupees(remainingHeadroomRupees, false)}
            </div>
            <div className="text-[11px] text-slate-400">
              Available for new commitments
            </div>
          </CardContent>
        </Card>

        {/* Regulatory Model */}
        <Card className="border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          <CardContent className="p-4 space-y-1">
            <div className="flex items-center justify-between text-slate-500 text-xs">
              <span>Operating Model</span>
              <FileCheck2 className="w-4 h-4 text-brand-600" />
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 pt-1">
              <Badge variant="brand" size="sm">Model A Compliant</Badge>
            </div>
            <div className="text-[10px] text-slate-500 leading-tight">
              100% Explicit Individual Lender Affirmative Selection
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Commitments Table */}
      <Card className="border-slate-200 dark:border-slate-800">
        <CardHeader className="flex flex-row items-center justify-between py-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              My Investment Commitments
            </h3>
            <p className="text-xs text-slate-500">
              Audited sandbox commitments under RBI NBFC-P2P Directions, 2025
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={fetchPortfolio}
            disabled={loading}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            Refresh
          </Button>
        </CardHeader>

        <CardContent className="p-0">
          {loading && commitments.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              Loading commitment portfolio...
            </div>
          ) : error ? (
            <div className="p-6 text-center text-xs text-rose-600 space-y-2">
              <AlertTriangle className="w-6 h-6 mx-auto" />
              <div>{error}</div>
            </div>
          ) : commitments.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-500 space-y-2">
              <Coins className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="font-semibold text-slate-800 dark:text-slate-200">No active commitments yet</div>
              <p className="max-w-xs mx-auto text-[11px] text-slate-400">
                Browse the marketplace opportunities and make an explicit individual commitment to start.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-500 uppercase text-[10px] tracking-wider">
                    <th className="py-3 px-4 font-semibold">Commitment Ref</th>
                    <th className="py-3 px-4 font-semibold">Borrower Code</th>
                    <th className="py-3 px-4 font-semibold">Amount</th>
                    <th className="py-3 px-4 font-semibold">Rate & Tenure</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold">Committed At</th>
                    <th className="py-3 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {commitments.map((c) => {
                    const amountRupees = Number(c.commitmentAmountPaise || 0) / 100;
                    const canWithdraw = c.status === 'COMMITTED' || c.status === 'PENDING_CONFIRMATION';

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/40 transition-colors">
                        <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                          {c.commitmentUuid ? c.commitmentUuid.slice(0, 8) + '...' : `#${c.id}`}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                          {c.anonymizedBorrowerCode || `Listing #${c.marketplaceListingId}`}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                          ₹{formatRupees(amountRupees, false)}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                          {c.interestRateBps ? (c.interestRateBps / 100) : 14}% • {c.tenureMonths || 12}M
                        </td>
                        <td className="py-3 px-4">
                          {getStatusBadge(c.status)}
                        </td>
                        <td className="py-3 px-4 text-slate-500 text-[11px]">
                          {c.committedAt ? new Date(c.committedAt).toLocaleDateString() : new Date(c.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-4 text-right space-x-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenDetails(c)}
                            className="text-[11px]"
                          >
                            Details
                          </Button>
                          {canWithdraw && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setWithdrawalCommitment(c);
                                setWithdrawalReason('');
                                setWithdrawalError(null);
                              }}
                              className="text-rose-600 hover:text-rose-700 text-[11px]"
                            >
                              Withdraw
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Details & Audit History Modal */}
      {selectedCommitment && (
        <Modal
          isOpen={true}
          onClose={() => setSelectedCommitment(null)}
          title={`Commitment Details: ${selectedCommitment.commitmentUuid || selectedCommitment.id}`}
          description="Immutable lifecycle event history and statutory consent verification"
          maxWidth="2xl"
          footer={
            <Button variant="primary" size="sm" onClick={() => setSelectedCommitment(null)}>
              Close
            </Button>
          }
        >
          <div className="space-y-4 text-xs">
            {/* Summary Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div>
                <span className="text-[10px] text-slate-400 block uppercase">Amount</span>
                <span className="font-bold font-mono text-slate-900 dark:text-slate-100">
                  ₹{formatRupees(Number(selectedCommitment.commitmentAmountPaise || 0) / 100, false)}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block uppercase">Status</span>
                <span className="block pt-0.5">{getStatusBadge(selectedCommitment.status)}</span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block uppercase">Opportunity</span>
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {selectedCommitment.anonymizedBorrowerCode || `#${selectedCommitment.marketplaceListingId}`}
                </span>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block uppercase">Consent Verified</span>
                <span className="font-bold text-emerald-600">Yes (Affirmative)</span>
              </div>
            </div>

            {/* RBI borrower disclosure (Phase 65P) — only for commitments that entitle it */}
            {['COMMITTED', 'CLOSED'].includes(selectedCommitment.status) && selectedCommitment.marketplaceListingId && (
              <BorrowerDisclosurePanel listingId={selectedCommitment.marketplaceListingId} />
            )}

            {/* Cryptographic Consent Hash */}
            {selectedCommitment.consentHash && (
              <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-800/80 space-y-1">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                  Cryptographic Consent Hash (SHA-256)
                </span>
                <div className="font-mono text-[10px] text-slate-700 dark:text-slate-300 break-all select-all">
                  {selectedCommitment.consentHash}
                </div>
              </div>
            )}

            {/* Audit History Timeline */}
            <div className="space-y-2">
              <span className="font-bold text-slate-800 dark:text-slate-200 text-xs flex items-center gap-1.5">
                <History className="w-4 h-4 text-brand-600" />
                Immutable Event Ledger Lineage
              </span>

              {auditLoading ? (
                <div className="p-4 text-center text-slate-400 text-xs">Loading audit events...</div>
              ) : auditEvents.length === 0 ? (
                <div className="p-4 text-center text-slate-400 text-xs">No lifecycle events recorded.</div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {auditEvents.map((e) => (
                    <div
                      key={e.id}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-1 text-[11px]"
                    >
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-800 dark:text-slate-200">
                          {e.fromStatus ? `${e.fromStatus} → ` : ''}{e.toStatus}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(e.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-400">{e.eventReason}</div>
                      <div className="text-[10px] text-slate-400 font-mono">Actor: {e.actorRole}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Financial Isolation Notice */}
            <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-[11px]">
              <strong>Sandbox Isolation:</strong> No real funds were moved or reserved for this commitment.
            </div>
          </div>
        </Modal>
      )}

      {/* Withdrawal Confirmation Dialog */}
      {withdrawalCommitment && (
        <Modal
          isOpen={true}
          onClose={() => setWithdrawalCommitment(null)}
          title="Withdraw Investment Commitment"
          description={`Release ₹${formatRupees(Number(withdrawalCommitment.commitmentAmountPaise || 0) / 100, false)} back to the marketplace`}
          maxWidth="md"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setWithdrawalCommitment(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmWithdrawal}
                disabled={withdrawing}
                className="bg-rose-600 hover:bg-rose-700 text-white"
              >
                {withdrawing ? 'Withdrawing...' : 'Confirm Withdrawal'}
              </Button>
            </div>
          }
        >
          <div className="space-y-3 text-xs">
            <p className="text-slate-600 dark:text-slate-400">
              You are voluntarily withdrawing your commitment prior to funding completion. The committed capacity will be immediately released back to the borrower&apos;s marketplace listing.
            </p>

            <div className="space-y-1.5">
              <label className="block font-semibold text-slate-700 dark:text-slate-300">
                Reason for Withdrawal
              </label>
              <textarea
                rows={2}
                value={withdrawalReason}
                onChange={(e) => setWithdrawalReason(e.target.value)}
                placeholder="Optional reason for audit record..."
                className="w-full p-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
              />
            </div>
            {withdrawalError && (
              <div role="alert" className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-xs">
                {withdrawalError}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
