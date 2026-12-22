'use client';
// Phase 73: borrowers' cooling-off exit requests (maker-checker, own notes, sandbox only).
// Maker recommends or rejects → a different checker approves or rejects → staff record the borrower's
// sandbox repayment with its reference → a maker proposes the settlement → a different checker approves,
// which pays each lender back (sandbox rail) and closes the loan with its no-dues certificate.
import React, { useCallback, useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr } from '@/lib/ui/format';

type Req = {
  id: string; agreementNumber: string; status: string; disbursedOn: string | null; requestedOn: string | null; daysUsed: number;
  principalPaise: string; aprBps: number; proportionateCostPaise: string; totalPayablePaise: string;
  borrowerReason: string | null; makerNotes: string | null; checkerNotes: string | null; paymentReference: string | null;
  settlementMakerNotes?: string | null; settlementCheckerNotes?: string | null; nocNumber?: string | null;
};

function Action({ hint, withReference, buttons, onRun }: {
  hint: string; withReference?: boolean; buttons: { label: string; value: string; danger?: boolean }[];
  onRun: (value: string, note: string, reference: string) => Promise<void>;
}) {
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10 && (!withReference || /^[A-Za-z0-9-]{6,64}$/.test(reference.trim()));
  return (
    <div className="space-y-2 min-w-[260px]">
      <p className="text-xs text-ink-muted">{hint}</p>
      {withReference && (
        <input value={reference} onChange={(e) => setReference(e.target.value)} aria-label="Payment reference"
          placeholder="Payment reference (sandbox)" className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs" />
      )}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} aria-label="Review note"
        placeholder="Your reason, in your own words (at least 10 characters)"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs" />
      <div className="flex flex-wrap justify-end gap-1.5">
        {buttons.map((b) => (
          <button type="button" key={b.value} disabled={!ok || busy}
            onClick={async () => { setBusy(true); try { await onRun(b.value, note.trim(), reference.trim()); setNote(''); setReference(''); } finally { setBusy(false); } }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${b.danger ? 'border border-red-300 text-red-700' : 'bg-brand-600 text-white'}`}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CoolingOffExitPanel() {
  const [rows, setRows] = useState<Req[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/operations/cooling-off-exits', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'Could not load cooling-off requests.');
      setRows(data.requests);
      setError(null);
    } catch (e) {
      setError(friendlyErrorMessage(e));
    }
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const act = async (id: string, stage: string, decision: string, notes: string, reference: string) => {
    setError(null);
    try {
      const res = await fetch('/api/v1/operations/cooling-off-exits', {
        method: 'POST', credentials: 'same-origin',
        headers: { ...getAdminCsrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, stage, decision, notes, reference }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || 'That did not work. Try again.');
      await load();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    }
  };

  if (rows === null && !error) return null;

  return (
    <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-ink dark:text-white">Cooling-off exits</h3>
        <p className="text-xs text-ink-muted">
          Borrowers who asked to leave a loan within the cooling-off period. They repay the loan amount plus APR for the days used, with no penalty.
          After the payment is recorded, one person proposes the settlement and another approves it: that pays each lender back
          (their principal plus their share of the interest for the days used) and closes the loan. Sandbox: no real money moves.
        </p>
      </div>
      {error && <p role="alert" className="text-xs text-debit">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="text-ink-muted border-b border-slate-200 dark:border-slate-800">
              <th className="py-2 pr-3">Loan</th><th className="pr-3">Disbursed / asked</th><th className="pr-3">Days</th>
              <th className="pr-3">Repay</th><th className="pr-3">Status</th><th>Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {(rows || []).map((r) => (
              <tr key={r.id} className="align-top">
                <td className="py-2 pr-3 font-semibold">{r.agreementNumber}{r.borrowerReason ? <p className="font-normal text-ink-muted">“{r.borrowerReason}”</p> : null}</td>
                <td className="pr-3">{r.disbursedOn || '—'} / {r.requestedOn || '—'}</td>
                <td className="pr-3">{r.daysUsed}</td>
                <td className="pr-3">
                  <strong>{formatInr(Number(r.totalPayablePaise) / 100, { always: true })}</strong>
                  <p className="text-ink-muted">{formatInr(Number(r.principalPaise) / 100, { always: true })} + {formatInr(Number(r.proportionateCostPaise) / 100, { always: true })} at {(r.aprBps / 100).toFixed(2)}% APR</p>
                </td>
                <td className="pr-3">
                  {humanizeCode(r.status)}
                  {r.makerNotes && <p className="text-ink-muted">Maker: {r.makerNotes}</p>}
                  {r.checkerNotes && <p className="text-ink-muted">Checker: {r.checkerNotes}</p>}
                  {r.paymentReference && <p className="text-ink-muted">Ref: {r.paymentReference}</p>}
                  {r.settlementMakerNotes && <p className="text-ink-muted">Settlement maker: {r.settlementMakerNotes}</p>}
                  {r.settlementCheckerNotes && <p className="text-ink-muted">Settlement checker: {r.settlementCheckerNotes}</p>}
                  {r.nocNumber && <p className="text-ink-muted">No-dues certificate: {r.nocNumber}</p>}
                </td>
                <td>
                  {r.status === 'REQUESTED' && (
                    <Action hint="Maker: recommend or reject." buttons={[{ label: 'Recommend', value: 'RECOMMEND' }, { label: 'Reject', value: 'REJECT', danger: true }]}
                      onRun={(v, n) => act(r.id, 'MAKER', v, n, '')} />
                  )}
                  {r.status === 'RECOMMENDED' && (
                    <Action hint="Checker (not the maker): approve or reject." buttons={[{ label: 'Approve', value: 'APPROVE' }, { label: 'Reject', value: 'REJECT', danger: true }]}
                      onRun={(v, n) => act(r.id, 'CHECKER', v, n, '')} />
                  )}
                  {r.status === 'AWAITING_BORROWER_PAYMENT' && (
                    <Action hint="Record the borrower's sandbox repayment." withReference buttons={[{ label: 'Record payment', value: 'RECORD' }]}
                      onRun={(v, n, ref) => act(r.id, 'PAYMENT', v, n, ref)} />
                  )}
                  {r.status === 'PAYMENT_RECORDED' && (
                    <Action hint="Maker: propose paying the lenders back and closing the loan." buttons={[{ label: 'Propose settlement', value: 'PROPOSE' }]}
                      onRun={(v, n) => act(r.id, 'SETTLE_PROPOSE', v, n, '')} />
                  )}
                  {r.status === 'SETTLEMENT_PROPOSED' && (
                    <Action hint="Checker (not the settlement maker): approve to pay the lenders and close the loan, or send it back."
                      buttons={[{ label: 'Approve and close', value: 'APPROVE' }, { label: 'Send back', value: 'REJECT', danger: true }]}
                      onRun={(v, n) => act(r.id, 'SETTLE_DECIDE', v, n, '')} />
                  )}
                </td>
              </tr>
            ))}
            {rows && rows.length === 0 && (
              <tr><td colSpan={6} className="py-3 text-ink-muted">No cooling-off requests right now.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
