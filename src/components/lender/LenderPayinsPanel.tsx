'use client';
import { apiError } from '@/lib/client/api-error';
import { formatInrFromPaise, formatIndiaDate } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Lender "Payments due" panel (Phase 65E, upgraded with sandbox UPI checkout sheet).
// Shows the lender's own pay-ins for loans they chose to fund (Model A) and lets them
// pay each one explicitly. RBI T+1: money must be disbursed to the borrower or returned
// by the day after it arrives — there is NO wallet or top-up balance.
// All payments in this sandbox are simulated ("Sandbox: no real payment").
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import {
  Landmark,
  Clock,
  CheckCircle2,
  RotateCcw,
  XCircle,
  Smartphone,
  AtSign,
  ShieldAlert,
  ChevronRight,
} from 'lucide-react';
import { getLenderCsrfHeaders } from './LenderComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Amount } from '@/components/ui/Amount';
import { Button } from '@/components/ui/Button';
import { SuccessIllustration } from '@/components/ui/Illustrations';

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

type PayMethod = 'upi_app' | 'upi_id' | 'net_banking';

const UPI_APPS = ['PhonePe', 'Google Pay', 'Paytm', 'BHIM'] as const;

const day = (v: string | null) => (v ? formatIndiaDate(String(v).slice(0, 10)) || '—' : '—');
const rupees = (paise: string) => formatInrFromPaise(paise || '0');

const STATUS: Record<Payin['status'], { label: string; cls: string; icon: React.ReactNode }> = {
  AWAITING_FUNDS: { label: 'Payment due', cls: 'text-[#8a5200] bg-[#fff5e1] dark:bg-amber-950/40 dark:text-amber-300', icon: <Clock className="w-3.5 h-3.5" aria-hidden="true" /> },
  RECEIVED: { label: 'Received — awaiting disbursement', cls: 'text-[var(--bkc-primary-hover)] bg-[var(--bkc-primary-soft)] dark:bg-sky-950/40 dark:text-sky-300', icon: <Landmark className="w-3.5 h-3.5" aria-hidden="true" /> },
  ALLOCATED: { label: 'Disbursed to borrower', cls: 'text-[var(--bkc-credit)] bg-[var(--bkc-credit-soft)] dark:bg-emerald-950/40 dark:text-emerald-300', icon: <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> },
  REFUNDED: { label: 'Returned to your bank account', cls: 'text-[var(--bkc-body)] bg-[var(--bkc-surface-alt)]', icon: <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> },
  EXPIRED: { label: 'Expired — not paid in time', cls: 'text-[var(--bkc-debit)] bg-[var(--bkc-debit-soft)]', icon: <XCircle className="w-3.5 h-3.5" aria-hidden="true" /> },
};

