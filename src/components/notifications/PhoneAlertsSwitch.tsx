'use client';
// Phase 94: the phone alerts switch in the notification settings. It is for the browser it is pressed on.
import React, { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { checkThisBrowser, pushSupported, switchOff, switchOn } from '@/lib/client/phone-alerts';
import { useI18n } from '@/lib/i18n/client';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

type State = 'LOADING' | 'NOT_SUPPORTED' | 'NOT_AVAILABLE' | 'BLOCKED' | 'ON' | 'OFF';

export function PhoneAlertsSwitch() {
  const { tp } = useI18n();
  const [state, setState] = useState<State>('LOADING');
  const [publicKey, setPublicKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async (): Promise<State> => {
      const r = await fetch('/api/v1/me/push', { credentials: 'same-origin', cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!j?.success || !j.available) return 'NOT_AVAILABLE';
      if (!pushSupported()) return 'NOT_SUPPORTED';
      if (live) setPublicKey(String(j.publicKey));
      if (Notification.permission === 'denied') return 'BLOCKED';
      return (await checkThisBrowser().catch(() => false)) ? 'ON' : 'OFF';
    })().then((s) => { if (live) setState(s); }, () => { if (live) setState('NOT_AVAILABLE'); });
    return () => { live = false; };
  }, []);

  const change = async () => {
    setBusy(true);
    setError(null);
    try {
      if (state === 'ON') { await switchOff(); setState('OFF'); }
      else setState((await switchOn(publicKey)) === 'ON' ? 'ON' : Notification.permission === 'denied' ? 'BLOCKED' : 'OFF');
    } catch (e) {
      setError(friendlyErrorMessage(e, 'We couldn’t change phone alerts. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const usable = state === 'ON' || state === 'OFF';
  const note: Record<State, string> = {
    LOADING: tp('Checking this device…'),
    NOT_AVAILABLE: tp('Phone alerts are not set up yet.'),
    NOT_SUPPORTED: tp('This browser can’t show alerts. On an iPhone, add Bankscart to your home screen first, then open it from there.'),
    BLOCKED: tp('Your browser is blocking alerts from Bankscart. Allow notifications for this site in the browser’s settings, then come back.'),
    ON: tp('On for this device. Turned off when you sign out.'),
    OFF: tp('Off for this device.'),
  };
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
      <div className="min-w-0">
        <p id="phone-alerts" className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white"><BellRing className="h-3.5 w-3.5 text-[var(--bkc-primary)]" aria-hidden="true" /> {tp('Phone alerts')}</p>
        <p className="mt-0.5 text-slate-600 dark:text-slate-400">{tp('A short alert when something new arrives in your notifications. It never shows names or amounts.')}</p>
        <p id="phone-alerts-state" role="status" className="mt-1 text-slate-600 dark:text-slate-400">{note[state]}</p>
        {error && <p role="alert" className="mt-1 text-rose-700 dark:text-rose-300">{error}</p>}
      </div>
      <button type="button" role="switch" aria-checked={state === 'ON'} aria-labelledby="phone-alerts" aria-describedby="phone-alerts-state" disabled={!usable || busy} onClick={change}
        className={`relative mt-0.5 h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:opacity-50 ${state === 'ON' ? 'bg-[var(--bkc-primary)]' : 'bg-slate-300 dark:bg-slate-600'}`}>
        <span aria-hidden="true" className={`absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${state === 'ON' ? 'translate-x-5' : ''}`} />
      </button>
    </div>
  );
}

/** In the portals: on each visit, ties this browser's alerts to the current sign-in (or stops them if it was somebody else's). */
export function PhoneAlertsKeeper() {
  useEffect(() => { void checkThisBrowser().catch(() => undefined); }, []);
  return null;
}
