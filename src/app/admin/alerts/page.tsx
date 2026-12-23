'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';
import { formatIndiaDate } from '@/lib/ui/format';

export default function AdminAlertsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/alerts', { credentials: 'same-origin' })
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
    loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn't load alerts" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const items: any[] = data.items || [];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Staff alerts"
        description="Live SLA and queue alerts scoped strictly to the sections your role can access."
        badge={
          <AdminStatusBadge status={data.urgentCount > 0 ? 'URGENT' : items.length > 0 ? 'PENDING' : 'HEALTHY'} />
        }
        breadcrumbs={[{ label: 'Alerts' }]}
      />

      <div className="text-xs text-[var(--bkc-muted)]">
        Last checked: {formatIndiaDate(data.checkedAt, { withTime: true })} · {data.totalActionable} actionable item(s) ({data.urgentCount} urgent)
      </div>

      {items.length === 0 ? (
        <AdminEmptyState
          title="All caught up"
          description="No overdue complaints or pending review queues need attention for your role right now."
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div
              key={item.key}
              className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 ${
                item.urgent ? 'border-rose-300 dark:border-rose-900' : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm text-[var(--bkc-ink)]">{item.label}</span>
                  <AdminStatusBadge status={item.urgent ? 'URGENT' : 'PENDING'} />
                </div>
                <p className="text-xs text-[var(--bkc-muted)]">{item.note}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className={`text-xl font-bold ${item.urgent ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--bkc-ink)]'}`}>
                  {item.count}
                </span>
                <Link
                  href={item.href}
                  className="px-3.5 py-2 rounded-lg bg-[var(--bkc-primary)] text-white text-xs font-semibold hover:bg-[var(--bkc-primary-hover)]"
                >
                  Open queue
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
