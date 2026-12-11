'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel,
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const ACTION_LABELS: Record<string, string> = {
  ASSIGN: 'Assigned',
  MAKER_RECOMMEND: 'Approval recommended',
  CHECKER_DECIDE: 'Decision recorded',
};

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
    setFeedback(
      res.ok && j.success
        ? `${ACTION_LABELS[payload.action] || 'Saved'} for case ${caseId}.`
        : `Not done: ${friendlyErrorMessage(j.error || `HTTP ${res.status}`)}`
    );
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Identity checks"
        description="Review identity checks. A maker recommends and a different checker decides. In the sandbox, provider checks are simulated and live calls are off."
        breadcrumbs={[{ label: 'Identity checks' }]}
      />

      {providerNotice && (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          {providerNotice}
        </div>
      )}

      {feedback && (
        <div role="status" className="p-3 rounded-lg border border-brand-200 bg-brand-50 text-sm text-brand-900">{feedback}</div>
      )}

      <div className="flex items-center gap-3 text-sm">
        <label htmlFor="kyc-status" className="text-ink-muted">Show</label>
        <select
          id="kyc-status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <option value="">All checks</option>
          <option value="PENDING">Pending</option>
          <option value="MANUAL_REVIEW">Needs manual review</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
          <option value="FAILED">Failed</option>
        </select>
      </div>

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : cases.length === 0 ? (
        <AdminEmptyState title="No identity checks waiting" description="Checks appear here as customers go through onboarding." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Customer and check</th>
                <th className="px-4 py-3">How it was checked</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Maker</th>
                <th className="px-4 py-3">Checker (a different person)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cases.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{adminLabel(c.verification_type)} <span className="font-normal text-ink-muted">· customer #{c.participant_id}</span></div>
                    <div className="text-xs text-ink-muted">{c.email} · {c.input_identifier_masked}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{adminLabel(c.verificationMode)}</div>
                    <div className="text-xs text-ink-muted" title={c.provider_name}>{adminLabel(c.provider_name)}</div>
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={c.status} /></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => act(c.id, { action: 'ASSIGN' })} className="px-2.5 py-1 rounded-md border border-rule bg-white dark:bg-slate-800 text-xs font-semibold">Assign to me</button>
                      <button type="button" onClick={() => act(c.id, { action: 'MAKER_RECOMMEND', recommendation: 'APPROVE', notes: 'KYC verified via review.' })} className="px-2.5 py-1 rounded-md bg-brand-600 text-white text-xs font-semibold">Recommend approval</button>
                    </div>
                  </td>
                  <td className="px-4 py-3 border-l border-rule">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => act(c.id, { action: 'CHECKER_DECIDE', decision: 'APPROVED', notes: 'Checker approved KYC case.' })} className="px-2.5 py-1 rounded-md bg-credit text-white text-xs font-semibold">Approve</button>
                      <button type="button" onClick={() => act(c.id, { action: 'CHECKER_DECIDE', decision: 'REJECTED', notes: 'Checker rejected KYC case.' })} className="px-2.5 py-1 rounded-md bg-debit text-white text-xs font-semibold">Reject</button>
                    </div>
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
