'use client';

// The conversation on one complaint, for /borrower/support, /lender/support and /admin/grievances (Phase 92; one
// component for everyone since Phase 91): messages, files, what happened and when, and a box to write in. A customer
// can also say whether they are satisfied and reopen a resolved complaint. Staff also see internal notes and names.

import React, { useCallback, useEffect, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { apiError } from '@/lib/client/api-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { Bubble, buttonCls, CaseNotice, fieldCls, quietButtonCls } from '@/components/support/CaseBits';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { formatIndiaDate } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

interface Message { id: string; senderKind: 'CUSTOMER' | 'STAFF'; messageText: string; createdAt: string; kind: string; author: string | null }
interface Happened { id: string; kind: string; toStatus: string | null; resolutionSummary: string | null; satisfied: boolean | null; author: string | null; assignee: string | null; createdAt: string }
interface Attachment { id: string; fileName: string; malwareScanStatus: string; uploadedByKind: 'CUSTOMER' | 'STAFF'; createdAt: string }
type Item = { at: string; key: string } & ({ m: Message } | { e: Happened } | { f: Attachment });

/** A complaint's status in plain words. */
export function useComplaintStatusWord() {
  const { tp } = useI18n();
  return (s: string | null) => ({
    SUBMITTED: tp('Received'), ACKNOWLEDGED: tp('Being looked into'), IN_INVESTIGATION: tp('Being looked into'), REOPENED: tp('Reopened'), ESCALATED_TO_GRO: tp('With a senior person'),
    ESCALATED_OMBUDSMAN: tp('With the RBI Ombudsman'), ESCALATED_TO_OMBUDSMAN: tp('With the RBI Ombudsman'), RESOLVED: tp('Resolved'), CLOSED: tp('Closed'),
  } as Record<string, string>)[s || ''] || tp('Received');
}

export function GrievanceThread({ ticketId, status, mode, canReply = true, resolutionSummary, customer, reloadKey = 0, onChanged }: {
  ticketId: string;
  status: string;
  mode: 'customer' | 'staff';
  canReply?: boolean;
  /** Shown when the resolution is older than the kept history. */
  resolutionSummary?: string | null;
  /** Customer mode only: what they can still do on a resolved complaint. */
  customer?: { satisfied: boolean | null; canReopen: boolean; reopenUntil: string | null };
  /** Change it to load the thread again after something else on the page changed the complaint. */
  reloadKey?: number;
  onChanged?: () => void;
}) {
  const { tp, tpv } = useI18n();
  const word = useComplaintStatusWord();
  const staff = mode === 'staff';
  const base = `/api/v1/compliance/grievances/${encodeURIComponent(ticketId)}`;
  const [items, setItems] = useState<Item[] | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const [reopening, setReopening] = useState(false);
  const [busy, setBusy] = useState(false);
  const closed = status === 'RESOLVED' || status === 'CLOSED';

  const load = useCallback(async () => {
    const read = async (path: string) => {
      const r = await fetch(`${base}${path}`, { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) throw apiError(j, 'Something went wrong. Please try again.');
      return j;
    };
    const [t, a] = await Promise.all([read('/messages'), read('/attachments')]);
    const all: Item[] = [
      ...(t.messages as Message[]).map((m) => ({ at: m.createdAt, key: `m${m.id}`, m })),
      ...((t.events || []) as Happened[]).map((e) => ({ at: e.createdAt, key: `e${e.id}`, e })),
      ...(a.attachments as Attachment[]).map((f) => ({ at: f.createdAt, key: `f${f.id}`, f })),
    ];
    setItems(all.sort((x, y) => Date.parse(x.at) - Date.parse(y.at)));
  }, [base]);
  useEffect(() => { void Promise.resolve().then(load).catch((e) => { setItems((i) => i || []); setNotice({ ok: false, text: errorTextInUiLang(e, 'Something went wrong. Please try again.') }); }); }, [load, reloadKey]);

  const run = async (fn: () => Promise<Response>, done: string): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await fn();
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) throw apiError(j, 'Something went wrong. Please try again.');
      await load();
      onChanged?.();
      setNotice({ ok: true, text: done });
      return true;
    } catch (e) {
      setNotice({ ok: false, text: errorTextInUiLang(e, 'Something went wrong. Please try again.') });
      return false;
    } finally { setBusy(false); }
  };
  const post = (url: string, body: unknown) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: JSON.stringify(body) });
  const attach = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const body = new FormData();
    body.append('file', file);
    void run(() => fetch(`${base}/attachments`, { method: 'POST', credentials: 'same-origin', headers: { ...csrfHeaders() }, body }), tp('File attached securely.'));
  };
  const openFile = async (f: Attachment) => {
    setNotice(null);
    const r = await fetch(`${base}/attachments/${encodeURIComponent(f.id)}`, { credentials: 'same-origin' });
    if (!r.ok) return setNotice({ ok: false, text: errorTextInUiLang(apiError(await r.json().catch(() => null), 'Something went wrong. Please try again.')) });
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = f.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const who = (kind: 'CUSTOMER' | 'STAFF', author?: string | null) => staff ? (kind === 'CUSTOMER' ? tp('Customer') : author || tp('Grievance team')) : kind === 'CUSTOMER' ? tp('You') : 'Bankscart';
  const show = (i: Item) => {
    const at = formatIndiaDate(i.at, { withTime: true });
    if ('m' in i) {
      const { m } = i;
      const note = m.kind === 'INTERNAL_NOTE';
      return (
        <Bubble key={i.key} mine={m.senderKind === 'CUSTOMER'} dashed={note} who={note ? `${who(m.senderKind, m.author)} · internal note, not shown to the customer` : who(m.senderKind, m.author)} at={at}>
          {m.kind === 'REOPENED' && <p className="mt-1 font-semibold text-[var(--bkc-ink)]">{staff ? 'Reopened the complaint' : m.senderKind === 'CUSTOMER' ? tp('You reopened this complaint') : tp('We reopened this complaint')}</p>}
          <p className="mt-1 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{m.messageText}</p>
        </Bubble>
      );
    }
    if ('f' in i) {
      const { f } = i;
      const blocked = f.malwareScanStatus === 'INFECTED' || f.malwareScanStatus === 'QUARANTINED';
      return (
        <Bubble key={i.key} mine={f.uploadedByKind === 'CUSTOMER'} who={who(f.uploadedByKind)} at={at}>
          <p className="mt-1 flex min-w-0 items-center gap-1"><Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {blocked ? <span className="break-all">{f.fileName} ({tp('blocked after a malware check')})</span> : <button type="button" onClick={() => void openFile(f)} className="break-all text-left font-semibold text-[var(--bkc-primary)] underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">{f.fileName}</button>}</p>
        </Bubble>
      );
    }
    const { e } = i;
    if (e.kind === 'FEEDBACK') {
      return <Bubble key={i.key} mine who={who('CUSTOMER')} at={at}><p className="mt-1 font-semibold text-[var(--bkc-ink)]">{staff ? (e.satisfied ? 'Satisfied with the resolution' : 'Not satisfied with the resolution') : e.satisfied ? tp('You said you are satisfied') : tp('You said you are not satisfied')}</p></Bubble>;
    }
    return (
      <Bubble key={i.key} mine={false} dashed={e.kind === 'ASSIGNED'} who={who('STAFF', e.author)} at={at}>
        <p className="mt-1 font-semibold text-[var(--bkc-ink)]">{e.kind === 'ASSIGNED' ? `Assigned to ${e.assignee}` : tpv('Status changed to: {status}', { status: word(e.toStatus) })}</p>
        {e.resolutionSummary && <p className="mt-1 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{e.resolutionSummary}</p>}
      </Bubble>
    );
  };

  return (
    <div className="space-y-4 text-sm">
      {!items ? <p className="text-[var(--bkc-muted)]">{tp('Loading…')}</p> : items.length === 0 ? <p className="text-[var(--bkc-muted)]">{tp('No replies yet.')}</p> : <ol className="space-y-2">{items.map(show)}</ol>}
      {items && closed && resolutionSummary && !items.some((i) => 'e' in i && i.e.resolutionSummary === resolutionSummary) && (
        <p className="whitespace-pre-wrap break-words rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-credit-soft)] p-3 text-[var(--bkc-ink)]"><strong>{tp('Resolution')}:</strong> {resolutionSummary}</p>
      )}
      <CaseNotice notice={notice} />
      {!staff && closed && customer && (
        <div className="space-y-3">
          <p className="font-semibold text-[var(--bkc-ink)]">{tp('Did this solve your problem?')}</p>
          <div className="flex flex-wrap gap-2">
            {([[true, tp('Yes, I am satisfied')], [false, tp('No, I am not satisfied')]] as const).map(([v, label]) => (
              <button key={String(v)} type="button" disabled={busy} aria-pressed={customer.satisfied === v} className={`${quietButtonCls} ${customer.satisfied === v ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary-soft)]' : ''}`}
                onClick={() => run(() => post('/api/v1/compliance/grievances', { action: 'FEEDBACK', ticketId, satisfied: v }), v || !customer.canReopen ? tp('Thank you. We have noted your answer.') : tp('Thank you. If the problem is not solved, you can reopen the complaint below.'))}>{label}</button>
            ))}
          </div>
          {customer.canReopen && !reopening && (
            <div><button type="button" onClick={() => setReopening(true)} className={quietButtonCls}>{tp('Reopen this complaint')}</button>
              <p className="mt-1 text-xs text-[var(--bkc-muted)]">{tpv('You can reopen it until {date}.', { date: formatIndiaDate(customer.reopenUntil) })}</p></div>
          )}
          {customer.canReopen && reopening && (
            <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => post('/api/v1/compliance/grievances', { action: 'REOPEN', ticketId, reason }), tp('Your complaint is open again. The reference number stays the same.'))) { setReason(''); setReopening(false); } }}>
              <label className="block font-medium text-[var(--bkc-ink)]">{tp('What is still wrong?')}
                <textarea rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} className={fieldCls} />
                <span className="block text-xs font-normal text-[var(--bkc-muted)]">{tp('At least 10 characters. Reopening does not start a new 30-day period.')}</span>
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy || reason.trim().length < 10} className={buttonCls}>{busy ? tp('Sending…') : tp('Reopen complaint')}</button>
                <button type="button" onClick={() => setReopening(false)} className={quietButtonCls}>{tp('Cancel')}</button>
              </div>
            </form>
          )}
          {!customer.canReopen && <p className="text-[var(--bkc-muted)]">{tp('The time to reopen this complaint has passed. If the problem comes back, please raise a new one.')}</p>}
        </div>
      )}
      {canReply && status !== 'CLOSED' && (
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => post(`${base}/messages`, { messageText: text.trim() }), tp('Message sent.'))) setText(''); }}>
          <label className="block font-medium text-[var(--bkc-ink)]">{staff ? 'Reply to the customer' : tp('Add a message')}
            <textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} className={fieldCls} />
            {staff && <span className="block text-xs font-normal text-[var(--bkc-muted)]">{status === 'SUBMITTED' ? 'They are told by email and in the app. Replying also acknowledges the complaint.' : 'They are told by email and in the app.'}</span>}
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy || text.trim().length < 2} className={buttonCls}>{busy ? tp('Sending…') : staff ? 'Send reply' : tp('Send message')}</button>
            <label className={`${quietButtonCls} relative cursor-pointer gap-1.5 focus-within:ring-2 focus-within:ring-[var(--bkc-primary)]`}>
              <Paperclip className="h-4 w-4" aria-hidden="true" />{tp('Attach file')}
              <input type="file" className="sr-only" disabled={busy} onChange={attach} accept=".pdf,.jpg,.jpeg,.png,.txt,application/pdf,image/jpeg,image/png,text/plain" />
            </label>
          </div>
          <p className="text-xs text-[var(--bkc-muted)]">{staff ? 'PDF, JPG, PNG or text, up to 5 MB. The customer sees every file you attach.' : tp('PDF, JPG, PNG or text, up to 5 MB. Do not send a full Aadhaar number or a PIN.')}</p>
        </form>
      )}
    </div>
  );
}
