'use client';

// Phase 95: small pieces the staff lists share, so every list reads the same.

import React from 'react';
import Link from 'next/link';
import { useStaff } from '@/components/admin/StaffContext';
import { canOpenAdminHref } from '@/lib/admin/page-access';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

export function Sub({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`text-xs text-[var(--bkc-muted)] ${className}`}>{children}</div>;
}

/** Links to a record. Roles that cannot open that screen see the same text without a link. */
export function RecordLink({ href, children, className = '' }: { href: string; children: React.ReactNode; className?: string }) {
  const staff = useStaff();
  if (staff && !canOpenAdminHref(href, staff)) return <span className={`font-semibold text-[var(--bkc-ink)] ${className}`}>{children}</span>;
  return (
    <Link href={href} className={`font-semibold text-[var(--bkc-primary)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)] ${className}`}>
      {children}
    </Link>
  );
}

/** An amount in paise, never wrapped. Zero is shown as ₹0, and a missing amount as a dash. */
export function Rupees({ paise, className = '' }: { paise: string | number | null | undefined; className?: string }) {
  return <span className={`whitespace-nowrap tabular-nums ${className}`}>{paise === null || paise === undefined ? '—' : formatInrFromPaise(paise, { always: true })}</span>;
}

export function When({ at, withTime = false }: { at: string | null | undefined; withTime?: boolean }) {
  return <span className="whitespace-nowrap">{formatIndiaDate(at, { withTime }) || '—'}</span>;
}

/** Long fingerprints: the start is enough to compare by eye; the whole value is in the tooltip and the export. */
export function Fingerprint({ value }: { value: string | null | undefined }) {
  return value ? <span className="whitespace-nowrap font-mono text-xs text-[var(--bkc-muted)]" title={value}>{value.slice(0, 12)}…</span> : <span>—</span>;
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{children}</p>;
}

export function Feedback({ notice }: { notice: { ok: boolean; text: string } | null }) {
  if (!notice) return null;
  return (
    <p role={notice.ok ? 'status' : 'alert'} className={`rounded-xl border p-3 text-sm ${notice.ok
      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
      : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'}`}>{notice.text}</p>
  );
}
