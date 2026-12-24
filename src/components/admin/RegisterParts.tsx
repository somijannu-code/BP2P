'use client';

// Phase 93: small pieces shared by the ongoing-check and register screens.

import React, { useCallback, useEffect, useState } from 'react';
import { AdminErrorState, AdminLoadingSkeleton } from './AdminComponents';
import { ReasonField, reasonOk } from './ReasonField';
import { StaffApiError, staffGet, staffPost } from './useStaffRole';
import { Button } from '@/components/ui/Button';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export function NeedsUpdate083() {
  return (
    <p className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-caution-soft)] p-3 text-sm text-[var(--bkc-caution)]">
      This needs a database update (migration 083). Until then it is not available.
    </p>
  );
}

const TONES = {
  ok: 'bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]', warn: 'bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]',
  bad: 'bg-[var(--bkc-danger-soft)] text-[var(--bkc-danger)]', plain: 'bg-[var(--bkc-surface-alt)] text-[var(--bkc-body)]',
};
export function Chip({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

/** Loads one staff API and keeps the last answer. `gate` is what to show instead of the page, if anything. */
export function useRegister<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden: boolean } | null>(null);
  const load = useCallback(() => {
    staffGet(url).then((d) => { setData(d); setError(null); }).catch((e) => setError({ msg: e.message, forbidden: e instanceof StaffApiError && e.forbidden }));
  }, [url]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  const gate = error ? <AdminErrorState title="Couldn't load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} /> : !data ? <AdminLoadingSkeleton /> : null;
  return { data, load, gate };
}

/** Sends a change and reports what happened. */
export function useAction(after: () => void) {
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (url: string, body: unknown, done: string): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    try {
      await staffPost(url, body);
      setNotice({ ok: true, text: done });
      return true;
    } catch (e) {
      setNotice({ ok: false, text: friendlyErrorMessage(e) });
      return false;
    } finally {
      setBusy(false);
      after();
    }
  };
  return { notice, busy, run };
}

export interface ReasonAction { label: string; danger?: boolean; run: (reason: string) => Promise<boolean> }
/** A typed reason, then one of a few choices. The text is kept if the server refuses. */
export function ReasonActions({ label, hint, busy, actions }: { label: string; hint?: string; busy: boolean; actions: ReasonAction[] }) {
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-2">
      <ReasonField label={label} hint={hint} value={reason} onChange={setReason} />
      <div className="flex flex-wrap gap-2">
        {actions.map((a, i) => (
          <Button key={a.label} size="sm" variant={a.danger ? 'destructive' : i === 0 ? 'primary' : 'outline'} disabled={busy || !reasonOk(reason)} onClick={async () => { if (await a.run(reason.trim())) setReason(''); }}>{a.label}</Button>
        ))}
      </div>
    </div>
  );
}
