'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatCard,
  AdminErrorState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';
import { formatInr, formatInrFromPaise, formatIndiaDate } from '@/lib/ui/format';

export default function AdminReportsAnalyticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    const get = async (url: string) => {
      const r = await fetch(url, { credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
      return j;
    };
    // Reports figures need VIEW_REPORTS_ANALYTICS (same as the menu); commitment figures come from the overview.
    Promise.all([get('/api/v1/admin/analytics'), get('/api/v1/admin/overview')])
      .then(([a, o]) => setData({ report: a.report, metrics: o.metrics }))
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const m = data.metrics;
  const b = data.report?.book || {};
  const col = data.report?.collectionsThisMonth || {};
  const inr = (p: unknown) => formatInrFromPaise(String(p ?? '0'));
  const pct = (v: number | null | undefined) => (v === null || v === undefined ? 'No EMIs due yet' : `${v}%`);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Reports"
        description="Platform figures taken straight from the ledger and loan records, in exact paise. Nothing here is a projection."
        breadcrumbs={[{ label: 'Reports' }]}
      />

      <section className="space-y-3" aria-labelledby="book-heading">
        <h2 id="book-heading" className="text-base font-semibold text-ink dark:text-white">Loan book, as on {formatIndiaDate(data.report?.asOn)}</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <AdminStatCard label="Paid out to borrowers" value={inr(b.disbursedPaise)} subtext={`${b.loansDisbursed ?? 0} loans`} />
          <AdminStatCard label="Outstanding principal" value={inr(b.outstandingPaise)} subtext="Still owed to lenders" />
          <AdminStatCard label="EMIs paid on time" value={pct(b.onTimeRepaymentPct)} subtext={`${b.instalmentsDue ?? 0} EMIs due so far`} />
          <AdminStatCard label="NPA (over 90 days)" value={`${b.npaPct ?? 0}%`} subtext={`${inr(b.npaOutstandingPaise)} outstanding`} highlight={Number(b.npaOutstandingPaise || 0) > 0} />
          <AdminStatCard label="Collections this month" value={inr(col.receivedPaise)} subtext={`${col.count ?? 0} payments · ${inr(col.passedToLendersPaise)} passed to lenders`} />
          <AdminStatCard label="Losses borne by lenders" value={inr(b.lossesBorneByLendersPaise)} subtext="Written off, less recoveries" />
          <AdminStatCard label="Repayments to lenders by T+1" value={b.escrowT1?.adherencePct === null || b.escrowT1?.adherencePct === undefined ? 'None due yet' : `${b.escrowT1.adherencePct}%`} subtext={`${b.escrowT1?.passedOnWithinT1 ?? 0} of ${b.escrowT1?.repaymentsDue ?? 0}`} />
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-sm text-left">
            <caption className="sr-only">Outstanding principal by days past due</caption>
            <thead>
              <tr className="text-xs text-ink-muted border-b border-slate-200 dark:border-slate-800">
                <th className="px-4 py-2">Days past due</th><th className="px-4 py-2">Loans</th><th className="px-4 py-2">Outstanding</th><th className="px-4 py-2">Share</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(b.dpdBuckets || []).map((r: any) => (
                <tr key={r.bucket}>
                  <td className="px-4 py-2">{r.bucket === '0' ? 'Not overdue' : `${r.bucket} days`}</td>
                  <td className="px-4 py-2">{r.loans}</td>
                  <td className="px-4 py-2">{inr(r.outstandingPaise)}</td>
                  <td className="px-4 py-2">{r.sharePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink-muted">Same figures as the public portfolio performance page. Sandbox data: no real money has been lent.</p>
      </section>

      <h2 className="text-base font-semibold text-ink dark:text-white">Commitments and listings</h2>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <AdminStatCard label="Confirmed commitments" value={formatInr(Number(m.confirmedCommitmentsPaise) / 100)} subtext={`${m.confirmedLenderCommitments} commitments`} />
        <AdminStatCard label="Commitments waiting for confirmation" value={formatInr(Number(m.pendingCommitmentsPaise) / 100)} subtext={`${m.pendingLenderCommitments} awaiting consent`} />
        <AdminStatCard label="Still to fund on open listings" value={formatInr(Number(m.marketplaceRemainingPaise) / 100)} subtext={`${m.activeMarketplaceListings} active listings`} />
      </div>
    </div>
  );
}
