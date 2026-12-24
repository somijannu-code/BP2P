'use client';

// Phase 92: changes that need two people. One person asks on the relevant screen; a different person decides here.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminEmptyState, AdminErrorState, AdminLoadingSkeleton, AdminPageHeader } from '@/components/admin/AdminComponents';
import { AccessRequestCard, type AccessRequestView } from '@/components/admin/AccessRequestCard';
import { ActionNotice, NeedsUpdate } from '@/components/admin/ReasonField';
import { StaffApiError, staffGet } from '@/components/admin/useStaffRole';

export default function AccessRequestsPage() {
  const [data, setData] = useState<{ schemaReady: boolean; requests: AccessRequestView[] } | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    staffGet('/api/v1/admin/access-requests')
      .then((d) => { setData(d); setError(null); })
      .catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  if (error) return <AdminErrorState title="Couldn't load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />;
  if (!data) return <AdminLoadingSkeleton />;
  const open = data.requests.filter((r) => r.status === 'PENDING');
  const past = data.requests.filter((r) => r.status !== 'PENDING');
  const done = (text: string) => { setNotice({ ok: true, text }); load(); };
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Access requests"
        description="New staff, role changes, authenticator resets, system settings and lifting customer blocks each need two people. A request lapses after 7 days."
        breadcrumbs={[{ label: 'Access requests' }]}
      />
      {!data.schemaReady && <NeedsUpdate />}
      <ActionNotice notice={notice} />
      <section aria-labelledby="open-requests" className="space-y-3">
        <h2 id="open-requests" className="text-base font-bold text-[var(--bkc-ink)]">Waiting for approval ({open.length})</h2>
        {open.length === 0
          ? <AdminEmptyState title="Nothing is waiting" description="When someone asks for one of these changes, it appears here for a second person to decide." />
          : <div className="grid gap-4 xl:grid-cols-2">{open.map((r) => <AccessRequestCard key={r.id} r={r} onDone={done} />)}</div>}
      </section>
      {past.length > 0 && (
        <section aria-labelledby="past-requests" className="space-y-3">
          <h2 id="past-requests" className="text-base font-bold text-[var(--bkc-ink)]">Decided and closed</h2>
          <div className="grid gap-4 xl:grid-cols-2">{past.map((r) => <AccessRequestCard key={r.id} r={r} onDone={done} />)}</div>
        </section>
      )}
    </div>
  );
}
