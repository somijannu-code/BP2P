'use client';

// Phase 68: recent Deepvue hosted identity runs, for the staff identity-check queue.
// Phase 80: shows Bankscart's own decision for each completed run (reasons and per-check results —
// outcomes and scores only, no images, no full PAN or Aadhaar) and a "Re-check PAN" action.
import React, { useCallback, useEffect, useState } from 'react';
import { humanizeCode, formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { StaffCode } from '@/components/admin/AdminComponents';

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
  kyc_decision?: 'AUTO_VERIFIED' | 'EXCEPTION' | null;
  kyc_reasons?: string[];
  kyc_check_results?: { id: string; outcome: 'PASS' | 'FAIL'; reasonCode: string | null; detail: string }[];
  kyc_processed_at?: string | null;
  kyc_error?: string | null;
}

const fmt = (v: string | null | undefined) => (v ? formatIndiaDate(v, { withTime: true }) || '—' : '—');

function RecheckPan({ participantId, onDone }: { participantId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [pan, setPan] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/v1/admin/identity-workflow-runs/recheck-pan', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({ participantId, reason, ...(pan.trim() ? { pan: pan.trim().toUpperCase() } : {}) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
      const r = json.result;
      setMsg(
        r.decision === 'AUTO_VERIFIED'
          ? `PAN check ${humanizeCode(r.panResult)}. All checks passed${r.caseClosed ? '; the review case was closed' : ''}. KYC: ${humanizeCode(r.kycStatus)}.`
          : `PAN check ${humanizeCode(r.panResult)}. Still needs review: ${(r.reasons || []).map(humanizeCode).join(', ')}.`
      );
      setReason('');
      setPan('');
      onDone();
    } catch (e) {
      setMsg(friendlyErrorMessage(e, 'Could not re-check the PAN.'));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-2 rounded-md border border-rule px-2 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700">
        Re-check PAN
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-1.5 rounded-md border border-rule p-2 text-xs dark:border-slate-700">
      <label className="block">
        <span className="text-ink-muted">Reason (at least 10 characters)</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="mt-0.5 w-full rounded border border-rule px-2 py-1 dark:border-slate-700 dark:bg-slate-800" />
      </label>
      <label className="block">
        <span className="text-ink-muted">PAN (only if none is on file)</span>
        <input value={pan} onChange={(e) => setPan(e.target.value)} maxLength={10} autoComplete="off" className="mt-0.5 w-full rounded border border-rule px-2 py-1 font-mono uppercase dark:border-slate-700 dark:bg-slate-800" />
      </label>
      <div className="flex gap-2">
        <button type="button" disabled={busy || reason.trim().length < 10} onClick={submit} className="rounded-md bg-brand-600 px-2 py-1 font-semibold text-white disabled:opacity-50">
          {busy ? 'Checking…' : 'Run PAN check'}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-rule px-2 py-1 dark:border-slate-700">Cancel</button>
      </div>
      {msg && <p role="status" className="text-ink-soft">{msg}</p>}
    </div>
  );
}

export function IdentityWorkflowRunsTable() {
  const [runs, setRuns] = useState<StaffRun[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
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

  useEffect(() => load(), [load]);

  return (
    <section aria-labelledby="wf-runs" className="space-y-2">
      <h2 id="wf-runs" className="text-base font-semibold text-ink dark:text-slate-100">Online verification runs (Deepvue)</h2>
      <p className="text-sm text-ink-muted">
        Customers who verified through DigiLocker, a selfie and a bank check on Deepvue’s pages. Bankscart checks the results with its own rules:
        a clean result verifies KYC; anything else opens a KYC review case for maker-checker approval in the queue above.
      </p>
      {error && <p className="text-sm text-debit" role="alert">{error}</p>}
      {runs && runs.length === 0 && <p className="text-sm text-ink-muted">No runs yet.</p>}
      {runs && runs.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-rule bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-rule text-xs text-ink-muted">
              <tr>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Deepvue checks</th>
                <th className="px-4 py-2">Bankscart decision</th>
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
                    {r.decision === 'review' && <span className="ml-1 text-caution">· Deepvue: needs review</span>}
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
                  <td className="px-4 py-2">
                    {!r.kyc_decision && (
                      <span className="text-ink-muted">
                        {r.status === 'completed' ? (r.kyc_error ? `Not processed yet (${humanizeCode(r.kyc_error)}); retried on next sync` : 'Processing…') : '—'}
                      </span>
                    )}
                    {r.kyc_decision === 'AUTO_VERIFIED' && <span className="font-medium text-credit">All checks passed</span>}
                    {r.kyc_decision === 'EXCEPTION' && (
                      <>
                        <span className="font-medium text-caution">Needs review</span>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {(r.kyc_reasons || []).map((code) => (
                            <li key={code}>
                              <StaffCode code={code} />
                            </li>
                          ))}
                        </ul>
                        <RecheckPan participantId={r.participant_id} onDone={load} />
                      </>
                    )}
                    {r.kyc_check_results && r.kyc_check_results.length > 0 && (
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-ink-muted">Check details</summary>
                        <ul className="mt-1 space-y-0.5">
                          {r.kyc_check_results.map((c) => (
                            <li key={c.id} className={c.outcome === 'PASS' ? 'text-credit' : 'text-debit'}>
                              {humanizeCode(c.id)}: {c.outcome === 'PASS' ? 'passed' : 'failed'} — {c.detail}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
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
