'use client';

// Phase 68: recent Deepvue hosted identity runs, for the staff identity-check queue.
import React, { useEffect, useState } from 'react';
import { humanizeCode } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface StaffRun {
  run_id: string;
  participant_id: string;
  status: string;
  decision: string | null;
  error_code: string | null;
  error_check: string | null;
  checks: { key: string; label: string; status: string; data?: Record<string, unknown> }[];
  started_at: string | null;
  completed_at: string | null;
}

const fmt = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export function IdentityWorkflowRunsTable() {
  const [runs, setRuns] = useState<StaffRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/admin/identity-workflow-runs?limit=50', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
        if (!cancelled) setRuns(json.runs);
      })
      .catch((e) => !cancelled && setError(friendlyErrorMessage(e, 'Could not load online verification runs.')));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section aria-labelledby="wf-runs" className="space-y-2">
      <h2 id="wf-runs" className="text-base font-semibold text-ink dark:text-slate-100">Online verification runs (Deepvue)</h2>
      <p className="text-sm text-ink-muted">Customers who verified through DigiLocker and a selfie on Deepvue’s pages. A finished run is evidence for your decision; it does not approve anyone by itself.</p>
      {error && <p className="text-sm text-debit" role="alert">{error}</p>}
      {runs && runs.length === 0 && <p className="text-sm text-ink-muted">No runs yet.</p>}
      {runs && runs.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-rule bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-rule text-xs text-ink-muted">
              <tr>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Checks</th>
                <th className="px-4 py-2">Started</th>
                <th className="px-4 py-2">Finished</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {runs.map((r) => (
                <tr key={r.run_id} className="align-top">
                  <td className="px-4 py-2">#{r.participant_id}</td>
                  <td className="px-4 py-2">
                    {humanizeCode(r.status)}
                    {r.decision === 'review' && <span className="ml-1 text-caution">· needs review</span>}
                    {r.error_code && <div className="text-xs text-debit">{humanizeCode(r.error_code)}{r.error_check ? ` (${r.error_check})` : ''}</div>}
                  </td>
                  <td className="px-4 py-2">
                    <ul className="space-y-0.5">
                      {(r.checks || []).map((c) => (
                        <li key={c.key} className={c.status === 'failed' ? 'text-debit' : c.status === 'passed' ? 'text-credit' : 'text-ink-muted'}>
                          {c.label}: {humanizeCode(c.status)}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">{fmt(r.started_at)}</td>
                  <td className="px-4 py-2 whitespace-nowrap">{fmt(r.completed_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
