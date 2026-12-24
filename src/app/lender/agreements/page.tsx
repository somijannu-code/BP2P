'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Lender Loan Agreements Center
// Route: /lender/agreements
// Phase 20: Complete Lender Portal Modernization
// Supports inspection of canonical versions & explicit Model A lender acceptance
// =============================================================================

import { formatIndiaDate, statusLabel, formatInr, humanizeCode } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  LenderEmptyState,
  LenderErrorState,
  getLenderCsrfHeaders,
} from '@/components/lender/LenderComponents';
import {
  FileCheck2,
  CheckCircle2,
  Clock,
  RefreshCw,
  Eye,
  X,
  Lock,
  AlertTriangle,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderAgreementsPage() {
  const { tp, tpv } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [agreements, setAgreements] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Inspection & Acceptance Modal state
  const [inspectLoading, setInspectLoading] = useState<boolean>(false);
  const [detailModal, setDetailModal] = useState<any | null>(null);
  const [consentChecked, setConsentChecked] = useState<boolean>(false);
  const [accepting, setAccepting] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchAgreementsRequest = () => {
    fetch('/api/v1/agreements', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch agreements.`);
        return res.json();
      })
      .then((data) => {
        if (!data.success) throw apiError(data, "Couldn't load agreements. Please try again.");
        setAgreements(data.agreements || []);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchAgreements = () => {
    setLoading(true);
    setError(null);
    return fetchAgreementsRequest();
  };

  useEffect(() => {
    fetchAgreementsRequest();
  }, []);

  const handleInspect = async (agreementId: string) => {
    setInspectLoading(true);
    setActionError(null);
    setConsentChecked(false);
    try {
      const res = await fetch(`/api/v1/agreements/${agreementId}`, { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, "Couldn't load the agreement. Please try again.");
      }
      setDetailModal(data);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setInspectLoading(false);
    }
  };

  const handleExecuteAcceptance = async () => {
    if (!detailModal?.agreement || !detailModal?.activeVersion || !consentChecked) return;
    const ownParticipation = (detailModal.participations || []).find(
      (p: any) => p.lender_id && p.lender_id !== 'MASKED_COUNTERPARTY'
    );
    if (!ownParticipation?.commitment_id) {
      setActionError('Unable to resolve your linked commitment ID for this agreement.');
      return;
    }

    setAccepting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/agreements/${detailModal.agreement.id}/accept`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getLenderCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          expectedContentHash: detailModal.activeVersion.content_hash,
          commitmentId: ownParticipation.commitment_id,
          acceptanceMethod: 'EXPLICIT_AFFIRMATIVE_CLICK',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, "Couldn't accept the agreement. Please try again.");
      }

      setActionMessage(tpv('Agreement #{n} accepted affirmatively.', { n: detailModal.agreement.agreement_number }));
      setDetailModal(null);
      fetchAgreements();
    } catch (err: any) {
      setActionError(friendlyErrorMessage(err));
    } finally {
      setAccepting(false);
    }
  };

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Agreements')}
        description={tp('Loan agreements between you, the other lenders and the borrower. Read each one and sign it before the loan can be paid out.')}
        badge={
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
            {agreements.length} {tp('Contracts')}
          </span>
        }
        actions={
          <button type="button"
            onClick={fetchAgreements}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            title={tp('Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        }
      />


      {actionMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {error && <LenderErrorState title={tp('Couldn\'t load your agreements')} message={error} onRetry={fetchAgreements} />}

      {loading && !error && (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bkc-skeleton rounded-xl" />
          ))}
        </div>
      )}

      {!loading && !error && agreements.length === 0 && (
        <LenderEmptyState
          title={tp('No agreements yet')}
          description={tp('When marketplace commitments reach 100% funding and loan formation is approved by Operations, agreements will be drafted here for individual inspection and execution.')}
          actionText="Browse Marketplace"
          actionHref="/lender/marketplace"
          icon={<FileCheck2 className="w-6 h-6" />}
        />
      )}

      {!loading && !error && agreements.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
          {/* Compact cards on mobile/portrait tablet so action buttons stay visible without overlapping data */}
          <ul className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {agreements.map((a) => {
              const principal = Number(a.principal_amount_paise) / 100;
              const emi = Number(a.monthly_emi_paise) / 100;
              const rate = a.interest_rate_bps ? Number(a.interest_rate_bps) / 100 : null;
              const isPaidOut = ['DISBURSED', 'CLOSED'].includes(a.status);
              const isAccepted = isPaidOut || ['ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY', 'EXECUTED_SETTLED'].includes(a.status);
              const needsMySignature = ['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(a.status) && !a.my_accepted;

              return (
                <li key={a.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-white break-all">
                        <FileCheck2 className="w-4 h-4 text-[var(--bkc-primary)] shrink-0" />
                        <span>{a.agreement_number}</span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {a.loan_purpose ? tp(humanizeCode(a.loan_purpose)) : tp('Loan')} · {tp('Created:')} {formatIndiaDate(a.created_at)}
                      </p>
                    </div>
                    {isAccepted ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" /> {a.is_closed ? tp('Closed') : isPaidOut ? tp(statusLabel(a.status)) : tp('Fully Executed')}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                        <Clock className="w-3 h-3" /> {a.my_accepted ? tp('Signed by you · waiting for others') : tp(statusLabel(a.status))}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-[var(--bkc-muted)] block">{tp('Loan amount')}</span>
                      <span className="font-bold text-slate-900 dark:text-white">{formatInr(principal)}</span>
                    </div>
                    <div>
                      <span className="text-[var(--bkc-muted)] block">{tp('Terms')}</span>
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        {rate !== null ? tpv('{rate}% a year', { rate: rate.toFixed(2) }) : '—'}
                      </span>
                      <span className="text-slate-500 block">{Number(a.tenure_months) === 1 ? tp('1 month') : tpv('{n} months', { n: a.tenure_months })}</span>
                    </div>
                    <div>
                      <span className="text-[var(--bkc-muted)] block">{tp('Monthly EMI')}</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{formatInr(emi)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button type="button"
                      onClick={() => handleInspect(a.id)}
                      disabled={inspectLoading}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" /> {needsMySignature ? tp('Review and sign') : tp('View agreement')}
                    </button>
                    <a href={`/api/v1/agreements/${a.id}?format=pdf`} className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold border border-rule whitespace-nowrap">{tp('Download PDF')}</a>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">{tp('Agreement #')}</th>
                  <th className="px-5 py-3.5">{tp('Purpose')}</th>
                  <th className="px-5 py-3.5">{tp('Loan amount')}</th>
                  <th className="px-5 py-3.5">{tp('Terms')}</th>
                  <th className="px-5 py-3.5">{tp('Monthly EMI')}</th>
                  <th className="px-5 py-3.5">{tp('Status')}</th>
                  <th className="px-5 py-3.5 text-right sticky right-0 bg-slate-50 dark:bg-slate-800">{tp('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {agreements.map((a) => {
                  const principal = Number(a.principal_amount_paise) / 100;
                  const emi = Number(a.monthly_emi_paise) / 100;
                  const rate = a.interest_rate_bps ? Number(a.interest_rate_bps) / 100 : null;
                  const isPaidOut = ['DISBURSED', 'CLOSED'].includes(a.status);
                  const isAccepted = isPaidOut || ['ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY', 'EXECUTED_SETTLED'].includes(a.status);
                  const needsMySignature = ['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(a.status) && !a.my_accepted;

                  return (
                    <tr key={a.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-4 font-bold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2">
                          <FileCheck2 className="w-4 h-4 text-[var(--bkc-primary)]" />
                          <span>{a.agreement_number}</span>
                        </div>
                        <div className="text-xs text-[var(--bkc-muted)] mt-0.5">
                          {tp('Created:')} {formatIndiaDate(a.created_at)}
                        </div>
                      </td>
                      <td className="px-5 py-4 font-semibold text-slate-700 dark:text-slate-300">
                        {a.loan_purpose ? tp(humanizeCode(a.loan_purpose)) : tp('Loan')}
                      </td>
                      <td className="px-5 py-4 font-bold text-slate-900 dark:text-white">
                        {formatInr(principal)}
                      </td>
                      <td className="px-5 py-4">
                        <div className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          {rate !== null ? tpv('{rate}% a year', { rate: rate.toFixed(2) }) : '—'}
                        </div>
                        <div className="text-xs text-slate-500">{Number(a.tenure_months) === 1 ? tp('1 month') : tpv('{n} months', { n: a.tenure_months })}</div>
                      </td>
                      <td className="px-5 py-4 font-semibold text-slate-800 dark:text-slate-200">
                        {formatInr(emi)}
                      </td>
                      <td className="px-5 py-4">
                        {isAccepted ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                            <CheckCircle2 className="w-3 h-3" /> {a.is_closed ? tp('Closed') : isPaidOut ? tp(statusLabel(a.status)) : tp('Fully Executed')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300">
                            <Clock className="w-3 h-3" /> {a.my_accepted ? tp('Signed by you · waiting for others') : tp(statusLabel(a.status))}
                          </span>
                        )}
                      </td>
                      {/* Action column stays pinned right on wide tables. */}
                      <td className="px-5 py-4 text-right sticky right-0 bg-white dark:bg-slate-900 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15)]">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button type="button"
                            onClick={() => handleInspect(a.id)}
                            disabled={inspectLoading}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] text-white hover:bg-[var(--bkc-primary-hover)] transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" /> {needsMySignature ? tp('Review and sign') : tp('View agreement')}
                          </button>
                          <a href={`/api/v1/agreements/${a.id}?format=pdf`} className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold border border-rule whitespace-nowrap">{tp('Download PDF')}</a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Agreement Inspection & Affirmative Acceptance Modal */}
      {detailModal?.agreement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl w-full shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {tp('Agreement #')}{detailModal.agreement.agreement_number} (v{detailModal.agreement.current_version_number})
                </h3>
                <span className="text-xs font-mono text-[var(--bkc-muted)]">
                  {tp('SHA-256:')} {detailModal.activeVersion?.content_hash || 'Pending'}
                </span>
              </div>
              <button type="button" onClick={() => setDetailModal(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {actionError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap max-h-64 overflow-y-auto text-slate-700 dark:text-slate-300 leading-relaxed">
              {detailModal.activeVersion?.rendered_agreement_text || 'Agreement version text unavailable.'}
            </div>

            {['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(detailModal.agreement.status) ? (
              <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 w-4 h-4 text-[var(--bkc-primary)] rounded"
                  />
                  <span className="text-slate-700 dark:text-slate-300">
                    I affirmatively review and accept this multi-party agreement version (Hash:{' '}
                    <span className="font-mono">{detailModal.activeVersion?.content_hash?.slice(0, 12)}...</span>) via explicit click in pre-registration sandbox mode. No real disbursement occurs.
                  </span>
                </label>
                <div className="flex justify-end gap-2">
                  <button type="button"
                    onClick={() => setDetailModal(null)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  >
                    {tp("Close")}
                  </button>
                  <button type="button"
                    onClick={handleExecuteAcceptance}
                    disabled={!consentChecked || accepting}
                    className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {accepting ? 'Recording Acceptance...' : 'Confirm & Accept Agreement'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
                  <Lock className="w-3.5 h-3.5" /> {tp('Agreement status:')} {statusLabel(detailModal.agreement.status)}
                </span>
                <button type="button"
                  onClick={() => setDetailModal(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                >
                  {tp("Close")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
