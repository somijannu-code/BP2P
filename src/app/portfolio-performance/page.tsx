// =============================================================================
// Phase 73: public portfolio performance — Route: /portfolio-performance (no sign-in).
// RBI NBFC-P2P directions ask platforms to publish portfolio performance every month, including
// NPAs segregated by age and losses borne by lenders. Aggregate figures only, from recorded rows.
// =============================================================================

import Link from 'next/link';
import type { Metadata } from 'next';
import { BankscartLogo } from '@/components/brand/BankscartLogo';
import { PublicLinks } from '@/components/public/PublicLinks';
import { publicMetadata } from '@/lib/public/pages';
import { PostgresConnectionManager } from '@/db/client';
import { registeredNameLine } from '@/lib/company/details';
import { publicCompany } from '@/lib/company/public-details';
import { portfolioPerformance, RBI_CAVEAT, REGISTERED_NAME_LINE } from '@/lib/reporting/portfolio-performance';

export const dynamic = 'force-dynamic';
export const generateMetadata = (): Metadata => publicMetadata('/portfolio-performance');

const rs = (paise: string) => {
  const r = Number(paise || 0) / 100;
  return `₹${r.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
};
const pctText = (v: number | null) => (v === null ? 'No EMIs due yet' : `${v.toFixed(2)}%`);
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });

async function load() {
  try {
    const db = await PostgresConnectionManager.getClient();
    return await portfolioPerformance(db);
  } catch {
    return null;
  }
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bkc-card p-4 sm:p-5">
      <dt className="text-xs font-semibold text-[var(--bkc-muted)]">{label}</dt>
      <dd className="mt-1.5 text-xl font-bold text-[var(--bkc-ink)] bkc-money">{value}</dd>
      {note && <dd className="mt-1 text-xs text-[var(--bkc-muted)]">{note}</dd>}
    </div>
  );
}

export default async function PortfolioPerformancePage() {
  const r = await load();
  const c = r?.current;
  const { company } = await publicCompany();

  return (
    <main id="main" className="mx-auto max-w-5xl space-y-8 px-4 py-10 sm:px-6">
      <header className="space-y-2">
        <p><Link href="/" aria-label="Bankscart home" className="inline-flex rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"><BankscartLogo variant="full" size="sm" /></Link></p>
        <h1 className="text-3xl font-semibold text-ink dark:text-white">Portfolio performance</h1>
        <p className="text-ink-soft dark:text-slate-300">
          How loans arranged on Bankscart are being repaid, published every month. Figures are for the whole book, not for any one lender, and are worked out from recorded repayments.
        </p>
      </header>

      {r?.sandbox !== false && (
        <div role="note" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          Sandbox figures, not a live lending book. No real money has been lent.
        </div>
      )}

      {!r || !c ? (
        <p className="text-ink-soft">Portfolio figures are unavailable right now. Please try again later.</p>
      ) : (
        <>
          <section aria-labelledby="now-h" className="space-y-3">
            <h2 id="now-h" className="text-xl font-semibold text-ink dark:text-white">As on {c.asOn}</h2>
            <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat label="Loans paid out" value={String(c.loansDisbursed)} note={rs(c.disbursedPaise)} />
              <Stat label="Outstanding principal" value={rs(c.outstandingPaise)} />
              <Stat label="EMIs paid on time" value={pctText(c.onTimeRepaymentPct)} note={`${c.instalmentsDue} EMIs due so far`} />
              <Stat label="NPA (over 90 days)" value={`${c.npaPct.toFixed(2)}%`} note={`${rs(c.npaOutstandingPaise)} outstanding`} />
              <Stat label="Losses borne by lenders" value={rs(c.lossesBorneByLendersPaise)} note="Written off or waived, less anything recovered later" />
              <Stat label="Repayments passed to lenders by next working day (T+1)"
                value={c.escrowT1.adherencePct === null ? 'None due yet' : `${c.escrowT1.adherencePct.toFixed(2)}%`}
                note={`${c.escrowT1.passedOnWithinT1} of ${c.escrowT1.repaymentsDue}`} />
              <Stat label="Lender pay-ins paid out or refunded by next working day (T+1)"
                value={!c.payinT1 || c.payinT1.adherencePct === null ? 'None due yet' : `${c.payinT1.adherencePct.toFixed(2)}%`}
                note={c.payinT1 ? `${c.payinT1.movedWithinT1} of ${c.payinT1.payinsDue}` : undefined} />
            </dl>
          </section>

          <section aria-labelledby="dpd-h" className="space-y-3">
            <h2 id="dpd-h" className="text-xl font-semibold text-ink dark:text-white">Days past due</h2>
            <div className="overflow-x-auto rounded-xl border border-rule dark:border-slate-800">
              <table className="w-full text-xs sm:text-sm">
                <caption className="sr-only">Outstanding principal by days past due, as on {c.asOn}</caption>
                <thead className="bg-slate-50 text-left text-xs text-ink-muted dark:bg-slate-800/60">
                  <tr>
                    <th className="px-2.5 sm:px-4 py-2 whitespace-nowrap">Days past due</th>
                    <th className="px-2 sm:px-4 py-2 text-right whitespace-nowrap">Loans</th>
                    <th className="px-2 sm:px-4 py-2 text-right whitespace-nowrap">Outstanding</th>
                    <th className="px-2.5 sm:px-4 py-2 text-right whitespace-nowrap">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {c.dpdBuckets.map((b) => (
                    <tr key={b.bucket} className="border-t border-rule dark:border-slate-800">
                      <td className="px-2.5 sm:px-4 py-2 whitespace-nowrap">{b.bucket === '0' ? 'Not overdue' : `${b.bucket} days`}</td>
                      <td className="px-2 sm:px-4 py-2 text-right whitespace-nowrap">{b.loans}</td>
                      <td className="px-2 sm:px-4 py-2 text-right money whitespace-nowrap">{rs(b.outstandingPaise)}</td>
                      <td className="px-2.5 sm:px-4 py-2 text-right whitespace-nowrap">{b.sharePct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="cohort-h" className="space-y-3">
            <h2 id="cohort-h" className="text-xl font-semibold text-ink dark:text-white">NPA by month the loans were paid out</h2>
            <p className="text-sm text-ink-soft">Each row groups loans by the month they were paid out, so you can see how older and newer loans are doing.</p>
            {c.npaByDisbursalCohort.length === 0 ? (
              <p className="text-sm text-ink-muted">No loans have been paid out yet.</p>
            ) : (
              <>
                <div className="sm:hidden space-y-2.5">
                  {c.npaByDisbursalCohort.map((k) => (
                    <div key={k.disbursalMonth} className="rounded-xl border border-rule dark:border-slate-800 bg-[var(--bkc-surface)] p-3.5 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2 font-semibold text-sm text-[var(--bkc-ink)]">
                        <span>{monthName(k.disbursalMonth)}</span>
                        <span>{k.loans} {k.loans === 1 ? 'loan' : 'loans'}</span>
                      </div>
                      <dl className="grid grid-cols-3 gap-2">
                        <div><dt className="text-[var(--bkc-muted)]">Paid out</dt><dd className="mt-0.5 font-semibold money text-[var(--bkc-ink)]">{rs(k.disbursedPaise)}</dd></div>
                        <div><dt className="text-[var(--bkc-muted)]">Outstanding</dt><dd className="mt-0.5 font-semibold money text-[var(--bkc-ink)]">{rs(k.outstandingPaise)}</dd></div>
                        <div className="text-right"><dt className="text-[var(--bkc-muted)]">NPA</dt><dd className="mt-0.5 font-semibold text-[var(--bkc-ink)]">{k.npaPct.toFixed(2)}%</dd></div>
                      </dl>
                    </div>
                  ))}
                </div>
                <div className="hidden sm:block overflow-x-auto rounded-xl border border-rule dark:border-slate-800">
                  <table className="w-full text-sm">
                    <caption className="sr-only">NPA by disbursal month, as on {c.asOn}</caption>
                    <thead className="bg-slate-50 text-left text-xs text-ink-muted dark:bg-slate-800/60">
                      <tr><th className="px-4 py-2">Paid out in</th><th className="px-4 py-2 text-right">Loans</th><th className="px-4 py-2 text-right">Paid out</th><th className="px-4 py-2 text-right">Outstanding</th><th className="px-4 py-2 text-right">NPA</th></tr>
                    </thead>
                    <tbody>
                      {c.npaByDisbursalCohort.map((k) => (
                        <tr key={k.disbursalMonth} className="border-t border-rule dark:border-slate-800">
                          <td className="px-4 py-2">{monthName(k.disbursalMonth)}</td>
                          <td className="px-4 py-2 text-right">{k.loans}</td>
                          <td className="px-4 py-2 text-right money">{rs(k.disbursedPaise)}</td>
                          <td className="px-4 py-2 text-right money">{rs(k.outstandingPaise)}</td>
                          <td className="px-4 py-2 text-right">{k.npaPct.toFixed(2)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section aria-labelledby="monthly-h" className="space-y-3">
            <h2 id="monthly-h" className="text-xl font-semibold text-ink dark:text-white">Month-end history</h2>
            {r.monthly.length === 0 ? (
              <p className="text-sm text-ink-muted">The first month-end figures appear after the first full month of lending.</p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-rule dark:border-slate-800">
                <table className="w-full text-sm">
                  <caption className="sr-only">Month-end portfolio figures</caption>
                  <thead className="bg-slate-50 text-left text-xs text-ink-muted dark:bg-slate-800/60">
                    <tr><th className="px-4 py-2">As on</th><th className="px-4 py-2 text-right">Loans</th><th className="px-4 py-2 text-right">Outstanding</th><th className="px-4 py-2 text-right">On time</th><th className="px-4 py-2 text-right">NPA</th><th className="px-4 py-2 text-right">Losses</th><th className="px-4 py-2 text-right">Repayments T+1</th><th className="px-4 py-2 text-right">Pay-ins T+1</th></tr>
                  </thead>
                  <tbody>
                    {r.monthly.map((m) => (
                      <tr key={m.asOn} className="border-t border-rule dark:border-slate-800">
                        <td className="px-4 py-2">{m.asOn}</td>
                        <td className="px-4 py-2 text-right">{m.loansDisbursed}</td>
                        <td className="px-4 py-2 text-right money">{rs(m.outstandingPaise)}</td>
                        <td className="px-4 py-2 text-right">{pctText(m.onTimeRepaymentPct)}</td>
                        <td className="px-4 py-2 text-right">{m.npaPct.toFixed(2)}%</td>
                        <td className="px-4 py-2 text-right money">{rs(m.lossesBorneByLendersPaise)}</td>
                        <td className="px-4 py-2 text-right">{m.escrowT1.adherencePct === null ? '—' : `${m.escrowT1.adherencePct.toFixed(2)}%`}</td>
                        <td className="px-4 py-2 text-right">{!m.payinT1 || m.payinT1.adherencePct === null ? '—' : `${m.payinT1.adherencePct.toFixed(2)}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-1 text-sm text-ink-soft">
            <p>{r.npaDefinition}</p>
            <p>All losses on loans are borne by the lenders who funded them. Bankscart does not guarantee returns or repayment.</p>
          </section>
        </>
      )}

      <footer className="border-t border-rule pt-4 text-xs leading-relaxed text-ink-muted dark:border-slate-800">
        <PublicLinks lang="en" here="/portfolio-performance" />
        <p className="mt-2">{company ? registeredNameLine(company) : REGISTERED_NAME_LINE}</p>
        <p className="mt-1">{RBI_CAVEAT}</p>
      </footer>
    </main>
  );
}
