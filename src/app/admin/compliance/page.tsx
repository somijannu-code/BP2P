'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatIndiaDate } from '@/lib/ui/format';

/** Shows stored codes inside free text (e.g. NOT_INTEGRATED) as plain words; stored data is unchanged. */
const plainCodes = (text?: string | null) =>
  String(text || '').replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (code) => humanizeCode(code).toLowerCase());
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';

export default function AdminComplianceCentrePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/compliance-centre', { credentials: 'same-origin' })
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

  const { can } = useStaffPermissions();
  const approveTask = async (taskId: number, notes: string) => {
    setMsg(null);
    const res = await fetch('/api/v1/admin/compliance-centre', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'APPROVE', taskId, notes }),
    });
    const j = await res.json().catch(() => ({}));
    setMsg(res.ok && j.success ? 'Task approved.' : friendlyErrorMessage(new Error(j.error || `HTTP ${res.status}`)));
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Compliance centre"
        description="Regulatory tasks, data-protection rollout, screening sources, and what still blocks going live."
        breadcrumbs={[{ label: 'Compliance centre' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        {data.complianceBoundaryNotice}
      </div>
      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3">Task &amp; Evidence</th>
              <th className="px-4 py-3">Status / Formal Sign-Off</th>
              <th className="px-4 py-3">Due</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(data.tasks || []).map((t: any) => (
              <tr key={t.id}>
                <td className="px-4 py-3">
                  <div className="font-bold">{t.title}</div>
                  <div className="text-xs text-slate-500">{plainCodes(t.regulatory_reference || t.category)} • {plainCodes(t.evidence_summary)}</div>
                </td>
                <td className="px-4 py-3 space-x-1">
                  <AdminStatusBadge status={t.status} />
                  <AdminStatusBadge status={t.formal_approval_status} />
                </td>
                <td className="px-4 py-3 font-mono">{formatIndiaDate(t.due_date)}</td>
                <td className="px-4 py-3 text-right">
                  {t.formal_approval_status === 'PENDING_COMPLIANCE_APPROVAL' && can('APPROVE_COMPLIANCE_TASK') && (
                    <ReviewNoteBox
                      hint="You can't approve a task you created."
                      placeholder="What evidence did you check? (at least 10 characters)"
                      actions={[{ label: 'Approve', tone: 'primary', run: (n) => approveTask(t.id, n) }]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
