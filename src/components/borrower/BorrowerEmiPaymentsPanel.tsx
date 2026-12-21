'use client';

// =============================================================================
// Borrower "Pay EMI" panel (Phase 65K).
// Lists the borrower's own instalments on disbursed loans and lets them pay the full outstanding
// amount of a due instalment, from their own verified bank account, into the Borrowers' Escrow
// Account. Also lists past repayments (received → paid out to lenders). Sandbox: simulated.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { statusLabel, formatInrFromPaise, formatIndiaDate } from '@/lib/ui/format';
import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Landmark } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { useI18n } from '@/lib/i18n/client';

interface Installment {
  id: string;
  agreement_id: string;
  agreement_number: string;
  installment_number: number;
  due_date: string;
  total_installment_paise: string;
  outstanding_total_paise: string;
  status: string;
}

interface Collection {
  id: string;
  agreement_id: string;
  installment_id: string;
  amount_paise: string;
  status: 'RECEIVED' | 'DISTRIBUTING' | 'DISTRIBUTED';
  source_account_masked: string;
  received_on: string;
  distributed_on: string | null;
  simulation_marker: string | null;
}

const rupees = (paise: string) => formatInrFromPaise(paise || '0');
const day = (v: string | null) => (v ? formatIndiaDate(String(v).slice(0, 10)) || '—' : '—');
const PAYABLE = new Set(['SCHEDULED', 'DUE', 'PARTIALLY_PAID', 'OVERDUE']);
const COLLECTION_LABEL: Record<Collection['status'], string> = {
  RECEIVED: 'Received in escrow',
  DISTRIBUTING: 'Being paid out to lenders',
  DISTRIBUTED: 'Paid out to lenders',
};

export function BorrowerEmiPaymentsPanel() {
  const { lang, tp, tpv } = useI18n();
  const [installments, setInstallments] = useState<Installment[] | null>(null);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch('/api/v1/borrower/repayments/installments', { credentials: 'same-origin' }).then((r) => r.json().then((j) => ({ ok: r.ok, j }))),
      fetch('/api/v1/borrower/repayments/collections', { credentials: 'same-origin' }).then((r) => r.json().then((j) => ({ ok: r.ok, j }))),
    ])
      .then(([inst, coll]) => {
        if (cancelled) return;
        if (!inst.ok || !inst.j.success) throw apiError(inst.j, 'Could not load your instalments.');
        setInstallments(inst.j.installments || []);
        setCollections(coll.ok && coll.j.success ? coll.j.collections || [] : []);
        setError(null);
      })
      .catch((e: any) => { if (!cancelled) setError(friendlyErrorMessage(e, 'Could not load your instalments.')); });
    return () => { cancelled = true; };
  }, [version]);

  const pay = async (i: Installment) => {
    const ok = window.confirm(
      tpv("Pay {amount} for EMI #{n} of loan {loan} from your verified bank account into the Borrowers' Escrow Account?", { amount: rupees(i.outstanding_total_paise), n: i.installment_number, loan: i.agreement_number }) +
        '\n\n' + tp('The amount is then paid out to your lenders.') +
        '\n\n' + tp('Sandbox: this payment is simulated — no real money moves.')
    );
    if (!ok) return;
    setBusy(i.id);
    setNotice(null);
    try {
      const res = await fetch('/api/v1/borrower/repayments/pay', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({ installmentId: i.id, idempotencyKey: `ui-emi-${i.id}-${crypto.randomUUID()}` }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.success) {
        setNotice(tpv('EMI #{n} paid ({amount}). Your lenders will be paid out from escrow.', { n: i.installment_number, amount: rupees(i.outstanding_total_paise) }));
        setError(null);
      } else {
        setError(j.error || 'Payment could not be completed.');
      }
      reload();
    } finally {
      setBusy(null);
    }
  };

  const nextDue = (installments || []).find((i) => PAYABLE.has(i.status) && BigInt(i.outstanding_total_paise || '0') > 0n);

  return (
    <div id="pay-emi" className="bg-white dark:bg-[#111827] border border-rule dark:border-slate-800 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-ink dark:text-white flex items-center gap-2">
            <Landmark className="w-5 h-5 text-brand-600" aria-hidden="true" /> {tp('Pay your EMI')}
          </h2>
          <p className="text-sm text-ink-muted mt-0.5 max-w-xl">
            {tp('Pay from your own verified bank account. The money reaches your lenders by the next day.')}
          </p>
        </div>
        {nextDue && (
          <button type="button" onClick={() => pay(nextDue)} disabled={busy !== null}
            className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-semibold text-sm">
            {busy === nextDue.id ? tp('Paying…') : tpv('Pay next EMI ({amount})', { amount: rupees(nextDue.outstanding_total_paise) })}
          </button>
        )}
      </div>

      {notice && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}

      {installments === null && !error ? (
        <p className="text-xs text-slate-500">{tp('Loading your instalments…')}</p>
      ) : installments && installments.length === 0 ? (
        <p className="text-xs text-slate-500">{tp('You have no disbursed loans with instalments yet.')}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-xs text-slate-500 border-b border-slate-100 dark:border-slate-800">
              <tr>
                <th className="py-2 px-3">{tp('Loan')}</th>
                <th className="py-2 px-3">{tp('EMI')}</th>
                <th className="py-2 px-3">{tp('Due date')}</th>
                <th className="py-2 px-3">{tp('Amount')}</th>
                <th className="py-2 px-3">{tp('Outstanding')}</th>
                <th className="py-2 px-3">{tp('Status')}</th>
                <th className="py-2 px-3 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(installments || []).map((i) => {
                const payable = PAYABLE.has(i.status) && BigInt(i.outstanding_total_paise || '0') > 0n;
                return (
                  <tr key={i.id}>
                    <td className="py-2 px-3 font-semibold">{i.agreement_number}</td>
                    <td className="py-2 px-3">#{i.installment_number}</td>
                    <td className="py-2 px-3">{day(i.due_date)}</td>
                    <td className="py-2 px-3">{rupees(i.total_installment_paise)}</td>
                    <td className="py-2 px-3">{rupees(i.outstanding_total_paise)}</td>
                    <td className="py-2 px-3">
                      <span className="inline-flex items-center gap-1">
                        {i.status === 'PAID' ? <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> : <Clock className="w-3.5 h-3.5 text-amber-600" />}
                        {statusLabel(i.status, lang)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      {payable && (
                        <button type="button" onClick={() => pay(i)} disabled={busy !== null}
                          className="px-2.5 py-1 rounded text-xs font-semibold bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-300 hover:bg-blue-100 disabled:opacity-50">
                          {busy === i.id ? 'Paying…' : 'Pay'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {collections.length > 0 && (
        <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-3">
          <h3 className="text-sm font-semibold text-ink dark:text-white">{tp('Your repayments')}</h3>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {collections.slice(0, 12).map((c) => (
              <li key={c.id} className="py-2 flex flex-wrap justify-between gap-2">
                <span>{rupees(c.amount_paise)} {tp('on')} {day(c.received_on)} {tp('from')} {c.source_account_masked}{c.simulation_marker && ` · ${tp('Sandbox (simulated)')}`}</span>
                <span className="font-semibold">{tp(COLLECTION_LABEL[c.status])}{c.distributed_on && ` (${day(c.distributed_on)})`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
