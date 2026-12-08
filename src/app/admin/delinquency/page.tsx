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

export default function AdminDelinquencyPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/operations/stats', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j.data);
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

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Delinquency & Collections Restricted" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Delinquency &amp; Collections Monitoring"
        description="Operational DPD ageing buckets and overdue recovery queue under strict fair-practices separation (collections operators cannot mutate ledgers)."
        breadcrumbs={[{ label: 'Delinquency & Collections' }]}
      />

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
        <div className="p-4 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 uppercase font-semibold text-[11px]">Overdue Installments</div>
          <div className="text-2xl font-bold mt-1">{data.overdueInstallments || 0}</div>
        </div>
        <div className="p-4 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 uppercase font-semibold text-[11px]">Overdue Exposure</div>
          <div className="text-2xl font-bold mt-1">{formatRupees(Number(data.totalOverduePaise || 0) / 100)}</div>
        </div>
        <div className="p-4 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 uppercase font-semibold text-[11px]">Open Collection Cases</div>
          <div className="text-2xl font-bold mt-1">{data.openCollectionCases || 0}</div>
        </div>
        <div className="p-4 rounded-xl border bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
          <div className="text-slate-500 uppercase font-semibold text-[11px]">Promises To Pay</div>
          <div className="text-2xl font-bold mt-1">{data.activePromisesToPay || 0}</div>
        </div>
      </div>

      {(data.delinquencyBuckets || []).length === 0 ? (
        <AdminEmptyState title="No delinquent exposures" description="Delinquency buckets populate when active loan accounts have overdue installments." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">DPD Bucket</th>
                <th className="px-4 py-3">Accounts</th>
                <th className="px-4 py-3">Principal Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.delinquencyBuckets.map((b: any) => (
                <tr key={b.bucket}>
                  <td className="px-4 py-3"><AdminStatusBadge status={b.bucket} /></td>
                  <td className="px-4 py-3 font-bold">{b.count}</td>
                  <td className="px-4 py-3">{formatRupees(Number(b.principalPaise) / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
