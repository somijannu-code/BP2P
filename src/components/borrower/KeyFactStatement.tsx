'use client';
// Phase 73: Key Fact Statement shown in the signing dialog before the agreement text.
// Plain words, one screen, totals first. Reports the KFS hash so the signature can be bound to it.
import { errorTextInUiLang } from '@/lib/ui/friendly-error';
import { apiError } from '@/lib/client/api-error';
import React, { useEffect, useState } from 'react';
import { useI18n, EnglishOriginal } from '@/lib/i18n/client';
import { MIN_DAYS_TO_FIRST_EMI } from '@/lib/pricing/servicing-policy';

export type Kfs = {
  hash: string; agreementNumber: string; principalPaise: string; processingFeePaise: string; netDisbursedPaise: string;
  interestRateBps: number; aprBps: number; tenureMonths: number; numberOfInstalments: number; monthlyEmiPaise: string;
  totalInterestPaise: string; totalCostOfCreditPaise: string; totalRepaymentPaise: string; participatingLenders: number;
  coolingOffDays: number;
  preferredEmiDay?: number | null;
  penalCharges?: { levied: boolean; perMissedInstalmentPaise: string; graceDays: number; gstApplies: boolean; summary: string; notice: string };
  grievance: { configured: boolean; name: string; email: string | null; telephone: string | null };
  warnings: string[];
};

const inr = (p: string | number) =>
  `₹${(Number(p) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (bps: number) => `${(bps / 100).toFixed(2)}% a year`;
const rupeesOnly = (paise: string) => (Number(paise) / 100).toLocaleString('en-IN');

export function KeyFactStatement({ agreementId, onLoaded }: { agreementId: string; onLoaded: (kfs: Kfs | null) => void }) {
  const [kfs, setKfs] = useState<Kfs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { t, tp, lang } = useI18n();
  const hi = lang === 'hi';
  const rate = (bps: number) => (hi ? t('kfs.perYear', { rate: (bps / 100).toFixed(2) }) : pct(bps));

  useEffect(() => {
    let cancelled = false;
    onLoaded(null);
    fetch(`/api/v1/agreements/${agreementId}/kfs`, { credentials: 'same-origin' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.kfs?.hash) throw apiError(data, t('kfs.loadError'));
        if (!cancelled) { setKfs(data.kfs); setError(null); onLoaded(data.kfs); }
      })
      .catch((e) => { if (!cancelled) { setKfs(null); setError(errorTextInUiLang(e instanceof Error ? e : String(e))); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agreementId]);

  if (error) return <p className="text-xs text-debit">{error}</p>;
  if (!kfs) return <p role="status" className="text-xs text-ink-muted">{t('kfs.loading')}</p>;

  const rows: [string, string][] = [
    [t('kfs.loanAmount'), inr(kfs.principalPaise)],
    [t('kfs.fee'), inr(kfs.processingFeePaise)],
    [t('kfs.net'), inr(kfs.netDisbursedPaise)],
    [t('kfs.rate'), rate(kfs.interestRateBps)],
    [t('kfs.apr'), rate(kfs.aprBps)],
    [t('kfs.tenure'), t('kfs.tenureValue', { months: kfs.tenureMonths, count: kfs.numberOfInstalments })],
    [t('kfs.totalInterest'), inr(kfs.totalInterestPaise)],
    [t('kfs.totalCost'), inr(kfs.totalCostOfCreditPaise)],
  ];

  return (
    <section aria-label={tp("Key Fact Statement")} className="space-y-3">
      <h4 className="text-sm font-bold text-ink dark:text-white">{t('kfs.title')}</h4>
      {hi && <p className="text-xs italic text-ink-muted">{t('lang.legalNote')}</p>}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-rule dark:border-slate-700 p-3">
          <p className="text-xs text-ink-muted">{t('kfs.monthlyEmi')}</p>
          <p className="text-lg font-bold text-ink dark:text-white">{inr(kfs.monthlyEmiPaise)}</p>
        </div>
        <div className="rounded-lg border border-rule dark:border-slate-700 p-3">
          <p className="text-xs text-ink-muted">{t('kfs.totalRepay')}</p>
          <p className="text-lg font-bold text-ink dark:text-white">{inr(kfs.totalRepaymentPaise)}</p>
        </div>
      </div>
      <dl className="text-xs divide-y divide-slate-100 dark:divide-slate-800">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-1.5">
            <dt className="text-ink-muted">{k}</dt>
            <dd className="font-semibold text-ink dark:text-white text-right">{v}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">{t('kfs.lenders')}</dt>
          <dd className="font-semibold text-ink dark:text-white">{kfs.participatingLenders}</dd>
        </div>
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">{t('kfs.emiDate')}</dt>
          <dd className="font-semibold text-ink dark:text-white text-right">
            {kfs.preferredEmiDay ? t('kfs.emiDay', { day: kfs.preferredEmiDay }) : t('kfs.emiSameDate')}
          </dd>
        </div>
        {kfs.penalCharges && (
          <div className="flex justify-between gap-3 py-1.5">
            <dt className="text-ink-muted">{t('kfs.lateCharge')}</dt>
            <dd className="font-semibold text-ink dark:text-white text-right">
              {t('kfs.lateValue', { amount: inr(kfs.penalCharges.perMissedInstalmentPaise), gst: kfs.penalCharges.gstApplies ? ' + GST' : '' })}
              {!kfs.penalCharges.levied && <span className="block font-normal text-ink-muted">{t('kfs.lateDraft')}</span>}
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">{t('kfs.coolingOff')}</dt>
          <dd className="font-semibold text-ink dark:text-white text-right">{t('kfs.coolingOffValue', { days: kfs.coolingOffDays })}</dd>
        </div>
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">{t('kfs.grievance')}</dt>
          <dd className="font-semibold text-ink dark:text-white text-right">
            {!kfs.grievance.configured && hi ? t('kfs.toBeAppointed') : kfs.grievance.name}
            {kfs.grievance.email ? ` · ${kfs.grievance.email}` : ''}
            {kfs.grievance.telephone ? ` · ${kfs.grievance.telephone}` : ''}
          </dd>
        </div>
      </dl>
      {hi ? (
        <>
          <ul className="list-disc pl-4 text-xs text-ink-muted space-y-1">
            <li>{t('kfs.w.platform')}</li>
            <li>{t('kfs.w.coolingOff', { days: kfs.coolingOffDays })}</li>
            {kfs.penalCharges && (
              <li>{t('kfs.w.late', {
                summary: t('late.summary', { amount: rupeesOnly(kfs.penalCharges.perMissedInstalmentPaise), days: kfs.penalCharges.graceDays }),
                notice: kfs.penalCharges.levied ? t('late.leviedNotice') : t('late.draftNotice'),
              })}</li>
            )}
            {kfs.preferredEmiDay ? <li>{t('kfs.w.emiDay', { day: kfs.preferredEmiDay, minDays: MIN_DAYS_TO_FIRST_EMI })}</li> : null}
          </ul>
          <EnglishOriginal>
            <ul className="list-disc pl-4 space-y-1">
              {kfs.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </EnglishOriginal>
        </>
      ) : (
        <ul className="list-disc pl-4 text-xs text-ink-muted space-y-1">
          {kfs.warnings.map((w) => <li key={w}>{w}</li>)}
        </ul>
      )}
    </section>
  );
}
