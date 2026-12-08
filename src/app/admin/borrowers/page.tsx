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
import { formatRupees } from '@/lib/utils';
import { Search } from 'lucide-react';

export default function AdminBorrowersPage() {
  const [borrowers, setBorrowers] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const fetchBorrowersRequest = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page), limit: '20' });
    if (search.trim()) qs.set('search', search.trim());
    fetch(`/api/v1/admin/borrowers?${qs.toString()}`, { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw { message: json.error || `HTTP ${res.status}`, forbidden: res.status === 403 || res.status === 401 };
        }
        setBorrowers(json.borrowers || []);
        setTotal(json.pagination?.total || 0);
      })
      .catch((err) => setError({ msg: err.message, forbidden: Boolean(err.forbidden) }))
      .finally(() => setLoading(false));
  }, [page, search]);
  const fetchBorrowers = useCallback(() => {
    setLoading(true);
    setError(null);
    return fetchBorrowersRequest();
  }, [fetchBorrowersRequest]);

  useEffect(() => {
    fetchBorrowersRequest();
  }, [fetchBorrowersRequest]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Borrower Operations"
        description="Search and inspect borrower onboarding status, KYC history, credit requests, and operational notes with mandatory PII masking."
        breadcrumbs={[{ label: 'Borrowers' }]}
      />

      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search by ID, email, legal name, or masked PAN..."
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
        <AdminErrorState title="Borrower Directory Unavailable" message={error.msg} forbidden={error.forbidden} onRetry={fetchBorrowers} />
      ) : borrowers.length === 0 ? (
        <AdminEmptyState title="No borrowers matched" description="Adjust your search filter or verify seeded participants." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Participant</th>
                <th className="px-4 py-3">Masked Identity</th>
                <th className="px-4 py-3">KYC Stage</th>
                <th className="px-4 py-3">Income / FOIR</th>
                <th className="px-4 py-3">Requests / Grievances</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {borrowers.map((b) => (
                <tr key={b.participantId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900 dark:text-white">{b.fullName}</div>
                    <div className="text-[11px] text-slate-500">ID #{b.participantId} • {b.email}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px]">
                    <div>PAN: {b.panMasked}</div>
                    <div className="text-slate-500">Mobile: {b.mobileMasked}</div>
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={b.kycStatus} /></td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{formatRupees(Number(b.verifiedMonthlyIncomePaise) / 100)}/mo</div>
                    <div className="text-[11px] text-slate-500">FOIR: {b.foirBps ? `${(b.foirBps / 100).toFixed(1)}%` : 'N/A'}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span>{b.loanRequestsCount} reqs</span> • <span className="text-amber-600">{b.openGrievancesCount} open</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/admin/borrowers/${b.participantId}`} className="text-indigo-600 font-semibold hover:underline">
                      Inspect →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 20 && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded border disabled:opacity-40">
            Prev
          </button>
          <span>Page {page}</span>
          <button disabled={page * 20 >= total} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded border disabled:opacity-40">
            Next
          </button>
        </div>
      )}
    </div>
  );
}
