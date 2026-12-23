'use client';
// Phase 71: target of the sign-up verification email (/verify-email?token=...).
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { csrfHeaders } from '@/lib/client/csrf-headers';

type State = 'checking' | 'verified' | 'expired' | 'failed' | 'missing';

export default function VerifyEmailPage() {
  const [state, setState] = useState<State>('checking');
  const [message, setMessage] = useState<string>('');

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) {
      // Read from the URL after mount, so the first render shows "checking".
      Promise.resolve().then(() => setState('missing'));
      return;
    }
    fetch('/api/v1/onboarding/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.status === 410) {
          setState('expired');
          return;
        }
        if (!res.ok || !data.success) {
          setMessage(typeof data.error === 'string' ? data.error : '');
          setState('failed');
          return;
        }
        setState('verified');
      })
      .catch(() => setState('failed'));
  }, []);

  const copy: Record<State, { title: string; body: string }> = {
    checking: { title: 'Confirming your email…', body: 'This takes a moment.' },
    verified: { title: 'Email confirmed', body: 'Thanks. Sign in to continue setting up your account.' },
    expired: { title: 'This link has expired', body: 'Sign in and ask for a new verification email.' },
    failed: { title: "We couldn't confirm your email", body: message || 'The link may be incorrect or already used. Sign in and ask for a new one.' },
    missing: { title: 'Verification link incomplete', body: 'Open the full link from your email, or sign in and ask for a new one.' },
  };

  return (
    <main className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-paper dark:bg-slate-950">
      <div className="w-full max-w-md rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="pb-1">
          <Link href="/" aria-label="Bankscart home" className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <BankscartLogo variant="full" size="md" />
          </Link>
        </div>
        <h1 className="text-2xl font-semibold text-ink dark:text-white">{copy[state].title}</h1>
        <p className="text-sm text-ink-soft dark:text-slate-300" role="status">
          {copy[state].body}
        </p>
        {state !== 'checking' && (
          <Link href="/login" className="inline-block mt-2 px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700">
            Sign in
          </Link>
        )}
      </div>
    </main>
  );
}
