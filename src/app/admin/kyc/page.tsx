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

export default function AdminKycOperationsPage() {
  const [cases, setCases] = useState<any[]>([]);
  const [providerNotice, setProviderNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');

  const loadRequest = useCallback(() => {
    const qs = new URLSearchParams();
    if (statusFilter) qs.set('status', statusFilter);
    fetch(`/api/v1/admin/kyc?${qs.toString()}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setCases(j.cases || []);
        setProviderNotice(j.providerNotice || '');
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, [statusFilter]);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  const act = async (caseId: string, payload: Record<string, any>) => {
    setFeedback(null);
    const res = await fetch('/api/v1/admin/kyc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ caseId, ...payload }),
    });
    const j = await res.json();
    setFeedback(res.ok && j.success ? `Action ${payload.action} recorded on case ${caseId}.` : `Denied/Error: ${j.error}`);
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="KYC Operations Centre"
        description="Central Maker-Checker KYC review queue. Simulated sandbox adapters are explicitly distinguished from manual operations review; live external KYC calls remain disabled."
        breadcrumbs={[{ label: 'KYC Operations' }]}
      />

      {providerNotice && (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          {providerNotice}
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">{feedback}</div>
      )}

      <div className="flex items-center gap-3 text-xs">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">PENDING</option>
          <option value="MANUAL_REVIEW">MANUAL_REVIEW</option>
          <option value="VERIFIED">VERIFIED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="FAILED">FAILED</option>
        </select>
      </div>

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="KYC Queue Restricted" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : cases.length === 0 ? (
        <AdminEmptyState title="No KYC cases in queue" description="Verification cases appear as onboarding checks execute." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Participant &amp; Type</th>
                <th className="px-4 py-3">Mode / Provider</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Workflow Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cases.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">#{c.participant_id} • {c.verification_type}</div>
                    <div className="text-[11px] text-slate-500">{c.email} • ID: {c.input_identifier_masked}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-mono text-[11px]">{c.verificationMode}</div>
                    <div className="text-[11px] text-slate-500">{c.provider_name}</div>
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 text-right space-x-1.5">
                    <button onClick={() => act(c.id, { action: 'ASSIGN' })} className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold">Assign</button>
                    <button onClick={() => act(c.id, { action: 'MAKER_RECOMMEND', recommendation: 'APPROVE', notes: 'KYC verified via review.' })} className="px-2 py-1 rounded bg-indigo-600 text-white font-semibold">Maker Approve</button>
                    <button onClick={() => act(c.id, { action: 'CHECKER_DECIDE', decision: 'APPROVED', notes: 'Checker approved KYC case.' })} className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold">Checker Approve</button>
                    <button onClick={() => act(c.id, { action: 'CHECKER_DECIDE', decision: 'REJECTED', notes: 'Checker rejected KYC case.' })} className="px-2 py-1 rounded bg-rose-600 text-white font-semibold">Reject</button>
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
