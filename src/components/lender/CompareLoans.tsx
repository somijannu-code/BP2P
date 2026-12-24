'use client';
// =============================================================================
// Phase 94: compare up to three open loans side by side. Only what the lender can already see on each listing (terms and
// ranges, never who the borrower is). Loans stay in the order they were ticked: nothing is ranked, marked as best or
// suggested, and nothing can be committed from here. Each loan is still opened, read and confirmed on its own (Model A).
// =============================================================================
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Columns3 } from 'lucide-react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { IncomeBasisNote } from '@/components/lender/IncomeBasisNote';
import { RiskGradeBadge } from '@/components/lender/LenderComponents';
import { useI18n } from '@/lib/i18n/client';
import { formatIndiaDate, formatInrFromPaise, humanizeCode, statusLabel } from '@/lib/ui/format';

export const MAX_COMPARE = 3;

interface Listing {
  id: string; anonymizedBorrowerCode?: string; riskGrade?: string; interestRateBps?: number; tenureMonths?: number; targetPrincipalPaise?: string;
  remainingPrincipalPaise?: string; purposeCategory?: string; borrowerIncomeBracket?: string | null; borrowerIncomeBasis?: string | null; expiresAt?: string | null;
}
interface CompareState { chosen: Listing[]; toggle: (l: Listing) => void; clear: () => void }
const CompareContext = createContext<CompareState>({ chosen: [], toggle: () => undefined, clear: () => undefined });

export function CompareProvider({ children }: { children: React.ReactNode }) {
  const [chosen, setChosen] = useState<Listing[]>([]);
  const toggle = useCallback((l: Listing) => setChosen((prev) => {
    if (prev.some((x) => String(x.id) === String(l.id))) return prev.filter((x) => String(x.id) !== String(l.id));
    return prev.length >= MAX_COMPARE ? prev : [...prev, l];
  }), []);
  const clear = useCallback(() => setChosen([]), []);
  const value = useMemo(() => ({ chosen, toggle, clear }), [chosen, toggle, clear]);
  return (
    <CompareContext.Provider value={value}>
      {children}
      <CompareBar />
    </CompareContext.Provider>
  );
}

const codeOf = (l: Listing) => l.anonymizedBorrowerCode || `#${l.id}`;

/** The tick box on each listing. */
export function CompareToggle({ listing }: { listing: Listing }) {
  const { tp, tpv } = useI18n();
  const { chosen, toggle } = useContext(CompareContext);
  const on = chosen.some((x) => String(x.id) === String(listing.id));
  const full = !on && chosen.length >= MAX_COMPARE;
  return (
    <label className={`inline-flex min-h-[32px] items-center gap-1.5 text-xs font-medium ${full ? 'text-[var(--bkc-muted)] opacity-60' : 'cursor-pointer text-[var(--bkc-ink)]'}`}
      title={full ? tpv('You can compare {n} loans at a time', { n: MAX_COMPARE }) : undefined}>
      <input type="checkbox" checked={on} disabled={full} onChange={() => toggle(listing)} aria-label={tpv('Compare {code}', { code: codeOf(listing) })}
        className="h-4 w-4 rounded border-[var(--bkc-rule-strong)] accent-[var(--bkc-primary)]" />
      <span aria-hidden="true">{tp('Compare')}</span>
    </label>
  );
}

function CompareBar() {
  const { tp, tpv } = useI18n();
  const { chosen, clear } = useContext(CompareContext);
  const [open, setOpen] = useState(false);
  if (chosen.length === 0) return null;
  return (
    <>
      <div role="region" aria-label={tp('Compare loans')} className="sticky bottom-20 z-30 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] px-4 py-3 shadow-[var(--bkc-shadow-lg)] md:bottom-4">
        <p role="status" className="text-sm font-semibold text-[var(--bkc-ink)]">
          {tpv('{n} of {max} loans ticked', { n: chosen.length, max: MAX_COMPARE })}
          {chosen.length === 1 && <span className="block text-xs font-normal text-[var(--bkc-muted)]">{tp('Tick at least one more to compare.')}</span>}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => { setOpen(false); clear(); }}>{tp('Clear')}</Button>
          <Button variant="primary" size="sm" disabled={chosen.length < 2} onClick={() => setOpen(true)} leftIcon={<Columns3 className="h-4 w-4" aria-hidden="true" />}>{tp('Compare')}</Button>
        </div>
      </div>
      {open && <CompareSheet listings={chosen} onClose={() => setOpen(false)} />}
    </>
  );
}

