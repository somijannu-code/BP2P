'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr } from '@/lib/ui/format';

/** Only the next valid step for this request; every decision needs the reviewer's own note. */
function ReviewActions({ q, act }: { q: any; act: (id: string, body: Record<string, any>) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (body: Record<string, any>) => {
    setBusy(true);
    try {
      await act(q.id, body);
      setNote('');
    } finally {
      setBusy(false);
    }
  };
  const status = String(q.status || '');
  const noteOk = note.trim().length >= 10;
  if (status === 'SUBMITTED' || status === 'RESUBMITTED') {
    return (
      <button type="button" disabled={busy} onClick={() => run({ action: 'START_REVIEW' })} className="px-3 py-1.5 rounded-lg bg-brand-600 text-white font-semibold disabled:opacity-50">
        Start review
      </button>
    );
  }
  if (status !== 'UNDER_OPERATIONS_REVIEW') {
    return <span className="text-ink-muted">No action needed</span>;
  }
  const isChecker = Boolean(q.maker_recommendation);
  return (
    <div className="space-y-2 text-left min-w-[260px]">
      <p className="text-ink-muted">
        {isChecker
          ? `Maker recommended: ${humanizeCode(String(q.maker_recommendation))}. A different person must decide.`
          : 'Your recommendation goes to a different person (checker) to decide.'}
      </p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        placeholder="Your reason, in your own words (at least 10 characters)"
        aria-label="Review note"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
      />
      <div className="flex flex-wrap gap-1.5 justify-end">
        {isChecker ? (
          <>
            <button type="button" disabled={busy || !noteOk} onClick={() => run({ action: 'CHECKER_DECISION', decision: 'REJECT', notes: note.trim() })} className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold disabled:opacity-50">Reject</button>
            <button type="button" disabled={busy || !noteOk} onClick={() => run({ action: 'CHECKER_DECISION', decision: 'APPROVE_FOR_NEXT_STAGE', notes: note.trim() })} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold disabled:opacity-50">Approve</button>
          </>
        ) : (
          <>
            <button type="button" disabled={busy || !noteOk} onClick={() => run({ action: 'MAKER_RECOMMENDATION', recommendation: 'REQUEST_MORE_INFORMATION', notes: note.trim() })} className="px-3 py-1.5 rounded-lg border border-rule font-semibold disabled:opacity-50">Ask for more info</button>
            <button type="button" disabled={busy || !noteOk} onClick={() => run({ action: 'MAKER_RECOMMENDATION', recommendation: 'DECLINE_RECOMMENDATION', notes: note.trim() })} className="px-3 py-1.5 rounded-lg border border-red-300 text-red-700 font-semibold disabled:opacity-50">Recommend decline</button>
            <button type="button" disabled={busy || !noteOk} onClick={() => run({ action: 'MAKER_RECOMMENDATION', recommendation: 'APPROVE_RECOMMENDATION', notes: note.trim() })} className="px-3 py-1.5 rounded-lg bg-brand-600 text-white font-semibold disabled:opacity-50">Recommend approval</button>
          </>
        )}
      </div>
    </div>
  );
}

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
    const j = await res.json().catch(() => ({}));
    const done: Record<string, string> = {
      START_REVIEW: 'Review started.',
      MAKER_RECOMMENDATION: 'Recommendation saved. A checker will decide next.',
      CHECKER_DECISION: 'Decision saved.',
    };
    setMsg(res.ok && j.success ? done[body.action] || 'Saved.' : friendlyErrorMessage(new Error(j.error || `HTTP ${res.status}`)));
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Underwriting"
        description="Review loan requests using verified income and repayment-burden figures. A maker recommends and a different checker decides."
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
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : queue.length === 0 ? (
        <AdminEmptyState title="No loan requests waiting" description="Loan requests appear here upon borrower submission." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Request #</th>
                <th className="px-4 py-3">Borrower</th>
                <th className="px-4 py-3">Amount &amp; tenure</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Next step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {queue.map((q) => (
                <tr key={q.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold font-mono">{q.reference_number}</div>
                    <div className="text-xs text-slate-500">{q.loan_purpose}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">
                      {q.borrower_participant_id ? (
                        <Link href={`/admin/borrowers/${q.borrower_participant_id}`} className="text-[var(--bkc-primary)] hover:underline">
                          {q.full_legal_name || `Borrower #${q.borrower_participant_id}`}
                        </Link>
                      ) : (
                        q.full_legal_name || 'Name not on file'
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {q.pan_masked ? `PAN ${q.pan_masked} · identity verified` : 'Identity not verified'}
                    </div>
                    <div className="text-xs text-slate-500">
                      Income {formatInr(Number(q.verified_monthly_income_paise || 0) / 100)}/month
                      {q.income_verification_status === 'SELF_DECLARED' || q.income_verification_status === 'UNVERIFIED' ? ' (self-declared)' : ''}
                      {' · '}EMI burden {q.calculated_foir_bps ? `${(q.calculated_foir_bps / 100).toFixed(1)}%` : 'not assessed'}
                    </div>
                    {q.assessment_recommendation && (
                      <div className="text-xs text-slate-500">Policy check: {humanizeCode(String(q.assessment_recommendation))}</div>
                    )}
                    {q.borrower_participant_id && (
                      <div className="pt-1.5">
                        <Link
                          href={`/admin/borrowers/${q.borrower_participant_id}`}
                          className="inline-flex items-center px-2.5 py-1 rounded-lg border border-[var(--bkc-rule)] bg-[var(--bkc-surface-muted)] text-[11px] font-semibold text-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)]"
                        >
                          Open documents &amp; verify income
                        </Link>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-bold">{formatInr(Number(q.requested_amount_paise) / 100)}</div>
                    <div className="text-xs text-slate-500">{q.requested_tenure_months} months</div>
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={q.status} /></td>
                  <td className="px-4 py-3 text-right align-top">
                    <ReviewActions q={q} act={act} />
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
