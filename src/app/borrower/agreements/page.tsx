'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';

// =============================================================================
// Bankscart Borrower P2P Loan Agreements Center
// Phase 19: Complete Borrower Portal Modernization
// Loan agreements between the borrower, each funding lender and Bankscart; review and e-sign.
// =============================================================================

import { humanizeCode, formatIndiaDate } from '@/lib/ui/format';
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import {
  BorrowerPageHeader,
  ErrorState,
} from '@/components/borrower/BorrowerComponents';
import {
  FileText,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  AlertTriangle,
  ArrowRight,
  X,
  Send,
  RefreshCw,
  Lock,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { KeyFactStatement, type Kfs } from '@/components/borrower/KeyFactStatement';

interface AgreementItem {
  id: string | number;
  agreementNumber: string;
  status: string;
  contractualMaturityDate?: string;
  createdAt: string;
  loanRequestId?: string | number;
  loanRequestRef?: string;
  borrowerAccepted?: boolean;
}

export default function BorrowerAgreementsPage() {
  const { tp, tpv } = useI18n();
  const [agreements, setAgreements] = useState<AgreementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signingAgreement, setSigningAgreement] = useState<AgreementItem | null>(null);
  const [signingInProgress, setSigningInProgress] = useState(false);
  const [signConsentChecked, setSignConsentChecked] = useState(false);
  // Phase 73: the Key Fact Statement must be read (ticked) before signing; the signature carries its hash.
  const [kfs, setKfs] = useState<Kfs | null>(null);
  const [kfsRead, setKfsRead] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fetchAgreementsRequest = () => {
    return Promise.resolve()
      .then(async () => {
      const res = await fetch('/api/v1/agreements', { credentials: 'same-origin' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to fetch loan agreements.');
      }
      // The API returns raw agreement rows (snake_case); normalise the fields this page uses.
      setAgreements(
        (Array.isArray(data.agreements) ? data.agreements : []).map((a: any) => ({
          ...a,
          agreementNumber: a.agreementNumber ?? a.agreement_number,
          createdAt: a.createdAt ?? a.created_at,
          borrowerAccepted: Boolean(a.borrowerAccepted ?? a.borrower_accepted),
        }))
      );
    })
      .catch((err: any) => {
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

  // The signature is bound to the exact version shown here (content hash checked by the server).
  // Loaded state is keyed by agreement id, so a stale version can never be signed.
  type LoadedVersion = { agreementId: string; content_hash?: string; rendered_agreement_text?: string | null; version_number?: number; error?: string };
  const [loadedVersion, setLoadedVersion] = useState<LoadedVersion | null>(null);
  const current = signingAgreement && loadedVersion?.agreementId === String(signingAgreement.id) ? loadedVersion : null;
  const signingVersion = current && current.content_hash ? (current as Required<Pick<LoadedVersion, 'content_hash'>> & LoadedVersion) : null;
  const versionError = current?.error || null;
  useEffect(() => {
    if (!signingAgreement) return;
    const id = String(signingAgreement.id);
    let cancelled = false;
    fetch(`/api/v1/agreements/${id}`, { credentials: 'same-origin' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success || !data.activeVersion?.content_hash) throw apiError(data, 'AGREEMENT_TEXT_UNAVAILABLE: We could not load this agreement. Try again.');
        if (!cancelled) setLoadedVersion({ agreementId: id, ...data.activeVersion });
      })
      .catch((err) => {
        if (!cancelled) setLoadedVersion({ agreementId: id, error: friendlyErrorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [signingAgreement]);

  const handleSignAgreement = async () => {
    if (!signingAgreement || !signConsentChecked || !signingVersion || !kfsRead || !kfs) return;
    setSigningInProgress(true);
    setError(null);

    try {
      const res = await fetch(`/api/v1/agreements/${signingAgreement.id}/accept`, {
        method: 'POST',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedContentHash: signingVersion.content_hash, kfsHash: kfs.hash }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw apiError(data, 'Failed to digitally execute loan agreement.');
      }
      setSuccessMessage(tpv('Agreement #{n} successfully executed!', { n: signingAgreement.agreementNumber }));
      setSigningAgreement(null);
      setSignConsentChecked(false);
      await fetchAgreements();
      setTimeout(() => setSuccessMessage(null), 5000);
    } catch (err: any) {
      setError(friendlyErrorMessage(err));
    } finally {
      setSigningInProgress(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <BorrowerPageHeader
        title={tp('Agreements')}
        description={tp('Read and sign the loan agreement between you, the lenders who funded you, and Bankscart.')}
        actions={
          <button type="button"
            onClick={fetchAgreements}
            disabled={loading}
            aria-label={tp('Refresh')}
            className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[var(--bkc-primary)]' : ''}`} />
          </button>
        }
      />

      {successMessage && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          <span>{successMessage}</span>
        </div>
      )}

      {error && <ErrorState title={tp('We couldn\'t load your agreements')} message={error} onRetry={fetchAgreements} />}

      <RulesDisclosure title={tp('How signed agreements are governed')}>
        <p>
          <LegalPhrase text={'Your loan agreement is between you, each lender who funded it, and Bankscart as the platform. It is governed by the Information Technology Act, 2000 and the RBI NBFC-P2P Directions. Digitally signed agreements carry full statutory evidentiary weight.'} />
        </p>
      </RulesDisclosure>

      {loading ? (
        <div aria-busy="true" className="p-12 text-center text-slate-500 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[var(--bkc-primary)] mb-2" />
          <p className="text-xs font-semibold">{tp('Retrieving agreements...')}</p>
        </div>
      ) : agreements.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          <FileText className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">{tp('No agreements generated yet')}</h4>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {tp('Once your loan request achieves 100% funding by individual lenders on the marketplace, a formal agreement will be generated for your digital execution.')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {agreements.map((ag) => {
            // Statuses per migration 044: the borrower signs while acceptance is open and they haven't yet.
            const isExecuted = ['ALL_PARTIES_ACCEPTED', 'PRE_DISBURSEMENT_READY', 'DISBURSED'].includes(ag.status);
            const isPending = ['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(ag.status) && !ag.borrowerAccepted;
            const waitingForOthers = !isExecuted && !isPending && ['AGREEMENT_PENDING_ACCEPTANCE', 'PARTIAL_ACCEPTANCE'].includes(ag.status);

            return (
              <div
                key={ag.id}
                className="p-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {tp('Agreement')} {ag.agreementNumber}
                    </span>
                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        isExecuted
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {humanizeCode(ag.status)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {tp('Generated on')} {formatIndiaDate(ag.createdAt)}

                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isPending ? (
                    <button type="button"
                      onClick={() => {
                        setSigningAgreement(ag);
                        setSignConsentChecked(false);
                        setKfsRead(false);
                        setKfs(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{tp('Sign agreement')}</span>
                    </button>
                  ) : isExecuted ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800">
                      <Lock className="w-3.5 h-3.5" />
                      {tp('Signed by everyone')}
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-ink-muted">
                      {waitingForOthers ? 'You signed. Waiting for lenders.' : humanizeCode(ag.status)}
                    </span>
                  )}
                  <a href={`/api/v1/agreements/${ag.id}?format=pdf`} className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold border border-rule whitespace-nowrap">{tp('Download PDF')}</a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Digital Signing Modal */}
      {signingAgreement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-lg w-full shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {tp('Sign agreement')} {signingAgreement.agreementNumber}
                </h3>
                <span className="text-xs text-ink-muted">{tp('Loan agreement between you, your lenders and Bankscart')}</span>
              </div>
              <button
                type="button"
                onClick={() => setSigningAgreement(null)}
                aria-label={tp('Close')}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
              <KeyFactStatement agreementId={String(signingAgreement.id)} onLoaded={setKfs} />
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kfsRead}
                  disabled={!kfs}
                  onChange={(e) => setKfsRead(e.target.checked)}
                  className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300">{tp('I have read the Key Fact Statement')}</span>
              </label>
            </div>

            <div className="max-h-60 overflow-y-auto p-4 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-2 leading-relaxed">
              {versionError ? (
                <p className="text-debit">{versionError}</p>
              ) : !signingVersion ? (
                <p role="status">{tp('Loading the agreement…')}</p>
              ) : (
                <>
                  <p className="font-semibold text-ink dark:text-white">
                    {tp('Agreement text')}{signingVersion.version_number ? ` (version ${signingVersion.version_number})` : ''}
                  </p>
                  <div className="whitespace-pre-wrap">{signingVersion.rendered_agreement_text || 'The full text of this version is not available. Do not sign; contact support.'}</div>
                </>
              )}
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer pt-2">
              <input
                type="checkbox"
                checked={signConsentChecked}
                onChange={(e) => setSignConsentChecked(e.target.checked)}
                className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500"
              />
              <span className="text-xs text-slate-700 dark:text-slate-300">
                <LegalPhrase text={'I have read, understood, and hereby digitally execute this tri-party agreement under the provisions of the Information Technology Act, 2000.'} />
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button type="button"
                onClick={() => setSigningAgreement(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300"
              >
                {tp("Cancel")}
              </button>
              <button type="button"
                onClick={handleSignAgreement}
                disabled={!signConsentChecked || !kfsRead || !kfs || signingInProgress || !signingVersion?.rendered_agreement_text}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white shadow-xs transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{signingInProgress ? 'Signing...' : 'Affirm & Sign'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
