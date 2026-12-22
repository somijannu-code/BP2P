'use client';
// Phase 73: on a borrower's loan page — exit within the cooling-off period, statement download,
// and interest/principal paid per financial year.
import { apiError } from '@/lib/client/api-error';
import React, { useCallback, useEffect, useState } from 'react';
import { Download, LogOut } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, statusLabel } from '@/lib/ui/format';
import { useI18n } from '@/lib/i18n/client';

const inr = (p: string | number) =>
  `₹${(Number(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: string | null) =>
  d ? new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—';

type Quote = {
  eligible: boolean; reasons: string[]; coolingOffDays: number; disbursedOn: string | null; windowEndsOn: string | null;
  daysUsed: number; principalPaise: string; aprBps: number; proportionateCostPaise: string; totalPayablePaise: string;
  request: { id: string; status: string; totalPayablePaise: string; requestedOn: string | null; reviewerNote: string | null } | null;
};
type FyRow = { financialYear: string; interestPaidPaise: string; principalPaidPaise: string };

export function LoanCoolingOffAndStatement({ loanId }: { loanId: string }) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [fy, setFy] = useState<FyRow[]>([]);
  // null until the statement has loaded, so the empty message is never shown while it is still on its way.
  const [fyLoaded, setFyLoaded] = useState<boolean | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { t, tp, lang } = useI18n();
  const hi = lang === 'hi';

  const load = useCallback(async () => {
    const [q, s] = await Promise.all([
      fetch(`/api/v1/borrower/loans/${loanId}/cooling-off`, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null),
      fetch(`/api/v1/borrower/loans/${loanId}/statement`, { credentials: 'same-origin' }).then((r) => r.json()).catch(() => null),
    ]);
    if (q?.success) setQuote(q.quote);
    if (s?.success) setFy(s.statement?.byFinancialYear || []);
    setFyLoaded(Boolean(s?.success));
  }, [loanId]);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const requestExit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/borrower/loans/${loanId}/cooling-off`, {
        method: 'POST', credentials: 'same-origin',
        headers: { ...csrfHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw apiError(data, t('co.sendError'));
      setMessage(t('co.sent'));
      setConfirming(false);
      await load();
    } catch (e) {
      setError(friendlyErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const showCoolingOff = quote && (quote.eligible || quote.request);

  return (
    <div className="space-y-4">
      {showCoolingOff && quote && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h4 className="text-sm font-bold text-ink dark:text-white">{t('co.title', { days: quote.coolingOffDays })}</h4>
          {quote.request ? (
            <div className="text-xs text-ink-muted space-y-1">
              <p>
                {t('co.requested', { date: day(quote.request.requestedOn) })}{' '}
                <strong className="text-ink dark:text-white">{hi ? statusLabel(quote.request.status, 'hi') : humanizeCode(quote.request.status)}</strong>. {t('co.amountToRepay')}{' '}
                <strong className="text-ink dark:text-white">{inr(quote.request.totalPayablePaise)}</strong>.
              </p>
              {quote.request.status === 'AWAITING_BORROWER_PAYMENT' && <p>{t('co.approved')}</p>}
              {quote.request.status === 'REJECTED' && quote.request.reviewerNote && <p>{t('co.reason', { reason: quote.request.reviewerNote })}</p>}
            </div>
          ) : (
            <>
              <p className="text-xs text-ink-muted">
                {t('co.explain', { date: day(quote.windowEndsOn) })}
              </p>
              <dl className="text-xs grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div><dt className="text-ink-muted">{t('co.loanAmount')}</dt><dd className="font-semibold">{inr(quote.principalPaise)}</dd></div>
                <div><dt className="text-ink-muted">{t('co.daysUsed')}</dt><dd className="font-semibold">{quote.daysUsed}</dd></div>
                <div><dt className="text-ink-muted">{t('co.interestDays', { apr: (quote.aprBps / 100).toFixed(2) })}</dt><dd className="font-semibold">{inr(quote.proportionateCostPaise)}</dd></div>
                <div><dt className="text-ink-muted">{t('co.wouldRepay')}</dt><dd className="font-bold text-ink dark:text-white">{inr(quote.totalPayablePaise)}</dd></div>
              </dl>
              {!confirming ? (
                <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-red-300 text-red-700">
                  <LogOut className="w-3.5 h-3.5" /> {t('co.exit')}
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-ink">{t('co.confirm', { amount: inr(quote.totalPayablePaise) })}</span>
                  <button type="button" disabled={busy} onClick={requestExit} className="px-4 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white disabled:opacity-50">
                    {busy ? t('common.sending') : t('co.yesSend')}
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800">{t('co.keep')}</button>
                </div>
              )}
            </>
          )}
          {message && <p role="status" className="text-xs text-emerald-700">{message}</p>}
          {error && <p role="alert" className="text-xs text-debit">{error}</p>}
        </div>
      )}

      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-bold text-ink dark:text-white">{t('stmt.title')}</h4>
          <a
            href={`/api/v1/borrower/loans/${loanId}/statement?format=csv`}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-rule dark:border-slate-700"
          >
            <Download className="w-3.5 h-3.5" /> {t('stmt.download')}
          </a>
          <a href={`/api/v1/borrower/loans/${loanId}/statement?format=pdf`} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border border-rule dark:border-slate-700">
            <Download className="w-3.5 h-3.5" /> {tp('Download PDF')}
          </a>
        </div>
        {fyLoaded === null ? (
          <p className="text-xs text-ink-muted">{t('stmt.loading')}</p>
        ) : fyLoaded === false ? (
          <p role="alert" className="text-xs text-debit">{t('stmt.loadFailed')}</p>
        ) : fy.length === 0 ? (
          <p className="text-xs text-ink-muted">{t('stmt.none')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead><tr className="text-ink-muted"><th className="py-1.5">{t('stmt.fy')}</th><th>{t('stmt.interest')}</th><th>{t('stmt.principal')}</th></tr></thead>
              <tbody>
                {fy.map((r) => (
                  <tr key={r.financialYear} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1.5 font-semibold">{r.financialYear}</td><td>{inr(r.interestPaidPaise)}</td><td>{inr(r.principalPaidPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
