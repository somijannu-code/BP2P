'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Bankscart lender investment limits and CA net-worth certificate — Route: /lender/limits
// Phase 20; Phase 66: the remaining limit is the hero; rules kept exact in a disclosure.
// Regulatory: RBI NBFC-P2P Master Directions 2025 Paragraphs 26, 27, 28
// =============================================================================

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  LenderPageHeader,
  StatutoryExposureMeter,
  LenderErrorState,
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
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { Money } from '@/components/ui/Money';
import { RulesDisclosure } from '@/components/ui/RulesDisclosure';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';

const inr = (rupees: number) => formatInr(rupees);

export default function InvestmentLimitsPage() {
  const { tp, tpv } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [data, setData] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  // CA Certification Maker-Checker submission form state
  const [caMembershipNumber, setCaMembershipNumber] = useState('');
  const [caUdin, setCaUdin] = useState('');
  // Empty until the lender types the figure on their certificate (never pre-filled).
  const [netWorthRupees, setNetWorthRupees] = useState('');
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
        if (!payload.success) throw apiError(payload, "Couldn't load limits. Please try again.");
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
        throw apiError(payload, "Couldn't send your certificate for review. Please try again.");
      }

      setCaSubmitSuccess(
        payload.message ||
          'Certificate sent for review by two members of our operations team. Your limit stays at ₹10 lakh until it is approved.'
      );
      setCaMembershipNumber('');
      setCaUdin('');
      fetchLimits();
    } catch (err: any) {
      setCaSubmitError(friendlyErrorMessage(err));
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
        title={tp('Couldn\'t load your limits')}
        message={error || 'Something went wrong. Please try again.'}
        onRetry={fetchLimits}
      />
    );
  }

  const { statutoryAggregateCapPaise, hasCaNetWorthCert, caVerificationStatus, caCases, utilization } = data;
  const totalUtilizedRupees = Number(utilization.totalUtilizedPaise) / 100;
  const remainingHeadroomRupees = Number(utilization.remainingHeadroomPaise) / 100;

  const capRupees = Number(statutoryAggregateCapPaise) / 100;

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title={tp('Investment limits')}
        description={tp('How much you can still lend, across all P2P platforms and per borrower.')}
        actions={
          <Link
            href="/lender/documents"
            className="flex items-center gap-1.5 rounded-lg border border-rule bg-white px-3.5 py-2 text-sm font-medium text-ink-soft hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <UploadCloud className="w-4 h-4" aria-hidden="true" />
            {tp('Upload certificate PDF')}
          </Link>
        }
        breadcrumbs={[{ label: tp('Investment limits') }]}
      />

      {/* Hero: what is left to lend */}
      <section aria-labelledby="headroom" className="space-y-3 rounded-xl border border-rule bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h2 id="headroom" className="text-sm font-medium text-ink-muted">{tp('You can still lend')}</h2>
        <Money rupees={remainingHeadroomRupees} size="xl" />
        <p className="text-sm text-ink-muted">
          {inr(totalUtilizedRupees)} used of your {inr(capRupees)} {tp('limit across all P2P platforms.')}{' '}
          {hasCaNetWorthCert
            ? 'Your net-worth certificate is verified, so your limit is ₹50 lakh.'
            : 'Add a CA net-worth certificate to raise your limit from ₹10 lakh to ₹50 lakh.'}
        </p>
        <StatutoryExposureMeter
          utilizedPaise={utilization.totalUtilizedPaise}
          maxCapPaise={statutoryAggregateCapPaise}
          hasCaCert={hasCaNetWorthCert}
        />
        <RulesDisclosure title={tp('View the limit rules')}>
          <p>
            <strong>{tp("Total across all P2P platforms (para 26).")}</strong> {tp('You can lend up to')} <strong>₹10,00,000 (₹10 lakh)</strong> {tp('by default. It can never exceed')} <strong>₹50,00,000 (₹50 lakh)</strong> {tp('at any time, even with a net-worth certificate.')}
          </p>
          <p>
            <strong>{tp("Above ₹10 lakh (para 26).")}</strong> {tp('To lend more than')} <strong>₹10,00,000</strong> across all P2P platforms, you need a
            certificate from a practising Chartered Accountant (with an ICAI UDIN) showing a net worth of at least{' '}
            <strong>₹50,00,000</strong>. Two members of our operations team check it (maker-checker) before your limit rises to{' '}
            <strong>₹50,00,000</strong>.
          </p>
          <p>
            <strong>{tp("Per borrower (para 28).")}</strong> {tp('Your total lending to the same borrower across all P2P platforms can never exceed')}{' '}
            <strong>₹50,000</strong>.
          </p>
          <p className="text-ink-muted">
            {tpv("Limits come from the platform's statutory configuration ({source}). Going live and any public regulatory disclosures still need legal and compliance sign-off and an RBI Certificate of Registration.", { source: data.regulatoryApprovalBoundary?.configSource || 'STATUTORY_LIMITS' })}
          </p>
        </RulesDisclosure>
      </section>

      <div className="grid grid-cols-1 gap-6">
        <section aria-labelledby="breakdown" className="space-y-4 rounded-xl border border-rule bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 id="breakdown" className="flex items-center gap-2 border-b border-rule pb-3 text-base font-semibold text-ink dark:border-slate-800 dark:text-white">
            <Coins className="w-4 h-4 text-brand-600" aria-hidden="true" />
            {tp('How your limit is used')}
          </h2>
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between border-b border-rule py-2 dark:border-slate-800">
              <dt className="text-ink-muted">{tp('Active loans on Bankscart')}</dt>
              <dd className="font-semibold text-ink dark:text-white">{inr(Number(utilization.activePlatformPaise) / 100)}</dd>
            </div>
            <div className="flex justify-between border-b border-rule py-2 dark:border-slate-800">
              <dt className="text-ink-muted">{tp('Commitments not yet paid out')}</dt>
              <dd className="font-semibold text-ink dark:text-white">{inr(Number(utilization.inFlightCommitmentsPaise) / 100)}</dd>
            </div>
            <div className="flex justify-between border-b border-rule py-2 dark:border-slate-800">
              <dt className="text-ink-muted">{tp('P2P lending you declared on other platforms')}</dt>
              <dd className="font-semibold text-ink dark:text-white">{inr(Number(utilization.declaredOutsideP2pExposurePaise) / 100)}</dd>
            </div>
            <div className="flex justify-between border-b border-rule py-2 font-semibold dark:border-slate-800">
              <dt className="text-ink dark:text-slate-200">{tp('Total used')}</dt>
              <dd className="text-ink dark:text-white">{inr(totalUtilizedRupees)}</dd>
            </div>
            <div className="flex justify-between py-2 font-semibold text-credit">
              <dt>{tp('Left to lend')}</dt>
              <dd>{inr(remainingHeadroomRupees)}</dd>
            </div>
            <div className="flex justify-between pt-1">
              <dt className="text-ink-muted">{tp('Net-worth certificate')}</dt>
              <dd className="font-medium text-ink dark:text-slate-200">
                {hasCaNetWorthCert ? tp('Verified (limit ₹50 lakh)') : tpv('{status} (limit ₹10 lakh)', { status: caVerificationStatus ? tp(humanizeCode(caVerificationStatus)) : tp('Not submitted') })}
              </dd>
            </div>
          </dl>
        </section>

      </div>

      {/* CA Net Worth Verification Submission & Audit Cases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-base font-semibold text-ink dark:text-white flex items-center gap-2 pb-3 border-b border-rule dark:border-slate-800">
            <FileCheck2 className="w-4 h-4 text-brand-600" aria-hidden="true" />
            {tp('Raise your limit to ₹50 lakh')}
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

          <p className="text-sm text-ink-muted">
            {tp("Upload your CA's certificate in Documents first, then enter its details here. Our team checks it before your limit changes.")}
          </p>
          <form onSubmit={handleSubmitCaCase} className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ca-member" className="block text-sm font-medium text-ink-soft mb-1">{tp('CA membership number')}</label>
                <input
                  id="ca-member"
                  type="text"
                  placeholder={tp('6-digit ICAI number')}
                  value={caMembershipNumber}
                  onChange={(e) => setCaMembershipNumber(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="ca-udin" className="block text-sm font-medium text-ink-soft mb-1">{tp("UDIN (18 characters)")}</label>
                <input
                  id="ca-udin"
                  type="text"
                  placeholder={tp('18-character UDIN')}
                  value={caUdin}
                  onChange={(e) => setCaUdin(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ca-networth" className="block text-sm font-medium text-ink-soft mb-1">{tp("Net worth on the certificate (₹)")}</label>
                <input
                  id="ca-networth"
                  placeholder={tp('At least 50,00,000')}
                  type="number"
                  min={5000000}
                  value={netWorthRupees}
                  onChange={(e) => setNetWorthRupees(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="ca-date" className="block text-sm font-medium text-ink-soft mb-1">{tp('Date on the certificate')}</label>
                <input
                  id="ca-date"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-lg border border-rule dark:border-slate-800 bg-white dark:bg-slate-800 text-ink dark:text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingCa}
              className="w-full py-2.5 px-4 rounded-lg text-sm font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {submittingCa ? 'Sending for review…' : 'Send certificate for review'}
            </button>
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xs">
          <h2 className="text-base font-semibold text-ink dark:text-white flex items-center gap-2 pb-3 border-b border-rule dark:border-slate-800">
            <Clock className="w-4 h-4 text-brand-600" aria-hidden="true" />
            Certificates you&apos;ve sent ({(caCases || []).length})
          </h2>

          {!caCases || caCases.length === 0 ? (
            <p className="text-sm text-ink-muted py-6">
              You haven&apos;t sent a certificate yet. Upload it in Documents, then enter its details to ask for a ₹50 lakh limit.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {caCases.map((c: any) => (
                <div
                  key={c.id}
                  className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-ink dark:text-slate-200">
                      {tp('UDIN')} {c.ca_udin}
                    </div>
                    <div className="text-sm text-ink-muted">
                      {tp('Net worth')} {inr(Number(c.ca_certified_net_worth_paise || 0) / 100)} {tp('· issued')} {formatIndiaDate(String(c.ca_cert_issue_date).slice(0, 10))}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-brand-100 text-brand-800 dark:bg-brand-950 dark:text-brand-300">
                    {humanizeCode(c.status)}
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
