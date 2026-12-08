'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatCard,
  AdminErrorState,
  AdminLoadingSkeleton,
} from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';

export default function AdminReportsAnalyticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/overview', { credentials: 'same-origin' })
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
    return <AdminErrorState title="Reports &amp; Analytics Restricted" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const m = data.metrics;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Platform Reports &amp; Operational Analytics"
        description="Consolidated metrics derived strictly from canonical PostgreSQL tables in integer paise. Zero simulated projections are shown as realized performance."
        breadcrumbs={[{ label: 'Reports & Analytics' }]}
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <AdminStatCard label="Confirmed Commitments" value={formatRupees(Number(m.confirmedCommitmentsPaise) / 100)} subtext={`${m.confirmedLenderCommitments} commitments`} />
        <AdminStatCard label="Pending Commitments (Not Realized)" value={formatRupees(Number(m.pendingCommitmentsPaise) / 100)} subtext={`${m.pendingLenderCommitments} awaiting consent`} />
        <AdminStatCard label="Marketplace Remaining Capacity" value={formatRupees(Number(m.marketplaceRemainingPaise) / 100)} subtext={`${m.activeMarketplaceListings} active listings`} />
      </div>
    </div>
  );
}
