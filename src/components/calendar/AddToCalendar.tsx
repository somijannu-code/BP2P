'use client';
// Phase 94: a plain download link for the calendar file, so phones offer to add the dates straight away.
import React from 'react';
import { CalendarPlus } from 'lucide-react';
import { useI18n } from '@/lib/i18n/client';
import { indiaDate } from '@/lib/time/india-date';

/** True when a due date (a calendar date, or a timestamp from the API) is today or later in India. */
export function isTodayOrLater(due: unknown): boolean {
  const day = typeof due === 'string' && due.length > 10 ? indiaDate(new Date(due)) : indiaDate(due);
  return day !== null && day >= (indiaDate(new Date()) as string);
}

export function AddToCalendar({ href, kind }: { href: string; kind: 'borrower' | 'lender' }) {
  const { tp } = useI18n();
  return (
    <a href={href} download
      title={kind === 'borrower' ? tp('Your EMI dates, with reminders 3 days before and on the day') : tp('Due dates, not guaranteed')}
      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-3 py-2 text-xs font-semibold text-[var(--bkc-ink)] hover:border-[var(--bkc-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
      <CalendarPlus className="h-4 w-4 text-[var(--bkc-primary)]" aria-hidden="true" />
      {kind === 'borrower' ? tp('Add EMI dates to my calendar') : tp('Add due dates to my calendar')}
    </a>
  );
}
