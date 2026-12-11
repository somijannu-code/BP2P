'use client';

// =============================================================================
// Phase 57.3: Unified Sign-In (email + password, then TOTP when MFA is enabled)
// Posts to /api/v1/auth/login (server-side rate limiting, lockout, audit).
// After sign-in the user is sent to their own portal, or to a validated ?next=
// path inside that portal (open-redirect safe via resolvePostLoginRedirect).
// =============================================================================

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { resolvePostLoginRedirect } from '@/lib/auth/portal-routing';
import { AlertTriangle, KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';

type Step = 'credentials' | 'mfa';

/** "asha@example.com" → "a•••@example.com" — shows which account is verifying without exposing it. */
function maskEmail(email: string): string {
  const e = email.trim();
  const at = e.lastIndexOf('@');
  if (at < 1) return 'your account';
  return `${e[0]}•••${e.slice(at)}`;
}

export default function LoginPage() {
  const [step, setStep] = useState<Step>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const nextRef = useRef<string | null>(null);
  const totpInputRef = useRef<HTMLInputElement>(null);

  // Already signed in? Go straight to the right portal.
  useEffect(() => {
    nextRef.current = new URLSearchParams(window.location.search).get('next');
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/v1/auth/session', { credentials: 'same-origin', cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          const target = resolvePostLoginRedirect(data?.session?.role, nextRef.current);
          if (!cancelled && data?.authenticated && target) {
            window.location.replace(target);
            return;
          }
        }
      } catch {
        // Network errors fall through to the sign-in form.
      }
      if (!cancelled) setCheckingSession(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (step === 'mfa') totpInputRef.current?.focus();
  }, [step]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(step === 'mfa' ? { totpCode: totpCode.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        const target = resolvePostLoginRedirect(data.user?.role, nextRef.current);
        if (!target) {
          setError('This account has no portal access. Please contact support.');
          return;
        }
        window.location.replace(target);
        return;
      }

      if (data.code === 'MFA_REQUIRED' || data.requiresMfa) {
        if (step === 'credentials') {
          setStep('mfa');
          return;
        }
        setError('The authentication code is incorrect or has expired. Enter the current 6-digit code.');
        setTotpCode('');
        return;
      }
      if (res.status === 429) {
        setError('Too many attempts. Wait a minute and try again.');
        return;
      }
      // Generic message: never reveal whether the email exists.
      setError('Email or password is incorrect.');
      if (step === 'mfa') {
        setStep('credentials');
        setTotpCode('');
      }
    } catch {
      setError('Unable to reach the sign-in service. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checkingSession) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0b1120]">
        <Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Checking session" />
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#0b1120] px-4 py-12">
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-6">
          <Link href="/" aria-label="Bankscart home">
            <BankscartLogo variant="full" size="lg" />
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-sm p-7">
          <div className="flex items-center gap-2 mb-1">
            {step === 'credentials' ? (
              <Lock className="w-4 h-4 text-brand-600" />
            ) : (
              <KeyRound className="w-4 h-4 text-brand-600" />
            )}
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {step === 'credentials' ? 'Sign in to Bankscart' : 'Two-step verification'}
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
            {step === 'credentials'
              ? 'Lenders, borrowers and staff sign in here.'
              : `Enter the 6-digit code from your authenticator app for ${maskEmail(email)}.`}
          </p>

          {error && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-800 dark:text-rose-200"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={submit} className="space-y-4" noValidate>
            {step === 'credentials' ? (
              <>
                <div>
                  <label htmlFor="email" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Email address
                  </label>
                  <input
                    id="email"
                    type="email"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
                <div>
                  <label htmlFor="password" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              </>
            ) : (
              <div>
                <label htmlFor="totp" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Authentication code
                </label>
                <input
                  id="totp"
                  ref={totpInputRef}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-center text-lg tracking-[0.5em] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting || (step === 'credentials' ? !email || !password : totpCode.length !== 6)
              }
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {step === 'credentials' ? 'Continue' : 'Verify and sign in'}
            </button>

            {step === 'mfa' && (
              <button
                type="button"
                onClick={() => {
                  setStep('credentials');
                  setTotpCode('');
                  setError(null);
                }}
                className="w-full text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
              >
                Use a different account
              </button>
            )}
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-2">
            <p>
              New to Bankscart?{' '}
              <Link href="/?role=PUBLIC&tab=onboarding_flow" className="font-semibold text-brand-600 hover:underline">
                Create an account
              </Link>
            </p>
            <p className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              Sandbox environment. No real money moves on this platform.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
