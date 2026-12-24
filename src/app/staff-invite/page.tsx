'use client';

// Phase 92: where a staff set-up link opens (/staff-invite#token=...). New staff choose their own password and set
// up their authenticator; a colleague whose authenticator was reset proves their password and sets up a new one.
// The token is read from after the "#" (never sent in a URL) and removed from the address bar at once.

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { AuthenticatorKey } from '@/components/admin/AuthenticatorKey';
import { Button } from '@/components/ui/Button';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate } from '@/lib/ui/format';

interface Setup {
  purpose: 'NEW_STAFF' | 'AUTHENTICATOR_RESET';
  email: string; displayName: string | null; roleLabel: string; expiresAt: string; secret: string; otpauthUri: string;
}

const NOT_VALID = 'This link has expired or has already been used. Ask your administrator to send a new one.';
const field = 'mt-1 block w-full min-h-[44px] rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-3 py-2 text-sm text-[var(--bkc-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]';

async function post(body: Record<string, unknown>) {
  const res = await fetch('/api/v1/auth/staff-setup', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.success) {
    const e = new Error(typeof j.error === 'string' ? j.error : 'Something went wrong. Please try again.');
    (e as { code?: string }).code = j.code;
    throw e;
  }
  return j;
}

export default function StaffInvitePage() {
  const tokenRef = useRef('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [dead, setDead] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    tokenRef.current = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') || tokenRef.current;
    const t = tokenRef.current;
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
    let alive = true;
    Promise.resolve()
      .then(() => { if (!t) throw new Error(NOT_VALID); return post({ action: 'OPEN', token: t }); })
      .then((j) => { if (alive) setSetup(j as Setup); })
      .catch((e) => { if (alive) setDead(friendlyErrorMessage(e, NOT_VALID)); });
    return () => { alive = false; };
  }, []);

  const isNew = setup?.purpose === 'NEW_STAFF';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isNew && password !== again) { setError("The two passwords don't match."); return; }
    setBusy(true);
    try {
      await post({ action: 'COMPLETE', token: tokenRef.current, password, code });
      setPassword(''); setAgain(''); setCode('');
      setDone(true);
    } catch (err) {
      if ((err as { code?: string })?.code === 'LINK_NOT_VALID') setDead(friendlyErrorMessage(err));
      else setError(friendlyErrorMessage(err));
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen bg-[var(--bkc-canvas)] px-4 py-10">
      <div className="mx-auto w-full max-w-lg space-y-5">
        <Link href="/" aria-label="Bankscart home" className="inline-block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">
          <BankscartLogo variant="full" size="md" />
        </Link>
        <div className="space-y-5 rounded-2xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-5 shadow-[var(--bkc-shadow-sm)] sm:p-7">
          {done ? (
            <div role="status" className="space-y-3">
              <h1 className="text-xl font-bold text-[var(--bkc-ink)]">You&apos;re all set</h1>
              <p className="text-sm text-[var(--bkc-body)]">Sign in with {setup?.email}, your password and a code from your authenticator app.</p>
              <Link href="/login" className="inline-flex min-h-[44px] items-center rounded-xl bg-[var(--bkc-primary)] px-5 text-sm font-semibold text-white hover:bg-[var(--bkc-primary-hover)]">Go to sign in</Link>
            </div>
          ) : dead ? (
            <div role="alert" className="space-y-2">
              <h1 className="text-xl font-bold text-[var(--bkc-ink)]">This link doesn&apos;t work</h1>
              <p className="text-sm text-[var(--bkc-body)]">{dead}</p>
            </div>
          ) : !setup ? (
            <p role="status" className="text-sm text-[var(--bkc-muted)]">Checking your link…</p>
          ) : (
            <form onSubmit={submit} className="space-y-6">
              <div className="space-y-1">
                <h1 className="text-xl font-bold text-[var(--bkc-ink)]">{isNew ? 'Set up your staff account' : 'Set up a new authenticator'}</h1>
                <p className="text-sm text-[var(--bkc-body)]">
                  {isNew
                    ? <>Welcome{setup.displayName ? `, ${setup.displayName}` : ''}. You are joining as <strong>{setup.roleLabel}</strong> with <strong className="break-words">{setup.email}</strong>.</>
                    : <>For <strong className="break-words">{setup.email}</strong>. Your old authenticator no longer works.</>}
                </p>
                <p className="text-xs text-[var(--bkc-muted)]">This link works once, until {formatIndiaDate(setup.expiresAt, { withTime: true })}.</p>
              </div>

              <fieldset className="space-y-3">
                <legend className="text-sm font-semibold text-[var(--bkc-ink)]">1. {isNew ? 'Choose your password' : 'Confirm it is you'}</legend>
                <label className="block text-sm text-[var(--bkc-body)]">
                  {isNew ? 'New password' : 'Your current password'}
                  <input type="password" required minLength={isNew ? 12 : undefined} autoComplete={isNew ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
                </label>
                {isNew && (
                  <>
                    <label className="block text-sm text-[var(--bkc-body)]">
                      Type it again
                      <input type="password" required minLength={12} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={field} />
                    </label>
                    <p className="text-xs text-[var(--bkc-muted)]">At least 12 characters, with upper-case and lower-case letters and a number. Only you will know it.</p>
                  </>
                )}
              </fieldset>

              <fieldset className="space-y-3">
                <legend className="text-sm font-semibold text-[var(--bkc-ink)]">2. Set up your authenticator</legend>
                <AuthenticatorKey secret={setup.secret} otpauthUri={setup.otpauthUri} account={setup.email} />
                <label className="block text-sm text-[var(--bkc-body)]">
                  6-digit code
                  <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${field} max-w-[11rem] font-mono text-lg tracking-[0.3em]`} />
                </label>
              </fieldset>

              {error && <p role="alert" className="text-sm font-medium text-[var(--bkc-danger)]">{error}</p>}
              <Button type="submit" variant="brand" size="lg" isLoading={busy} disabled={busy || !password || code.length !== 6} className="w-full">
                {isNew ? 'Finish and activate my account' : 'Use this authenticator'}
              </Button>
            </form>
          )}
        </div>
        <p className="text-xs text-[var(--bkc-muted)]">Nobody at Bankscart will ask you for this link, your password or your code.</p>
      </div>
    </main>
  );
}
