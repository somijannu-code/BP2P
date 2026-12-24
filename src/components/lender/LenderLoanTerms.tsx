'use client';
// Phase 94: what a lender must know about a loan's terms before choosing it (RBI NBFC-P2P Directions, 2025,
// para 40(1)(ii)): rate, length, how repayment works, fees, tax, and that nothing is assured. Shown on the listing page
// and again just before the lender agrees.
import React from 'react';
import { ScrollText } from 'lucide-react';
import { LegalPhrase, useI18n } from '@/lib/i18n/client';
import { formatInrFromPaise } from '@/lib/ui/format';
import { onTimeSchedule } from '@/lib/lender/on-time-schedule';

function Term({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[9.5rem_1fr] sm:gap-4">
      <dt className="text-ink-muted dark:text-slate-400">{label}</dt>
      <dd className="text-ink dark:text-slate-100">{children}</dd>
    </div>
  );
}

export function LenderLoanTerms({ interestRateBps, tenureMonths, plain = false }: { interestRateBps: number; tenureMonths: number; /** No card around it (inside a dialog). */ plain?: boolean }) {
  const { tp, tpv } = useI18n();
  const id = plain ? 'loan-terms-confirm' : 'loan-terms';
  if (!(interestRateBps > 0) || !(tenureMonths > 0)) return null;
  return (
    <section aria-labelledby={id} className={plain ? 'space-y-2 text-sm' : 'space-y-3 rounded-xl border border-slate-200 bg-white p-6 text-sm dark:border-slate-800 dark:bg-slate-900'}>
      <h2 id={id} className={plain ? 'font-semibold text-ink dark:text-white' : 'flex items-center gap-2 text-lg font-semibold text-ink dark:text-white'}>
        {!plain && <ScrollText className="h-5 w-5 text-brand-600" aria-hidden="true" />}
        {tp('The terms if you lend')}
      </h2>
      <dl className="divide-y divide-rule dark:divide-slate-800">
        <Term label={tp('Interest rate')}>{tpv('{rate}% a year, on the amount still owed', { rate: (interestRateBps / 100).toFixed(2) })}</Term>
        <Term label={tp('Length')}>{tpv('{n} months. You cannot take your money out early.', { n: tenureMonths })}</Term>
        <Term label={tp('How you are repaid')}>{tp('The borrower pays one EMI a month. Each EMI is shared between the lenders by how much each one lent, and your share goes to your bank account.')}</Term>
        <Term label={tp('Fees to you')}>{tp('None today. Your share of each repayment is passed on in full.')}</Term>
        <Term label={tp('Tax')}>{tp('The interest you receive is taxable income. It is not decided yet whether tax will be deducted before it reaches you (TDS). This is not tax advice.')}</Term>
        <Term label={tp('Not assured')}><LegalPhrase text={'Repayment and interest are not assured. If the borrower does not pay, you can lose some or all of the money you lent.'} /></Term>
      </dl>
    </section>
  );
}

/** The contract's own repayment schedule for the amount typed. Not a forecast. */
export function OnTimeRepaymentSchedule({ amountRupees, interestRateBps, tenureMonths }: { amountRupees: number; interestRateBps: number; tenureMonths: number }) {
  const { tp, tpv } = useI18n();
  const paise = Number.isFinite(amountRupees) && amountRupees > 0 ? BigInt(Math.round(amountRupees * 100)) : 0n;
  const s = onTimeSchedule(paise, interestRateBps, tenureMonths);
  if (!s) return null;
  const inr = (v: bigint) => formatInrFromPaise(v, { always: true });
  return (
    <section aria-labelledby="on-time-h" className="space-y-3 rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] p-4">
      <div>
        <h3 id="on-time-h" className="font-semibold text-[var(--bkc-ink)]">{tp('Repayment schedule if every EMI is paid on time')}</h3>
        <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{tp('If the borrower pays everything on time; not assured.')}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        {[[tp('You lend'), inr(paise)], [tp('Your share of each EMI'), inr(s.emiPaise)], [tp('Interest over the whole loan'), inr(s.totalInterestPaise)], [tp('Total, with your money back'), inr(s.totalPaise)]].map(([k, v]) => (
          <div key={k}><dt className="text-xs text-[var(--bkc-muted)]">{k}</dt><dd className="bkc-money font-semibold text-[var(--bkc-ink)]">{v}</dd></div>
        ))}
      </dl>
      <details className="text-xs">
        <summary className="cursor-pointer py-1 font-semibold text-[var(--bkc-primary)]">{tpv('See all {n} months', { n: s.rows.length })}</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-[var(--bkc-rule)]" tabIndex={0} role="region" aria-label={tp('Month by month')}>
          <table className="w-full text-right">
            <thead className="sticky top-0 bg-[var(--bkc-canvas)] text-[var(--bkc-muted)]">
              <tr><th scope="col" className="px-2 py-2 text-left">{tp('Month')}</th><th scope="col" className="px-2 py-2">{tp('Principal')}</th><th scope="col" className="px-2 py-2">{tp('Interest')}</th><th scope="col" className="px-2 py-2">{tp('Total')}</th></tr>
            </thead>
            <tbody className="divide-y divide-[var(--bkc-rule)] text-[var(--bkc-ink)]">
              {s.rows.map((r) => (
                <tr key={r.month}><td className="px-2 py-1.5 text-left">{r.month}</td><td className="px-2 py-1.5">{inr(r.principalPaise)}</td><td className="px-2 py-1.5">{inr(r.interestPaise)}</td><td className="px-2 py-1.5 font-medium">{inr(r.totalPaise)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="text-xs text-[var(--bkc-muted)]">{tp('Worked out the same way as the loan agreement. Your exact share can differ by a few paise.')}</p>
    </section>
  );
}
