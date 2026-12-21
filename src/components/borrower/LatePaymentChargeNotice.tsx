'use client';
// Phase 74: late-payment (penal) charge disclosure for borrowers. RBI's rules on penal charges
// require a fixed charge (not penal interest), never capitalised, disclosed up front. The policy is
// a draft pending Board approval, so the notice says plainly that it is not charged today.
import { penalChargeDisclosure } from '@/lib/pricing/servicing-policy';
import { useI18n, EnglishOriginal } from '@/lib/i18n/client';

export function LatePaymentChargeNotice() {
  const d = penalChargeDisclosure();
  const { t, lang } = useI18n();
  const hi = lang === 'hi';
  return (
    <section aria-labelledby="late-charge" className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-sm">
      <h2 id="late-charge" className="font-semibold text-slate-900 dark:text-white">{t('late.title')}</h2>
      <p className="mt-1 text-slate-600 dark:text-slate-300">{hi ? t('late.summary', { amount: (Number(d.perMissedInstalmentPaise) / 100).toLocaleString('en-IN'), days: d.graceDays }) : d.summary}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hi ? (d.levied ? t('late.leviedNotice') : t('late.draftNotice')) : d.notice}</p>
      {hi && (
        <>
          <p className="mt-1 text-xs italic text-slate-500">{t('lang.legalNote')}</p>
          <EnglishOriginal><p>{d.summary}</p><p>{d.notice}</p></EnglishOriginal>
        </>
      )}
    </section>
  );
}
