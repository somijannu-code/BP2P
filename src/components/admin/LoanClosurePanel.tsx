'use client';
// Phase 70: close fully repaid loans and issue the no-dues certificate (maker-checker).
// Maker (operations) requests closure with their own note; a different checker approves (closes the
// loan, issues the NOC) or rejects. The server re-checks that nothing is owed or pending before closing.
import React, { useCallback, useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatInr } from '@/lib/ui/format';

type Row = {
  agreementId: string;
  agreementNumber: string;
  principalPaise: string;
  paidPaise: string;
  outstandingPaise: string;
  closureStatus: 'PENDING_CHECKER' | 'CLOSED' | 'REJECTED' | null;
  makerNotes: string | null;
  checkerNotes: string | null;
  nocNumber: string | null;
  eligible: boolean;
  blockers: string[];
};

function NoteForm({ hint, actions }: { hint: string; actions: { label: string; tone: 'primary' | 'danger'; run: (note: string) => Promise<void> }[] }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10;
  return (
    <div className="space-y-2 min-w-[260px]">
      <p className="text-xs text-ink-muted">{hint}</p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        aria-label="Review note"
        placeholder="Your reason, in your own words (at least 10 characters)"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        {actions.map((a) => (
          <button type="button"
            key={a.label}
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await a.run(note.trim());
                setNote('');
              } finally {
                setBusy(false);
              }
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${
              a.tone === 'primary' ? 'bg-brand-600 text-white' : 'border border-red-300 text-red-700'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

async function post(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.success === false) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}

export function LoanClosurePanel() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    fetch('/api/v1/operations/loan-closures', { credentials: 'same-origin' })
      .then(async (r) => {
        if (r.status === 401 || r.status === 403) {
          setHidden(true);
          return;
        }
        const j = await r.json();
        setRows(j.success ? j.loans || [] : []);
      })
      .catch(() => setRows([]));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: done });
      load();
    } catch (e) {
      setMsg({ ok: false, text: friendlyErrorMessage(e as Error) });
    }
  };

  if (hidden || !rows || rows.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="closure-heading">
      <h2 id="closure-heading" className="text-lg font-semibold text-ink dark:text-white">
        Close repaid loans
      </h2>
      {msg && (
        <div className={`p-3 rounded-lg border text-sm ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {msg.text}
        </div>
      )}
      <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-rule dark:divide-slate-800">
        {rows.map((r) => (
          <div key={r.agreementId} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-sm">
            <div>
              <div className="font-semibold font-mono">{r.agreementNumber}</div>
              <div className="text-xs text-ink-muted">
                {formatInr(Number(r.principalPaise) / 100)} loan · {formatInr(Number(r.paidPaise) / 100)} repaid ·{' '}
                {formatInr(Number(r.outstandingPaise) / 100)} left
              </div>
              {r.makerNotes && r.closureStatus !== 'CLOSED' && <div className="text-xs text-ink-muted mt-1">Maker note: {r.makerNotes}</div>}
              {r.closureStatus === 'REJECTED' && r.checkerNotes && (
                <div className="text-xs text-red-700 mt-1">Closure rejected: {r.checkerNotes}</div>
              )}
            </div>
            {r.closureStatus === 'CLOSED' ? (
              <span className="text-xs font-semibold text-credit">Closed · no-dues certificate {r.nocNumber}</span>
            ) : r.closureStatus === 'PENDING_CHECKER' ? (
              <NoteForm
                hint="A maker asked to close this loan. A different person decides."
                actions={[
                  { label: 'Reject', tone: 'danger', run: (note) => act(() => post(`/api/v1/operations/loan-closures/${r.agreementId}/decision`, { decision: 'REJECT', notes: note }), 'Closure rejected.') },
                  { label: 'Close loan and issue certificate', tone: 'primary', run: (note) => act(() => post(`/api/v1/operations/loan-closures/${r.agreementId}/decision`, { decision: 'APPROVE', notes: note }), 'Loan closed. The borrower can now see the no-dues certificate.') },
                ]}
              />
            ) : r.eligible ? (
              <NoteForm
                hint="Everything is repaid and passed on to lenders. A different person (checker) closes it."
                actions={[
                  { label: 'Request closure', tone: 'primary', run: (note) => act(() => post('/api/v1/operations/loan-closures', { agreementId: r.agreementId, notes: note }), 'Closure requested. A checker decides next.') },
                ]}
              />
            ) : (
              <ul className="text-xs text-ink-muted list-disc pl-4 max-w-sm">
                {r.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
