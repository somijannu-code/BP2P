'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

// =============================================================================
// Borrower identity-disclosure consent (finding F65-27).
// Shows the server's consent text and version, an UNTICKED acknowledgement, and the current status.
// Withdrawal is self-service with an honest explanation of its effect. The server is authoritative:
// listings cannot be created or published without GRANTED consent.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { AgreeToTerms } from '@/components/ui/TermsConsent';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { csrfHeaders } from '@/lib/client/csrf-headers';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

interface ConsentStatus {
  status: 'GRANTED' | 'WITHDRAWN' | 'EXPIRED' | 'NOT_GIVEN';
  consentVersion: string | null;
  grantedAt: string | null;
  withdrawnAt: string | null;
  currentVersion: string;
  currentText: string;
  textMatchesRecord: boolean;
  withdrawalExplanation: string;
}

const API = '/api/v1/borrower/consents/identity-disclosure';
const day = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');

export function BorrowerIdentityConsentPanel({ context = 'settings' }: { context?: 'settings' | 'application' }) {
  const { tp } = useI18n();
  const [consent, setConsent] = useState<ConsentStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    fetch(API, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw apiError(j, 'Could not load your consent.');
        if (!cancelled) { setConsent(j.consent); setError(null); }
      })
      .catch((e: any) => { if (!cancelled) setError(friendlyErrorMessage(e, 'Could not load your consent.')); });
    return () => { cancelled = true; };
  }, [version]);

  const send = async (method: 'POST' | 'DELETE') => {
    if (!consent) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(API, {
        method,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...csrfHeaders() },
        body: method === 'POST' ? JSON.stringify({ accepted: ticked, acknowledgedVersion: consent.currentVersion }) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) setError(j.error || 'Your consent could not be updated.');
      setTicked(false);
      setConfirmWithdraw(false);
      reload();
    } finally {
      setBusy(false);
    }
  };

  if (!consent && !error) return <div className="text-xs text-slate-500" role="status">{tp('Loading consent…')}</div>;

  const granted = consent?.status === 'GRANTED' && consent.textMatchesRecord;
  const needsRenewal = consent?.status === 'GRANTED' && !consent.textMatchesRecord;

  return (
    <section aria-labelledby="identity-consent-title" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
      <div className="flex items-start gap-2">
        {granted ? <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" /> : <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" aria-hidden="true" />}
        <div>
          <h2 id="identity-consent-title" className="text-sm font-bold text-slate-900 dark:text-white">{tp('Sharing your identity with lenders who fund your loan')}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {context === 'application'
              ? tp('Required before your loan can be listed for lenders.')
              : tp('Required for your loans to be listed. You can withdraw it at any time.')}
          </p>
        </div>
      </div>

      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}

      {consent && (
        <>
          <p className="text-xs font-semibold" aria-live="polite">
            {tp('Status:')}{' '}
            {granted ? <span className="text-emerald-700 dark:text-emerald-400">{tp('Given on')} {day(consent.grantedAt)} (version {consent.consentVersion})</span>
              : needsRenewal ? <span className="text-amber-700 dark:text-amber-400">{tp('Given for an older version — please review the updated text')}</span>
              : consent.status === 'WITHDRAWN' ? <span className="text-slate-700 dark:text-slate-300">{tp('Withdrawn on')} {day(consent.withdrawnAt)}</span>
              : <span className="text-slate-700 dark:text-slate-300">{tp('Not given')}</span>}
          </p>

          {!granted && (
            <div className="space-y-3">
              <AgreeToTerms
                checked={ticked}
                onChange={setTicked}
                prefix={tp('I have read and agree to the')}
                linkLabel={tp('identity sharing consent')}
                title={tp('Sharing your identity with lenders')}
              >
                <p>{consent.currentText}</p>
                <p className="text-xs text-ink-muted">{tp('Consent text version')} {consent.currentVersion}</p>
              </AgreeToTerms>
              <button type="button" disabled={!ticked || busy} onClick={() => send('POST')}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 hover:bg-brand-700 text-white disabled:opacity-50">
                {busy ? tp('Saving…') : tp('Give consent')}
              </button>
            </div>
          )}

          {granted && (
            <div className="space-y-2">
              {!confirmWithdraw ? (
                <button type="button" onClick={() => setConfirmWithdraw(true)} className="text-xs font-semibold text-rose-700 dark:text-rose-400 hover:underline">
                  {tp('Withdraw consent')}
                </button>
              ) : (
                <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 space-y-2">
                  <p className="text-xs text-rose-900 dark:text-rose-200">{consent.withdrawalExplanation}</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setConfirmWithdraw(false)} className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700">{tp('Keep consent')}</button>
                    <button type="button" disabled={busy} onClick={() => send('DELETE')} className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50">
                      {busy ? 'Withdrawing…' : 'Withdraw consent'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default BorrowerIdentityConsentPanel;
