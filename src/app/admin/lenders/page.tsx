'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';
import { Search } from 'lucide-react';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';
import { formatInr } from '@/lib/ui/format';

export default function AdminLendersPage() {
  const [lenders, setLenders] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page), limit: '20' });
    if (search.trim()) qs.set('search', search.trim());
    fetch(`/api/v1/admin/lenders?${qs.toString()}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setLenders(j.lenders || []);
        setTotal(j.pagination?.total || 0);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, [page, search]);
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
        title="Lenders"
        description="Lender verification, net-worth certificates, investment-limit headroom and flags."
        breadcrumbs={[{ label: 'Lenders' }]}
        actions={<AdminCsvExportButton kind="lenders" />}
      />

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search lender by ID, email, or name..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs"
          />
        </div>
        <span className="text-xs text-slate-500">Total: {total}</span>
      </div>

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : lenders.length === 0 ? (
        <AdminEmptyState title="No lenders found" description="No registered lenders match the query." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Lender</th>
                <th className="px-4 py-3">KYC / CA net-worth</th>
                <th className="px-4 py-3">Committed / outside P2P</th>
                <th className="px-4 py-3">Flags</th>
                <th className="px-4 py-3 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lenders.map((l) => (
                <tr key={l.participantId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900 dark:text-white">{l.fullName}</div>
                    <div className="text-xs text-slate-500">ID #{l.participantId} • {l.email} • PAN {l.panMasked}</div>
                  </td>
                  <td className="px-4 py-3 space-y-1">
                    <div><AdminStatusBadge status={l.kycStatus} /></div>
                    <div className="text-xs text-slate-500">CA Cert: {l.caCertVerificationStatus}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{formatInr(Number(l.committedPaise) / 100)} committed</div>
                    <div className="text-xs text-slate-500">Outside P2P: {formatInr(Number(l.outsideExposurePaise) / 100)}</div>
                  </td>
                  <td className="px-4 py-3">{l.complianceFlagsCount} open flags</td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/admin/lenders/${l.participantId}`} className="text-[var(--bkc-primary)] font-semibold hover:underline">
                      Open
                    </Link>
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
