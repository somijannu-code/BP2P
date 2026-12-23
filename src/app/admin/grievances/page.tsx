'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { GrievanceThread } from '@/components/grievance/GrievanceThread';
import { AdminCsvExportButton } from '@/components/admin/AdminCsvExportButton';

export default function AdminGrievancesPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const { can } = useStaffPermissions();

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/grievances', { credentials: 'same-origin' })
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

  const updateTicket = async (ticketId: string, status: string, resolutionSummary?: string) => {
    setFeedback(null);
    const res = await fetch('/api/v1/admin/grievances', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ ticketId, status, assignToSelf: true, resolutionSummary }),
    });
    const j = await res.json().catch(() => ({}));
    const done: Record<string, string> = {
      ACKNOWLEDGED: 'Complaint acknowledged.',
      RESOLVED: 'Complaint resolved. The customer sees your resolution.',
      ESCALATED_TO_GRO: 'Escalated to the grievance officer.',
    };
    setFeedback(res.ok && j.success ? done[status] || 'Saved.' : friendlyErrorMessage(new Error(j.error || `HTTP ${res.status}`)));
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Complaints"
        description="Every customer complaint, with our 48-hour acknowledgement target and the RBI's 30-day resolution limit."
        badge={<AdminStatusBadge status={data.governanceConfig?.config_status || 'PENDING_BOARD_APPOINTMENT'} />}
        breadcrumbs={[{ label: 'Complaints' }]}
        actions={<AdminCsvExportButton kind="grievances" />}
      />

      {feedback && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{feedback}</div>}

      {(data.tickets || []).length === 0 ? (
        <AdminEmptyState title="No complaints yet" description="Submitted borrower and lender complaints appear here." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Ticket #</th>
                <th className="px-4 py-3">Subject &amp; category</th>
                <th className="px-4 py-3">Priority &amp; status</th>
                <th className="px-4 py-3 text-right">GRO actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.tickets.map((t: any) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 font-mono font-bold">{t.ticket_number}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{t.subject}</div>
                    <div className="text-xs text-slate-500">{adminLabel(t.category)} · customer #{t.participant_id}</div>
                    <GrievanceThread
                      ticketId={String(t.id)}
                      status={t.status}
                      resolutionSummary={t.resolution_summary}
                      mode="staff"
                      canReply={can('MANAGE_GRIEVANCES')}
                    />
                  </td>
                  <td className="px-4 py-3 space-x-1">
                    <AdminStatusBadge status={t.priority} />
                    <AdminStatusBadge status={t.status} />
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5">
                    {t.status === 'SUBMITTED' && can('MANAGE_GRIEVANCES') && (
                      <button type="button" onClick={() => updateTicket(t.id, 'ACKNOWLEDGED')} className="px-2 py-1 rounded bg-[var(--bkc-primary)] text-white font-semibold">Acknowledge</button>
                    )}
                    {['ACKNOWLEDGED', 'IN_INVESTIGATION', 'REOPENED', 'ESCALATED_TO_GRO'].includes(t.status) && can('MANAGE_GRIEVANCES') && (
                      <div className="inline-block align-top text-left">
                        <ReviewNoteBox
                          label="Resolution"
                          placeholder="How was this resolved? The customer sees this (at least 10 characters)"
                          actions={[{ label: 'Resolve', tone: 'primary', run: (note) => updateTicket(t.id, 'RESOLVED', note) }]}
                        />
                      </div>
                    )}
                    {!['RESOLVED', 'CLOSED', 'ESCALATED_TO_GRO'].includes(t.status) && can('ESCALATE_GRIEVANCE') && (
                      <button type="button" onClick={() => updateTicket(t.id, 'ESCALATED_TO_GRO')} className="px-2 py-1 rounded bg-rose-600 text-white font-semibold">Escalate to grievance officer</button>
                    )}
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
