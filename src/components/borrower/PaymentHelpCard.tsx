'use client';

// Phase 91: "I'm having trouble paying", on the Repayments and loan pages. Tells our team; it changes nothing on the
// loan and says so. <PaymentHelpCard /> or <PaymentHelpCard loanId={agreementId} /> for one loan.

import React, { useCallback, useEffect, useState } from 'react';
import { Bubble, buttonCls, caseSend, CaseNotice, fieldCls, FileList, FilePicker, quietButtonCls } from '@/components/support/CaseBits';
import { SelectField } from '@/components/ui/SelectField';
import { useI18n } from '@/lib/i18n/client';
import { PAYMENT_HELP_REASONS, PAYMENT_HELP_UNCHANGED, PAYMENT_HELP_WE_DO } from '@/lib/servicing/payment-help-policy';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

interface Msg { id: string; kind: string; from: string; body: string | null; promisedPaise: string | null; promisedOn: string | null; at: string; files: Array<{ id: string; name: string; blocked: boolean }> }
interface Req { id: string; reference: string; agreementId: string; agreementNumber: string; reasonLabel: string; status: 'OPEN' | 'CLOSED'; contactPlan: string | null; createdAt: string; messages: Msg[] }
interface View { schemaReady: boolean; loans: Array<{ id: string; number: string }>; requests: Req[] }
const API = '/api/v1/borrower/payment-help';

