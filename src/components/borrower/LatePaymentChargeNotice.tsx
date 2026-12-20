// Phase 74: late-payment (penal) charge disclosure for borrowers. RBI's rules on penal charges
// require a fixed charge (not penal interest), never capitalised, disclosed up front. The policy is
// a draft pending Board approval, so the notice says plainly that it is not charged today.
import { penalChargeDisclosure } from '@/lib/pricing/servicing-policy';

export function LatePaymentChargeNotice() {
  const d = penalChargeDisclosure();
  return (
    <section aria-labelledby="late-charge" className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 text-sm">
      <h2 id="late-charge" className="font-semibold text-slate-900 dark:text-white">If an EMI is late</h2>
      <p className="mt-1 text-slate-600 dark:text-slate-300">{d.summary}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{d.notice}</p>
    </section>
  );
}
