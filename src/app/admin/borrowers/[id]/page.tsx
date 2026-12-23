'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';
import { formatInr, formatIndiaDate } from '@/lib/ui/format';

export default function AdminBorrowerDetailPage() {
  const params = useParams();
  const id = String(params?.id || '');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [noteText, setNoteText] = useState('');
  const [noteMsg, setNoteMsg] = useState<string | null>(null);

  const loadRequest = useCallback(() => {
    fetch(`/api/v1/admin/borrowers/${id}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setData(j);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, [id]);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    if (id) loadRequest();
  }, [id, loadRequest]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setNoteMsg(null);
    const res = await fetch(`/api/v1/admin/borrowers/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ noteText }),
    });
    const j = await res.json();
    if (!res.ok || !j.success) {
      setNoteMsg(`Error: ${j.error}`);
      return;
    }
    setNoteText('');
    setNoteMsg('Operational note appended immutably.');
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return <AdminErrorState title="Couldn&apos;t load this screen" message={error?.msg || 'Not found'} forbidden={error?.forbidden} onRetry={load} />;
  }

  const b = data.borrower;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={`${b.fullName} (#${b.participantId})`}
        description="Borrower record. PAN, Aadhaar and mobile are masked, and every view and note is logged."
        badge={<AdminStatusBadge status={b.status} />}
        breadcrumbs={[{ label: 'Borrowers', href: '/admin/borrowers' }, { label: `#${b.participantId}` }]}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold text-slate-900 dark:text-white">Masked Identity &amp; Credit</h3>
          <div>Email: <span className="font-mono">{b.email}</span></div>
          <div>PAN (Masked): <span className="font-mono">{b.panMasked}</span></div>
          <div>Aadhaar (Masked): <span className="font-mono">{b.aadhaarMasked}</span></div>
          <div>Verified Monthly Income: <span className="font-semibold">{Number(b.profile.verifiedMonthlyIncomePaise) > 0 ? formatInr(Number(b.profile.verifiedMonthlyIncomePaise) / 100) : 'Not verified yet'}</span></div>
          <div>Self-Declared Monthly Income: <span className="font-semibold">{Number(b.profile.declaredMonthlyIncomePaise || 0) > 0 ? formatInr(Number(b.profile.declaredMonthlyIncomePaise) / 100) : 'Not provided'}</span></div>
          <div>FOIR: {b.profile.foirBps ? `${(b.profile.foirBps / 100).toFixed(2)}%` : 'N/A'}</div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold text-slate-900 dark:text-white">KYC &amp; Document Access</h3>
          {data.documentsAccessRestricted ? (
            <p className="text-amber-700 dark:text-amber-300">Documents are hidden because your role can&apos;t view borrower documents.</p>
          ) : (
            <p className="text-slate-500">Permitted document metadata records: {(data.documents || []).length}</p>
          )}
          <div>Verification cases: {(data.kycHistory || []).length}</div>
          <div>Loan requests: {(data.loanRequests || []).length}</div>
          <div>Loan agreements: {(data.agreements || []).length}</div>
          <div>Grievances: {(data.grievances || []).length}</div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 text-xs">
        <h3 className="font-bold text-slate-900 dark:text-white">Append-Only Internal Operational Notes</h3>
        <form onSubmit={handleAddNote} className="flex gap-2">
          <input
            type="text"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder="Record internal operational note (immutable once saved)..."
            className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800"
            required
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-[var(--bkc-primary)] text-white font-semibold hover:bg-[var(--bkc-primary-hover)]">
            Save Note
          </button>
        </form>
        {noteMsg && <p className="text-xs text-[var(--bkc-primary)] font-medium">{noteMsg}</p>}
        <div className="space-y-2">
          {(data.notes || []).map((n: any) => (
            <div key={n.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800">
              <div className="text-xs text-slate-500">
                By <strong>{n.author_label || n.author_role}</strong> • {formatIndiaDate(n.created_at, { withTime: true })}
              </div>
              <p className="mt-1">{n.note_text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
