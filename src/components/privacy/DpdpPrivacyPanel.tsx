'use client';

// =============================================================================
// Phase 24: Customer DPDP Privacy Rights & Retention Status Panel
// Shared across /borrower/settings and /lender/settings
// Connects to /api/v1/privacy/requests (CSRF + session-bound participant scope)
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldAlert, Download, Trash2, FileEdit, CheckCircle2, Lock } from 'lucide-react';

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
      setFeedback({ type: 'err', text: 'Please enter a brief reason (at least 3 characters) before submitting.' });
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
          text: `DSAR export generated (SHA-256: ${String(j.exportPayload.exportSha256 || '').slice(0, 16)}...).`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `Request recorded with status: ${j.request?.status || 'SUBMITTED'}.`,
        });
      }
      setReason('');
      load();
    } catch (e: any) {
      setFeedback({ type: 'err', text: e.message || 'Failed to submit DPDP request.' });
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
            <Lock className="w-4 h-4 text-indigo-600" />
            DPDP Data Rights &amp; PMLA 5-Year Retention
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Exercise Data Subject Access (DSAR) export, correction, or erasure evaluation under DPDP Act 2023 and PMLA 2002 Section 12(1).
          </p>
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Loading statutory retention and DPDP request history...</p>
      ) : loadError ? (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button type="button" onClick={load} className="px-2.5 py-1 rounded border border-amber-300 font-semibold">
            Retry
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
                  Erasure Eligibility: {data.erasureEligibility.isPermitted ? 'ELIGIBLE FOR REVIEW' : data.erasureEligibility.blockerCode || 'STATUTORY_HOLD'}
                </div>
                <div className="mt-0.5">{data.erasureEligibility.reason}</div>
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
              Request Details / Correction or Erasure Reason
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Specify fields to correct or context for DPDP erasure review..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitRequest('DSAR_EXPORT')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export My Data (DSAR JSON)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitRequest('DATA_CORRECTION')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <FileEdit className="w-3.5 h-3.5" />
              Request Data Correction
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => submitRequest('ERASURE_REQUEST')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-rose-300 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Request Erasure Evaluation
            </button>
            {lastExport && (
              <button
                type="button"
                onClick={downloadExport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Download className="w-3.5 h-3.5" />
                Download DSAR JSON
              </button>
            )}
          </div>

          <div className="pt-2 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Submitted DPDP Privacy Requests ({(data?.requests || []).length})
            </div>
            {(data?.requests || []).length === 0 ? (
              <p className="text-xs text-slate-500">No DPDP data export, correction, or erasure requests submitted yet.</p>
            ) : (
              <div className="space-y-2">
                {data.requests.slice(0, 5).map((r: any) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-slate-800 dark:text-slate-200">
                        {r.request_type} • <span className="font-mono text-[11px]">{String(r.request_uuid).slice(0, 8)}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">{r.reason}</div>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 shrink-0">
                      {r.status}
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
