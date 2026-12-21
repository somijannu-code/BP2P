'use client';
import { apiError } from '@/lib/client/api-error';
import { formatInrFromPaise, formatIndiaDate } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Lender "Payments due" panel (Phase 65E).
// Shows the lender's own pay-ins for loans they chose to fund (Model A) and lets them pay each one
// explicitly. RBI T+1: money must be disbursed to the borrower or returned by the day after it
// arrives, so there is no standing wallet balance. Sandbox payments are simulated.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { Landmark, Clock, CheckCircle2, RotateCcw, XCircle } from 'lucide-react';
import { getLenderCsrfHeaders } from './LenderComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface Payin {
  id: string;
  agreement_id: string;
  amount_paise: string;
  status: 'AWAITING_FUNDS' | 'RECEIVED' | 'ALLOCATED' | 'REFUNDED' | 'EXPIRED';
  source_account_masked: string | null;
  pay_by_date: string | null;
  must_clear_by: string | null;
  refunded_on: string | null;
  simulation_marker: string | null;
}

const day = (v: string | null) => (v ? formatIndiaDate(String(v).slice(0, 10)) || '—' : '—');
const rupees = (paise: string) => formatInrFromPaise(paise || '0');

const STATUS: Record<Payin['status'], { label: string; cls: string; icon: React.ReactNode }> = {
  AWAITING_FUNDS: { label: 'Payment due', cls: 'text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300', icon: <Clock className="w-3.5 h-3.5" /> },
  RECEIVED: { label: 'Received — awaiting disbursement', cls: 'text-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 dark:text-indigo-300', icon: <Landmark className="w-3.5 h-3.5" /> },
  ALLOCATED: { label: 'Disbursed to borrower', cls: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300', icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
  REFUNDED: { label: 'Returned to your bank account', cls: 'text-slate-700 bg-slate-100 dark:bg-slate-800 dark:text-slate-300', icon: <RotateCcw className="w-3.5 h-3.5" /> },
  EXPIRED: { label: 'Expired — not paid in time', cls: 'text-rose-700 bg-rose-50 dark:bg-rose-950/40 dark:text-rose-300', icon: <XCircle className="w-3.5 h-3.5" /> },
};

export function LenderPayinsPanel() {
  const { tp, tpv } = useI18n();
  const [payins, setPayins] = useState<Payin[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/lender/payins', { credentials: 'same-origin' })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok || !json.success) throw apiError(json, 'Could not load payments.');
        if (!cancelled) { setPayins(json.payins || []); setError(null); }
      })
      .catch((e: any) => { if (!cancelled) setError(friendlyErrorMessage(e, 'Could not load payments.')); });
    return () => { cancelled = true; };
  }, [version]);

  const pay = async (p: Payin) => {
    const ok = window.confirm(
      tpv("Pay {amount} from your verified bank account into the Lenders' Escrow Account for loan agreement {id}?", { amount: rupees(p.amount_paise), id: p.agreement_id }) +
        (p.simulation_marker ? '\n\n' + tp('Sandbox: this payment is simulated — no real money moves.') : '')
    );
    if (!ok) return;
    setBusy(p.id);
    try {
      const res = await fetch(`/api/v1/lender/payins/${p.id}/pay`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getLenderCsrfHeaders() },
        body: JSON.stringify({ idempotencyKey: `ui-payin-${p.id}-${Date.now()}` }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) setError(friendlyErrorMessage(json.error, 'Payment could not be completed. Please try again.'));
      reload();
    } finally {
      setBusy(null);
    }
  };

  if (payins === null && !error) return null;
  if (payins && payins.length === 0 && !error) return null;

  const due = (payins || []).filter((p) => p.status === 'AWAITING_FUNDS');
  const inEscrow = (payins || []).filter((p) => p.status === 'RECEIVED');
  const sum = (list: Payin[]) => list.reduce((a, p) => a + BigInt(p.amount_paise || '0'), 0n).toString();

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Landmark className="w-4 h-4 text-indigo-600" />
            {tp('Payments for loans you chose to fund')}
          </h2>
          <p className="text-xs text-slate-500 max-w-xl">
            {tp('Pay from your own verified bank account. The money goes to the borrower, or back to you, by the next day.')}
          </p>
        </div>
        <div className="text-right text-xs text-slate-600 dark:text-slate-400 space-y-0.5">
          <div>{tp('Due now:')} <span className="font-bold text-slate-900 dark:text-white">{rupees(sum(due))}</span></div>
          <div>{tp('In escrow:')} <span className="font-bold text-slate-900 dark:text-white">{rupees(sum(inEscrow))}</span></div>
        </div>
      </div>

      {error && <p className="text-xs text-rose-600" role="alert">{error}</p>}

      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        {(payins || []).slice(0, 10).map((p) => {
          const s = STATUS[p.status];
          return (
            <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">{tp('Agreement')} {p.agreement_id} · {rupees(p.amount_paise)}</div>
                <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded ${s.cls}`}>{s.icon}{tp(s.label)}</span>
                <p className="text-xs text-slate-500">
                  {p.status === 'AWAITING_FUNDS' && <>{tpv('Pay by {date}', { date: day(p.pay_by_date) })}</>}
                  {p.status === 'RECEIVED' && <>{tpv('From {account} · returned to you if not disbursed by {date}', { account: p.source_account_masked, date: day(p.must_clear_by) })}</>}
                  {p.status === 'REFUNDED' && <>{tpv('Returned on {date} to {account}', { date: day(p.refunded_on), account: p.source_account_masked })}</>}
                  {p.simulation_marker && <> · {tp('Sandbox (simulated)')}</>}
                </p>
              </div>
              {p.status === 'AWAITING_FUNDS' && (
                <button
                  type="button"
                  onClick={() => pay(p)}
                  disabled={busy !== null}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {busy === p.id ? 'Paying…' : `Pay ${rupees(p.amount_paise)}`}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
