'use client';
// Phase 75: extend a listing's funding deadline once (maker-checker with own notes). Draft policy:
// at most 14 extra days, only for a published listing that is not fully funded and still open.
import React, { useCallback, useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';

type OpenListing = { id: string; borrowerCode: string; status: string; deadlineDate: string | null; targetPrincipalPaise: string; fundedPrincipalPaise: string; canPropose: boolean };
type Extension = { id: string; listingId: string; status: string; extraDays: number; previousDeadlineDate: string | null; newDeadlineDate: string | null; makerNotes: string; checkerNotes: string | null };
type Data = { maxExtraDays: number; listings: OpenListing[]; extensions: Extension[] };

const rupees = (p: string) => formatInr(Number(p) / 100, { always: true });
const API = '/api/v1/operations/listing-extensions';

function NoteForm({ hint, withDays, maxDays, buttons, onRun }: {
  hint: string; withDays?: boolean; maxDays?: number;
  buttons: { label: string; value: string; danger?: boolean }[];
  onRun: (value: string, note: string, days: number) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [days, setDays] = useState(7);
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10 && (!withDays || (days >= 1 && days <= (maxDays || 14)));
  return (
    <div className="space-y-2 min-w-[260px]">
      <p className="text-xs text-ink-muted">{hint}</p>
      {withDays && (
        <label className="flex items-center gap-2 text-xs">
          Extra days
          <input type="number" min={1} max={maxDays || 14} value={days} onChange={(e) => setDays(Number(e.target.value))}
            className="w-20 rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1" />
        </label>
      )}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label="Review note"
        placeholder="Your reason, in your own words (at least 10 characters)"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs" />
      <div className="flex flex-wrap justify-end gap-1.5">
        {buttons.map((b) => (
          <button type="button" key={b.value} disabled={!ok || busy}
            onClick={async () => { setBusy(true); try { await onRun(b.value, note.trim(), days); setNote(''); } finally { setBusy(false); } }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${b.danger ? 'border border-red-300 text-red-700' : 'bg-brand-600 text-white'}`}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ListingDeadlineExtensionPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API, { credentials: 'same-origin' });
      if (res.status === 401 || res.status === 403) { setForbidden(true); setData({ maxExtraDays: 14, listings: [], extensions: [] }); return; }
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'Could not load funding deadlines.');
      setData({ maxExtraDays: d.maxExtraDays, listings: d.listings || [], extensions: d.extensions || [] });
      setError(null);
    } catch (e) {
      setError(friendlyErrorMessage(e));
    }
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const post = async (body: Record<string, unknown>, okText: string) => {
    setError(null); setDone(null);
    try {
      const res = await fetch(API, {
        method: 'POST', credentials: 'same-origin',
        headers: { ...getAdminCsrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'That did not work. Try again.');
      setDone(okText);
      await load();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    }
  };

  if (data === null && !error) return null;
  const pending = (data?.extensions || []).filter((e) => e.status === 'PENDING_CHECKER');
  const proposable = (data?.listings || []).filter((l) => l.canPropose);
  const history = (data?.extensions || []).filter((e) => e.status !== 'PENDING_CHECKER').slice(0, 10);
  if (forbidden) {
    return (
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-xs text-ink-muted" aria-labelledby="deadline-extensions">
        <h3 id="deadline-extensions" className="text-sm font-bold text-ink dark:text-white">Funding deadlines</h3>
        <p className="mt-1">You don&apos;t have access to this queue. Funding deadline extensions are handled by the operations team.</p>
      </section>
    );
  }
  const nothingToShow = Boolean(data) && proposable.length === 0 && pending.length === 0 && history.length === 0 && !error;

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3" aria-labelledby="deadline-extensions">
      <div>
        <h3 id="deadline-extensions" className="text-sm font-bold text-ink dark:text-white">Funding deadlines</h3>
        <p className="text-xs text-ink-muted">
          A listing that is not fully funded can be given more time once, by up to {data?.maxExtraDays ?? 14} days (draft policy, pending Board approval).
          One person proposes and another approves. The borrower and lenders who chose the loan are told the new date.
        </p>
      </div>
      {error && <p role="alert" className="text-xs text-debit">{error}</p>}
      {done && <p className="text-xs text-emerald-700">{done}</p>}
      {nothingToShow && <p className="text-xs text-ink-muted">No open listings need more time right now.</p>}

      {pending.length > 0 && (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {pending.map((e) => (
            <div key={e.id} className="py-2 flex flex-wrap items-start justify-between gap-3 text-xs">
              <div>
                <p className="font-semibold">Listing #{e.listingId}: +{e.extraDays} days</p>
                <p className="text-ink-muted">Closes {formatIndiaDate(e.previousDeadlineDate)} → {formatIndiaDate(e.newDeadlineDate)}</p>
                <p className="text-ink-muted">Maker: {e.makerNotes}</p>
              </div>
              <NoteForm hint="Checker (not the maker): approve or reject."
                buttons={[{ label: 'Approve extension', value: 'APPROVE' }, { label: 'Reject', value: 'REJECT', danger: true }]}
                onRun={(v, n) => post({ stage: 'DECIDE', id: e.id, decision: v, notes: n }, v === 'APPROVE' ? 'Deadline extended.' : 'Extension rejected.')} />
            </div>
          ))}
        </div>
      )}

      {proposable.length > 0 && (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {proposable.map((l) => (
            <div key={l.id} className="py-2 flex flex-wrap items-start justify-between gap-3 text-xs">
              <div>
                <p className="font-semibold">Listing #{l.id} · {l.borrowerCode}</p>
                <p className="text-ink-muted">{rupees(l.fundedPrincipalPaise)} of {rupees(l.targetPrincipalPaise)} funded · closes {formatIndiaDate(l.deadlineDate)}</p>
              </div>
              <NoteForm hint="Maker: propose more time for lenders to fund this loan." withDays maxDays={data?.maxExtraDays}
                buttons={[{ label: 'Propose extension', value: 'PROPOSE' }]}
                onRun={(_v, n, days) => post({ stage: 'PROPOSE', listingId: l.id, extraDays: days, notes: n }, 'Extension proposed. A checker approves it next.')} />
            </div>
          ))}
        </div>
      )}

      {history.length > 0 && (
        <ul className="text-xs text-ink-muted space-y-1">
          {history.map((e) => (
            <li key={e.id}>
              Listing #{e.listingId}: +{e.extraDays} days — {e.status === 'APPROVED' ? `extended to ${formatIndiaDate(e.newDeadlineDate)}` : humanizeCode(e.status)}
              {e.checkerNotes ? ` (checker: ${e.checkerNotes})` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
