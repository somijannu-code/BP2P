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
import { WelcomeIllustration } from '@/components/ui/Illustrations';
import { Toast } from '@/components/ui/Toast';
import { resolvePostLoginRedirect } from '@/lib/auth/portal-routing';
import { CUSTOMER_SIGN_IN_MESSAGE } from '@/lib/compliance/account-block-policy';
import { LanguageSwitch, useI18n } from '@/lib/i18n/client';
import { KeyRound, Loader2, Lock, ShieldCheck } from 'lucide-react';

type Step = 'credentials' | 'mfa';

/** "asha@example.com" → "a•••@example.com" — shows which account is verifying without exposing it. */
function maskEmail(email: string, fallback: string): string {
  const e = email.trim();
  const at = e.lastIndexOf('@');
  if (at < 1) return fallback;
  return `${e[0]}•••${e.slice(at)}`;
}

export default function LoginPage() {
  const { tp, tpv } = useI18n();
  const [step, setStep] = useState<Step>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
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
          ...(step === 'mfa'
            ? useRecovery
              ? { recoveryCode: recoveryCode.trim() }
              : { totpCode: totpCode.trim() }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        const target = resolvePostLoginRedirect(data.user?.role, nextRef.current);
        if (!target) {
          setError(tp('This account has no portal access. Please contact support.'));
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
        setError(useRecovery
          ? tp('That recovery code is invalid or has already been used.')
          : tp('The authentication code is incorrect or has expired. Enter the current 6-digit code.'));
        if (useRecovery) setRecoveryCode('');
        else setTotpCode('');
        return;
      }
      // Phase 92: only reached after the right password (and code), so it reveals nothing to anyone else.
      if (data.code === 'ACCOUNT_ACCESS_PAUSED') {
        setError(tp(CUSTOMER_SIGN_IN_MESSAGE));
        setStep('credentials');
        setPassword('');
        setTotpCode('');
        return;
      }
      if (data.code === 'STAFF_AUTHENTICATOR_REQUIRED') {
        setError(data.error);
        return;
      }
      if (res.status === 429) {
        setError(tp('Too many attempts. Wait a minute and try again.'));
        return;
      }
      // Generic message: never reveal whether the email exists.
      setError(tp('Email or password is incorrect.'));
      if (step === 'mfa') {
        setStep('credentials');
        setTotpCode('');
      }
    } catch {
      setError(tp('Unable to reach the sign-in service. Check your connection and try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (checkingSession) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-paper dark:bg-[#0B0F19]">
        <Loader2 className="w-5 h-5 animate-spin text-brand-600" aria-label={tp('Checking session')} />
      </main>
    );
  }

  return (
    <main className="relative min-h-screen flex items-center justify-center bg-[var(--bkc-canvas)] px-3 sm:px-4 py-8 sm:py-12 overflow-x-clip overflow-y-auto">
      <div className="pointer-events-none absolute inset-0 ledger-grid-bg opacity-60 [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_78%)]" aria-hidden="true" />
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-80 w-[36rem] max-w-full rounded-full bg-[var(--bkc-primary)]/12 blur-3xl" aria-hidden="true" />

      <div className="relative w-full max-w-md space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/" aria-label={tp('Bankscart home')} className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">
            <BankscartLogo variant="full" size="md" />
          </Link>
          <LanguageSwitch />
        </div>

        <div className="rounded-[20px] border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] shadow-[var(--bkc-shadow-lg)] overflow-hidden">
          <div className="h-1.5" style={{ background: 'var(--bkc-primary-gradient)' }} aria-hidden="true" />
          <div className="p-5 sm:p-8">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)] flex items-center justify-center shrink-0">
                  {step === 'credentials' ? (
                    <Lock className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                  )}
                </div>
                <h1 className="text-xl font-bold text-[var(--bkc-ink)] tracking-tight truncate">
                  {step === 'credentials' ? tp('Sign in to Bankscart') : tp('Two-step verification')}
                </h1>
              </div>
              <WelcomeIllustration size={52} className="hidden sm:block shrink-0" />
            </div>
            <p className="text-xs text-[var(--bkc-muted)] mb-6">
              {step === 'credentials'
                ? tp('Lenders, borrowers and staff sign in here.')
                : useRecovery
                  ? tpv('Enter one of your single-use recovery codes for {email}.', { email: maskEmail(email, tp('your account')) })
                  : tpv('Enter the 6-digit code from your authenticator app for {email}.', { email: maskEmail(email, tp('your account')) })}
            </p>

            {error && (
              <Toast tone="error" message={error} className="mb-4 text-xs" />
            )}

            <form onSubmit={submit} className="space-y-4" noValidate>
              {step === 'credentials' ? (
                <>
                  <div>
                    <label htmlFor="email" className="block text-xs font-semibold text-ink dark:text-slate-300 mb-1.5">
                      {tp('Email address')}
                    </label>
                    <input
                      id="email"
                      type="email"
                      autoComplete="username"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-xl border border-rule dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 min-h-[44px] text-sm text-ink dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-shadow"
                    />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label htmlFor="password" className="block text-xs font-semibold text-ink dark:text-slate-300">
                        {tp('Password')}
                      </label>
                      <Link
                        href="/reset-password"
                        className="text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        {tp('Forgot password?')}
                      </Link>
                    </div>
                    <input
                      id="password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-rule dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 min-h-[44px] text-sm text-ink dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500 transition-shadow"
                    />
                  </div>
                </>
              ) : useRecovery ? (
                <div>
                  <label htmlFor="recoveryCode" className="block text-xs font-semibold text-ink dark:text-slate-300 mb-1.5">
                    {tp('Recovery code')}
                  </label>
                  <input
                    id="recoveryCode"
                    type="text"
                    autoComplete="one-time-code"
                    placeholder="XXXX-XXXX"
                    maxLength={9}
                    required
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 9))}
                    className="w-full rounded-xl border border-rule dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 min-h-[44px] text-center text-base tracking-[0.2em] font-mono text-ink dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="totp" className="block text-xs font-semibold text-ink dark:text-slate-300 mb-1.5">
                    {tp('Authentication code')}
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
                    className="w-full rounded-xl border border-rule dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 min-h-[44px] text-center text-lg tracking-[0.5em] font-mono text-ink dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={
                  submitting || (step === 'credentials'
                    ? !email || !password
                    : useRecovery
                      ? recoveryCode.replace(/[^A-Z0-9]/g, '').length !== 8
                      : totpCode.length !== 6)
                }
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bkc-btn-gradient disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2.5 min-h-[46px] text-sm font-semibold text-white cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {step === 'credentials' ? tp('Continue') : tp('Verify and sign in')}
              </button>

              {step === 'mfa' && (
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      setUseRecovery((v) => !v);
                      setTotpCode('');
                      setRecoveryCode('');
                      setError(null);
                    }}
                    className="w-full min-h-[36px] text-xs font-semibold text-brand-700 dark:text-brand-400 hover:underline cursor-pointer rounded-lg"
                  >
                    {useRecovery ? tp('Use authenticator app code instead') : tp('Use a recovery code instead')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStep('credentials');
                      setUseRecovery(false);
                      setTotpCode('');
                      setRecoveryCode('');
                      setError(null);
                    }}
                    className="w-full min-h-[36px] text-xs font-semibold text-[var(--bkc-muted)] hover:text-ink dark:hover:text-slate-300 cursor-pointer rounded-lg"
                  >
                    {tp('Use a different account')}
                  </button>
                </div>
              )}
            </form>

            <div className="mt-6 pt-5 border-t border-rule/80 dark:border-slate-800 text-xs text-[var(--bkc-muted)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {tp('New to Bankscart?')}{' '}
                  <Link href="/?tab=onboarding_flow" className="font-semibold text-brand-700 dark:text-brand-400 hover:underline rounded">
                    {tp('Create an account')}
                  </Link>
                </span>
                <Link href="/" className="font-semibold text-ink-soft dark:text-slate-300 hover:text-ink dark:hover:text-white hover:underline rounded">
                  {tp('Overview')}
                </Link>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link href="/help" className="font-medium text-brand-700 dark:text-brand-400 hover:underline rounded">
                  {tp('Help centre')}
                </Link>
                <span aria-hidden="true">·</span>
                <Link href="/portfolio-performance" className="font-medium text-brand-700 dark:text-brand-400 hover:underline rounded">
                  {tp('Portfolio performance')}
                </Link>
              </div>
              <p className="flex items-start gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-credit dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{tp('Sandbox environment. No real money moves on this platform.')}</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
