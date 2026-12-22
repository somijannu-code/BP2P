'use client';

// =============================================================================
// Phase 24: Customer DPDP Privacy Rights & Retention Status Panel
// Shared across /borrower/settings and /lender/settings
// Connects to /api/v1/privacy/requests (CSRF + session-bound participant scope)
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Download, Trash2, FileEdit, CheckCircle2, Lock } from 'lucide-react';
import { useI18n } from '@/lib/i18n/client';
import { formatIndiaDate, statusLabel } from '@/lib/ui/format';

// What a customer reads about whether their data can be erased (the codes stay internal).
const ERASURE_BLOCKER_TEXT: Record<string, string> = {
  ACTIVE_CONTRACT: 'We can’t erase your data while you have a loan application, agreement, loan or lending commitment in progress.',
  LEGAL_HOLD: 'Your data is on hold for a legal or regulatory review, so it can’t be erased right now.',
  STATUTORY_RETENTION: 'The law (PMLA) requires us to keep identity and financial records for 5 years after your account closes.',
};
const REQUEST_TYPE_TEXT: Record<string, string> = {
  DSAR_EXPORT: 'Copy of my data',
  DATA_CORRECTION: 'Correction',
  ERASURE_REQUEST: 'Erasure check',
};

function readCsrfHeaders(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const parts = document.cookie.split(';').map((c) => c.trim());
  const match =
    parts.find((c) => c.startsWith('bankscart_csrf=')) ||
    parts.find((c) => c.startsWith('ldc_csrf='));
  if (!match) return {};
  const token = decodeURIComponent(match.split('=').slice(1).join('='));
  return token ? { 'x-csrf-token': token } : {};
}

export default function DpdpPrivacyPanel() {
  const { tp, tpv } = useI18n();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [lastExport, setLastExport] = useState<any>(null);

  const loadRequest = useCallback(() => {
    fetch('/api/v1/privacy/requests', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) {
          throw new Error(j.error || `HTTP ${r.status}`);
        }
        setData(j);
      })
      .catch((e: any) => setLoadError(e.message || 'Unable to load DPDP privacy records.'))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  const submitRequest = async (requestType: 'DSAR_EXPORT' | 'DATA_CORRECTION' | 'ERASURE_REQUEST') => {
    setFeedback(null);
    const effectiveReason =
      reason.trim() ||
      (requestType === 'DSAR_EXPORT'
        ? 'Self-service DPDP Act 2023 Section 11 DSAR portable data export.'
        : '');

    if (effectiveReason.length < 3) {
      setFeedback({ type: 'err', text: tp('Please tell us briefly what you need (at least 3 characters).') });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/privacy/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...readCsrfHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          requestType,
          reason: effectiveReason,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.success) {
        throw new Error(j.error || `Request failed (HTTP ${res.status})`);
      }

      if (requestType === 'DSAR_EXPORT' && j.exportPayload) {
        setLastExport(j.exportPayload);
        setFeedback({
          type: 'ok',
          text: tp('Your data copy is ready. Use “Download my data” to save it.'),
        });
      } else {
        setFeedback({
          type: 'ok',
          text: tpv('Request received. Status: {status}.', { status: tp(statusLabel(j.request?.status || 'SUBMITTED')) }),
        });
      }
      setReason('');
      load();
    } catch (e: any) {
      setFeedback({ type: 'err', text: e.message || tp('We couldn’t send your request. Please try again.') });
    } finally {
      setSubmitting(false);
    }
  };

  const downloadExport = () => {
    if (!lastExport) return;
    const blob = new Blob([JSON.stringify(lastExport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bankscart-dsar-participant-${lastExport.participantId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-[var(--bkc-primary)]" />
            {tp('Your data and privacy rights')}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {tp('Get a copy of your data, ask us to correct it, or ask whether it can be erased (Digital Personal Data Protection Act, 2023).')}
          </p>
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">{tp('Loading your privacy requests…')}</p>
      ) : loadError ? (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button type="button" onClick={load} className="px-2.5 py-1 rounded border border-amber-300 font-semibold">
            {tp('Retry')}
          </button>
        </div>
      ) : (
        <>
          {data?.erasureEligibility && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                data.erasureEligibility.isPermitted
                  ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-200'
                  : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-200'
              }`}
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  {data.erasureEligibility.isPermitted ? tp('Your data can be considered for erasure') : tp('Your data can’t be erased yet')}
                </div>
                <div className="mt-0.5">
                  {data.erasureEligibility.isPermitted
                    ? tp('If you ask, our team will review and confirm before anything is erased.')
                    : tp(ERASURE_BLOCKER_TEXT[String(data.erasureEligibility.blockerCode)] || 'The law requires us to keep some of your records for now.')}
                  {!data.erasureEligibility.isPermitted && data.erasureEligibility.mandatoryRetentionUntil
                    ? ' ' + tpv('Earliest date: {date}.', { date: formatIndiaDate(String(data.erasureEligibility.mandatoryRetentionUntil).slice(0, 10)) })
                    : ''}
                </div>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="space-y-2 text-xs">
            <label className="block font-semibold text-slate-700 dark:text-slate-300">
              {tp('What do you need? (for a correction or erasure)')}
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder={tp('For example: my address has changed')}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitRequest('DSAR_EXPORT')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] text-white disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {tp('Get a copy of my data')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitRequest('DATA_CORRECTION')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <FileEdit className="w-3.5 h-3.5" />
              {tp('Ask for a correction')}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitRequest('ERASURE_REQUEST')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-300 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {tp('Ask about erasing my data')}
            </button>
            {lastExport && (
              <button
                type="button"
                onClick={downloadExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Download className="w-3.5 h-3.5" />
                {tp('Download my data')}
              </button>
            )}
          </div>

          <div className="pt-2 space-y-2">
            <div className="text-xs font-bold text-slate-500">
              {tpv('Your privacy requests ({n})', { n: (data?.requests || []).length })}
            </div>
            {(data?.requests || []).length === 0 ? (
              <p className="text-xs text-slate-500">{tp('You haven’t made any privacy requests yet.')}</p>
            ) : (
              <div className="space-y-2">
                {data.requests.slice(0, 5).map((r: any) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">
                        {tp(REQUEST_TYPE_TEXT[String(r.request_type)] || statusLabel(String(r.request_type)))} · {formatIndiaDate(r.created_at)}
                      </div>
                      <div className="text-xs text-slate-500">{r.reason}</div>
                    </div>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 shrink-0">
                      {tp(statusLabel(String(r.status)))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
