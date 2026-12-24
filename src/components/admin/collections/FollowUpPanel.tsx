'use client';

// Phase 95: one overdue loan — log a contact, see earlier contacts and whether promises were kept, and hand the case to
// a colleague. The screen never calls or writes to the borrower; staff record what they did.

import React, { useCallback, useEffect, useId, useState } from 'react';
import { Feedback, Notice, RecordLink, Rupees, Sub } from '@/components/admin/list/cells';
import { PaymentHelpFlag } from '@/components/admin/PaymentHelpFlag';
import { staffGet, staffPost } from '@/components/admin/useStaffRole';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/SelectField';
import { recordLinks } from '@/lib/admin/record-links';
import { CONTACT_CHANNELS, CONTACT_OUTCOMES, indiaClock, NOTE_MAX, NOTE_MIN, type PromiseState } from '@/lib/servicing/follow-up-policy';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

const inputCls = 'mt-1 min-h-[40px] w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3 py-2 text-sm text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]';
const labelCls = 'block text-xs font-medium text-[var(--bkc-muted)]';

const PROMISE: Record<PromiseState, { text: string; cls: string }> = {
  KEPT: { text: 'Promise kept', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300' },
  BROKEN: { text: 'Promise not kept', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300' },
  OPEN: { text: 'Promise open', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300' },
};
export function PromiseBadge({ state }: { state: PromiseState }) {
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${PROMISE[state].cls}`}>{PROMISE[state].text}</span>;
}

/** "1,500.50" to paise, by digits only. Null when it is not an amount in rupees. */
export function rupeesToPaise(text: string): string | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s₹]/g, ''));
  return m ? (BigInt(m[1]) * 100n + BigInt((m[2] || '').padEnd(2, '0') || '0')).toString() : null;
}

function LogContact({ caseId, onSaved }: { caseId: string; onSaved: (text: string) => void }) {
  const id = useId();
  const nowLocal = () => { const c = indiaClock(new Date()); return `${c.date}T${c.time}`; };
  const fresh = () => ({ requestId: crypto.randomUUID() as string, contactedAt: nowLocal(), channel: 'PHONE', outcome: '', note: '', amount: '', promiseDate: '', nextActionDate: '' });
  const [f, setF] = useState(fresh);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const put = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const promised = f.outcome === 'PROMISED_TO_PAY';
  const paise = promised ? rupeesToPaise(f.amount) : null;
  const ready = Boolean(f.outcome) && f.note.trim().length >= NOTE_MIN && (!promised || (paise && f.promiseDate));
  const today = indiaClock(new Date()).date;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (promised && !paise) { setError('Enter the promised amount in rupees, for example 1500 or 1500.50.'); return; }
    setBusy(true);
    setError(null);
    try {
      await staffPost(`/api/v1/servicing/cases/${encodeURIComponent(caseId)}/contacts`, {
        requestId: f.requestId, contactedAt: f.contactedAt, channel: f.channel, outcome: f.outcome, note: f.note.trim(),
        promiseAmountPaise: paise, promiseDate: promised ? f.promiseDate : null, nextActionDate: f.nextActionDate || null,
      });
      setF(fresh());
      onSaved('Contact saved.');
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save} className="space-y-3">
      <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">Log a contact</h3>
      <p className="text-xs text-[var(--bkc-body)]">Contact borrowers only between 8 am and 7 pm India time. Be civil, speak only to the borrower about the loan, and never threaten or shame anyone.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`${id}-at`} className={labelCls}>When (India time)</label><input id={`${id}-at`} type="datetime-local" required value={f.contactedAt} max={nowLocal()} onChange={(e) => put({ contactedAt: e.target.value })} className={inputCls} /></div>
        <div><label htmlFor={`${id}-how`} className={labelCls}>How</label><SelectField id={`${id}-how`} aria-label="How" className="mt-1" value={f.channel} onValueChange={(v) => put({ channel: v })} options={Object.entries(CONTACT_CHANNELS).map(([value, label]) => ({ value, label }))} /></div>
        <div className="sm:col-span-2"><label htmlFor={`${id}-what`} className={labelCls}>What came of it</label><SelectField id={`${id}-what`} aria-label="What came of it" className="mt-1" value={f.outcome} placeholder="Choose" onValueChange={(v) => put({ outcome: v })} options={Object.entries(CONTACT_OUTCOMES).map(([value, label]) => ({ value, label }))} /></div>
        {promised && (<>
          <div><label htmlFor={`${id}-amt`} className={labelCls}>Amount promised (₹)</label><input id={`${id}-amt`} inputMode="decimal" value={f.amount} onChange={(e) => put({ amount: e.target.value })} className={inputCls} /></div>
          <div><label htmlFor={`${id}-by`} className={labelCls}>Promised by</label><input id={`${id}-by`} type="date" min={f.contactedAt.slice(0, 10)} value={f.promiseDate} onChange={(e) => put({ promiseDate: e.target.value })} className={inputCls} /></div>
        </>)}
        <div className="sm:col-span-2"><label htmlFor={`${id}-note`} className={labelCls}>What was said, in your own words (at least {NOTE_MIN} characters)</label><textarea id={`${id}-note`} rows={3} maxLength={NOTE_MAX} value={f.note} onChange={(e) => put({ note: e.target.value })} className={inputCls} /></div>
        <div><label htmlFor={`${id}-next`} className={labelCls}>Next action on (optional)</label><input id={`${id}-next`} type="date" min={today} value={f.nextActionDate} onChange={(e) => put({ nextActionDate: e.target.value })} className={inputCls} /></div>
      </div>
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <Button type="submit" size="sm" disabled={!ready} isLoading={busy}>Save contact</Button>
    </form>
  );
}

function History({ contacts }: { contacts: any[] }) {
  if (contacts.length === 0) return <p className="text-sm text-[var(--bkc-muted)]">Nobody has logged a contact on this loan yet.</p>;
  return (
    <ol className="space-y-3">
      {contacts.map((c) => (
        <li key={c.id} className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-[var(--bkc-ink)]">{c.outcome}</span>{c.promise && <PromiseBadge state={c.promise.state} />}</div>
          <Sub>{c.channel} · {formatIndiaDate(c.contactedAt, { withTime: true })} · {c.by}</Sub>
          <p className="mt-1.5 whitespace-pre-wrap break-words">{c.note}</p>
          {c.promise && <Sub className="mt-1.5">Promised {formatInrFromPaise(c.promise.amountPaise)} by {formatIndiaDate(c.promise.date)}. Repaid by then so far: {formatInrFromPaise(c.promise.paidPaise, { always: true })}.</Sub>}
          {c.nextActionDate && <Sub className="mt-1">Next action on {formatIndiaDate(c.nextActionDate)}</Sub>}
        </li>
      ))}
    </ol>
  );
}

export function FollowUpPanel({ caseId, staff, viewerUserId, onChanged, children }: {
  caseId: string; staff: Array<{ userId: string; label: string }>; viewerUserId: string; onChanged: () => void; children?: React.ReactNode;
}) {
  const id = useId();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(() => {
    staffGet(`/api/v1/servicing/cases/${encodeURIComponent(caseId)}`).then((j) => { setData(j); setError(null); }).catch((e) => setError(friendlyErrorMessage(e)));
  }, [caseId]);
  useEffect(load, [load]);
  const changed = (text: string) => { setNotice({ ok: true, text }); load(); onChanged(); };
  const assign = async (to: string) => {
    try {
      await staffPost(`/api/v1/servicing/cases/${encodeURIComponent(caseId)}/assign`, { assigneeUserId: to || null });
      changed(to ? 'Case assigned.' : 'Nobody is assigned now.');
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
    }
  };
  if (error) return <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>;
  if (!data) return <div className="h-40 rounded-xl bkc-skeleton" role="status" aria-label="Loading" />;
  const c = data.case;
  return (
    <div className="space-y-4">
      <Feedback notice={notice} />
      <PaymentHelpFlag agreementId={c.agreementId} />
      {c.openComplaints > 0 && <Notice>This borrower has {c.openComplaints} open {c.openComplaints === 1 ? 'complaint' : 'complaints'}. Read {c.openComplaints === 1 ? 'it' : 'them'} before you make contact.</Notice>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div><dt className="text-xs text-[var(--bkc-muted)]">Borrower</dt><dd><RecordLink href={recordLinks.borrower(c.borrowerId)}>Open customer page</RecordLink></dd></div>
          <div><dt className="text-xs text-[var(--bkc-muted)]">Mobile (masked)</dt><dd>{c.mobileMasked || 'Not given'}</dd></div>
          <div><dt className="text-xs text-[var(--bkc-muted)]">Speaks</dt><dd>{c.language}</dd></div>
          <div><dt className="text-xs text-[var(--bkc-muted)]">Still owes in all</dt><dd><Rupees paise={c.outstandingPaise} /></dd></div>
        </dl>
        <div className="w-full sm:w-64">
          <label htmlFor={`${id}-who`} className={labelCls}>Give this case to</label>
          <SelectField id={`${id}-who`} aria-label="Give this case to" className="mt-1" value={c.assignedTo || ''} onValueChange={assign}
            options={[{ value: '', label: 'Nobody' }, ...staff.map((s) => ({ value: s.userId, label: s.label }))]} />
          {c.assignedTo !== viewerUserId && <button type="button" onClick={() => assign(viewerUserId)} className="mt-1 text-xs font-semibold text-[var(--bkc-primary)] hover:underline">Take this case</button>}
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        {data.ready ? <LogContact caseId={caseId} onSaved={changed} /> : <Notice>{data.updateNeeded}</Notice>}
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">Earlier contacts</h3>
          <History contacts={data.contacts} />
        </div>
      </div>
      {children}
    </div>
  );
}
