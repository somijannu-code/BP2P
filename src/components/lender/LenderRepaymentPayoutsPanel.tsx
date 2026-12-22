'use client';
import { apiError } from '@/lib/client/api-error';
import { formatInrFromPaise, formatIndiaDate } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Lender "Repayments received" panel (Phase 65K).
// The lender's own shares of borrower repayments, paid from the Borrowers' Escrow Account to the
// lender's verified bank account (masked). Sandbox: simulated.
// =============================================================================

import React, { useEffect, useState } from 'react';
import { Banknote } from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface Payout {
  id: string;
  amount_paise: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'UNKNOWN';
  paid_on: string | null;
  beneficiary_account_masked: string | null;
  utr_number: string | null;
  agreement_number: string;
  installment_number: number;
  received_on: string;
  simulation_marker: string | null;
}

const rupees = (paise: string) => formatInrFromPaise(paise || '0');
const day = (v: string | null) => (v ? formatIndiaDate(String(v).slice(0, 10)) || '—' : '—');
const LABEL: Record<Payout['status'], { text: string; cls: string }> = {
  PAID: { text: 'Paid to your bank', cls: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300' },
  PENDING: { text: 'Payout pending', cls: 'text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300' },
  UNKNOWN: { text: 'Awaiting bank confirmation', cls: 'text-[var(--bkc-primary)] bg-indigo-50 dark:bg-indigo-950/40 dark:text-indigo-300' },
  FAILED: { text: 'Payout failed — operations notified', cls: 'text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300' },
};

export function LenderRepaymentPayoutsPanel() {
  const { tp, tpv } = useI18n();
  const [payouts, setPayouts] = useState<Payout[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/lender/repayment-payouts', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) throw apiError(json, 'Could not load repayments received.');
        if (!cancelled) { setPayouts(json.payouts || []); setError(null); }
      })
      .catch((e: any) => { if (!cancelled) setError(friendlyErrorMessage(e, 'Could not load repayments received.')); });
    return () => { cancelled = true; };
  }, []);

  const paid = (payouts || []).filter((p) => p.status === 'PAID').reduce((a, p) => a + BigInt(p.amount_paise || '0'), 0n).toString();

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Banknote className="w-4 h-4 text-emerald-600" /> {tp('Repayments received')}
          </h2>
          <p className="text-xs text-slate-500 max-w-xl">
            {tp("Your share of each borrower repayment, paid from the Borrowers' Escrow Account to your verified bank account.")}
          </p>
        </div>
        <div className="text-xs text-slate-600 dark:text-slate-400">{tp('Paid to you:')} <span className="font-bold text-slate-900 dark:text-white">{rupees(paid)}</span></div>
      </div>
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      {payouts === null && !error ? (
        <p className="text-xs text-slate-500">{tp('Loading…')}</p>
      ) : payouts && payouts.length === 0 ? (
        <p className="text-xs text-slate-500">{tp('No repayments received yet.')}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {(payouts || []).slice(0, 20).map((p) => (
            <li key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">{p.agreement_number} {tp('· EMI #')}{p.installment_number} · {rupees(p.amount_paise)}</div>
                <p className="text-xs text-slate-500">
                  {tp('Borrower paid')} {day(p.received_on)}
                  {p.status === 'PAID' && <> · {tpv('paid {date} to {account}', { date: day(p.paid_on), account: p.beneficiary_account_masked })}</>}
                  {p.simulation_marker && <> · {tp('Sandbox (simulated)')}</>}
                </p>
              </div>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded ${LABEL[p.status].cls}`}>{tp(LABEL[p.status].text)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
