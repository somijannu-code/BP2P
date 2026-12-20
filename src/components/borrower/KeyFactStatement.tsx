'use client';
// Phase 73: Key Fact Statement shown in the signing dialog before the agreement text.
// Plain words, one screen, totals first. Reports the KFS hash so the signature can be bound to it.
import React, { useEffect, useState } from 'react';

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

export function KeyFactStatement({ agreementId, onLoaded }: { agreementId: string; onLoaded: (kfs: Kfs | null) => void }) {
  const [kfs, setKfs] = useState<Kfs | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    onLoaded(null);
    fetch(`/api/v1/agreements/${agreementId}/kfs`, { credentials: 'same-origin' })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success || !data.kfs?.hash) throw new Error(data.error || 'We could not load the Key Fact Statement. Try again.');
        if (!cancelled) { setKfs(data.kfs); setError(null); onLoaded(data.kfs); }
      })
      .catch((e) => { if (!cancelled) { setKfs(null); setError(e instanceof Error ? e.message : String(e)); } });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agreementId]);

  if (error) return <p className="text-xs text-debit">{error}</p>;
  if (!kfs) return <p role="status" className="text-xs text-ink-muted">Loading the Key Fact Statement…</p>;

  const rows: [string, string][] = [
    ['Loan amount', inr(kfs.principalPaise)],
    ['Processing fee (deducted at disbursement)', inr(kfs.processingFeePaise)],
    ['Amount paid to your bank', inr(kfs.netDisbursedPaise)],
    ['Interest rate (reducing balance)', pct(kfs.interestRateBps)],
    ['Annual percentage rate (APR, includes fees)', pct(kfs.aprBps)],
    ['Tenure', `${kfs.tenureMonths} months, ${kfs.numberOfInstalments} monthly EMIs`],
    ['Total interest', inr(kfs.totalInterestPaise)],
    ['Total cost of the loan (interest + fees)', inr(kfs.totalCostOfCreditPaise)],
  ];

  return (
    <section aria-label="Key Fact Statement" className="space-y-3">
      <h4 className="text-sm font-bold text-ink dark:text-white">Key Fact Statement</h4>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-rule dark:border-slate-700 p-3">
          <p className="text-xs text-ink-muted">Monthly EMI</p>
          <p className="text-lg font-bold text-ink dark:text-white">{inr(kfs.monthlyEmiPaise)}</p>
        </div>
        <div className="rounded-lg border border-rule dark:border-slate-700 p-3">
          <p className="text-xs text-ink-muted">Total you will repay</p>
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
          <dt className="text-ink-muted">Lenders funding this loan</dt>
          <dd className="font-semibold text-ink dark:text-white">{kfs.participatingLenders}</dd>
        </div>
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">EMI date</dt>
          <dd className="font-semibold text-ink dark:text-white text-right">
            {kfs.preferredEmiDay ? `Day ${kfs.preferredEmiDay} of each month` : 'Same date each month as the payout date'}
          </dd>
        </div>
        {kfs.penalCharges && (
          <div className="flex justify-between gap-3 py-1.5">
            <dt className="text-ink-muted">Late payment charge</dt>
            <dd className="font-semibold text-ink dark:text-white text-right">
              {inr(kfs.penalCharges.perMissedInstalmentPaise)}{kfs.penalCharges.gstApplies ? ' + GST' : ''} per late EMI
              {!kfs.penalCharges.levied && <span className="block font-normal text-ink-muted">Draft, not charged today</span>}
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">Cooling-off period</dt>
          <dd className="font-semibold text-ink dark:text-white text-right">{kfs.coolingOffDays} days after disbursement, no penalty</dd>
        </div>
        <div className="flex justify-between gap-3 py-1.5">
          <dt className="text-ink-muted">Grievance officer</dt>
          <dd className="font-semibold text-ink dark:text-white text-right">
            {kfs.grievance.name}
            {kfs.grievance.email ? ` · ${kfs.grievance.email}` : ''}
            {kfs.grievance.telephone ? ` · ${kfs.grievance.telephone}` : ''}
          </dd>
        </div>
      </dl>
      <ul className="list-disc pl-4 text-xs text-ink-muted space-y-1">
        {kfs.warnings.map((w) => <li key={w}>{w}</li>)}
      </ul>
    </section>
  );
}
