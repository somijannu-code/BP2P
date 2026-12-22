'use client';
// Phase 74: write off a non-performing loan (more than 90 days past due), maker-checker with own notes.
// A write-off moves no money: it records each lender's loss pro rata to the principal they lent and
// takes the loan off the outstanding book. The borrower still owes the money; later recoveries are
// paid out to lenders as usual.
import React, { useCallback, useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';

type Candidate = { agreementId: string; agreementNumber: string; dpd: number; principalPaise: string; interestPaise: string; lines: { lenderId: string; principalLossPaise: string; interestLossPaise: string }[] };
type WriteOff = {
  id: string; agreementId: string; agreementNumber: string; status: string; dpdAtProposal: number; principalPaise: string; interestPaise: string;
  makerNotes: string; checkerNotes: string | null; writtenOffOn: string | null;
};

const rupees = (p: string) => formatInr(Number(p) / 100, { always: true });

function NoteAction({ hint, buttons, onRun }: { hint: string; buttons: { label: string; value: string; danger?: boolean }[]; onRun: (v: string, note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10;
  return (
    <div className="space-y-2 min-w-[260px]">
      <p className="text-xs text-ink-muted">{hint}</p>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label="Review note"
        placeholder="Your reason, in your own words (at least 10 characters)"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs" />
      <div className="flex flex-wrap justify-end gap-1.5">
        {buttons.map((b) => (
          <button type="button" key={b.value} disabled={!ok || busy}
            onClick={async () => { setBusy(true); try { await onRun(b.value, note.trim()); setNote(''); } finally { setBusy(false); } }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${b.danger ? 'border border-red-300 text-red-700' : 'bg-brand-600 text-white'}`}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function WriteOffPanel() {
  const [data, setData] = useState<{ candidates: Candidate[]; writeOffs: WriteOff[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/operations/write-offs', { credentials: 'same-origin' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'Could not load write-offs.');
      setData({ candidates: d.candidates || [], writeOffs: d.writeOffs || [] });
      setError(null);
    } catch (e) {
      setError(friendlyErrorMessage(e));
    }
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setError(null);
    try {
      const res = await fetch('/api/v1/operations/write-offs', {
        method: 'POST', credentials: 'same-origin',
        headers: { ...getAdminCsrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'That did not work. Try again.');
      await load();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    }
  };

  if (data === null && !error) return null;
  const pending = new Set((data?.writeOffs || []).filter((w) => w.status === 'PENDING_CHECKER' || w.status === 'WRITTEN_OFF').map((w) => w.agreementId));
  const candidates = (data?.candidates || []).filter((c) => !pending.has(c.agreementId));

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-ink dark:text-white">Write-offs</h3>
        <p className="text-xs text-ink-muted">
          Loans more than 90 days past due can be written off. One person proposes and another approves. No money moves: each lender&apos;s
          unpaid share is recorded as their loss and the loan leaves the outstanding book. The borrower still owes the money, and anything recovered later is paid to the lenders.
        </p>
      </div>
      {error && <p role="alert" className="text-xs text-debit">{error}</p>}
      {data && candidates.length === 0 && data.writeOffs.length === 0 && (
        <p className="text-xs text-ink-muted">No loans are more than 90 days past due, and no write-offs have been proposed.</p>
      )}
      {candidates.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-ink-muted border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3">Loan</th><th className="pr-3">Days past due</th><th className="pr-3">Unpaid principal</th><th className="pr-3">Unpaid interest due</th><th className="pr-3">Lenders</th><th>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {candidates.map((c) => (
                <tr key={c.agreementId} className="align-top">
                  <td className="py-2 pr-3 font-semibold">{c.agreementNumber}</td>
                  <td className="pr-3">{c.dpd}</td>
                  <td className="pr-3">{rupees(c.principalPaise)}</td>
                  <td className="pr-3">{rupees(c.interestPaise)}</td>
                  <td className="pr-3">{c.lines.length}</td>
                  <td>
                    <NoteAction hint="Maker: propose writing this loan off." buttons={[{ label: 'Propose write-off', value: 'PROPOSE' }]}
                      onRun={(_v, n) => post({ stage: 'PROPOSE', agreementId: c.agreementId, notes: n })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.writeOffs.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-ink-muted border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 pr-3">Loan</th><th className="pr-3">Loss</th><th className="pr-3">Status</th><th>Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.writeOffs.map((w) => (
                <tr key={w.id} className="align-top">
                  <td className="py-2 pr-3 font-semibold">{w.agreementNumber}<p className="font-normal text-ink-muted">{w.dpdAtProposal} days past due when proposed</p></td>
                  <td className="pr-3">{rupees(w.principalPaise)} principal<p className="text-ink-muted">{rupees(w.interestPaise)} interest</p></td>
                  <td className="pr-3">
                    {w.status === 'WRITTEN_OFF' ? `Written off${w.writtenOffOn ? ` on ${formatIndiaDate(w.writtenOffOn)}` : ''}` : humanizeCode(w.status)}
                    <p className="text-ink-muted">Maker: {w.makerNotes}</p>
                    {w.checkerNotes && <p className="text-ink-muted">Checker: {w.checkerNotes}</p>}
                  </td>
                  <td>
                    {w.status === 'PENDING_CHECKER' && (
                      <NoteAction hint="Checker (not the maker): approve or reject." buttons={[{ label: 'Approve write-off', value: 'APPROVE' }, { label: 'Reject', value: 'REJECT', danger: true }]}
                        onRun={(v, n) => post({ stage: 'DECIDE', id: w.id, decision: v, notes: n })} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
