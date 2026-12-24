'use client';
// Phase 94: shared body of every error.tsx. Next.js logs the real error on the server under `digest`.
import React, { useEffect } from 'react';
import { reportScreenProblem } from '@/lib/monitoring/screen-problem';
import { langFromCookieHeader } from '@/lib/i18n';
import { PageProblem } from './PageProblem';

export function errorReference(error: unknown): string | null {
  const d = error && typeof error === 'object' ? (error as { digest?: unknown }).digest : null;
  return typeof d === 'string' && /^[A-Za-z0-9@_-]{1,40}$/.test(d) ? d : null;
}

export function RouteError({ error, retry, homeHref, homeLabel, inPortal, english = false }: {
  error: unknown; retry: () => void; homeHref?: string; homeLabel?: string; inPortal?: boolean; english?: boolean;
}) {
  // Tells operators that a page broke: the kind of error, the page and the script position. No message, no personal data.
  useEffect(() => { reportScreenProblem(error); }, [error]);
  const lang = english || typeof document === 'undefined' ? 'en' : langFromCookieHeader(document.cookie);
  return (
    <PageProblem
      lang={lang}
      title="This page didn’t load"
      body="Something went wrong on our side. Try again in a moment. If you were paying or sending a form, check your account first so you do not send it twice."
      reference={errorReference(error)}
      onRetry={() => retry()}
      homeHref={homeHref}
      homeLabel={homeLabel}
      inPortal={inPortal}
    />
  );
}
