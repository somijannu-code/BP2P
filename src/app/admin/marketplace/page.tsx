'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel,
} from '@/components/admin/AdminComponents';
import { ListingPipeline } from '@/components/admin/ListingPipeline';
import { ListingDeadlineExtensionPanel } from '@/components/admin/ListingDeadlineExtensionPanel';
import { formatInr } from '@/lib/ui/format';

export default function AdminMarketplaceOversightPage() {
  const [listings, setListings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/marketplace-oversight', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setListings(j.listings || []);
      })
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

  const toggleListing = async (id: string, action: 'pause' | 'resume') => {
    setMsg(null);
    const res = await fetch(`/api/v1/marketplace/listings/${id}/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ reason: `Paused or resumed from the staff marketplace screen (${action})` }),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Listing #${id} ${action}d.` : `Failed: ${j.error}`);
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Marketplace"
        description="List approved loans and supervise live listings. Lenders choose each loan themselves; nothing is matched or pooled automatically."
        breadcrumbs={[{ label: 'Marketplace' }]}
      />

      <ListingPipeline onChanged={load} />

      <ListingDeadlineExtensionPanel />

      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : listings.length === 0 ? (
        <AdminEmptyState title="No marketplace listings" description="Listings appear when approved loan requests are published." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Listing / code</th>
                <th className="px-4 py-3">Target / funded / remaining</th>
                <th className="px-4 py-3">Lender count</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Supervision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {listings.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">Listing #{l.id} ({l.anonymized_borrower_code})</div>
                    <div className="text-xs text-slate-500">{adminLabel(String(l.risk_grade || '').startsWith('GRADE_') ? l.risk_grade : `GRADE_${l.risk_grade}`)} • {l.tenure_months} months @ {(l.interest_rate_bps / 100).toFixed(2)}%</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>Target: {formatInr(Number(l.target_principal_paise) / 100)}</div>
                    <div className="text-xs text-slate-500">
                      Funded: {formatInr(Number(l.funded_principal_paise) / 100)} • Rem: {formatInr(Number(l.remaining_principal_paise) / 100)}
                    </div>
                  </td>
                  <td className="px-4 py-3">{l.confirmed_lenders_count} confirmed / {l.pending_lenders_count} pending</td>
                  <td className="px-4 py-3"><AdminStatusBadge status={l.status} /></td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {l.status === 'ACTIVE' && (
                      <button type="button" onClick={() => toggleListing(String(l.id), 'pause')} className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold">Pause</button>
                    )}
                    {l.status === 'PAUSED' && (
                      <button type="button" onClick={() => toggleListing(String(l.id), 'resume')} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">Resume</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
