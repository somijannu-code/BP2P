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
  adminLabel
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { ReviewNoteBox } from '@/components/admin/ReviewNoteBox';
import { useStaffPermissions } from '@/components/admin/useStaffPermissions';
import { formatIndiaDate } from '@/lib/ui/format';

export default function AdminPrivacyGovernancePage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [holdParticipantId, setHoldParticipantId] = useState('');
  const [holdReason, setHoldReason] = useState('');
  const { can } = useStaffPermissions();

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
    setMsg(res.ok && j.success ? successLabel : friendlyErrorMessage(new Error(j.error || `HTTP ${res.status}`)));
    load();
  };

  if (loading) return <AdminLoadingSkeleton />;
  if (error || !data) {
    return (
      <AdminErrorState
        title="Couldn&apos;t load this screen"
        message={error?.msg || 'Failed'}
        forbidden={error?.forbidden}
        onRetry={load}
      />
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Privacy and retention"
        description="Customer data requests (access, correction, erasure) with maker and checker review, record-keeping clocks and legal holds."
        breadcrumbs={[{ label: 'Privacy and retention' }]}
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
      {can('MANAGE_PRIVACY_GOVERNANCE') && (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="text-xs font-bold text-slate-500">
          Place Statutory Legal Hold (Freezes DPDP Erasure)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <input
            type="number"
            min="1"
            aria-label="Customer number"
            placeholder="Customer number, for example 101"
            value={holdParticipantId}
            onChange={(e) => setHoldParticipantId(e.target.value)}
            className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800"
          />
          <input
            type="text"
            aria-label="Why the records must be kept"
            placeholder="Why the records must be kept (at least 5 characters)"
            value={holdReason}
            onChange={(e) => setHoldReason(e.target.value)}
            className="px-3 py-2 rounded-lg border bg-slate-50 dark:bg-slate-800"
          />
          <button
            type="button"
            disabled={!holdParticipantId || holdReason.trim().length < 5}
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
            className="px-4 py-2 rounded-lg font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
          >
            Place Legal Hold
          </button>
        </div>
      </div>
      )}

      {/* DPDP Data Subject Requests */}
      {(data.requests || []).length === 0 ? (
        <AdminEmptyState
          title="No customer data requests"
          description="Customer DSAR exports, data correction tickets, and erasure evaluations appear here."
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Request &amp; participant</th>
                <th className="px-4 py-3">Evaluation snapshot</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Maker-checker action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.requests.map((r: any) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">
                      {adminLabel(r.request_type)} · customer #{r.participant_id} ({adminLabel(r.participant_type)})
                    </div>
                    <div className="text-xs text-slate-500">{r.reason}</div>
                    {r.export_sha256 && (
                      <div className="font-mono text-xs text-slate-500">SHA-256: {String(r.export_sha256).slice(0, 18)}...</div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                    {r.evaluation_snapshot?.blockerCode || r.evaluation_snapshot?.reason || 'Standard DSAR/Correction'}
                  </td>
                  <td className="px-4 py-3">
                    <AdminStatusBadge status={r.status} />
                  </td>
                  <td className="px-4 py-3 text-right space-y-2 align-top">
                    {(r.status === 'SUBMITTED' || r.status === 'UNDER_REVIEW') && can('RECOMMEND_PRIVACY_GOVERNANCE') && (
                      <ReviewNoteBox
                        hint="Check the customer's identity and whether any record must be kept by law. A different person decides."
                        actions={[
                          { label: 'Recommend refusing', tone: 'danger', run: (notes) => postAction({ action: 'MAKER_RECOMMEND', requestId: Number(r.id), recommendation: 'REJECT', notes }, 'Recommendation saved. A checker decides next.') },
                          {
                            label: 'Recommend approval',
                            tone: 'primary',
                            run: (notes) =>
                              postAction(
                                { action: 'MAKER_RECOMMEND', requestId: Number(r.id), recommendation: r.request_type === 'ERASURE_REQUEST' ? 'APPROVE_ERASURE' : 'APPROVE_CORRECTION', notes },
                                'Recommendation saved. A checker decides next.'
                              ),
                          },
                        ]}
                      />
                    )}
                    {r.status !== 'COMPLETED' && r.status !== 'APPROVED_FOR_ANONYMIZATION' && can('MANAGE_PRIVACY_GOVERNANCE') && (
                      <ReviewNoteBox
                        hint="You must be a different person from the maker and the requester."
                        actions={[
                          { label: 'Refuse', tone: 'danger', run: (notes) => postAction({ action: 'CHECKER_DECIDE', requestId: Number(r.id), decision: 'REJECT', notes }, 'Request refused.') },
                          { label: 'Approve', tone: 'primary', run: (notes) => postAction({ action: 'CHECKER_DECIDE', requestId: Number(r.id), decision: 'APPROVE', notes }, 'Request approved.') },
                        ]}
                      />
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
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500">
          Statutory Retention Entries &amp; Legal Holds ({(data.retentionEntries || []).length})
        </div>
        {(data.retentionEntries || []).length === 0 ? (
          <div className="p-6 text-xs text-slate-500">No record retention entries or legal holds recorded yet.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Participant &amp; category</th>
                <th className="px-4 py-3">Retention window</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Hold control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.retentionEntries.map((e: any) => (
                <tr key={e.id}>
                  <td className="px-4 py-3">
                    <div className="font-bold">Participant #{e.participant_id} • {e.record_category}</div>
                    {e.legal_hold_reason && <div className="text-xs text-rose-600">{e.legal_hold_reason}</div>}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">
                    Until {formatIndiaDate(e.retention_end_date)}
                  </td>
                  <td className="px-4 py-3">
                    <AdminStatusBadge status={e.retention_status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {e.is_legal_hold && can('MANAGE_PRIVACY_GOVERNANCE') && (
                      <ReviewNoteBox
                        label="Release note"
                        placeholder="Why can this hold be released? (at least 10 characters)"
                        actions={[{ label: 'Release hold', tone: 'plain', run: (releaseNote) => postAction({ action: 'RELEASE_LEGAL_HOLD', entryId: e.id, releaseNote }, 'Legal hold released.') }]}
                      />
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
