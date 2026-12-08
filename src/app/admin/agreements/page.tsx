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

export default function AdminAgreementsPage() {
  const [agreements, setAgreements] = useState<any[]>([]);
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/loan-operations', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setAgreements(j.agreements || []);
        setNotice(j.esignAndEscrowNotice || '');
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

  const publishAgreement = async (agreementId: string) => {
    setMsg(null);
    const res = await fetch(`/api/v1/agreements/${agreementId}/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({}),
    });
    const j = await res.json();
    setMsg(res.ok && j.success ? `Agreement #${agreementId} published for sandbox execution.` : `Failed: ${j.error}`);
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Agreement Operations"
        description="Inspect document integrity hashes, sandbox affirmative execution status, and publish agreements for borrower and lender acceptance."
        breadcrumbs={[{ label: 'Agreements' }]}
      />

      {notice && (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          {notice}
        </div>
      )}
      {msg && <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{msg}</div>}

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Agreement Operations Restricted" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : agreements.length === 0 ? (
        <AdminEmptyState title="No agreements available" description="Agreements appear once loan formation readiness clears Maker-Checker verification." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Agreement #</th>
                <th className="px-4 py-3">Integrity Hash (SHA-256)</th>
                <th className="px-4 py-3">Pre-Disbursement Ready</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {agreements.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 font-mono font-bold">{a.agreement_number} (v{a.current_version_number || 1})</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{a.latest_version_hash || 'UNHASHED'}</td>
                  <td className="px-4 py-3">{a.is_pre_disbursement_ready ? 'READY (Sandbox Only)' : 'NOT READY'}</td>
                  <td className="px-4 py-3"><AdminStatusBadge status={a.status} /></td>
                  <td className="px-4 py-3 text-right">
                    {a.status === 'AGREEMENT_DRAFT' && (
                      <button onClick={() => publishAgreement(String(a.id))} className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold">
                        Publish for Acceptance
                      </button>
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
