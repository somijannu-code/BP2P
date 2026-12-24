// Phase 94: one plain message for "page not found" and "something broke". No technical detail is ever shown; when the
// server gave the error a reference, it is shown so that support can find it.
import React from 'react';
import Link from 'next/link';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { translatePhrase, type Lang } from '@/lib/i18n';

export function PageProblem({ lang, title, body, reference, onRetry, homeHref = '/', homeLabel = 'Go to the home page', inPortal = false, signIn = false }: {
  lang: Lang; title: string; body: string; reference?: string | null; onRetry?: () => void; homeHref?: string; homeLabel?: string; inPortal?: boolean; /** Also offer the sign-in page. */ signIn?: boolean;
}) {
  const tp = (s: string) => translatePhrase(lang, s);
  const Outer = inPortal ? 'div' : 'main';
  return (
    <Outer id={inPortal ? undefined : 'main'} className={`mx-auto flex w-full max-w-xl flex-col justify-center gap-4 px-4 ${inPortal ? 'py-16' : 'min-h-screen py-10'}`}>
      {!inPortal && <p className="pb-4"><Link href="/" aria-label={tp('Bankscart home')} className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><BankscartLogo variant="full" size="md" /></Link></p>}
      <h1 className="text-3xl font-bold tracking-tight text-ink [text-wrap:balance] dark:text-white">{tp(title)}</h1>
      <p className="leading-relaxed text-ink-soft dark:text-slate-300">{tp(body)}</p>
      <div className="flex flex-wrap gap-3 pt-1">
        {onRetry && (
          <button type="button" onClick={onRetry} className="min-h-[44px] rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
            {tp('Try again')}
          </button>
        )}
        <Link href={homeHref} className={`inline-flex min-h-[44px] items-center rounded-xl px-5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 ${onRetry ? 'border border-rule bg-white text-ink hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100' : 'bg-brand-600 text-white hover:bg-brand-700'}`}>
          {tp(homeLabel)}
        </Link>
        {signIn && <Link href="/login" className="inline-flex min-h-[44px] items-center rounded-xl border border-rule bg-white px-5 text-sm font-semibold text-ink hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">{tp('Sign in')}</Link>}
        {!inPortal && <Link href="/help" className="inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-400">{tp('Help centre')}</Link>}
      </div>
      {reference && <p className="text-xs text-ink-muted dark:text-slate-400">{tp('Reference for support:')} <span className="font-mono">{reference}</span></p>}
    </Outer>
  );
}
