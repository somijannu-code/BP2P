'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Phase 68: "Verify with DigiLocker and a selfie" — Deepvue's hosted journey.
// Hidden when online verification is not available for this account.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CircleDashed, Loader2, XCircle } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

type State = 'NOT_STARTED' | 'ACTION_NEEDED' | 'IN_PROGRESS' | 'UNDER_REVIEW' | 'COMPLETED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
interface RunView {
  runId: string | null;
  state: State;
  errorCode: string | null;
  checks: { key: string; label: string; status: string }[];
  continueUrl: string | null;
}

const COPY: Record<State, { title: string; body: string; action?: string }> = {
  NOT_STARTED: { title: 'Verify with DigiLocker and a selfie', body: 'About 2 minutes. You confirm your PAN, share your Aadhaar from DigiLocker, take a selfie and confirm your bank account on our verification partner Deepvue’s secure pages.', action: 'Start verification' },
  ACTION_NEEDED: { title: 'Finish your verification', body: 'You started but have not finished. Pick up where you left off.', action: 'Continue verification' },
  IN_PROGRESS: { title: 'Checking your details', body: 'This usually takes under a minute. This page updates by itself.' },
  UNDER_REVIEW: { title: 'Our team is reviewing your details', body: 'Something needs a person to look at it. We will let you know the outcome.' },
  COMPLETED: { title: 'Online verification finished', body: 'Thanks. Our team confirms the result before your account is fully verified.' },
  FAILED: { title: 'We could not verify your details', body: 'One of the checks did not pass. You can try again, or contact us from Help and complaints.', action: 'Try again' },
  EXPIRED: { title: 'Your verification link expired', body: 'Links last a day. Start again and finish in one go.', action: 'Start again' },
  CANCELLED: { title: 'Verification was cancelled', body: 'Start again when you are ready.', action: 'Start again' },
};

function CheckIcon({ status }: { status: string }) {
  const { tp } = useI18n();
  if (status === 'passed') return <CheckCircle2 className="h-4 w-4 text-credit" aria-label={tp('Passed')} />;
  if (status === 'failed') return <XCircle className="h-4 w-4 text-debit" aria-label={tp('Did not pass')} />;
  return <CircleDashed className="h-4 w-4 text-ink-muted" aria-label={tp('Not finished')} />;
}

export function IdentityWorkflowPanel() {
  const { tp } = useI18n();
  const [run, setRun] = useState<RunView | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRun = useCallback(
    () =>
      fetch('/api/v1/onboarding/identity-workflow', { credentials: 'same-origin', cache: 'no-store' }).then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (res.status === 409) return { hidden: true as const };
        if (!res.ok || !json.success) throw apiError(json, `HTTP ${res.status}`);
        return { run: json.run as RunView };
      }),
    []
  );

  const apply = useCallback((r: { hidden: true } | { run: RunView }) => {
    if ('hidden' in r) setHidden(true);
    else {
      setRun(r.run);
      setError(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const tick = () =>
      fetchRun()
        .then((r) => !cancelled && apply(r))
        .catch((e) => !cancelled && setError(friendlyErrorMessage(e, 'We could not load your verification status.')));
    tick();
    return () => {
      cancelled = true;
    };
  }, [fetchRun, apply]);

  useEffect(() => {
    if (run?.state !== 'IN_PROGRESS') return;
    let cancelled = false;
    const t = setTimeout(() => {
      fetchRun()
        .then((r) => !cancelled && apply(r))
        .catch(() => undefined);
    }, 5000);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [run, fetchRun, apply]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/onboarding/identity-workflow', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: '{}',
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 409) return setHidden(true);
      if (!res.ok || !json.success) throw apiError(json, `HTTP ${res.status}`);
      if (json.run?.continueUrl) {
        window.location.assign(json.run.continueUrl);
        return;
      }
      setRun(json.run);
    } catch (e) {
      setError(friendlyErrorMessage(e, 'We could not start verification. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (hidden) return null;
  const state: State = run?.state || 'NOT_STARTED';
  const copy = COPY[state];

  return (
    <section aria-labelledby="idv-title" className="rounded-xl border border-rule bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <h2 id="idv-title" className="text-base font-semibold text-ink dark:text-slate-100">{copy.title}</h2>
      <p className="mt-1 max-w-prose text-sm text-ink-muted dark:text-slate-400">{copy.body}</p>
      {run && run.checks.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {run.checks.map((c) => (
            <li key={c.key} className="flex items-center gap-2 text-sm text-ink-soft dark:text-slate-300">
              <CheckIcon status={c.status} />
              {c.label}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-sm text-debit" role="alert">{error}</p>}
      {copy.action && (
        <button
          type="button"
          onClick={start}
          disabled={busy || !run}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {busy ? 'Opening…' : copy.action}
        </button>
      )}
      {state === 'IN_PROGRESS' && <p className="mt-3 text-xs text-ink-muted" role="status">{tp('Checking…')}</p>}
    </section>
  );
}
