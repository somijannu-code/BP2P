'use client';
// =============================================================================
// Phase 89B: "Contact and bank details" on the borrower and lender profile pages. Shows the customer's own
// mobile, email and bank account: confirmed or not, a change in progress, and what to do next. Changing
// anything needs the password (and the authenticator code when two-step sign-in is on). A new mobile or
// email is confirmed with a code; a new bank account is used only after 24 hours and can be cancelled.
// =============================================================================
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Landmark, Mail, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { apiError } from '@/lib/client/api-error';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { LegalPhrase, useI18n } from '@/lib/i18n/client';
import { formatIndiaDate } from '@/lib/ui/format';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

type Kind = 'MOBILE' | 'EMAIL';
interface Account { accountMasked: string; ifsc: string }
interface Details {
  ready: boolean;
  twoStepOn: boolean;
  mobile: { number: string | null; confirmedAt: string | null; givenByCustomer: boolean; canChange: boolean };
  email: { address: string; confirmed: boolean; canChange: boolean };
  pending: { kind: Kind; newMasked: string; codeExpiresAt: string; triesLeft: number; sendsLeft: number } | null;
  bank: { current: Account | null; waiting: (Account & { requestedAt: string; effectiveAt: string }) | null; canChange: boolean };
}

const URL = '/api/v1/me/contact-details';
const BANK_URL = '/api/v1/me/bank-account';

async function send(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw apiError(data, 'Something went wrong. Please try again.');
  return data;
}

const inputClass = 'w-full min-h-[44px] rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3.5 py-2 text-sm text-[var(--bkc-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]';

function Field({ label, help, ...props }: { label: string; help?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-[var(--bkc-ink)]">{label}</label>
      <input id={id} aria-describedby={help ? `${id}-help` : undefined} className={inputClass} {...props} />
      {help && <p id={`${id}-help`} className="mt-1 text-xs text-[var(--bkc-muted)]">{help}</p>}
    </div>
  );
}

