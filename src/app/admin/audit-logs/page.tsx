'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { SelectField } from '@/components/ui/SelectField';
import {
  AdminPageHeader,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  adminLabel
} from '@/components/admin/AdminComponents';
import { formatIndiaDate } from '@/lib/ui/format';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';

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
        title="Audit log"
        description="Every recorded action on the platform. Personal identifiers are masked, and entries cannot be edited or deleted."
        breadcrumbs={[{ label: 'Audit log' }]}
        actions={<AdminCsvExportButton kind="audit-logs" />}
      />

      <div className="flex flex-wrap gap-2 text-xs">
        <SelectField size="sm" value={source} onChange={(e) => { setPage(1); setSource(e.target.value as any); }} className="w-auto min-w-[210px]" aria-label="Audit log source">
          <option value="platform">Platform Audit Events</option>
          <option value="auth">Authentication Audit Events</option>
        </SelectField>
        <input type="text" placeholder="Filter by actor role..." value={roleFilter} onChange={(e) => { setPage(1); setRoleFilter(e.target.value); }} className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-xs text-[var(--bkc-ink)]" />
        <input type="text" placeholder="Filter by action type..." value={actionFilter} onChange={(e) => { setPage(1); setActionFilter(e.target.value); }} className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-xs text-[var(--bkc-ink)]" />
      </div>

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : logs.length === 0 ? (
        <AdminEmptyState title="No audit events matched" description="Adjust filters or switch between platform and authentication logs." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor / role</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Metadata (redacted)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 font-mono text-xs">{formatIndiaDate(l.created_at, { withTime: true })}</td>
                  <td className="px-4 py-2.5">{adminLabel(l.actor_role)} (#{l.actor_id || '-'})</td>
                  <td className="px-4 py-2.5" title={l.action_type}>{adminLabel(l.action_type)}</td>
                  <td className="px-4 py-2.5 text-xs text-ink-muted">{adminLabel(l.target_entity_type)} {l.target_entity_id}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-500 max-w-xs truncate">{JSON.stringify(l.details || {})}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 25 && (
        <div className="flex justify-end gap-2 text-xs">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded border disabled:opacity-40">Prev</button>
          <span>Page {page}</span>
          <button type="button" disabled={page * 25 >= total} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded border disabled:opacity-40">Next</button>
        </div>
      )}
    </div>
  );
}
