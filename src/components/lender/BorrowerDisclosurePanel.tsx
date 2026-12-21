'use client';
import { useI18n } from '@/lib/i18n/client';

// Borrower details disclosed to a committed lender (RBI NBFC-P2P Para 40(1)(i); Phase 65P).
// Shown only after the lender has committed; the server checks entitlement and the borrower's
// consent and logs every view. Masked PAN only.
import React, { useEffect, useState } from 'react';
import { formatRupees } from '@/lib/utils';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; d: any }
  | { kind: 'refused'; message: string };

export function BorrowerDisclosurePanel({ listingId }: { listingId: string | number }) {
  const { tp } = useI18n();
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/marketplace/listings/${listingId}/borrower-identity`, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (res) => {
        const j = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && j.success && j.disclosure) setState({ kind: 'ok', d: j.disclosure });
        else if (j.code === 'BORROWER_CONSENT_NOT_GRANTED') setState({ kind: 'refused', message: 'The borrower has not yet consented to sharing their identity. Details will appear here once they do.' });
        else if (res.status === 403) setState({ kind: 'refused', message: 'Borrower details are shown only to lenders who have committed to this loan.' });
        else setState({ kind: 'refused', message: 'Borrower details could not be loaded right now.' });
      })
      .catch(() => { if (!cancelled) setState({ kind: 'refused', message: 'Borrower details could not be loaded right now.' }); });
    return () => { cancelled = true; };
  }, [listingId]);

  return (
    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
      <div className="text-xs text-slate-400 font-semibold">{tp('Borrower details')}</div>
      {state.kind === 'loading' && <p className="text-slate-500">{tp('Loading…')}</p>}
      {state.kind === 'refused' && <p className="text-slate-600 dark:text-slate-300">{state.message}</p>}
      {state.kind === 'ok' && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
          <dt className="text-slate-500">{tp("Name (verified)")}</dt><dd className="font-semibold">{state.d.borrower.fullName}</dd>
          <dt className="text-slate-500">{tp('PAN')}</dt><dd className="font-mono">{state.d.borrower.panMasked || '—'}</dd>
          <dt className="text-slate-500">{tp('Location')}</dt><dd>{[state.d.borrower.city, state.d.borrower.state].filter(Boolean).join(', ') || '—'}</dd>
          <dt className="text-slate-500">{tp('Amount requested')}</dt><dd>₹{formatRupees(Number(state.d.loan.requestedAmountPaise || 0) / 100, false)}</dd>
          <dt className="text-slate-500">{tp('Interest rate')}</dt><dd>{state.d.loan.interestRateBps != null ? `${(state.d.loan.interestRateBps / 100).toFixed(2)}% p.a.` : '—'}</dd>
          <dt className="text-slate-500">{tp('Tenure')}</dt><dd>{state.d.loan.tenureMonths ? `${state.d.loan.tenureMonths} months` : '—'}</dd>
          <dt className="text-slate-500">{tp('Credit assessment')}</dt>
          <dd>{state.d.creditAssessment.score ?? '—'}{state.d.creditAssessment.riskCategory ? ` · ${state.d.creditAssessment.riskCategory}` : ''}</dd>
          {state.d.creditAssessment.label && <dd className="col-span-2 text-xs text-slate-500">{state.d.creditAssessment.label}</dd>}
        </dl>
      )}
    </div>
  );
}
