'use client';
// Phase 72: DigiLocker returns the customer here (opened in its own tab). We finish the session on the
// server — single use, same login — and tell the customer to go back to their onboarding tab.
import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { csrfHeaders } from '@/lib/client/csrf-headers';

function Callback() {
  const params = useSearchParams();
  const [state, setState] = useState<{ done: boolean; ok: boolean; message: string; returnPath: string }>({
    done: false,
    ok: false,
    message: 'Finishing your DigiLocker check…',
    returnPath: '/',
  });
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    const ref = params.get('ref') || '';
    const code = params.get('code') || params.get('digilocker_code') || params.get('auth_code') || '';
    if (!ref || !code) {
      Promise.resolve().then(() =>
        setState({ done: true, ok: false, message: "DigiLocker didn't finish. Go back to your onboarding and try again.", returnPath: '/' })
      );
      return;
    }
    fetch('/api/v1/onboarding/digilocker/complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
      body: JSON.stringify({ state: ref, code }),
    })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        setState({
          done: true,
          ok: r.ok && j.success === true,
          message: j.message || j.error || "We couldn't complete this check right now. Our team will review your details instead.",
          returnPath: j.returnPath || '/',
        });
      })
      .catch(() =>
        setState({ done: true, ok: false, message: "We couldn't complete this check right now. Our team will review your details instead.", returnPath: '/' })
      );
  }, [params]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-paper dark:bg-slate-950 p-6">
      <div className="w-full max-w-md rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4" aria-live="polite">
        <BankscartLogo variant="full" size="md" />
        <h1 className="text-lg font-semibold text-ink dark:text-white">Aadhaar via DigiLocker</h1>
        <p className={`text-sm ${state.done && !state.ok ? 'text-ink-soft dark:text-slate-300' : 'text-ink dark:text-slate-200'}`}>{state.message}</p>
        {state.done && (
          <p className="text-sm text-ink-soft dark:text-slate-300">
            You can close this tab and go back to your onboarding. If you opened DigiLocker in this tab,{' '}
            <Link href={state.returnPath} className="font-semibold text-brand-700 dark:text-brand-300 underline">
              return to onboarding
            </Link>
            .
          </p>
        )}
      </div>
    </main>
  );
}

export default function DigiLockerCallbackPage() {
  return (
    <Suspense fallback={null}>
      <Callback />
    </Suspense>
  );
}
