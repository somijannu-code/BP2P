'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';

export default function AdminCommitmentsPage() {
  const [commitments, setCommitments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/marketplace-oversight', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setCommitments(j.commitments || []);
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

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Lender Commitment Supervision"
        description="Read-only operational supervision preserving individual lender-to-borrower traceability and cryptographic consent hashes. Operations cannot fabricate or mutate commitments."
        breadcrumbs={[{ label: 'Commitments' }]}
      />

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Commitment Traceability Unavailable" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : commitments.length === 0 ? (
        <AdminEmptyState title="No commitments recorded" description="Individual lender commitments appear here upon explicit affirmative confirmation." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Commitment UUID</th>
                <th className="px-4 py-3">Lender ↔ Borrower Link</th>
                <th className="px-4 py-3">Amount (Paise-Exact)</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Consent Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {commitments.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono text-[11px]">{String(c.commitment_uuid).slice(0, 14)}...</td>
                  <td className="px-4 py-3">Lender #{c.lender_id} → Listing #{c.marketplace_listing_id} ({c.anonymized_borrower_code})</td>
                  <td className="px-4 py-3 font-bold">{formatRupees(Number(c.commitment_amount_paise) / 100)}</td>
                  <td className="px-4 py-3"><AdminStatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{c.consent_hash ? String(c.consent_hash).slice(0, 12) + '...' : 'PENDING'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
