'use client';
import { useI18n } from '@/lib/i18n/client';

// Phase 73: every commitment as an order, from "committed" through pay-in to "paid out to the
// borrower" (or refunded / withdrawn), with the date of each step. Own commitments only.
import React, { useEffect, useState } from 'react';
import { humanizeCode, formatInr, formatIndiaDate } from '@/lib/ui/format';

const STEPS = ['committedOn', 'paidInOn', 'disbursedOn'] as const;
const STEP_LABEL: Record<(typeof STEPS)[number], string> = { committedOn: 'Committed', paidInOn: 'Money received', disbursedOn: 'Paid out' };

const TONE: Record<string, string> = {
  DISBURSED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300',
  PAID_IN: 'bg-sky-100 text-sky-800 dark:bg-sky-950/80 dark:text-sky-300',
  AWAITING_PAYIN: 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300',
  REFUNDED: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  WITHDRAWN: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function LenderOrdersTable() {
  const { tp, tpv } = useI18n();
  const [orders, setOrders] = useState<any[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/v1/lender/orders', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => (j?.success ? setOrders(j.orders) : setFailed(true)))
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <p className="text-sm text-ink-muted">{tp('Your orders could not be loaded right now.')}</p>;
  if (!orders) return <div className="h-24 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" aria-hidden="true" />;
  if (orders.length === 0) return null;

  return (
    <section aria-labelledby="orders-h" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-5 py-4 border-b border-rule dark:border-slate-800">
        <h2 id="orders-h" className="text-base font-semibold text-ink dark:text-white">{tp('Orders')}</h2>
        <p className="text-sm text-ink-muted">{tp('Where each commitment is: committed, your money received in escrow, then paid out to the borrower. If a loan does not go ahead, your money is refunded.')}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{tp('Your orders')}</caption>
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-ink-muted">
            <tr>
              <th className="px-4 py-3">{tp('Loan')}</th>
              <th className="px-4 py-3 text-right">{tp('Amount')}</th>
              <th className="px-4 py-3">{tp('Progress')}</th>
              <th className="px-4 py-3">{tp('Status')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {orders.map((o) => (
              <tr key={o.commitmentId}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-ink dark:text-white">{o.borrowerCode || tpv('Commitment {n}', { n: o.commitmentId })}</div>
                  <div className="text-xs text-ink-muted">
                    {[o.purpose && tp(humanizeCode(o.purpose)), o.interestRateBps !== null && `${(o.interestRateBps / 100).toFixed(2)}%`, o.tenureMonths && tpv('{n} months', { n: o.tenureMonths }), o.agreementNumber].filter(Boolean).join(' · ')}
                  </div>
                </td>
                <td className="px-4 py-3 text-right money">{formatInr(Number(o.amountPaise) / 100)}</td>
                <td className="px-4 py-3">
                  <ol className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {STEPS.map((k) => (
                      <li key={k} className={o.dates[k] ? 'text-ink dark:text-slate-200' : 'text-ink-muted'}>
                        <span aria-hidden="true">{o.dates[k] ? '●' : '○'}</span> {tp(STEP_LABEL[k])}{o.dates[k] ? ` ${formatIndiaDate(o.dates[k])}` : ''}
                      </li>
                    ))}
                    {o.dates.refundedOn && <li className="text-ink dark:text-slate-200">{tp('● Refunded')} {formatIndiaDate(o.dates.refundedOn)}</li>}
                    {o.dates.withdrawnOn && <li className="text-ink dark:text-slate-200">{tp('● Withdrawn')} {formatIndiaDate(o.dates.withdrawnOn)}</li>}
                  </ol>
                </td>
                <td className="px-4 py-3">
                  <span className={`inline-flex px-2 py-0.5 rounded-md text-xs font-semibold ${TONE[o.stage] || 'bg-brand-50 text-brand-800 dark:bg-brand-950/60 dark:text-brand-200'}`}>{o.stageLabel}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
