'use client';
// Phase 71: target of the password reset email (/reset-password?token=...), and the place to ask
// for a reset link. The link itself only ever arrives by email.
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { LanguageSwitch, useI18n } from '@/lib/i18n/client';

export default function ResetPasswordPage() {
  const { tp } = useI18n();
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('token');
    Promise.resolve().then(() => {
      setToken(t);
      setReady(true);
    });
  }, []);

  const post = async (body: Record<string, string>) => {
    const res = await fetch('/api/v1/auth/recovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(typeof data.error === 'string' ? data.error : tp('Something went wrong. Please try again.'));
    return data;
  };

  const requestLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const data = await post({ action: 'REQUEST', email: email.trim() });
      setNotice(data.message);
    } catch (err) {
      setError(errorTextInUiLang(err));
    } finally {
      setBusy(false);
    }
  };

  const setNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 12) {
      setError(tp('Use at least 12 characters.'));
      return;
    }
    if (password !== confirm) {
      setError(tp('The two passwords don\'t match.'));
      return;
    }
    setBusy(true);
    try {
      await post({ action: 'COMPLETE', recoveryToken: token || '', newPassword: password });
      setDone(true);
    } catch (err) {
      setError(errorTextInUiLang(err).replace(/^[A-Z_]+:\s*/, ''));
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm';

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-12 bg-paper dark:bg-[#0B0F19]">
      <div className="w-full max-w-md space-y-5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" aria-label={tp('Bankscart home')} className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <BankscartLogo variant="full" size="md" />
          </Link>
          <LanguageSwitch />
        </div>
        <div className="rounded-2xl border border-rule dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-4 shadow-sm">
        {!ready ? null : done ? (
          <>
            <h1 className="text-2xl font-semibold text-ink dark:text-white">{tp('Password changed')}</h1>
            <p className="text-sm text-ink-soft dark:text-slate-300">{tp('You\'ve been signed out everywhere. Sign in with your new password.')}</p>
            <Link href="/login" className="inline-block px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-semibold hover:bg-brand-700">
              {tp('Sign in')}
            </Link>
          </>
        ) : token ? (
          <form onSubmit={setNewPassword} className="space-y-3">
            <h1 className="text-2xl font-semibold text-ink dark:text-white">{tp('Choose a new password')}</h1>
            <label className="block text-sm text-ink dark:text-slate-200">
              {tp('New password')}
              <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} mt-1`} required />
            </label>
            <label className="block text-sm text-ink dark:text-slate-200">
              {tp('Type it again')}
              <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={`${input} mt-1`} required />
            </label>
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy} className="w-full px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-semibold disabled:opacity-50">
              {busy ? tp('Saving…') : tp('Change password')}
            </button>
          </form>
        ) : (
          <form onSubmit={requestLink} className="space-y-3">
            <h1 className="text-2xl font-semibold text-ink dark:text-white">{tp('Reset your password')}</h1>
            <p className="text-sm text-ink-soft dark:text-slate-300">{tp('Enter your account email. We\'ll email you a link to choose a new password.')}</p>
            <label className="block text-sm text-ink dark:text-slate-200">
              {tp('Email')}
              <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${input} mt-1`} required />
            </label>
            {notice && <p role="status" className="text-sm text-ink-soft dark:text-slate-300">{notice}</p>}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy} className="w-full px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-semibold disabled:opacity-50">
              {busy ? tp('Sending…') : tp('Email me a reset link')}
            </button>
            <Link href="/login" className="block text-center text-sm text-brand-700 dark:text-brand-300 underline">
              {tp('Back to sign in')}
            </Link>
          </form>
        )}
      </div>
      </div>
    </main>
  );
}