function CompareSheet({ listings, onClose }: { listings: Listing[]; onClose: () => void }) {
  const { tp, tpv, lang } = useI18n();
  // null while loading, false when it could not be read; the terms from the list are shown either way.
  const [profiles, setProfiles] = useState<Record<string, any | false>>({});
  useEffect(() => {
    let live = true;
    for (const l of listings) {
      fetch(`/api/v1/marketplace/listings/${encodeURIComponent(String(l.id))}/insights`, { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (live) setProfiles((prev) => ({ ...prev, [String(l.id)]: j?.success ? j.insights.borrowerProfile : false })); })
        .catch(() => { if (live) setProfiles((prev) => ({ ...prev, [String(l.id)]: false })); });
    }
    return () => { live = false; };
  }, [listings]);

  const say = (v: unknown) => (v === null || v === undefined || v === '' ? tp('Not given') : tp(String(v)));
  const fromProfile = (l: Listing, pickValue: (p: any) => unknown): React.ReactNode => {
    const p = profiles[String(l.id)];
    if (p === undefined) return <span className="text-[var(--bkc-muted)]">…</span>;
    return p === false ? tp('Not available') : say(pickValue(p));
  };
  const rows: Array<[string, (l: Listing) => React.ReactNode]> = [
    [tp('Interest rate'), (l) => `${(Number(l.interestRateBps || 0) / 100).toFixed(2)}${tp('% a year')}`],
    [tp('Length'), (l) => (l.tenureMonths ? tpv('{n} months', { n: l.tenureMonths }) : tp('Not given'))],
    [tp('Loan amount'), (l) => formatInrFromPaise(l.targetPrincipalPaise)],
    [tp('Still needed'), (l) => formatInrFromPaise(l.remainingPrincipalPaise ?? l.targetPrincipalPaise)],
    [tp('Purpose'), (l) => (l.purposeCategory ? tp(humanizeCode(l.purposeCategory)) : tp('Not given'))],
    [tp('Our internal score'), (l) => fromProfile(l, (p) => p.platformScore ?? 'Not assessed')],
    [tp('Monthly income'), (l) => (l.borrowerIncomeBracket ? <>{l.borrowerIncomeBracket}<IncomeBasisNote basis={l.borrowerIncomeBasis} /></> : tp('Not assessed'))],
    [tp('Existing EMIs'), (l) => fromProfile(l, (p) => p.existingObligationsBand)],
    [tp('Share of income on EMIs, with this loan'), (l) => fromProfile(l, (p) => p.foirAfterThisLoanBand)],
    [tp('Type of work'), (l) => fromProfile(l, (p) => p.employmentType)],
    [tp('Time in this work'), (l) => fromProfile(l, (p) => p.employmentLength)],
    [tp('City'), (l) => { const p = profiles[String(l.id)]; return p && p.cityTier ? statusLabel(p.cityTier, lang) : fromProfile(l, (x) => x.cityTier); }],
    [tp('Funding closes'), (l) => (l.expiresAt ? formatIndiaDate(l.expiresAt) : tp('Not given'))],
  ];
  const cols = { gridTemplateColumns: `repeat(${listings.length}, minmax(0, 1fr))` };
  return (
    <BottomSheet isOpen onClose={onClose} title={tp('Compare loans')} description={tp('Shown in the order you ticked them. This is not advice: the choice is yours.')} maxWidth="2xl">
      <div className="space-y-4">
      <div className="space-y-4 text-sm" role="table" aria-label={tp('Loans side by side')}>
        <div role="row" className="sticky top-0 z-10 grid gap-3 border-b border-[var(--bkc-rule-strong)] bg-[var(--bkc-surface)] pb-3" style={cols}>
          {listings.map((l) => (
            <div key={l.id} role="columnheader" className="min-w-0 space-y-1.5">
              <RiskGradeBadge grade={l.riskGrade || ''} compact />
              <p className="break-words text-xs font-bold text-[var(--bkc-ink)]">{codeOf(l)}</p>
              <Link href={`/lender/marketplace/${l.id}`} className="inline-block py-1 text-xs font-semibold text-[var(--bkc-primary)] underline" aria-label={tpv('Read more about {code}', { code: codeOf(l) })}>{tp('Read more')}</Link>
            </div>
          ))}
        </div>
        {rows.map(([label, value]) => (
          <div key={label} role="row" className="border-b border-[var(--bkc-rule)] pb-3">
            <p role="rowheader" className="mb-1 text-xs text-[var(--bkc-muted)]">{label}</p>
            <div className="grid gap-3" style={cols} role="presentation">
              {listings.map((l) => <div key={l.id} role="cell" className="min-w-0 break-words font-medium text-[var(--bkc-ink)]">{value(l)}</div>)}
            </div>
          </div>
        ))}
      </div>
        <p className="text-xs text-[var(--bkc-muted)]">{tp('To lend, open a loan and confirm it there. Loans are unsecured and repayment is not assured.')}</p>
      </div>
    </BottomSheet>
  );
}
