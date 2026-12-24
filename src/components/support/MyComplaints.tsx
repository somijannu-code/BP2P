'use client';

// Phase 91: the customer's own complaints, on both support pages and in the complaint window: where each one is, by when
// we must resolve it, the messages, replying, reopening and saying whether they are satisfied.

import React, { useCallback, useEffect, useState } from 'react';
import { daysBetween } from '@/lib/compliance/complaint-deadlines';
import { useI18n } from '@/lib/i18n/client';
import { formatIndiaDate } from '@/lib/ui/format';
import { GrievanceThread, useComplaintStatusWord } from '@/components/grievance/GrievanceThread';
import { Bubble } from './CaseBits';

interface Ticket {
  id: string; ticket_number: string; subject: string; description: string; status: string; created_at: string; resolution_due_at: string | null; resolved_at: string | null;
  resolution_summary: string | null; customer_satisfied: boolean | null; can_reopen: boolean; reopen_until: string | null; is_open: boolean;
}
/** `reloadKey`: change it to load the list again (for example after a new complaint is sent). */
export function MyComplaints({ reloadKey = 0 }: { reloadKey?: number }) {
  const { tp, tpv } = useI18n();
  const word = useComplaintStatusWord();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    fetch('/api/v1/compliance/grievances', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => { const j = await r.json(); if (!r.ok || !j.success) throw new Error('failed'); setTickets(j.tickets || []); setFailed(false); })
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load, reloadKey]);
  if (failed) return <p role="alert" className="text-sm text-[var(--bkc-danger)]">{tp("We couldn't load your complaints.")} <button type="button" onClick={load} className="font-semibold underline">{tp('Try again')}</button></p>;
  if (!tickets) return <p className="text-sm text-[var(--bkc-muted)]">{tp('Loading…')}</p>;
  if (tickets.length === 0) return <p className="text-sm text-[var(--bkc-muted)]">{tp("You haven't raised any requests.")}</p>;
  const left = (t: Ticket) => {
    if (!t.is_open || !t.resolution_due_at) return null;
    const n = daysBetween(new Date(), t.resolution_due_at);
    return n < 0 ? tp('This is later than the 30 days allowed. We are sorry.') : tpv('We must resolve it by {date}.', { date: formatIndiaDate(t.resolution_due_at) });
  };
  return (
    <ul className="space-y-3">
      {tickets.map((t) => (
        <li key={t.id} className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)]">
          <button type="button" aria-expanded={open === t.id} onClick={() => setOpen(open === t.id ? null : t.id)} className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--bkc-primary)]">
            <span className="min-w-0 flex-1 basis-48">
              <span className="block break-words text-sm font-semibold text-[var(--bkc-ink)]">{t.subject}</span>
              <span className="block text-xs text-[var(--bkc-muted)]">{tp('Ref.')} {t.ticket_number} · {formatIndiaDate(t.created_at)}</span>
              {left(t) && <span className="block text-xs text-[var(--bkc-muted)]">{left(t)}</span>}
            </span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${t.is_open ? 'bg-[var(--bkc-caution-soft)] text-[var(--bkc-caution)]' : 'bg-[var(--bkc-credit-soft)] text-[var(--bkc-credit)]'}`}>{word(t.status)}</span>
          </button>
          {open === t.id && (
            <div className="space-y-2 border-t border-[var(--bkc-rule)] p-4">
              <ol><Bubble mine who={tp('You')} at={formatIndiaDate(t.created_at, { withTime: true })}><p className="mt-1 whitespace-pre-wrap break-words text-[var(--bkc-ink)]">{t.description}</p></Bubble></ol>
              <GrievanceThread ticketId={t.id} status={t.status} mode="customer" resolutionSummary={t.resolution_summary} onChanged={load}
                customer={{ satisfied: t.customer_satisfied, canReopen: t.can_reopen, reopenUntil: t.reopen_until }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
