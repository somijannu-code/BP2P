'use client';
// =============================================================================
// Phase 84: sign-in security for borrowers and lenders (Settings). Change password, devices you are
// signed in on (sign out one or all others), optional two-step sign-in with an authenticator app, and
// recent sign-in activity. Talks only to /api/v1/me/security; success is shown after the server confirms.
// =============================================================================
import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, MonitorSmartphone, ShieldCheck, History, CheckCircle2, AlertTriangle, LogOut } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { useI18n } from '@/lib/i18n/client';
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { formatIndiaDate } from '@/lib/ui/format';

interface Session { ref: string; current: boolean; device: string; location: string; signedInAt: string; expiresAt: string }
interface Activity { event: string; outcome: string; location: string; at: string }
interface Overview { twoStepEnabled: boolean; twoStepPending: boolean; recoveryCodesRemaining?: number; sessions: Session[]; activity: Activity[] }

const ACTIVITY_LABEL: Record<string, string> = {
  LOGIN_SUCCESS: 'Signed in',
  LOGIN_FAILED: 'Wrong password entered',
  LOGIN_MFA_FAILED: 'Wrong two-step code entered',
  LOGIN_ACCOUNT_LOCKED: 'Sign-in blocked after too many attempts',
  PASSWORD_CHANGED: 'Password changed',
  PASSWORD_RECOVERY_COMPLETED: 'Password reset by email link',
  TWO_STEP_ENABLED: 'Two-step sign-in turned on',
  TWO_STEP_DISABLED: 'Two-step sign-in turned off',
  SESSION_SIGNED_OUT_BY_USER: 'A device was signed out',
  OTHER_SESSIONS_SIGNED_OUT: 'Other devices signed out',
  MOBILE_NUMBER_CHANGED: 'Mobile number confirmed or changed',
  EMAIL_CHANGED: 'Sign-in email changed',
  BANK_ACCOUNT_CHANGE_REQUESTED: 'Bank account change requested',
  BANK_ACCOUNT_CHANGED: 'New bank account in use',
};

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/v1/me/security', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : 'Something went wrong. Please try again.');
  return data;
}

const box = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3';
const input = 'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';
const btn = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold disabled:opacity-50';

