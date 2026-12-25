'use client';
import { useI18n } from '@/lib/i18n/client';

// Phase 73: banded borrower profile, anonymous funding history, fees up front and the lender's own
// exposure for one listing. Information only (Model A): nothing here suggests or chooses a loan.
import React, { useEffect, useState } from 'react';
import { humanizeCode, formatInrFromPaise } from '@/lib/ui/format';
import { IncomeBasisNote } from './IncomeBasisNote';
import { Info, ReceiptIndianRupee, Users, PieChart } from 'lucide-react';

const rupees = (paise: string | number | null | undefined) => formatInrFromPaise(paise || 0);

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="text-ink-soft dark:text-slate-400">{label}</dt>
      <dd className="font-semibold text-ink dark:text-slate-200 text-right">{value ?? 'Not available'}</dd>
    </div>
  );
}

const card = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3';
const heading = 'text-lg font-semibold text-ink dark:text-white flex items-center gap-2';

export function ListingInsightsPanels({ listingId, refreshKey = 0 }: { listingId: string; refreshKey?: number }) {
  const { tp, tpv } = useI18n();
  const [data, setData] = useState<any | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/v1/marketplace/listings/${listingId}/insights`, { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((j) => { if (alive) { if (j?.success) { setData(j.insights); setFailed(false); } else setFailed(true); } })
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [listingId, refreshKey]);

  if (failed) return <p className="text-sm text-ink-muted">{tp('More details about this loan could not be loaded right now.')}</p>;
  if (!data) return <div className="h-40 rounded-2xl bkc-skeleton" aria-hidden="true" />;

  const p = data.borrowerProfile;
  const f = data.fundingHistory;
  const fees = data.fees;
  const ex = data.yourExposure;

  return (
    <>
      <section className={card} aria-labelledby="li-profile">
        <h2 id="li-profile" className={heading}><Info className="w-5 h-5 text-brand-600" aria-hidden="true" /> {tp('Borrower profile in bands')}</h2>
        <p className="text-sm text-ink-muted">{tp("Ranges only. The borrower's identity is shared only after you commit and the borrower has agreed to it.")}</p>
        <dl className="divide-y divide-rule dark:divide-slate-800">
          <Row label={tp('Platform score and grade')} value={p.assessed ? `${p.platformScore} · ${humanizeCode(p.riskGrade || '')}` : 'Not assessed'} />
          <Row label={tp('Monthly income')} value={p.incomeBand ? <>{p.incomeBand}<IncomeBasisNote basis={p.incomeBasis} /></> : tp('Not assessed')} />
          <Row label={tp('Existing EMIs')} value={p.existingObligationsBand || tp('Not assessed')} />
          <Row label={tp('EMIs as a share of income, after this loan')} value={p.foirAfterThisLoanBand || tp('Not assessed')} />
          <Row label={tp('Work')} value={p.employmentType ? `${p.employmentType}${p.employmentLength ? `, ${p.employmentLength.toLowerCase()}` : ''}` : 'Not given'} />
          <Row label={tp('City')} value={p.cityTier ? humanizeCode(p.cityTier) : tp('Not given')} />
        </dl>
        <p className="text-xs text-ink-muted">{p.scoreLabel}.</p>
      </section>

      <section className={card} aria-labelledby="li-funding">
        <h2 id="li-funding" className={heading}><Users className="w-5 h-5 text-brand-600" aria-hidden="true" /> {tp('Funding so far')}</h2>
        <p className="text-sm text-ink-soft">
          {f.lendersCommitted === 0
            ? tp('No lender has committed yet.')
            : `${f.lendersCommitted} ${f.lendersCommitted === 1 ? 'lender has' : 'lenders have'} committed ${rupees(f.committedPaise)} of ${rupees(f.targetPaise)} (${Number(f.fundedPct).toFixed(1)}%).`}
          {' '}{tp('Lenders are not named.')}
        </p>
        {f.fundingClosesOn && (
          <p className="text-sm text-ink-soft">
            {tp('Funding closes on')} {new Date(`${f.fundingClosesOn}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}{tp('. If the loan is not fully funded by then, the listing closes and every commitment lapses. No money is taken from you before a loan is fully funded and signed.')}
          </p>
        )}
        {f.entries.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{tp('Commitments on this loan by date')}</caption>
              <thead><tr className="text-left text-ink-muted"><th className="py-1 font-medium">{tp('Date')}</th><th className="py-1 font-medium text-right">{tp('Amount')}</th></tr></thead>
              <tbody>
                {f.entries.map((e: any, i: number) => (
                  <tr key={i} className="border-t border-rule dark:border-slate-800"><td className="py-1">{e.date}</td><td className="py-1 text-right money">{rupees(e.amountPaise)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={card} aria-labelledby="li-fees">
        <h2 id="li-fees" className={heading}><ReceiptIndianRupee className="w-5 h-5 text-brand-600" aria-hidden="true" /> {tp('Fees, before you decide')}</h2>
        <dl className="divide-y divide-rule dark:divide-slate-800">
          <Row label={tp('Fee charged to you')} value={fees.lender.amountText} />
          <Row label={tp('Fee charged to the borrower')} value={`${(fees.borrower.feeBps / 100).toFixed(2)}% + ${fees.borrower.gstPct}% GST = ${rupees(fees.borrower.amountPaise)}`} />
          {fees.borrowerLatePayment && (
            <Row
              label={tp('Late payment charge (borrower)')}
              value={`${rupees(fees.borrowerLatePayment.perMissedInstalmentPaise)}${fees.borrowerLatePayment.gstApplies ? ' + GST' : ''}${tp(' per late EMI')}${fees.borrowerLatePayment.levied ? '' : tp(' (draft, not charged today)')}`}
            />
          )}
        </dl>
        <p className="text-sm text-ink-soft">{fees.lender.description}{tp(" The borrower's fee is ")}{fees.borrower.when.charAt(0).toLowerCase() + fees.borrower.when.slice(1)}</p>
        <ul className="text-sm text-ink-muted list-disc pl-5 space-y-0.5">
          {fees.notes.map((n: string) => <li key={n}>{n}</li>)}
        </ul>
        <p className="text-xs text-ink-muted">{tp('Fee schedule: draft, pending board approval.')}</p>
      </section>

      {ex && (
        <section className={card} aria-labelledby="li-exposure">
          <h2 id="li-exposure" className={heading}><PieChart className="w-5 h-5 text-brand-600" aria-hidden="true" /> {tp('Your exposure')}</h2>
          <p className="text-sm text-ink-muted">{ex.informationOnly}</p>
          <dl className="divide-y divide-rule dark:divide-slate-800">
            <Row label={tp('You have committed to this loan')} value={rupees(ex.onThisLoanPaise)} />
            <Row label={tp('Room left with this borrower (limit ₹50,000)')} value={rupees(ex.perBorrowerHeadroomPaise)} />
            {ex.aggregate && <Row label={tpv('Room left across all P2P lending (limit {cap})', { cap: rupees(ex.aggregate.capPaise) })} value={rupees(ex.aggregate.headroomPaise)} />}
          </dl>
          {ex.byGrade.length > 0 && (
            <div>
              <p className="text-sm font-medium text-ink-soft mb-1">{tp('Your open commitments by grade')}</p>
              <ul className="space-y-1">
                {ex.byGrade.map((g: any) => (
                  <li key={g.grade} className="text-sm">
                    <div className="flex justify-between"><span>{humanizeCode(g.grade)}</span><span className="money">{rupees(g.amountPaise)} · {g.sharePct}%</span></div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div className="h-1.5 bg-brand-600" style={{ width: `${Math.min(100, g.sharePct)}%` }} /></div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </>
  );
}
