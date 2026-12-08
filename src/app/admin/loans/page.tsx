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

export default function AdminLoanOperationsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/loan-operations', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j);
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
    return <AdminErrorState title="Loan Operations Restricted" message={error?.msg || 'Failed to load'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Loan Operations &amp; Participations"
        description="Track loan formation readiness, agreement execution completeness, and individual lender participations without fabricating bank disbursement."
        breadcrumbs={[{ label: 'Loan Operations' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        {data.esignAndEscrowNotice}
      </div>

      {(data.agreements || []).length === 0 ? (
        <AdminEmptyState title="No loan agreements drafted" description="Agreements appear after Maker-Checker readiness approval." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Agreement #</th>
                <th className="px-4 py-3">Principal &amp; Terms</th>
                <th className="px-4 py-3">Borrower / Lender Execution</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.agreements.map((a: any) => (
                <tr key={a.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold font-mono">{a.agreement_number}</div>
                    <div className="text-[11px] text-slate-500">v{a.current_version_number || 1} • Hash: {String(a.latest_version_hash || '').slice(0, 10)}...</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold">{formatRupees(Number(a.principal_amount_paise) / 100)}</div>
                    <div className="text-[11px] text-slate-500">{a.tenure_months}M @ {(a.interest_rate_bps / 100).toFixed(2)}%</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>Borrower: {a.borrower_accepted ? 'Signed (Sandbox)' : 'Pending'}</div>
                    <div className="text-[11px] text-slate-500">Lenders: {a.accepted_lenders_count}/{a.participating_lenders_count}</div>
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={a.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
