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
import { staffLabel } from '@/lib/admin/staff-names';

export default function AdminDisbursementReadinessPage() {
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/loan-operations', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setEvaluations(j.readinessEvaluations || []);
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

  // Maker and checker must each choose an outcome and type their own notes (no pre-filled text).
  const [pending, setPending] = useState<{ id: string; kind: 'MAKER' | 'CHECKER'; hash: string } | null>(null);
  const [choice, setChoice] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const openAction = (e: any, kind: 'MAKER' | 'CHECKER') => {
    setChoice(kind === 'MAKER' ? 'RECOMMEND_FORMATION' : 'APPROVED');
    setNotes('');
    setPending({ id: String(e.id), kind, hash: String(e.snapshot_hash || '') });
  };

  const submitAction = async () => {
    if (!pending || notes.trim().length < 10) return;
    const { id, kind, hash } = pending;
    const url =
      kind === 'MAKER'
        ? `/api/v1/operations/loan-formation/evaluations/${id}/maker-review`
        : `/api/v1/operations/loan-formation/evaluations/${id}/checker-decision`;
    const body = kind === 'MAKER'
      ? { recommendation: choice, notes: notes.trim() }
      : { decision: choice, notes: notes.trim(), expectedSnapshotHash: hash };
    setSubmitting(true);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      setMsg(res.ok && j.success ? `Readiness evaluation #${id}: ${kind === 'MAKER' ? 'maker review' : 'checker decision'} recorded.` : `Refused: ${j.error || res.status}`);
      setPending(null);
      load();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Disbursement Readiness"
        description="Maker-Checker pre-disbursement evaluations. Approved evaluations proceed to agreements; funding and payout happen on the Disbursement Desk."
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
                    <div className="text-[11px] text-slate-500">{e.commitments_count} commitments • Maker: {staffLabel(e.maker_user_id, e.maker_role, undefined, e.maker_name) || '—'}</div>
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    {formatRupees(Number(e.committed_principal_paise) / 100)} / {formatRupees(Number(e.target_principal_paise) / 100)}
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={e.readiness_status} /></td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openAction(e, 'MAKER')} className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold">Maker review</button>
                    <button type="button" onClick={() => openAction(e, 'CHECKER')} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">Checker decision</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="readiness-dialog-title">
          <div className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4">
            <h2 id="readiness-dialog-title" className="text-sm font-bold">
              {pending.kind === 'MAKER' ? 'Maker review' : 'Checker decision'} — evaluation #{pending.id}
            </h2>
            <fieldset className="text-xs space-y-1">
              <legend className="font-semibold mb-1">Outcome</legend>
              {(pending.kind === 'MAKER'
                ? [['RECOMMEND_FORMATION', 'Recommend formation'], ['RECOMMEND_BLOCK', 'Recommend block']]
                : [['APPROVED', 'Approve — ready for agreement'], ['REJECTED', 'Reject']]
              ).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="readiness-choice" value={value} checked={choice === value} onChange={() => setChoice(value)} />
                  {label}
                </label>
              ))}
            </fieldset>
            <label className="block text-xs space-y-1">
              <span className="font-semibold">Your notes (at least 10 characters) — what you checked</span>
              <textarea value={notes} onChange={(ev) => setNotes(ev.target.value)} rows={3} maxLength={1000}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPending(null)} className="px-3 py-1.5 rounded text-xs border border-slate-300 dark:border-slate-700">Back</button>
              <button type="button" onClick={submitAction} disabled={submitting || notes.trim().length < 10}
                className="px-3 py-1.5 rounded text-xs text-white font-semibold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50">
                {submitting ? 'Working…' : 'Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
