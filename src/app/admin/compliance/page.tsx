'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';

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

  const approveTask = async (taskId: number) => {
    setMsg(null);
    const res = await fetch('/api/v1/admin/compliance-centre', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'APPROVE', taskId }),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Task #${taskId} formally approved.` : `Blocked: ${j.error}`);
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Compliance Centre Restricted" message={error?.msg || 'Failed'} forbidden={error?.forbidden} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Compliance Centre &amp; Production Blockers"
        description="Regulatory task register, DPDP phased commencement, AML screening sources, and honest production integration blockers."
        breadcrumbs={[{ label: 'Compliance Centre' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        {data.complianceBoundaryNotice}
      </div>
      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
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
                  <div className="text-[11px] text-slate-500">{t.regulatory_reference || t.category} • {t.evidence_summary}</div>
                </td>
                <td className="px-4 py-3 space-x-1">
                  <AdminStatusBadge status={t.status} />
                  <AdminStatusBadge status={t.formal_approval_status} />
                </td>
                <td className="px-4 py-3 font-mono">{String(t.due_date).slice(0, 10)}</td>
                <td className="px-4 py-3 text-right">
                  {t.formal_approval_status === 'PENDING_COMPLIANCE_APPROVAL' && (
                    <button onClick={() => approveTask(t.id)} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">
                      Formal Approval
                    </button>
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