export function PaymentHelpCard({ loanId }: { loanId?: string }) {
  const { tp, tpv } = useI18n();
  const [d, setD] = useState<View | null>(null);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ loan: loanId || '', reason: '', description: '', rupees: '', date: '' });
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const load = useCallback(() => {
    fetch(API, { credentials: 'same-origin', cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.success) setD(j); }).catch(() => undefined);
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  if (!d || !d.schemaReady) return null;
  const loans = loanId ? d.loans.filter((l) => l.id === loanId) : d.loans;
  const mine = d.requests.filter((r) => !loanId || r.agreementId === loanId);
  const open = mine.filter((r) => r.status === 'OPEN');
  const free = loans.filter((l) => !d.requests.some((r) => r.status === 'OPEN' && r.agreementId === l.id));
  if (loans.length === 0 && mine.length === 0) return null;

  const send = async (fields: Record<string, unknown>, done: string) => {
    setBusy(true);
    setNotice(null);
    try { setD(await caseSend(API, fields, files)); setFiles([]); setNotice({ ok: true, text: done }); return true; }
    catch (e) { setNotice({ ok: false, text: errorTextInUiLang(e, 'Something went wrong. Please try again.') }); return false; }
    finally { setBusy(false); }
  };
  const loanChosen = f.loan || (free.length === 1 ? free[0].id : '');
  const same = <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--bkc-body)]">{PAYMENT_HELP_UNCHANGED.map((s) => <li key={s}>{tp(s)}</li>)}</ul>;
  const line = (m: Msg) => m.kind === 'CONTACT_PLAN' ? tp('How we will keep in touch') : m.kind === 'PROMISE_TO_PAY' ? tpv('Noted: you plan to pay {amount} on {date}', { amount: formatInrFromPaise(m.promisedPaise, { always: true }), date: formatIndiaDate(m.promisedOn) }) : m.kind === 'CLOSED' ? tp('We closed this request') : null;

  return (
    <section aria-labelledby="pay-help" className="space-y-4 rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5">
      <div className="space-y-1">
        <h2 id="pay-help" className="text-base font-bold text-[var(--bkc-ink)]">{tp('Trouble paying?')}</h2>
        <p className="text-sm text-[var(--bkc-body)]">{tp('Tell us early.')} {tp(PAYMENT_HELP_WE_DO)}</p>
      </div>
      {open.map((r) => (
        <div key={r.id} className="space-y-3 rounded-xl border border-[var(--bkc-rule)] p-4">
          <p className="text-sm text-[var(--bkc-body)]"><strong className="text-[var(--bkc-ink)]">{tp(r.reasonLabel)}</strong> · {tp('Ref.')} {r.reference} · {tpv('Loan {number}', { number: r.agreementNumber })}</p>
          <ol className="space-y-2">
            {r.messages.map((m) => (
              <Bubble key={m.id} mine={m.from === 'YOU'} who={m.from === 'YOU' ? tp('You') : 'Bankscart'} at={formatIndiaDate(m.at, { withTime: true })}>
                {line(m) && <p className="mt-1 font-semibold text-[var(--bkc-ink)]">{line(m)}</p>}
                {m.body && <p className="mt-1 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{m.body}</p>}
                <FileList files={m.files} />
              </Bubble>
            ))}
          </ol>
          <div><p className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('What stays the same')}</p>{same}</div>
          <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await send({ action: 'MESSAGE', id: r.id, message }, tp('Message sent.'))) setMessage(''); }}>
            <label className="block text-sm font-medium text-[var(--bkc-ink)]">{tp('Add a message')}<textarea rows={3} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} className={fieldCls} /></label>
            {!asking && <FilePicker files={files} onChange={setFiles} />}
            <button type="submit" disabled={busy || message.trim().length < 2} className={buttonCls}>{busy ? tp('Sending…') : tp('Send message')}</button>
          </form>
        </div>
      ))}
      <CaseNotice notice={notice} />
      {free.length > 0 && !asking && <button type="button" onClick={() => { setAsking(true); setNotice(null); }} className={quietButtonCls}>{tp("I'm having trouble paying")}</button>}
      {asking && (
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          if (await send({ action: 'ASK', agreementId: loanChosen, reason: f.reason, description: f.description, ...(f.rupees ? { canPayPaise: `${f.rupees}00` } : {}), ...(f.date ? { canPayOn: f.date } : {}) }, tp('Sent. Our team will read it and answer here.'))) { setAsking(false); setF({ loan: loanId || '', reason: '', description: '', rupees: '', date: '' }); }
        }}>
          <div className="rounded-xl bg-[var(--bkc-surface-alt)] p-3"><p className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('Before you send: what stays the same')}</p>{same}</div>
          {free.length > 1 && (
            <div><label htmlFor="ph-loan" className="mb-1 block text-sm font-medium text-[var(--bkc-ink)]">{tp('Which loan?')}</label>
              <SelectField id="ph-loan" value={f.loan} onChange={(e) => setF({ ...f, loan: e.target.value })}><option value="">{tp('Choose a loan')}</option>{free.map((l) => <option key={l.id} value={l.id}>{l.number}</option>)}</SelectField></div>
          )}
          <div><label htmlFor="ph-reason" className="mb-1 block text-sm font-medium text-[var(--bkc-ink)]">{tp('What has happened?')}</label>
            <SelectField id="ph-reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}><option value="">{tp('Choose one')}</option>{Object.entries(PAYMENT_HELP_REASONS).map(([k, l]) => <option key={k} value={k}>{tp(l)}</option>)}</SelectField></div>
          <label className="block text-sm font-medium text-[var(--bkc-ink)]">{tp('Tell us in your own words')}<textarea rows={4} required minLength={10} maxLength={4000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className={fieldCls} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-medium text-[var(--bkc-ink)]">{tp('How much could you pay? (₹, optional)')}<input inputMode="numeric" value={f.rupees} onChange={(e) => setF({ ...f, rupees: e.target.value.replace(/\D/g, '').slice(0, 9) })} className={fieldCls} /></label>
            <label className="block text-sm font-medium text-[var(--bkc-ink)]">{tp('By when? (optional)')}<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={fieldCls} /></label>
          </div>
          <FilePicker files={files} onChange={setFiles} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !loanChosen || !f.reason || f.description.trim().length < 10} className={buttonCls}>{busy ? tp('Sending…') : tp('Send to our team')}</button>
            <button type="button" onClick={() => { setAsking(false); setFiles([]); }} className={quietButtonCls}>{tp('Cancel')}</button>
          </div>
        </form>
      )}
      {mine.some((r) => r.status === 'CLOSED') && (
        <details className="text-sm text-[var(--bkc-body)]"><summary className="cursor-pointer font-semibold">{tp('Earlier requests')}</summary>
          <ul className="mt-2 space-y-2">{mine.filter((r) => r.status === 'CLOSED').map((r) => <li key={r.id} className="break-words">{r.reference} · {formatIndiaDate(r.createdAt)} · {tp(r.reasonLabel)}. {r.messages.filter((m) => m.kind === 'CLOSED').map((m) => m.body).join(' ')}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
