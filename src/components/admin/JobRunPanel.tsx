'use client';
// Phase 70: run the daily jobs now (sandbox). Each job runs once per business date; running it again
// the same day reports that it already ran.
import React, { useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const JOBS = [
  {
    job: 'LENDER_PAYIN_T1_SWEEP',
    label: 'Escrow next-day sweep',
    help: 'Returns lender money that was not paid out to a borrower, and pays borrower repayments to lenders.',
  },
  {
    job: 'DAILY_DELINQUENCY',
    label: 'Overdue check',
    help: 'Updates days past due and the overdue category of every unpaid EMI.',
  },
];

const OUTCOME_TEXT: Record<string, string> = {
  SUCCEEDED: 'Finished.',
  ALREADY_SUCCEEDED: 'Already ran today. Nothing more to do.',
  IN_PROGRESS_ELSEWHERE: 'Already running. Try again in a few minutes.',
  FAILED: 'Finished with problems that need action today.',
};

export function JobRunPanel() {
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/v1/admin/me', { credentials: 'same-origin' })
      .then(async (r) => (r.ok ? r.json() : null))
      .then((j) => setAllowed(['ADMIN', 'OPERATIONS'].includes(String(j?.staff?.role || ''))))
      .catch(() => setAllowed(false));
  }, []);

  if (!allowed) return null;

  const run = async (job: string, label: string) => {
    setBusy(job);
    setMsg(null);
    try {
      const res = await fetch('/api/v1/admin/jobs/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ job }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.success === false) throw new Error(j.error || `HTTP ${res.status}`);
      const outcome = String(j.result?.outcome || '');
      const detail = j.result?.error ? ` ${j.result.error}` : '';
      setMsg({ ok: outcome !== 'FAILED', text: `${label}: ${OUTCOME_TEXT[outcome] || outcome}${detail}` });
    } catch (e) {
      setMsg({ ok: false, text: friendlyErrorMessage(e as Error) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900" aria-labelledby="jobs-heading">
      <div className="px-4 py-3 border-b border-rule dark:border-slate-800">
        <h2 id="jobs-heading" className="text-sm font-semibold text-ink dark:text-white">Daily jobs</h2>
        <p className="text-xs text-ink-muted">These normally run on a schedule. Run them now in the sandbox.</p>
      </div>
      {msg && (
        <div className={`mx-4 mt-3 p-2.5 rounded-lg border text-xs ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {msg.text}
        </div>
      )}
      <ul className="divide-y divide-rule dark:divide-slate-800">
        {JOBS.map((j) => (
          <li key={j.job} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <div className="font-semibold">{j.label}</div>
              <div className="text-xs text-ink-muted">{j.help}</div>
            </div>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => run(j.job, j.label)}
              className="px-3 py-1.5 rounded-lg border border-rule text-xs font-semibold disabled:opacity-50"
            >
              {busy === j.job ? 'Running…' : 'Run now'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
