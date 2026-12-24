'use client';

// Phase 93: the customer's KYC refresh, on the Identity check page. Hidden until it is due soon.

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useI18n, LegalPhrase } from '@/lib/i18n/client';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { IdentityWorkflowPanel } from '@/components/onboarding/IdentityWorkflowPanel';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { formatIndiaDate } from '@/lib/ui/format';

interface Due {
  dueDate: string; status: 'UP_TO_DATE' | 'DUE_SOON' | 'OVERDUE'; changeReported: boolean; canConfirmNoChange: boolean;
  declarations: { NOTHING_CHANGED: string; CHANGED: string }; declarationVersion: string;
}
type Kind = 'NOTHING_CHANGED' | 'CHANGED';

export default function KycRefreshCard({ profileHref }: { profileHref: string }) {
  const { tp, tpv } = useI18n();
  const [due, setDue] = useState<Due | null>(null);
  const [kind, setKind] = useState<Kind | null>(null);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    // If this can't be loaded the card stays hidden: the page itself still works.
    fetch('/api/v1/me/kyc-refresh', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.due) setDue(j.due); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const send = async () => {
    if (!due || !kind) return;
    setBusy(true);
    setError(false);
    try {
      const r = await fetch('/api/v1/me/kyc-refresh', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...csrfHeaders() }, body: JSON.stringify({ kind, accepted: ticked, version: due.declarationVersion }) });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) throw new Error('refused');
      if (kind === 'NOTHING_CHANGED') setThanks(true);
      setDue(j.due);
      setKind(null);
      setTicked(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (thanks && due) return <Card className="p-5"><p role="status" className="text-sm">{tpv('Thank you. Your details are confirmed. We will ask again by {date}.', { date: formatIndiaDate(due.dueDate) })}</p></Card>;
  if (!due || due.status === 'UP_TO_DATE') return null;
  const verifyAgain = due.changeReported || !due.canConfirmNoChange;
  return (
    <Card className="space-y-4 p-5">
      <div className="space-y-1">
        <h2 className="text-base font-bold text-[var(--bkc-ink)]">{tp('Check your details')}</h2>
        <p className="text-sm">{tpv(due.status === 'OVERDUE' ? 'This was due on {date}. Please do it now.' : 'Please do this by {date}.', { date: formatIndiaDate(due.dueDate) })} {tp('We must check from time to time that your details are still right.')}</p>
      </div>
      {verifyAgain ? (
        <div className="space-y-3">
          <p className="text-sm">{tp('Please verify your identity again so we have your latest details. If you can’t do it here, contact us from Support.')}</p>
          <Link href={profileHref} className="inline-block text-sm font-semibold text-[var(--bkc-primary)] underline underline-offset-2">{tp('Change your mobile, email or bank account')}</Link>
          <IdentityWorkflowPanel />
        </div>
      ) : (
        <>
          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 font-medium">{tp('Has anything changed since we last checked?')}</legend>
            {([['NOTHING_CHANGED', 'No, nothing has changed'], ['CHANGED', 'Yes, something has changed']] as Array<[Kind, string]>).map(([k, label]) => (
              <label key={k} className="flex min-h-[40px] items-center gap-2"><input type="radio" name="kyc-refresh" checked={kind === k} onChange={() => { setKind(k); setTicked(false); }} />{tp(label)}</label>
            ))}
          </fieldset>
          {kind && (
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={ticked} onChange={(e) => setTicked(e.target.checked)} /><span><LegalPhrase text={due.declarations[kind]} /></span></label>
          )}
          <Button onClick={send} isLoading={busy} disabled={!kind || !ticked}>{tp('Confirm')}</Button>
        </>
      )}
      {error && <p role="alert" className="text-sm text-[var(--bkc-danger)]">{tp('We could not save this. Refresh the page and try again.')}</p>}
    </Card>
  );
}
