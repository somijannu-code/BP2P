'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';

export default function AdminUnderwritingPage() {
  const [queue, setQueue] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/underwriting', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setQueue(j.queue || []);
        setNotice(j.underwritingModelNotice || '');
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

  const act = async (loanRequestId: string, body: Record<string, any>) => {
    setMsg(null);
    const res = await fetch('/api/v1/admin/underwriting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ loanRequestId, ...body }),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Underwriting action ${body.action} completed.` : `Blocked: ${j.error}`);
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Underwriting Operations"
        description="Canonical borrower loan-request review queue using verified FOIR/DTI metrics and dual-control Maker-Checker underwriting workflow."
        breadcrumbs={[{ label: 'Underwriting' }]}
      />

      {notice && (
        <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-300">
          {notice}
        </div>
      )}
      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Underwriting Queue Unavailable" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : queue.length === 0 ? (
        <AdminEmptyState title="No submitted loan applications" description="Loan requests appear here upon borrower submission." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Request #</th>
                <th className="px-4 py-3">Borrower Profile</th>
                <th className="px-4 py-3">Amount &amp; Tenure</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Underwriting Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {queue.map((q) => (
                <tr key={q.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold font-mono">{q.reference_number}</div>
                    <div className="text-[11px] text-slate-500">{q.loan_purpose}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{q.full_legal_name || `Borrower #${q.borrower_id}`} ({q.pan_masked || 'UNVERIFIED'})</div>
                    <div className="text-[11px] text-slate-500">
                      Income: {formatRupees(Number(q.verified_monthly_income_paise || 0) / 100)} • FOIR: {q.calculated_foir_bps ? `${(q.calculated_foir_bps / 100).toFixed(1)}%` : 'N/A'}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold">{formatRupees(Number(q.requested_amount_paise) / 100)}</div>
                    <div className="text-[11px] text-slate-500">{q.requested_tenure_months} months</div>
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={q.status} /></td>
                  <td className="px-4 py-3 text-right space-x-1.5">
                    <button onClick={() => act(q.id, { action: 'START_REVIEW' })} className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold">Start</button>
                    <button onClick={() => act(q.id, { action: 'MAKER_RECOMMENDATION', recommendation: 'APPROVE_RECOMMENDATION', notes: 'FOIR and KYC verified.' })} className="px-2 py-1 rounded bg-indigo-600 text-white font-semibold">Maker Approve</button>
                    <button onClick={() => act(q.id, { action: 'CHECKER_DECISION', decision: 'APPROVE_FOR_NEXT_STAGE', notes: 'Approved for listing.', reason: 'Credit policy satisfied.' })} className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold">Checker Approve</button>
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