export default function AccountSecurityPanel() {
  const { tp, tpv } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [offForm, setOffForm] = useState({ open: false, password: '', code: '' });
  const [rcForm, setRcForm] = useState({ open: false, password: '', code: '' });
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/me/security', { credentials: 'same-origin', cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success) throw new Error(d.error || 'Could not load your sign-in security.');
      setData(d);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorTextInUiLang(e));
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    setNotice(null);
    try {
      const text = await fn();
      setNotice({ ok: true, text });
      await load();
    } catch (e) {
      setNotice({ ok: false, text: errorTextInUiLang(e) });
    } finally {
      setBusy(null);
    }
  };

  const changePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.next !== pw.again) {
      setNotice({ ok: false, text: tp('The two new passwords don\'t match.') });
      return;
    }
    void run('pw', async () => {
      const r = await post({ action: 'CHANGE_PASSWORD', currentPassword: pw.current, newPassword: pw.next });
      setPw({ current: '', next: '', again: '' });
      return tpv('Password changed. {n} other devices were signed out.', { n: r.otherSessionsSignedOut ?? 0 });
    });
  };

  if (loadError) {
    return <div role="alert" className={`${box} text-sm text-rose-700`}>{loadError}</div>;
  }
  if (!data) {
    return <div className={`${box} text-sm text-slate-500`}>{tp('Loading your sign-in security…')}</div>;
  }

  const others = data.sessions.filter((s) => !s.current).length;

  return (
    <section aria-labelledby="account-security-title" className="space-y-4">
      <div>
        <h2 id="account-security-title" className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
          {tp('Sign-in and security')}
        </h2>
        <p className="text-xs text-slate-500">{tp('Change your password, see where you are signed in, and turn on two-step sign-in. We always alert you about changes here.')}</p>
      </div>

      {notice && (
        <p role={notice.ok ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${notice.ok ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'}`}>
          {notice.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />}
          {notice.text}
        </p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Change password */}
        <form onSubmit={changePassword} className={box}>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2"><KeyRound className="w-4 h-4" aria-hidden="true" />{tp('Change password')}</h3>
          <label className="block text-xs text-slate-600 dark:text-slate-300">
            {tp('Current password')}
            <input type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} className={`${input} mt-1`} />
          </label>
          <label className="block text-xs text-slate-600 dark:text-slate-300">
            {tp('New password')}
            <input type="password" autoComplete="new-password" required minLength={12} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} className={`${input} mt-1`} />
          </label>
          <label className="block text-xs text-slate-600 dark:text-slate-300">
            {tp('Type the new password again')}
            <input type="password" autoComplete="new-password" required minLength={12} value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} className={`${input} mt-1`} />
          </label>
          <p className="text-xs text-slate-500">{tp('At least 12 characters, with upper-case and lower-case letters and a number. Your other devices will be signed out.')}</p>
          <button type="submit" disabled={busy === 'pw'} className={`${btn} bg-[var(--bkc-primary)] text-white`}>
            {busy === 'pw' ? tp('Saving…') : tp('Change password')}
          </button>
        </form>

        {/* Two-step sign-in */}
        <div className={box}>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2"><ShieldCheck className="w-4 h-4" aria-hidden="true" />{tp('Two-step sign-in')}</h3>
          <p className="text-xs">
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-semibold ${data.twoStepEnabled ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
              {data.twoStepEnabled ? tp('On') : tp('Off')}
            </span>
          </p>
          <p className="text-xs text-slate-500">{tp('When it is on, signing in needs your password and a 6-digit code from an authenticator app such as Google Authenticator or Microsoft Authenticator.')}</p>

          {!data.twoStepEnabled && !setup && (
            <button type="button" disabled={busy === 'start'} className={`${btn} border border-slate-300 dark:border-slate-700`}
              onClick={() => void run('start', async () => {
                const r = await post({ action: 'TWO_STEP_START' });
                setSetup({ secret: r.secret, uri: r.otpauthUri });
                return tp('Add Bankscart to your authenticator app, then enter the code it shows.');
              })}>
              {tp('Set up two-step sign-in')}
            </button>
          )}

          {!data.twoStepEnabled && setup && (
            <div className="space-y-2">
              <ol className="list-decimal pl-5 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <li>{tp('On your phone, open your authenticator app and add an account.')}</li>
                <li>{tp('Choose to enter a setup key, and type the key below (or tap the link on this phone).')}</li>
                <li>{tp('Enter the 6-digit code the app shows.')}</li>
              </ol>
              <p className="font-mono text-sm tracking-wider break-all rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3 py-2" aria-label={tp('Setup key')}>
                {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </p>
              <a href={setup.uri} className="text-xs font-semibold text-[var(--bkc-primary)] underline">{tp('Open in authenticator app')}</a>
              <form className="flex gap-2" onSubmit={(e) => {
                e.preventDefault();
                void run('confirm', async () => {
                  await post({ action: 'TWO_STEP_CONFIRM', code });
                  setSetup(null);
                  setCode('');
                  return tp('Two-step sign-in is on. You will need a code the next time you sign in.');
                });
              }}>
                <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className={`${input} max-w-[9rem] font-mono`} aria-label={tp('6-digit code')} placeholder="123456" />
                <button type="submit" disabled={busy === 'confirm'} className={`${btn} bg-[var(--bkc-primary)] text-white`}>{tp('Turn on')}</button>
              </form>
            </div>
          )}

          {data.twoStepEnabled && !offForm.open && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>{tpv('Recovery codes remaining: {n}', { n: Number(data.recoveryCodesRemaining ?? 0) })}</span>
                <button type="button" className={`${btn} border border-slate-300 dark:border-slate-700 text-xs`} onClick={() => setRcForm({ open: !rcForm.open, password: '', code: '' })}>
                  {tp('Generate recovery codes')}
                </button>
              </div>
              {rcForm.open && (
                <form className="space-y-2" onSubmit={(e) => {
                  e.preventDefault();
                  void run('rc', async () => {
                    const r = await post({ action: 'GENERATE_RECOVERY_CODES', password: rcForm.password, code: rcForm.code });
                    setFreshCodes(Array.isArray(r.codes) ? r.codes : []);
                    setCopiedCodes(false);
                    setRcForm({ open: false, password: '', code: '' });
                    return tp('Recovery codes generated. Save them somewhere safe now — they will not be shown again.');
                  });
                }}>
                  <input type="password" autoComplete="current-password" required value={rcForm.password} onChange={(e) => setRcForm({ ...rcForm, password: e.target.value })} className={input} aria-label={tp('Current password')} placeholder={tp('Current password')} />
                  <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={rcForm.code} onChange={(e) => setRcForm({ ...rcForm, code: e.target.value.replace(/\D/g, '') })} className={`${input} max-w-[14rem] font-mono`} aria-label={tp('Code from your authenticator app')} placeholder={tp('Code from your authenticator app')} />
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy === 'rc'} className={`${btn} bg-[var(--bkc-primary)] text-white text-xs`}>{tp('Create 10 codes')}</button>
                    <button type="button" className={`${btn} border border-slate-300 dark:border-slate-700 text-xs`} onClick={() => setRcForm({ open: false, password: '', code: '' })}>{tp('Cancel')}</button>
                  </div>
                </form>
              )}
              {freshCodes && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/30 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-amber-900 dark:text-amber-200">{tp('Save these single-use codes now')}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(freshCodes.join('\n'));
                          setCopiedCodes(true);
                        } catch {
                          // Clipboard unavailable; codes remain selectable.
                        }
                      }}
                      className="rounded border border-amber-400 bg-white dark:bg-slate-900 px-2.5 py-1 font-semibold text-amber-900 dark:text-amber-200"
                    >
                      {copiedCodes ? tp('Copied') : tp('Copy all')}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 font-mono select-all">
                    {freshCodes.map((c) => (
                      <div key={c} className="rounded border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 px-2 py-1 text-center text-slate-900 dark:text-slate-100">{c}</div>
                    ))}
                  </div>
                </div>
              )}
              <button type="button" className={`${btn} border border-rose-200 text-rose-700`} onClick={() => setOffForm({ open: true, password: '', code: '' })}>
                {tp('Turn off two-step sign-in')}
              </button>
            </div>
          )}
          {data.twoStepEnabled && offForm.open && (
            <form className="space-y-2" onSubmit={(e) => {
              e.preventDefault();
              void run('off', async () => {
                await post({ action: 'TWO_STEP_DISABLE', password: offForm.password, code: offForm.code });
                setOffForm({ open: false, password: '', code: '' });
                return tp('Two-step sign-in is off.');
              });
            }}>
              <input type="password" autoComplete="current-password" required value={offForm.password} onChange={(e) => setOffForm({ ...offForm, password: e.target.value })} className={input} aria-label={tp('Current password')} placeholder={tp('Current password')} />
              <input autoComplete="one-time-code" maxLength={9} required value={offForm.code} onChange={(e) => setOffForm({ ...offForm, code: e.target.value.toUpperCase().replace(/[^0-9A-Z-]/g, '') })} className={`${input} font-mono`} aria-label={tp('6-digit code or a recovery code')} placeholder={tp('6-digit code or a recovery code')} />
              <div className="flex gap-2">
                <button type="submit" disabled={busy === 'off'} className={`${btn} bg-rose-600 text-white`}>{tp('Turn off')}</button>
                <button type="button" className={`${btn} border border-slate-300 dark:border-slate-700`} onClick={() => setOffForm({ open: false, password: '', code: '' })}>{tp('Cancel')}</button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Devices */}
      <div className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2"><MonitorSmartphone className="w-4 h-4" aria-hidden="true" />{tp('Where you are signed in')}</h3>
          {others > 0 && (
            <button type="button" disabled={busy === 'others'} className={`${btn} border border-rose-200 text-rose-700 text-xs`}
              onClick={() => void run('others', async () => {
                const r = await post({ action: 'SIGN_OUT_OTHERS' });
                return tpv('{n} other devices were signed out.', { n: r.signedOut ?? 0 });
              })}>
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />{tp('Sign out all other devices')}
            </button>
          )}
        </div>
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.sessions.map((s) => (
            <li key={s.ref} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div>
                <p className="font-medium text-slate-900 dark:text-white">
                  {s.device}
                  {s.current && <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">{tp('This device')}</span>}
                </p>
                <p className="text-xs text-slate-500">{tpv('Signed in {when} · network {where}', { when: formatIndiaDate(s.signedInAt, { withTime: true }), where: s.location })}</p>
              </div>
              {!s.current && (
                <button type="button" disabled={busy === s.ref} className={`${btn} border border-slate-300 dark:border-slate-700 text-xs`}
                  onClick={() => void run(s.ref, async () => {
                    await post({ action: 'SIGN_OUT_SESSION', ref: s.ref });
                    return tp('That device was signed out.');
                  })}>
                  {tp('Sign out')}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      {/* Activity */}
      <div className={box}>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2"><History className="w-4 h-4" aria-hidden="true" />{tp('Recent sign-in activity')}</h3>
        {data.activity.length === 0 ? (
          <p className="text-xs text-slate-500">{tp('Nothing to show yet.')}</p>
        ) : (
          <ul className="space-y-1.5 text-xs">
            {data.activity.map((a, i) => (
              <li key={`${a.at}-${i}`} className="flex flex-wrap justify-between gap-2">
                <span className={a.outcome === 'SUCCESS' ? 'text-slate-700 dark:text-slate-300' : 'text-rose-700 dark:text-rose-400'}>{tp(ACTIVITY_LABEL[a.event] || 'Account activity')}</span>
                <span className="text-slate-500">{formatIndiaDate(a.at, { withTime: true })} · {a.location}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-slate-500">{tp('Something you don\'t recognise? Change your password, sign out other devices, and contact us from Help and complaints.')}</p>
      </div>
    </section>
  );
}
