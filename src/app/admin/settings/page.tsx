'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';
import { StaffSecurityCard } from '@/components/admin/StaffSecurityCard';

export default function AdminSystemConfigPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/config', { credentials: 'same-origin' })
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
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="System settings"
        description="Platform settings, safety switches and which outside providers are connected. Regulatory limits cannot be changed here."
        breadcrumbs={[{ label: 'System settings' }]}
      />

      <StaffSecurityCard />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold">Configuration Registry</h3>
          {(data.configs || []).map((c: any) => (
            <div key={c.config_key} className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold">{c.config_key}</span>
                <AdminStatusBadge status={c.is_editable ? 'EDITABLE_ADMIN' : 'IMMUTABLE_LOCKED'} />
              </div>
              <p className="text-xs text-slate-500">{c.description}</p>
            </div>
          ))}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold">6-State Provider Connectivity Matrix</h3>
          {(data.providers || []).map((p: any) => (
            <div key={p.providerKey} className="flex items-center justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
              <span>{p.displayName || p.providerKey}</span>
              <AdminStatusBadge status={p.status} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
