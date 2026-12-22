'use client';

// =============================================================================
// Borrower "Pay EMI" panel (Phase 65K, upgraded with sandbox UPI checkout sheet).
// Lists the borrower's own instalments on disbursed loans and lets them pay
// through a friendly UPI / UPI ID / Net banking checkout sheet ("Sandbox: no
// real payment"), with a success receipt and PDF statement download link.
// =============================================================================

import { apiError } from '@/lib/client/api-error';
import { statusLabel, formatInrFromPaise, formatIndiaDate } from '@/lib/ui/format';
import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Landmark,
  Smartphone,
  AtSign,
  ShieldAlert,
  Download,
  ChevronRight,
} from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { useI18n } from '@/lib/i18n/client';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Amount } from '@/components/ui/Amount';
import { Button } from '@/components/ui/Button';
import { SuccessIllustration } from '@/components/ui/Illustrations';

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

type PayMethod = 'upi_app' | 'upi_id' | 'net_banking';

const UPI_APPS = ['PhonePe', 'Google Pay', 'Paytm', 'BHIM'] as const;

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
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  // Sandbox UPI checkout sheet state
  const [activeInst, setActiveInst] = useState<Installment | null>(null);
  const [method, setMethod] = useState<PayMethod>('upi_app');
  const [selectedApp, setSelectedApp] = useState<string>('PhonePe');
  const [upiId, setUpiId] = useState<string>('');
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ amountPaise: string; emiNumber: number; agreementNumber: string; agreementId: string; reference: string } | null>(null);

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

  const openCheckout = (i: Installment) => {
    setActiveInst(i);
    setMethod('upi_app');
    setSelectedApp('PhonePe');
    setUpiId('');
    setSheetError(null);
    setReceipt(null);
  };

  const closeCheckout = () => {
    setActiveInst(null);
    setSheetError(null);
    setReceipt(null);
  };

  const confirmPay = async () => {
    if (!activeInst) return;
    if (method === 'upi_id' && !/^[\w.\-]{2,}@[\w]{2,}$/.test(upiId.trim())) {
      setSheetError(tp('Enter a valid UPI ID (for example name@upi).'));
      return;
    }

    const idempotencyKey = `ui-emi-${activeInst.id}-${crypto.randomUUID()}`;
    setBusy(activeInst.id);
    setSheetError(null);
    try {
      const res = await fetch('/api/v1/borrower/repayments/pay', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: JSON.stringify({ installmentId: activeInst.id, idempotencyKey }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.success) {
        setReceipt({
          amountPaise: activeInst.outstanding_total_paise,
          emiNumber: activeInst.installment_number,
          agreementNumber: activeInst.agreement_number,
          agreementId: activeInst.agreement_id,
          reference: String(j.collection?.id || idempotencyKey.slice(0, 18)),
        });
        setError(null);
        reload();
      } else {
        setSheetError(friendlyErrorMessage(j.error, 'Payment could not be completed.'));
      }
    } catch (e: any) {
      setSheetError(friendlyErrorMessage(e, 'Payment could not be completed.'));
    } finally {
      setBusy(null);
    }
  };

  const nextDue = (installments || []).find((i) => PAYABLE.has(i.status) && BigInt(i.outstanding_total_paise || '0') > 0n);

  return (
    <>
      <div id="pay-emi" className="bkc-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[var(--bkc-ink)] flex items-center gap-2">
              <Landmark className="w-5 h-5 text-[var(--bkc-primary)]" aria-hidden="true" /> {tp('Pay your EMI')}
            </h2>
            <p className="text-sm text-[var(--bkc-muted)] mt-0.5 max-w-xl">
              {tp('Pay from your own verified bank account. The money reaches your lenders by the next day.')}
            </p>
          </div>
          {nextDue && (
            <button
              type="button"
              onClick={() => openCheckout(nextDue)}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-xl bkc-btn-gradient px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 bkc-touch-target"
            >
              {tpv('Pay next EMI ({amount})', { amount: rupees(nextDue.outstanding_total_paise) })}
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {error && <p role="alert" className="text-xs text-[var(--bkc-danger)]">{error}</p>}

        {installments === null && !error ? (
          <p className="text-xs text-[var(--bkc-muted)]">{tp('Loading your instalments…')}</p>
        ) : installments && installments.length === 0 ? (
          <p className="text-xs text-[var(--bkc-muted)]">{tp('You have no disbursed loans with instalments yet.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-xs text-[var(--bkc-muted)] border-b border-[var(--bkc-rule)]">
                <tr>
                  <th className="py-2.5 px-3">{tp('Loan')}</th>
                  <th className="py-2.5 px-3">{tp('EMI')}</th>
                  <th className="py-2.5 px-3">{tp('Due date')}</th>
                  <th className="py-2.5 px-3">{tp('Amount')}</th>
                  <th className="py-2.5 px-3">{tp('Outstanding')}</th>
                  <th className="py-2.5 px-3">{tp('Status')}</th>
                  <th className="py-2.5 px-3 text-right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--bkc-rule)]">
                {(installments || []).map((i) => {
                  const payable = PAYABLE.has(i.status) && BigInt(i.outstanding_total_paise || '0') > 0n;
                  return (
                    <tr key={i.id}>
                      <td className="py-2.5 px-3 font-semibold text-[var(--bkc-ink)]">{i.agreement_number}</td>
                      <td className="py-2.5 px-3">#{i.installment_number}</td>
                      <td className="py-2.5 px-3">{day(i.due_date)}</td>
                      <td className="py-2.5 px-3">{rupees(i.total_installment_paise)}</td>
                      <td className="py-2.5 px-3">{rupees(i.outstanding_total_paise)}</td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1">
                          {i.status === 'PAID' ? <CheckCircle2 className="w-3.5 h-3.5 text-[var(--bkc-credit)]" aria-hidden="true" /> : <Clock className="w-3.5 h-3.5 text-[var(--bkc-caution)]" aria-hidden="true" />}
                          {statusLabel(i.status, lang)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {payable && (
                          <button
                            type="button"
                            onClick={() => openCheckout(i)}
                            disabled={busy !== null}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bkc-primary-soft)] text-[var(--bkc-primary)] hover:bg-[var(--bkc-primary)] hover:text-white transition-colors disabled:opacity-50"
                          >
                            {tp('Pay')}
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
          <div className="space-y-2 border-t border-[var(--bkc-rule)] pt-3">
            <h3 className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('Your repayments')}</h3>
            <ul className="divide-y divide-[var(--bkc-rule)] text-xs">
              {collections.slice(0, 12).map((c) => (
                <li key={c.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span>{rupees(c.amount_paise)} {tp('on')} {day(c.received_on)} {tp('from')} {c.source_account_masked}{c.simulation_marker && ` · ${tp('Sandbox (simulated)')}`}</span>
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-[var(--bkc-ink)]">{tp(COLLECTION_LABEL[c.status])}{c.distributed_on && ` (${day(c.distributed_on)})`}</span>
                    <a
                      href={`/api/v1/borrower/loans/${encodeURIComponent(String(c.agreement_id))}/statement?format=pdf`}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--bkc-primary)] hover:underline"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      {tp('PDF')}
                    </a>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Sandbox UPI / Net Banking Pay EMI Sheet */}
      {activeInst && (
        <BottomSheet
          isOpen={Boolean(activeInst)}
          onClose={closeCheckout}
          title={receipt ? tp('Payment receipt') : tpv('Pay EMI #{n}', { n: activeInst.installment_number })}
          description={tpv('Agreement {id} · Due {date}', { id: activeInst.agreement_number, date: day(activeInst.due_date) })}
          maxWidth="md"
        >
          {receipt ? (
            <div className="space-y-4 text-center py-2">
              <div className="flex justify-center">
                <SuccessIllustration size={116} />
              </div>
              <div className="space-y-1">
                <h3 className="text-lg font-bold text-[var(--bkc-credit)]">{tp('Sandbox payment recorded')}</h3>
                <p className="text-sm text-[var(--bkc-body)]">
                  {tpv('EMI #{n} ({amount}) recorded in the sandbox escrow ledger. No real money moved.', {
                    n: receipt.emiNumber,
                    amount: rupees(receipt.amountPaise),
                  })}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface-alt)] p-3.5 text-left text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--bkc-muted)]">{tp('Agreement')}</span>
                  <span className="font-semibold text-[var(--bkc-ink)] font-mono">{receipt.agreementNumber}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--bkc-muted)]">{tp('Amount')}</span>
                  <span className="font-semibold text-[var(--bkc-ink)]">{rupees(receipt.amountPaise)}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[var(--bkc-muted)]">{tp('Reference')}</span>
                  <span className="font-mono text-[var(--bkc-ink)]">{receipt.reference}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <a
                  href={`/api/v1/borrower/loans/${encodeURIComponent(String(receipt.agreementId))}/statement?format=pdf`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-4 py-2 text-xs font-semibold text-[var(--bkc-ink)] hover:bg-[var(--bkc-surface-alt)]"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--bkc-primary)]" aria-hidden="true" />
                  {tp('Download PDF')}
                </a>
                <Button variant="gradient" size="sm" onClick={closeCheckout}>
                  {tp('Done')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Prominent Sandbox Notice */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--bkc-caution)]/30 bg-[var(--bkc-caution-soft)] px-3.5 py-2.5 text-xs text-[var(--bkc-ink)]">
                <ShieldAlert className="w-4 h-4 text-[var(--bkc-caution)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-bold">{tp('Sandbox: no real payment')}</span>
                  <p className="text-[var(--bkc-body)] mt-0.5">
                    {tp('This checkout simulates your EMI payment into escrow. No real money leaves your bank account.')}
                  </p>
                </div>
              </div>

              {/* Amount Summary */}
              <div className="rounded-2xl bg-[var(--bkc-surface-alt)] border border-[var(--bkc-rule)] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Payable amount')}</p>
                  <Amount paise={activeInst.outstanding_total_paise} size="lg" className="mt-0.5" />
                </div>
                <span className="rounded-full bg-[var(--bkc-primary-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--bkc-primary)]">
                  {tp('Direct escrow')}
                </span>
              </div>

              {sheetError && (
                <p role="alert" className="rounded-xl border border-[var(--bkc-danger)]/30 bg-[var(--bkc-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--bkc-danger)]">
                  {sheetError}
                </p>
              )}

              {/* Payment Methods (Generic icons only — zero trademarked logos) */}
              <div className="space-y-2.5" role="radiogroup" aria-label={tp('Choose payment method')}>
                <div
                  className={`rounded-2xl border p-3.5 transition-colors ${
                    method === 'upi_app'
                      ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary-soft)]/50'
                      : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)]'
                  }`}
                >
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="radio"
                      name="emi-pay-method"
                      checked={method === 'upi_app'}
                      onChange={() => setMethod('upi_app')}
                      className="accent-[var(--bkc-primary)]"
                    />
                    <Smartphone className="w-4 h-4 text-[var(--bkc-primary)] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('Pay with UPI app')}</span>
                  </label>
                  {method === 'upi_app' && (
                    <div className="mt-3 grid grid-cols-2 gap-2 pl-7">
                      {UPI_APPS.map((app) => (
                        <button
                          key={app}
                          type="button"
                          onClick={() => setSelectedApp(app)}
                          aria-pressed={selectedApp === app}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                            selectedApp === app
                              ? 'border-[var(--bkc-primary)] bg-[var(--bkc-surface)] text-[var(--bkc-primary)] shadow-[0_2px_8px_rgba(11,99,128,0.16)]'
                              : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)] text-[var(--bkc-body)] hover:border-[var(--bkc-primary)]/40'
                          }`}
                        >
                          <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{app}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className={`rounded-2xl border p-3.5 transition-colors ${
                    method === 'upi_id'
                      ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary-soft)]/50'
                      : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)]'
                  }`}
                >
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="radio"
                      name="emi-pay-method"
                      checked={method === 'upi_id'}
                      onChange={() => setMethod('upi_id')}
                      className="accent-[var(--bkc-primary)]"
                    />
                    <AtSign className="w-4 h-4 text-[var(--bkc-primary)] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('Use UPI ID')}</span>
                  </label>
                  {method === 'upi_id' && (
                    <div className="mt-3 pl-7">
                      <label htmlFor="emi-vpa" className="sr-only">{tp('UPI ID')}</label>
                      <input
                        id="emi-vpa"
                        type="text"
                        placeholder={tp('e.g. name@upi')}
                        value={upiId}
                        onChange={(e) => { setUpiId(e.target.value); setSheetError(null); }}
                        className="w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3.5 py-2.5 text-sm text-[var(--bkc-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--bkc-primary)]"
                      />
                    </div>
                  )}
                </div>

                <div
                  className={`rounded-2xl border p-3.5 transition-colors ${
                    method === 'net_banking'
                      ? 'border-[var(--bkc-primary)] bg-[var(--bkc-primary-soft)]/50'
                      : 'border-[var(--bkc-rule)] bg-[var(--bkc-surface)]'
                  }`}
                >
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="radio"
                      name="emi-pay-method"
                      checked={method === 'net_banking'}
                      onChange={() => setMethod('net_banking')}
                      className="accent-[var(--bkc-primary)]"
                    />
                    <Landmark className="w-4 h-4 text-[var(--bkc-primary)] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('Net banking')}</span>
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <Button variant="ghost" size="sm" onClick={closeCheckout}>
                  {tp('Cancel')}
                </Button>
                <Button
                  variant="gradient"
                  size="sm"
                  onClick={confirmPay}
                  disabled={busy === activeInst.id}
                >
                  {busy === activeInst.id
                    ? tp('Recording payment…')
                    : tpv('Simulate pay {amount}', { amount: rupees(activeInst.outstanding_total_paise) })}
                </Button>
              </div>
            </div>
          )}
        </BottomSheet>
      )}
    </>
  );
}
