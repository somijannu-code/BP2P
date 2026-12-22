'use client';
// Phase 84: "How your money is spread" on the lender analytics page — shares of outstanding principal by
// borrower, grade, purpose and payment status. Information only: no suggestions to lend or to pick loans.
import React, { useEffect, useState } from 'react';
import { PieChart } from 'lucide-react';
import { useI18n } from '@/lib/i18n/client';
import { formatInr, humanizeCode } from '@/lib/ui/format';
import type { Diversification, Slice } from '@/lib/lender/diversification';

const STATUS_LABEL: Record<string, string> = { ON_TIME: 'On time', OVERDUE: 'Behind on payments', NPA: 'Non-performing (over 90 days)' };

function Bars({ title, slices, label }: { title: string; slices: Slice[]; label: (k: string) => string }) {
  const { tp, tpv } = useI18n();
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-[var(--bkc-muted)]">{title}</h3>
      <ul className="space-y-1.5">
        {slices.slice(0, 6).map((s) => (
          <li key={s.key} className="text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-[var(--bkc-ink)]">{label(s.key)}</span>
              <span className="text-[var(--bkc-muted)]">{(s.shareBps / 100).toFixed(1)}% · {formatInr(Number(s.outstandingPaise) / 100)} · {s.loans === 1 ? tp('1 loan') : tpv('{n} loans', { n: s.loans })}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-[var(--bkc-canvas)]" aria-hidden="true">
              <div className="h-1.5 rounded-full bg-[var(--bkc-primary)]" style={{ width: `${Math.max(2, Math.min(100, s.shareBps / 100))}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function DiversificationPanel() {
  const { tp, tpv } = useI18n();
  const [d, setD] = useState<Diversification | null>(null);
  useEffect(() => {
    fetch('/api/v1/lender/portfolio', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setD(j?.success && j.diversification ? j.diversification : null))
      .catch(() => setD(null));
  }, []);
  if (!d) return null;
  return (
    <section className="bkc-card p-5 space-y-4" aria-labelledby="diversification-title">
      <div>
        <h2 id="diversification-title" className="text-sm font-bold text-[var(--bkc-ink)] flex items-center gap-2">
          <PieChart className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />{tp('How your money is spread')}
        </h2>
        <p className="text-xs text-[var(--bkc-muted)]">{tp('Shares of the principal still owed to you on active loans. For information only: you decide every loan yourself.')}</p>
      </div>
      {d.activeLoans === 0 ? (
        <p className="text-sm text-[var(--bkc-muted)]">{tp('No money is outstanding on active loans yet.')}</p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div><p className="text-xs text-[var(--bkc-muted)]">{tp('Active loans')}</p><p className="font-semibold text-[var(--bkc-ink)]">{d.activeLoans}</p></div>
            <div><p className="text-xs text-[var(--bkc-muted)]">{tp('Largest single borrower')}</p><p className="font-semibold text-[var(--bkc-ink)]">{(d.largestShareBps / 100).toFixed(1)}%</p></div>
            <div><p className="text-xs text-[var(--bkc-muted)]">{tp('Largest five borrowers')}</p><p className="font-semibold text-[var(--bkc-ink)]">{(d.top5ShareBps / 100).toFixed(1)}%</p></div>
          </div>
          {d.notes.length > 0 && (
            <ul className="space-y-1 rounded-lg bg-[var(--bkc-canvas)] px-3 py-2 text-xs text-[var(--bkc-ink)]">
              {d.notes.map((n, i) => (
                <li key={i}>
                  {n.code === 'SINGLE_BORROWER' ? tp('All of your outstanding money is with one borrower.')
                    : n.code === 'LARGEST_SHARE' ? tpv('{pct}% of your outstanding money is with one borrower.', { pct: n.pct })
                    : tpv('{pct}% of your outstanding money is in loans that are behind on payments.', { pct: n.pct })}
                </li>
              ))}
            </ul>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <Bars title={tp('By grade')} slices={d.byGrade} label={(k) => (k === 'NOT_GRADED' ? tp('Not graded') : humanizeCode(k))} />
            <Bars title={tp('By purpose')} slices={d.byPurpose} label={(k) => tp(humanizeCode(k))} />
            <Bars title={tp('By payment status')} slices={d.byStatus} label={(k) => tp(STATUS_LABEL[k] || humanizeCode(k))} />
          </div>
          <p className="text-xs text-[var(--bkc-muted)]">{tp('RBI limits still apply: at most ₹50,000 from you to any one borrower across all P2P platforms. Spreading money across loans does not remove the risk of losing principal.')}</p>
        </>
      )}
    </section>
  );
}