export function LenderPayinsPanel() {
  const { tp, tpv } = useI18n();
  const [payins, setPayins] = useState<Payin[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Sandbox checkout bottom-sheet state
  const [activePayin, setActivePayin] = useState<Payin | null>(null);
  const [method, setMethod] = useState<PayMethod>('upi_app');
  const [selectedApp, setSelectedApp] = useState<string>('PhonePe');
  const [upiId, setUpiId] = useState<string>('');
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [paidSuccess, setPaidSuccess] = useState<boolean>(false);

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

  const openSheet = (p: Payin) => {
    setActivePayin(p);
    setMethod('upi_app');
    setSelectedApp('PhonePe');
    setUpiId('');
    setSheetError(null);
    setPaidSuccess(false);
  };

  const closeSheet = () => {
    setActivePayin(null);
    setSheetError(null);
    setPaidSuccess(false);
  };

  const confirmPay = async () => {
    if (!activePayin) return;
    if (method === 'upi_id' && !/^[\w.\-]{2,}@[\w]{2,}$/.test(upiId.trim())) {
      setSheetError(tp('Enter a valid UPI ID (for example name@upi).'));
      return;
    }

    setBusy(activePayin.id);
    setSheetError(null);
    try {
      const res = await fetch(`/api/v1/lender/payins/${activePayin.id}/pay`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...getLenderCsrfHeaders() },
        body: JSON.stringify({ idempotencyKey: `ui-payin-${activePayin.id}-${Date.now()}` }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setSheetError(friendlyErrorMessage(json.error, 'Payment could not be completed. Please try again.'));
        return;
      }
      setPaidSuccess(true);
      reload();
    } catch (e: any) {
      setSheetError(friendlyErrorMessage(e, 'Payment could not be completed. Please try again.'));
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
    <>
      <div className="bkc-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[var(--bkc-rule)]">
          <div>
            <h2 className="text-sm font-bold text-[var(--bkc-ink)] flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[var(--bkc-primary)]" aria-hidden="true" />
              {tp('Payments for loans you chose to fund')}
            </h2>
            <p className="text-xs text-[var(--bkc-muted)] max-w-xl mt-0.5">
              {tp('Pay directly from your verified bank account. No wallet or top-up balance is kept.')}
            </p>
          </div>
          <div className="text-right text-xs text-[var(--bkc-muted)] space-y-0.5">
            <div>{tp('Due now:')} <span className="font-bold text-[var(--bkc-ink)]">{rupees(sum(due))}</span></div>
            <div>{tp('In escrow:')} <span className="font-bold text-[var(--bkc-ink)]">{rupees(sum(inEscrow))}</span></div>
          </div>
        </div>

        {error && <p className="text-xs text-[var(--bkc-debit)]" role="alert">{error}</p>}

        <div className="divide-y divide-[var(--bkc-rule)]">
          {(payins || []).slice(0, 10).map((p) => {
            const s = STATUS[p.status];
            return (
              <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-bold text-[var(--bkc-ink)]">
                    {tp('Agreement')} {p.agreement_id} · {rupees(p.amount_paise)}
                  </div>
                  <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full ${s.cls}`}>
                    {s.icon}
                    {tp(s.label)}
                  </span>
                  <p className="text-xs text-[var(--bkc-muted)]">
                    {p.status === 'AWAITING_FUNDS' && <>{tpv('Pay by {date}', { date: day(p.pay_by_date) })}</>}
                    {p.status === 'RECEIVED' && <>{tpv('From {account} · returned to you if not disbursed by {date}', { account: p.source_account_masked, date: day(p.must_clear_by) })}</>}
                    {p.status === 'REFUNDED' && <>{tpv('Returned on {date} to {account}', { date: day(p.refunded_on), account: p.source_account_masked })}</>}
                    {p.simulation_marker && <> · {tp('Sandbox (simulated)')}</>}
                  </p>
                </div>
                {p.status === 'AWAITING_FUNDS' && (
                  <button
                    type="button"
                    onClick={() => openSheet(p)}
                    disabled={busy !== null}
                    className="inline-flex items-center gap-1.5 rounded-xl bkc-btn-gradient px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {tpv('Pay {amount}', { amount: rupees(p.amount_paise) })}
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Sandbox UPI / Net Banking Checkout Sheet */}
      {activePayin && (
        <BottomSheet
          isOpen={Boolean(activePayin)}
          onClose={closeSheet}
          title={paidSuccess ? tp('Payment simulated') : tp('Pay for funded loan')}
          description={tpv('Agreement {id} · Escrow pay-in', { id: activePayin.agreement_id })}
          maxWidth="md"
        >
          {paidSuccess ? (
            <div className="space-y-4 text-center py-2">
              <div className="flex justify-center">
                <SuccessIllustration size={116} />
              </div>
              <h3 className="text-lg font-bold text-[var(--bkc-credit)]">
                {tp('Sandbox payment recorded')}
              </h3>
              <p className="text-sm text-[var(--bkc-body)]">
                {tpv('{amount} recorded in the sandbox escrow ledger for agreement {id}. No real money moved.', {
                  amount: rupees(activePayin.amount_paise),
                  id: activePayin.agreement_id,
                })}
              </p>
              <div className="pt-2">
                <Button variant="gradient" size="sm" onClick={closeSheet}>
                  {tp('Done')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Prominent Sandbox Notice */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[#f4d59a] bg-[var(--bkc-caution-soft)] px-3.5 py-2.5 text-xs text-[var(--bkc-ink)]">
                <ShieldAlert className="w-4 h-4 text-[var(--bkc-caution)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <span className="font-bold">{tp('Sandbox: no real payment')}</span>
                  <p className="text-[var(--bkc-body)] mt-0.5">
                    {tp('This checkout simulates a direct escrow pay-in. No real money leaves your bank account and no wallet balance is created.')}
                  </p>
                </div>
              </div>

              {/* Amount Summary */}
              <div className="rounded-2xl bg-[var(--bkc-surface-alt)] border border-[var(--bkc-rule)] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-[var(--bkc-muted)]">{tp('Payable amount')}</p>
                  <Amount paise={activePayin.amount_paise} size="lg" className="mt-0.5" />
                </div>
                <span className="rounded-full bg-[var(--bkc-primary-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--bkc-primary)]">
                  {tp('Direct escrow')}
                </span>
              </div>

              {sheetError && (
                <p role="alert" className="rounded-xl border border-[#f2b8b2] bg-[var(--bkc-debit-soft)] px-3 py-2 text-xs font-medium text-[var(--bkc-debit)]">
                  {sheetError}
                </p>
              )}

              {/* Payment Methods (Generic icons only — zero trademarked logos) */}
              <div className="space-y-2.5" role="radiogroup" aria-label={tp('Choose payment method')}>
                {/* 1. Pay with UPI app */}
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
                      name="pay-method"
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

                {/* 2. Use UPI ID */}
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
                      name="pay-method"
                      checked={method === 'upi_id'}
                      onChange={() => setMethod('upi_id')}
                      className="accent-[var(--bkc-primary)]"
                    />
                    <AtSign className="w-4 h-4 text-[var(--bkc-primary)] shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-[var(--bkc-ink)]">{tp('Use UPI ID')}</span>
                  </label>
                  {method === 'upi_id' && (
                    <div className="mt-3 pl-7">
                      <label htmlFor="sandbox-vpa" className="sr-only">{tp('UPI ID')}</label>
                      <input
                        id="sandbox-vpa"
                        type="text"
                        placeholder={tp('e.g. name@upi')}
                        value={upiId}
                        onChange={(e) => { setUpiId(e.target.value); setSheetError(null); }}
                        className="w-full rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3.5 py-2.5 text-sm text-[var(--bkc-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--bkc-primary)]"
                      />
                    </div>
                  )}
                </div>

                {/* 3. Net banking */}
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
                      name="pay-method"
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
                <Button variant="ghost" size="sm" onClick={closeSheet}>
                  {tp('Cancel')}
                </Button>
                <Button
                  variant="gradient"
                  size="sm"
                  onClick={confirmPay}
                  disabled={busy === activePayin.id}
                >
                  {busy === activePayin.id
                    ? tp('Recording payment…')
                    : tpv('Simulate pay {amount}', { amount: rupees(activePayin.amount_paise) })}
                </Button>
              </div>
            </div>
          )}
        </BottomSheet>
      )}
    </>
  );
}
