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

export default function AdminDisbursementReadinessPage() {
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    fetch('/api/v1/admin/loan-operations', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setEvaluations(j.readinessEvaluations || []);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = async (id: string, kind: 'MAKER' | 'CHECKER') => {
    setMsg(null);
    const url =
      kind === 'MAKER'
        ? `/api/v1/operations/loan-formation/evaluations/${id}/maker-review`
        : `/api/v1/operations/loan-formation/evaluations/${id}/checker-decision`;
    const body =
      kind === 'MAKER'
        ? { recommendation: 'APPROVE_FORMATION', notes: 'Funding completeness & participant KYC verified.' }
        : { decision: 'APPROVE_READY_FOR_AGREEMENT', decisionReason: 'Independent Checker approved formation readiness.' };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Readiness evaluation #${id} ${kind} recorded.` : `Blocked: ${j.error}`);
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Disbursement Readiness"
        description="Maker-Checker pre-disbursement evaluations. Agreements are never marked disbursed in sandbox while bank escrow rails remain NOT_INTEGRATED."
        breadcrumbs={[{ label: 'Disbursement Readiness' }]}
      />

      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Readiness Queue Restricted" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : evaluations.length === 0 ? (
        <AdminEmptyState title="No readiness evaluations" description="Evaluations appear once listings achieve 100% commitment." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Listing / Evaluation</th>
                <th className="px-4 py-3">Committed / Target</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Dual Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {evaluations.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">Evaluation #{e.id} ({e.anonymized_borrower_code || `Listing #${e.marketplace_listing_id}`})</div>
                    <div className="text-[11px] text-slate-500">{e.commitments_count} commitments • Maker #{e.maker_user_id || '-'}</div>
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {formatRupees(Number(e.committed_principal_paise) / 100)} / {formatRupees(Number(e.target_principal_paise) / 100)}
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={e.readiness_status} /></td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button onClick={() => runAction(String(e.id), 'MAKER')} className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold">Maker Approve</button>
                    <button onClick={() => runAction(String(e.id), 'CHECKER')} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">Checker Decide</button>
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
