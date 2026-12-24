'use client';
// Phase 94: the lender's monthly statements, newest first, to download as a PDF or a spreadsheet file.
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Download } from 'lucide-react';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';
import { monthLabel } from '@/lib/time/month';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { formatIndiaDate, formatInrFromPaise } from '@/lib/ui/format';

interface Item { month: string; madeOn: string; receivedPaise: string; outstandingPaise: string }

export function MonthlyStatements() {
  const { tp, tpv, lang } = useI18n();
  const [items, setItems] = useState<Item[] | null>(null);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch('/api/v1/lender/monthly-statements', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw apiError(j, 'Couldn’t load your monthly statements. Please try again.');
        if (live) { setItems(j.statements); setReady(Boolean(j.ready)); }
      })
      .catch((e) => { if (live) setError(friendlyErrorMessage(e)); });
    return () => { live = false; };
  }, []);
  const link = 'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--bkc-rule-strong)] px-3 text-xs font-semibold text-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-soft)]';
  return (
    <section id="monthly" aria-labelledby="monthly-h" className="scroll-mt-24 space-y-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div>
        <h2 id="monthly-h" className="text-base font-semibold text-ink dark:text-white">{tp('Monthly statements')}</h2>
        <p className="text-sm text-ink-muted dark:text-slate-400">
          {tp('Made in the first days of each month for the month before. Each one stays as it was made.')}{' '}
          <Link href="/lender/settings" className="font-medium text-brand-700 hover:underline dark:text-brand-400">{tp('Choose whether we tell you')}</Link>
        </p>
      </div>
      {error ? <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
        : items === null ? <p role="status" className="text-sm text-ink-muted">{tp('Loading…')}</p>
        : !ready ? <p className="text-sm text-ink-muted">{tp('Monthly statements are not switched on yet. You can download a statement for any dates above.')}</p>
        : items.length === 0 ? <p className="text-sm text-ink-muted">{tp('No monthly statements yet. The first one appears after your first full month of lending.')}</p>
        : (
          <ul className="divide-y divide-rule dark:divide-slate-800">
            {items.map((s) => {
              const month = monthLabel(s.month, lang);
              return (
                <li key={s.month} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 text-sm">
                    <p className="font-semibold text-ink dark:text-white">{month}</p>
                    <p className="text-ink-muted dark:text-slate-400">{tpv('Received {got} · still owed {owed} on {date}', { got: formatInrFromPaise(s.receivedPaise), owed: formatInrFromPaise(s.outstandingPaise), date: formatIndiaDate(s.madeOn) })}</p>
                  </div>
                  <div className="flex gap-2">
                    {(['pdf', 'csv'] as const).map((f) => (
                      <a key={f} href={`/api/v1/lender/monthly-statements/${s.month}?format=${f}`} download className={link} aria-label={tpv('Download {month} as {format}', { month, format: f.toUpperCase() })}>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" /> {f.toUpperCase()}
                      </a>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}
