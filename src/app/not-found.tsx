import React from 'react';
import Link from 'next/link';
import { BankscartLogo } from '@/components/brand/BankscartLogo';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[var(--bkc-bg,#f5f8fc)] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[var(--bkc-rule,#dce5f0)] bg-[var(--bkc-surface,#ffffff)] p-6 sm:p-8 text-center shadow-sm space-y-5">
        <div className="flex justify-center">
          <BankscartLogo variant="full" size="md" />
        </div>
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[var(--bkc-muted,#52657d)]">
            Page not found
          </div>
          <h1 className="text-xl font-bold text-[var(--bkc-ink,#0b2545)]">
            We couldn&apos;t find that page
          </h1>
          <p className="text-sm text-[var(--bkc-muted,#52657d)]">
            The link may be old or mistyped. You can go back to the home page, sign in, or visit the Help centre.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="px-4 py-2.5 rounded-xl bg-[var(--bkc-primary,#0b5d7a)] text-white text-sm font-semibold hover:opacity-95"
          >
            Go home
          </Link>
          <Link
            href="/login"
            className="px-4 py-2.5 rounded-xl border border-[var(--bkc-rule,#dce5f0)] text-sm font-semibold text-[var(--bkc-ink,#0b2545)] hover:bg-slate-50"
          >
            Sign in
          </Link>
          <Link
            href="/help"
            className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[var(--bkc-primary,#0b5d7a)] hover:underline"
          >
            Help centre
          </Link>
        </div>
      </div>
    </div>
  );
}