function State({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? CheckCircle2 : AlertTriangle;
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium ${ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{children}
    </span>
  );
}

export default function ContactAndBankDetails({ kycHref }: { kycHref: string }) {
  const { tp, tpv } = useI18n();
  const [data, setData] = useState<Details | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Shown under the item it is about, next to the button that was pressed.
  const [notice, setNotice] = useState<{ ok: boolean; text: string; at: Kind | 'BANK' } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<Kind | 'BANK' | null>(null);
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');
  const [bank, setBank] = useState({ number: '', again: '', ifsc: '', consent: false });
  const [secret, setSecret] = useState({ password: '', twoStep: '' });
  const noticeRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(() => fetch(URL, { credentials: 'same-origin', cache: 'no-store' })
    .then(async (res) => {
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw apiError(d, 'Could not load your contact and bank details.');
      setData(d);
      setLoadError(null);
    })
    .catch((e) => setLoadError(friendlyErrorMessage(e))), []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (notice) noticeRef.current?.scrollIntoView({ block: 'nearest' }); }, [notice]);

  const show = (what: Kind | 'BANK' | null, prefill = '') => {
    setOpen(what);
    setValue(prefill);
    setBank({ number: '', again: '', ifsc: '', consent: false });
    setSecret({ password: '', twoStep: '' });
    setNotice(null);
  };

  const run = async (at: Kind | 'BANK', key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setNotice(null);
    try {
      const text = await fn();
      setNotice({ ok: true, text, at });
      await load();
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e), at });
      // A stopped or expired change is gone on the server: show what is true now.
      if (key === 'code' || key === 'cancel') await load();
    } finally {
      setBusy(null);
    }
  };

  const sentText = (delivery: string, masked: string) => delivery === 'SANDBOX_OUTBOX'
    ? tpv('This is a test system, so no message was sent to {to}. Our staff can read the code in the sandbox outbox.', { to: masked })
    : tpv('We sent a 6-digit code to {to}. Enter it below within 10 minutes.', { to: masked });

  const startContact = (kind: Kind) => (e: React.FormEvent) => {
    e.preventDefault();
    void run(kind, 'start', async () => {
      const r = await send(URL, { action: 'START', kind, newValue: value, password: secret.password, twoStepCode: secret.twoStep || undefined });
      show(null);
      setCode('');
      return sentText(r.delivery, r.pending.newMasked);
    });
  };

  const confirmCode = (e: React.FormEvent) => {
    e.preventDefault();
    void run(data!.pending!.kind, 'code', async () => {
      const r = await send(URL, { action: 'CONFIRM', code });
      setCode('');
      return r.kind === 'EMAIL'
        ? tpv('Done. You now sign in with {to}. Your other devices were signed out.', { to: r.newMasked })
        : tpv('Done. {to} is now your confirmed mobile number.', { to: r.newMasked });
    });
  };

  const requestBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (bank.number.replace(/\s/g, '') !== bank.again.replace(/\s/g, '')) {
      setNotice({ ok: false, text: tp('The two account numbers don’t match.'), at: 'BANK' });
      return;
    }
    void run('BANK', 'bank', async () => {
      const r = await send(BANK_URL, { action: 'REQUEST', accountNumber: bank.number, ifsc: bank.ifsc, consent: bank.consent, password: secret.password, twoStepCode: secret.twoStep || undefined });
      show(null);
      return tpv('The account is in your name. We will use it from {when}. Until then nothing changes.', { when: formatIndiaDate(r.waiting.effectiveAt, { withTime: true }) });
    });
  };

  const secretFields = (
    <>
      <Field label={tp('Your password')} type="password" autoComplete="current-password" required value={secret.password} onChange={(e) => setSecret({ ...secret, password: e.target.value })} />
      {data?.twoStepOn && (
        <Field label={tp('Code from your authenticator app')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={secret.twoStep} onChange={(e) => setSecret({ ...secret, twoStep: e.target.value })} />
      )}
    </>
  );
  const formClass = 'mt-3 grid gap-3 rounded-xl bg-[var(--bkc-surface-alt)] p-4 sm:max-w-md';

  const contactForm = (kind: Kind) => (
    <form onSubmit={startContact(kind)} className={formClass} aria-label={kind === 'MOBILE' ? tp('Change mobile number') : tp('Change email')}>
      {kind === 'MOBILE'
        ? <Field label={tp('Mobile number to confirm')} type="tel" inputMode="tel" autoComplete="tel" required value={value} onChange={(e) => setValue(e.target.value)} help={tp('10 digits. We send a code to this number.')} />
        : <Field label={tp('New email')} type="email" autoComplete="email" required value={value} onChange={(e) => setValue(e.target.value)} help={tp('We send a code to this address. You will sign in with it from then on.')} />}
      {secretFields}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="brand" isLoading={busy === 'start'}>{tp('Send code')}</Button>
        <Button variant="outline" onClick={() => show(null)}>{tp('Cancel')}</Button>
      </div>
    </form>
  );

  const codeForm = data?.pending && (
    <form onSubmit={confirmCode} className={formClass} aria-label={tp('Enter the code')}>
      <p className="text-sm text-[var(--bkc-ink)]">
        {tpv('Waiting for the code sent to {to}. It works until {time}.', { to: data.pending.newMasked, time: formatIndiaDate(data.pending.codeExpiresAt, { withTime: true }) })}
      </p>
      <Field label={tp('6-digit code')} inputMode="numeric" autoComplete="one-time-code" maxLength={7} required value={code} onChange={(e) => setCode(e.target.value)} help={tpv('Tries left: {n}', { n: data.pending.triesLeft })} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="brand" isLoading={busy === 'code'}>{tp('Confirm')}</Button>
        {data.pending.sendsLeft > 0 && (
          <Button variant="outline" isLoading={busy === 'resend'} onClick={() => void run(data.pending!.kind, 'resend', async () => { const r = await send(URL, { action: 'RESEND' }); return sentText(r.delivery, r.pending.newMasked); })}>
            {tp('Send a new code')}
          </Button>
        )}
        <Button variant="outline" isLoading={busy === 'cancel'} onClick={() => void run(data.pending!.kind, 'cancel', async () => { await send(URL, { action: 'CANCEL' }); return tp('Cancelled. Nothing on your account changed.'); })}>
          {tp('Cancel this change')}
        </Button>
      </div>
    </form>
  );

  const noticeFor = (at: Kind | 'BANK') => notice?.at === at && (
    <p ref={noticeRef} role={notice.ok ? 'status' : 'alert'} className={`mt-3 flex scroll-my-28 items-start gap-2 rounded-lg px-3 py-2 text-sm ${notice.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200'}`}>
      {notice.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      <span>{notice.text}</span>
    </p>
  );

  const card = 'rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6';
  const row = 'border-t border-[var(--bkc-rule)] py-4 first:border-t-0 first:pt-0 last:pb-0';
  const head = 'flex items-center gap-2 text-sm font-semibold text-[var(--bkc-ink)]';

  return (
    <section aria-labelledby="contact-bank-title" className={card}>
      <h2 id="contact-bank-title" className="text-base font-semibold text-ink dark:text-white">{tp('Contact and bank details')}</h2>
      <p className="mt-1 text-sm text-[var(--bkc-muted)]">{tp('We ask for your password before any change here, and always alert you about it.')}</p>

      {loadError ? (
        <div role="alert" className="mt-4 space-y-2 text-sm text-rose-700 dark:text-rose-300">
          <p>{loadError}</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>{tp('Try again')}</Button>
        </div>
      ) : !data ? (
        <div className="mt-4 h-40 bkc-skeleton rounded-xl" aria-hidden="true" />
      ) : (
        <div className="mt-4">
          {!data.ready && (
            <p className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {tp('You can’t change these details yet. This needs a database update (migration 076).')}
            </p>
          )}

          <div className={row}>
            <h3 className={head}><Smartphone className="h-4 w-4 text-[var(--bkc-primary)]" aria-hidden="true" />{tp('Mobile number')}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm text-[var(--bkc-ink)]">{data.mobile.number ? `+91 ${data.mobile.number.slice(0, 5)} ${data.mobile.number.slice(5)}` : tp('Not added yet')}</span>
              {data.mobile.number && <State ok={!!data.mobile.confirmedAt}>{data.mobile.confirmedAt ? tp('Confirmed') : tp('Not confirmed')}</State>}
            </div>
            {data.mobile.number && !data.mobile.confirmedAt && (
              <p className="mt-1 text-sm text-[var(--bkc-muted)]">
                {data.mobile.givenByCustomer ? tp('Confirm it with a code so we can reach you about your loans.') : tp('We are not sure this is your number. Confirm it if it is, or enter the right one.')}
              </p>
            )}
            {data.pending?.kind === 'MOBILE' ? codeForm : open === 'MOBILE' ? contactForm('MOBILE') : data.ready && !data.pending && (
              data.mobile.canChange ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {data.mobile.number && !data.mobile.confirmedAt && <Button size="sm" variant="brand" onClick={() => show('MOBILE', data.mobile.number || '')}>{tp('Confirm this number')}</Button>}
                  <Button size="sm" variant="outline" onClick={() => show('MOBILE')}>{data.mobile.number ? tp('Use a different number') : tp('Add mobile number')}</Button>
                </div>
              ) : <p className="mt-2 text-sm text-[var(--bkc-muted)]">{tp('We can’t send text messages yet, so contact support to change your mobile number.')}</p>
            )}
            {noticeFor('MOBILE')}
          </div>

          <div className={row}>
            <h3 className={head}><Mail className="h-4 w-4 text-[var(--bkc-primary)]" aria-hidden="true" />{tp('Email')}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="break-all text-sm text-[var(--bkc-ink)]">{data.email.address}</span>
              <State ok={data.email.confirmed}>{data.email.confirmed ? tp('Confirmed') : tp('Not confirmed')}</State>
            </div>
            <p className="mt-1 text-sm text-[var(--bkc-muted)]">{tp('You sign in with this email.')}</p>
            {data.pending?.kind === 'EMAIL' ? codeForm : open === 'EMAIL' ? contactForm('EMAIL') : data.ready && !data.pending && (
              data.email.canChange
                ? <Button className="mt-2" size="sm" variant="outline" onClick={() => show('EMAIL')}>{tp('Change email')}</Button>
                : <p className="mt-2 text-sm text-[var(--bkc-muted)]">{tp('We can’t send emails right now, so contact support to change your email.')}</p>
            )}
            {noticeFor('EMAIL')}
          </div>

          <div className={row}>
            <h3 className={head}><Landmark className="h-4 w-4 text-[var(--bkc-primary)]" aria-hidden="true" />{tp('Bank account')}</h3>
            {data.bank.current ? (
              <>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-sm text-[var(--bkc-ink)]">{data.bank.current.accountMasked} · IFSC {data.bank.current.ifsc}</span>
                  <State ok>{tp('In use')}</State>
                </div>
                <p className="mt-1 text-sm text-[var(--bkc-muted)]">{tp('All your payments go to and come from this account.')}</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-[var(--bkc-muted)]">
                {tp('No verified bank account yet.')}{' '}<a href={kycHref} className="font-semibold text-[var(--bkc-primary)] underline">{tp('Verify one in Identity check')}</a>
              </p>
            )}
            {data.bank.waiting ? (
              <div className="mt-3 space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <p className="flex items-start gap-2 font-semibold"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{tpv('New account {account} starts on {when}', { account: data.bank.waiting.accountMasked, when: formatIndiaDate(data.bank.waiting.effectiveAt, { withTime: true }) })}</p>
                <p>{tp('We wait 24 hours before using a new account, to protect you. Until then your payments use the current account. If you did not ask for this, cancel it and change your password.')}</p>
                <Button size="sm" variant="outline" isLoading={busy === 'bank-cancel'} onClick={() => void run('BANK', 'bank-cancel', async () => { await send(BANK_URL, { action: 'CANCEL' }); return tp('Cancelled. Your current bank account stays in use.'); })}>
                  {tp('Cancel this change')}
                </Button>
              </div>
            ) : open === 'BANK' ? (
              <form onSubmit={requestBank} className={formClass} aria-label={tp('Change bank account')}>
                <p className="text-sm text-[var(--bkc-ink)]">{tp('Use an account in your own name. We check the name with the bank, then wait 24 hours before using it.')}</p>
                <Field label={tp('Account number')} inputMode="numeric" autoComplete="off" required value={bank.number} onChange={(e) => setBank({ ...bank, number: e.target.value })} />
                <Field label={tp('Account number again')} inputMode="numeric" autoComplete="off" required value={bank.again} onChange={(e) => setBank({ ...bank, again: e.target.value })} />
                <Field label={tp('IFSC')} autoComplete="off" maxLength={11} required value={bank.ifsc} onChange={(e) => setBank({ ...bank, ifsc: e.target.value.toUpperCase() })} help={tp('11 characters, printed on your cheque book or passbook.')} />
                {secretFields}
                <label className="flex items-start gap-2 text-sm text-[var(--bkc-ink)]">
                  <input type="checkbox" required checked={bank.consent} onChange={(e) => setBank({ ...bank, consent: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0" />
                  <span><LegalPhrase text={'I agree that Bankscart checks this bank account with the bank to confirm it is in my name.'} /></span>
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="brand" isLoading={busy === 'bank'}>{tp('Check and request change')}</Button>
                  <Button variant="outline" onClick={() => show(null)}>{tp('Cancel')}</Button>
                </div>
              </form>
            ) : data.bank.current && data.ready && (
              data.bank.canChange
                ? <Button className="mt-2" size="sm" variant="outline" onClick={() => show('BANK')}>{tp('Change bank account')}</Button>
                : <p className="mt-2 text-sm text-[var(--bkc-muted)]">{tp('To change your bank account, contact support.')}</p>
            )}
            {noticeFor('BANK')}
          </div>
        </div>
      )}
    </section>
  );
}
