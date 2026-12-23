'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { SelectField } from '@/components/ui/SelectField';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel,
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { IdentityWorkflowRunsTable } from '@/components/admin/IdentityWorkflowRunsTable';

const ACTION_LABELS: Record<string, string> = {
  ASSIGN: 'Assigned',
  MAKER_RECOMMEND: 'Recommendation recorded',
  CHECKER_DECIDE: 'Decision recorded',
};

// Phase 66: every maker recommendation and checker decision carries the reviewer's own reason.
type ReviewDraft = { caseId: string; action: 'MAKER_RECOMMEND' | 'CHECKER_DECIDE'; choice: string; label: string };
const MIN_NOTE = 10;

export default function AdminKycOperationsPage() {
  const [cases, setCases] = useState<any[]>([]);
  const [providerNotice, setProviderNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [review, setReview] = useState<ReviewDraft | null>(null);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const openReview = (draft: ReviewDraft) => {
    setReview(draft);
    setNote('');
  };
  const submitReview = async () => {
    if (!review || note.trim().length < MIN_NOTE) return;
    setSubmitting(true);
    const payload =
      review.action === 'MAKER_RECOMMEND'
        ? { action: review.action, recommendation: review.choice, notes: note.trim() }
        : { action: review.action, decision: review.choice, notes: note.trim() };
    await act(review.caseId, payload);
    setSubmitting(false);
    setReview(null);
    setNote('');
  };

  const loadRequest = useCallback(() => {
    const qs = new URLSearchParams();
    if (statusFilter) qs.set('status', statusFilter);
    fetch(`/api/v1/admin/kyc?${qs.toString()}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        setCases(j.cases || []);
        setProviderNotice(j.providerNotice || '');
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
      .finally(() => setLoading(false));
  }, [statusFilter]);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    return loadRequest();
  }, [loadRequest]);

  useEffect(() => {
    loadRequest();
  }, [loadRequest]);

  const act = async (caseId: string, payload: Record<string, any>) => {
    setFeedback(null);
    const res = await fetch('/api/v1/admin/kyc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
      credentials: 'same-origin',
      body: JSON.stringify({ caseId, ...payload }),
    });
    const j = await res.json();
    setFeedback(
      res.ok && j.success
        ? `${ACTION_LABELS[payload.action] || 'Saved'} for case ${caseId}.`
        : `Not done: ${friendlyErrorMessage(j.error || `HTTP ${res.status}`)}`
    );
    load();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Identity checks"
        description="Review identity checks. A maker recommends and a different checker decides. In the sandbox, provider checks are simulated and live calls are off."
        breadcrumbs={[{ label: 'Identity checks' }]}
      />

      {providerNotice && (
        <div className="p-3 rounded-lg border border-amber-200 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
          {providerNotice}
        </div>
      )}

      {feedback && (
        <div role="status" className="p-3 rounded-lg border border-brand-200 bg-brand-50 text-sm text-brand-900">{feedback}</div>
      )}

      <div className="flex items-center gap-3 text-sm">
        <label htmlFor="kyc-status" className="text-ink-muted">Show</label>
        <SelectField
          id="kyc-status"
          size="sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-auto min-w-[190px]"
        >
          <option value="">All checks</option>
          <option value="PENDING">Pending</option>
          <option value="MANUAL_REVIEW">Needs manual review</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
          <option value="FAILED">Failed</option>
        </SelectField>
      </div>

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : cases.length === 0 ? (
        <AdminEmptyState title="No identity checks waiting" description="Checks appear here as customers go through onboarding." />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3">Customer and check</th>
                <th className="px-4 py-3">How it was checked</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Maker</th>
                <th className="px-4 py-3">Checker (a different person)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {cases.map((c) => (
                <React.Fragment key={c.id}>
                <tr>
                  <td className="px-4 py-3">
                    <div className="font-semibold">
                      {adminLabel(c.verification_type)}{' '}
                      <span className="font-normal text-ink-muted">
                        ·{' '}
                        <Link
                          href={String(c.participant_type || '').includes('LENDER') ? `/admin/lenders/${c.participant_id}` : `/admin/borrowers/${c.participant_id}`}
                          className="text-[var(--bkc-primary)] font-medium hover:underline"
                        >
                          customer #{c.participant_id}
                        </Link>
                      </span>
                    </div>
                    <div className="text-xs text-ink-muted">{c.email} · {c.input_identifier_masked}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div>{adminLabel(c.verificationMode)}</div>
                    <div className="text-xs text-ink-muted" title={c.provider_name}>{adminLabel(c.provider_name)}</div>
                    {c.identityDocChecks?.digilocker && (
                      <div className="text-xs text-ink-muted">
                        DigiLocker Aadhaar: {c.identityDocChecks.digilocker.status === 'RETRIEVED'
                          ? `fetched (XXXX ${c.identityDocChecks.digilocker.aadhaarLast4})`
                          : `${adminLabel(c.identityDocChecks.digilocker.status)}${c.identityDocChecks.digilocker.failureCode ? ` (${c.identityDocChecks.digilocker.failureCode})` : ''}`}
                      </div>
                    )}
                    {c.identityDocChecks?.selfie && (
                      <div className="text-xs text-ink-muted">
                        Selfie: liveness {adminLabel(c.identityDocChecks.selfie.liveness)}
                        {c.identityDocChecks.selfie.livenessScore !== null ? ` (${c.identityDocChecks.selfie.livenessScore})` : ''}, face match{' '}
                        {adminLabel(c.identityDocChecks.selfie.face)}
                        {c.identityDocChecks.selfie.faceScore !== null ? ` (${c.identityDocChecks.selfie.faceScore})` : ''}
                        {c.identityDocChecks.selfie.failureCode ? ` · ${c.identityDocChecks.selfie.failureCode}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3"><AdminStatusBadge status={c.status} /></td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => act(c.id, { action: 'ASSIGN' })} className="px-2.5 py-1 rounded-md border border-rule bg-white dark:bg-slate-800 text-xs font-semibold">Assign to me</button>
                      <button type="button" onClick={() => openReview({ caseId: c.id, action: 'MAKER_RECOMMEND', choice: 'APPROVE', label: 'Recommend approval' })} className="px-2.5 py-1 rounded-md bg-brand-600 text-white text-xs font-semibold">Recommend approval</button>
                      <button type="button" onClick={() => openReview({ caseId: c.id, action: 'MAKER_RECOMMEND', choice: 'REJECT', label: 'Recommend rejection' })} className="px-2.5 py-1 rounded-md border border-rule bg-white dark:bg-slate-800 text-xs font-semibold">Recommend rejection</button>
                    </div>
                  </td>
                  <td className="px-4 py-3 border-l border-rule">
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => openReview({ caseId: c.id, action: 'CHECKER_DECIDE', choice: 'APPROVED', label: 'Approve' })} className="px-2.5 py-1 rounded-md bg-credit text-white text-xs font-semibold">Approve</button>
                      <button type="button" onClick={() => openReview({ caseId: c.id, action: 'CHECKER_DECIDE', choice: 'REJECTED', label: 'Reject' })} className="px-2.5 py-1 rounded-md bg-debit text-white text-xs font-semibold">Reject</button>
                    </div>
                  </td>
                </tr>
                {review && review.caseId === c.id && (
                  <tr className="bg-brand-50/60 dark:bg-brand-950/30">
                    <td colSpan={5} className="px-4 py-3">
                      <label htmlFor={`review-note-${c.id}`} className="block text-sm font-semibold text-ink dark:text-slate-100">
                        {review.label}: why? <span className="font-normal text-ink-muted">This goes into the audit trail in your name.</span>
                      </label>
                      <textarea
                        id={`review-note-${c.id}`}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        rows={2}
                        className="mt-1.5 w-full max-w-2xl rounded-lg border border-rule bg-white dark:bg-slate-900 px-3 py-2 text-sm"
                        placeholder="For example: name and date of birth match the PAN record; bank proof is in the name of the customer."
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <button type="button" onClick={submitReview} disabled={submitting || note.trim().length < MIN_NOTE} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
                          {submitting ? 'Saving…' : review.label}
                        </button>
                        <button type="button" onClick={() => setReview(null)} className="rounded-lg border border-rule px-3 py-1.5 text-sm">Cancel</button>
                        {note.trim().length < MIN_NOTE && <span className="text-xs text-ink-muted">At least {MIN_NOTE} characters.</span>}
                      </div>
                    </td>
                  </tr>
                )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <IdentityWorkflowRunsTable />
    </div>
  );
}
