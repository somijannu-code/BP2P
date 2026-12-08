'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [roleFilter, setRoleFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [source, setSource] = useState<'platform' | 'auth'>('platform');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page), limit: '25', source });
    if (roleFilter.trim()) qs.set('role', roleFilter.trim());
    if (actionFilter.trim()) qs.set('action', actionFilter.trim());
    fetch(`/api/v1/admin/audit-logs?${qs.toString()}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setLogs(j.logs || []);
        setTotal(j.pagination?.total || 0);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, [page, source, roleFilter, actionFilter]);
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
        title="Audit &amp; Evidence Centre (Read-Only)"
        description="Tamper-proof PostgreSQL audit trail with automatic credential/PAN/Aadhaar redaction. Edits and deletions are blocked by UI, API, and database triggers."
        breadcrumbs={[{ label: 'Audit Logs' }]}
      />

      <div className="flex flex-wrap gap-2 text-xs">
        <select value={source} onChange={(e) => { setPage(1); setSource(e.target.value as any); }} className="px-3 py-1.5 rounded-lg border bg-white dark:bg-slate-900">
          <option value="platform">Platform Audit Events</option>
          <option value="auth">Authentication Audit Events</option>
        </select>
        <input type="text" placeholder="Filter by actor role..." value={roleFilter} onChange={(e) => { setPage(1); setRoleFilter(e.target.value); }} className="px-3 py-1.5 rounded-lg border bg-white dark:bg-slate-900" />
        <input type="text" placeholder="Filter by action type..." value={actionFilter} onChange={(e) => { setPage(1); setActionFilter(e.target.value); }} className="px-3 py-1.5 rounded-lg border bg-white dark:bg-slate-900" />
      </div>

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Audit Trail Restricted" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : logs.length === 0 ? (
        <AdminEmptyState title="No audit events matched" description="Adjust filters or switch between platform and authentication logs." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor / Role</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Metadata (Redacted)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-mono text-[11px]">{String(l.created_at).slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-4 py-2.5">{l.actor_role} (#{l.actor_id || '-'})</td>
                  <td className="px-4 py-2.5 font-mono text-indigo-600 dark:text-indigo-400">{l.action_type}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px]">{l.target_entity_type}:{l.target_entity_id}</td>
                  <td className="px-4 py-2.5 font-mono text-[10px] text-slate-500 max-w-xs truncate">{JSON.stringify(l.details || {})}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 25 && (
        <div className="flex justify-end gap-2 text-xs">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded border disabled:opacity-40">Prev</button>
          <span>Page {page}</span>
          <button disabled={page * 25 >= total} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded border disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}
