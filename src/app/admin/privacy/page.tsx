'use client';

// =============================================================================
// Phase 24: Admin & Compliance DPDP Privacy & PMLA Retention Governance Console
// Route: /admin/privacy
// Enforces Maker-Checker dual control on DPDP erasure/correction decisions and
// statutory Legal Hold placement/release over record_retention_entries.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
} from '@/components/admin/AdminComponents';

export default function AdminPrivacyGovernancePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [holdParticipantId, setHoldParticipantId] = useState('');
  const [holdReason, setHoldReason] = useState('');

  const loadRequest = useCallback(() => {
    fetch('/api/v1/admin/privacy', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) {
          throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 401 || r.status === 403 };
        }
        setData(j);
      })
      .catch((e) => setError({ msg: e.message || 'Failed to load privacy governance data.', forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, []);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  const postAction = async (payload: Record<string, any>, successLabel: string) => {
    setMsg(null);
    const res = await fetch('/api/v1/admin/privacy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    const j = await res.json().catch(() => ({}));
    setMsg(res.ok && j.success ? successLabel : `Blocked: ${j.error || `HTTP ${res.status}`}`);
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return (
      <AdminErrorState
        title="Privacy & Statutory Retention Restricted"
        message={error?.msg || 'Failed'}
        forbidden={error?.forbidden}
        onRetry={load}
      />
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="DPDP Privacy &amp; PMLA Retention Governance"
        description="Maker-Checker review for DPDP data subject requests (DSAR, Correction, Erasure), PMLA 5-year dual clocks, and Legal Holds."
        breadcrumbs={[{ label: 'Privacy & Retention' }]}
      />

      <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
        {data.governanceBoundaryNotice}
      </div>
      {msg && (
        <div className="p-3 rounded-lg border border-indigo-200 bg-indigo-50 text-xs text-indigo-900">
          {msg}
        </div>
      )}

      {/* Place Statutory Legal Hold */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
          Place Statutory Legal Hold (Freezes DPDP Erasure)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <input
            type="number"
            min="1"
            placeholder="Participant ID (e.g. 101)"
            value={holdParticipantId}
            onChange={(e) => setHoldParticipantId(e.target.value)}
            className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800"
          />
          <input
            type="text"
            placeholder="Regulatory / investigation reason (min 5 chars)"
            value={holdReason}
            onChange={(e) => setHoldReason(e.target.value)}
            className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800"
          />
          <button
            type="button"
            onClick={() =>
              postAction(
                {
                  action: 'PLACE_LEGAL_HOLD',
                  participantId: Number(holdParticipantId),
                  reason: holdReason,
                },
                `Legal hold placed on Participant #${holdParticipantId}.`
              )
            }
            className="px-4 py-2 rounded-lg font-semibold bg-rose-600 hover:bg-rose-700 text-white"
          >
            Place Legal Hold
          </button>
        </div>
      </div>

      {/* DPDP Data Subject Requests */}
      {(data.requests || []).length === 0 ? (
        <AdminEmptyState
          title="No DPDP data subject requests"
          description="Customer DSAR exports, data correction tickets, and erasure evaluations appear here."
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Request &amp; Participant</th>
                <th className="px-4 py-3">Evaluation Snapshot</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Maker-Checker Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.requests.map((r: any) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">
                      {r.request_type} • Participant #{r.participant_id} ({r.participant_type})
                    </div>
                    <div className="text-[11px] text-slate-500">{r.reason}</div>
                    {r.export_sha256 && (
                      <div className="font-mono text-[10px] text-slate-500">SHA-256: {String(r.export_sha256).slice(0, 18)}...</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-[11px] text-slate-600 dark:text-slate-400">
                    {r.evaluation_snapshot?.blockerCode || r.evaluation_snapshot?.reason || 'Standard DSAR/Correction'}
                  </td>
                  <td className="px-4 py-3">
                    <AdminStatusBadge status={r.status} />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    {(r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW') && (
                      <button
                        type="button"
                        onClick={() =>
                          postAction(
                            {
                              action: 'MAKER_RECOMMEND',
                              requestId: Number(r.id),
                              recommendation: r.request_type === 'ERASURE_REQUEST' ? 'APPROVE_ERASURE' : 'APPROVE_CORRECTION',
                              notes: 'Maker verified identity and statutory retention prerequisites.',
                            },
                            `Maker recommendation recorded for request #${r.id}.`
                          )
                        }
                        className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold"
                      >
                        Maker Recommend
                      </button>
                    )}
                    {r.status !== 'COMPLETED' && r.status !== 'APPROVED_FOR_ANONYMIZATION' && (
                      <button
                        type="button"
                        onClick={() =>
                          postAction(
                            {
                              action: 'CHECKER_DECIDE',
                              requestId: Number(r.id),
                              decision: 'APPROVE',
                              notes: 'Checker independent verification completed.',
                            },
                            `Checker decision recorded for request #${r.id}.`
                          )
                        }
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                      >
                        Checker Approve
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Statutory Retention Entries & Active Legal Holds */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-500">
          Statutory Retention Entries &amp; Legal Holds ({(data.retentionEntries || []).length})
        </div>
        {(data.retentionEntries || []).length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No record retention entries or legal holds recorded yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Participant &amp; Category</th>
                <th className="px-4 py-3">Retention Window</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Hold Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.retentionEntries.map((e: any) => (
                <tr key={e.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">Participant #{e.participant_id} • {e.record_category}</div>
                    {e.legal_hold_reason && <div className="text-[11px] text-rose-600">{e.legal_hold_reason}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                    Until {String(e.retention_end_date).slice(0, 10)}
                  </td>
                  <td className="px-4 py-3">
                    <AdminStatusBadge status={e.retention_status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {e.is_legal_hold && (
                      <button
                        type="button"
                        onClick={() =>
                          postAction(
                            {
                              action: 'RELEASE_LEGAL_HOLD',
                              entryId: e.id,
                              releaseNote: 'Compliance review completed; legal hold lifted.',
                            },
                            `Legal hold released for entry ${String(e.id).slice(0, 8)}.`
                          )
                        }
                        className="px-2.5 py-1 rounded border border-slate-300 font-semibold hover:bg-slate-50"
                      >
                        Release Hold
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
