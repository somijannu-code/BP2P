'use client';
// Phase 70: from a fully funded listing to a signed-ready agreement draft.
// 1) Start loan formation for fully funded listings (creates the readiness evaluation).
// 2) A maker recommends; a different checker decides. Each needs the reviewer's own note.
// 3) After approval, create the agreement draft for the borrower and lenders to accept.
// Nothing here moves money; payouts happen on the disbursement desk (sandbox).

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  AdminPageHeader,
  AdminStatusBadge,
  AdminErrorState,
  AdminEmptyState,
  AdminLoadingSkeleton,
  getAdminCsrfHeaders,
  adminLabel,
  plainCodesInText,
} from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr } from '@/lib/ui/format';

type Evaluation = {
  id: string;
  referenceNumber: string | null;
  marketplaceListingId: string | null;
  anonymizedBorrowerCode: string | null;
  requestedPrincipalPaise: string;
  eligibleCommittedPaise: string;
  eligibleLenderCount: number;
  readinessStatus: string;
  isFormationReady: boolean;
  snapshotHash: string;
  makerUserId: string | null;
  makerRecommendation: string | null;
  checkerUserId: string | null;
  checkerDecision: string | null;
  blockers: unknown[];
  agreementId: string | null;
  agreementNumber: string | null;
  agreementStatus: string | null;
};

type Funded = {
  listingId: string;
  loanRequestId: string | null;
  referenceNumber: string | null;
  anonymizedBorrowerCode: string;
  targetPaise: string;
  fundedPaise: string;
  tenureMonths: number;
  interestRateBps: number;
};

type Viewer = { authUserId: number | null; role: string; permissions: string[] };

const AGREEMENT_DRAFT_ROLES = ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN'];

async function postJson(url: string, body: Record<string, unknown>) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.success === false) throw new Error(j.error || `HTTP ${res.status}`);
  return j;
}

function blockerText(b: unknown): string {
  if (typeof b === 'string') return plainCodesInText(b);
  if (b && typeof b === 'object') {
    const o = b as Record<string, unknown>;
    const code = o.code ? String(o.code) : '';
    const text = String(o.message || o.reason || o.description || '');
    if (text) return plainCodesInText(text) + (code ? ` (${code})` : '');
    return code ? `${adminLabel(code)} (${code})` : JSON.stringify(o);
  }
  return plainCodesInText(String(b));
}

/** Note box plus the decision buttons for one step. Buttons stay disabled until the note has 10+ characters. */
function DecisionBox({
  hint,
  actions,
}: {
  hint: string;
  actions: { label: string; tone: 'primary' | 'danger'; run: (note: string) => Promise<void> }[];
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10;
  return (
    <div className="space-y-2 text-left min-w-[260px]">
      <p className="text-xs text-ink-muted">{hint}</p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={1000}
        aria-label="Review note"
        placeholder="What you checked, in your own words (at least 10 characters)"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true);
              try {
                await a.run(note.trim());
                setNote('');
              } finally {
                setBusy(false);
              }
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${
              a.tone === 'primary' ? 'bg-brand-600 text-white' : 'border border-red-300 text-red-700'
            }`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AdminDisbursementReadinessPage() {
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [funded, setFunded] = useState<Funded[]>([]);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadRequest = useCallback(() => {
    return Promise.all([
      fetch('/api/v1/operations/loan-formation/evaluations?limit=50', { credentials: 'same-origin' }).then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        return j.evaluations as Evaluation[];
      }),
      fetch('/api/v1/operations/loan-formation/funded-listings', { credentials: 'same-origin' })
        .then(async (r) => (r.ok ? ((await r.json()).listings as Funded[]) : []))
        .catch(() => [] as Funded[]),
      fetch('/api/v1/admin/me', { credentials: 'same-origin' })
        .then(async (r) => (r.ok ? (await r.json()).staff : null))
        .catch(() => null),
    ])
      .then(([evals, fl, me]) => {
        setEvaluations(evals || []);
        setFunded(fl || []);
        setViewer(me ? { authUserId: me.authUserId ?? null, role: String(me.role || ''), permissions: me.permissions || [] } : null);
      })
      .catch((e) => setError({ msg: e.message, forbidden: Boolean(e.forbidden) }))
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

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: friendlyErrorMessage(e as Error) });
    }
    load();
  };

  const can = (perm: string) => Boolean(viewer?.permissions.includes(perm));
  const canMake = can('MANAGE_LOAN_FORMATION_MAKER');
  const canCheck = can('DECIDE_LOAN_FORMATION_CHECKER') && viewer?.role !== 'OPERATIONS_MAKER';
  const canDraftAgreement = Boolean(viewer && AGREEMENT_DRAFT_ROLES.includes(viewer.role));

  const nextStep = (e: Evaluation) => {
    if (e.agreementId) {
      return (
        <div className="text-xs text-ink-soft">
          Agreement {e.agreementNumber || `#${e.agreementId}`} · {humanizeCode(e.agreementStatus || '')}{' '}
          <Link href="/admin/agreements" className="font-semibold text-brand-700 underline">Open agreements</Link>
        </div>
      );
    }
    if (e.checkerDecision === 'REJECTED') return <span className="text-xs text-ink-muted">Rejected by the checker</span>;
    if (e.checkerDecision === 'APPROVED') {
      if (!e.isFormationReady) return <span className="text-xs text-ink-muted">Approved, but not ready: see blockers</span>;
      return canDraftAgreement ? (
        <button
          type="button"
          onClick={() =>
            act(
              () => postJson('/api/v1/agreements', { readinessEvaluationId: e.id }),
              'Agreement draft created. Publish it on the Agreements page so the borrower and lenders can accept it.'
            )
          }
          className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold"
        >
          Create agreement
        </button>
      ) : (
        <span className="text-xs text-ink-muted">Approved. An operations maker creates the agreement.</span>
      );
    }
    if (!e.makerUserId) {
      return canMake ? (
        <DecisionBox
          hint="You are the maker. Your recommendation goes to a different person (checker)."
          actions={[
            { label: 'Recommend block', tone: 'danger', run: (note) => act(() => postJson(`/api/v1/operations/loan-formation/evaluations/${e.id}/maker-review`, { recommendation: 'RECOMMEND_BLOCK', notes: note }), 'Recommendation saved. A checker decides next.') },
            { label: 'Recommend loan formation', tone: 'primary', run: (note) => act(() => postJson(`/api/v1/operations/loan-formation/evaluations/${e.id}/maker-review`, { recommendation: 'RECOMMEND_FORMATION', notes: note }), 'Recommendation saved. A checker decides next.') },
          ]}
        />
      ) : (
        <span className="text-xs text-ink-muted">Waiting for a maker review</span>
      );
    }
    if (viewer?.authUserId && String(viewer.authUserId) === String(e.makerUserId)) {
      return <span className="text-xs text-ink-muted">You made the recommendation. A different person must decide.</span>;
    }
    return canCheck ? (
      <DecisionBox
        hint={`Maker recommended: ${humanizeCode(e.makerRecommendation || '')}.`}
        actions={[
          { label: 'Reject', tone: 'danger', run: (note) => act(() => postJson(`/api/v1/operations/loan-formation/evaluations/${e.id}/checker-decision`, { decision: 'REJECTED', notes: note, expectedSnapshotHash: e.snapshotHash }), 'Decision saved.') },
          { label: 'Approve', tone: 'primary', run: (note) => act(() => postJson(`/api/v1/operations/loan-formation/evaluations/${e.id}/checker-decision`, { decision: 'APPROVED', notes: note, expectedSnapshotHash: e.snapshotHash }), 'Approved. The agreement can now be created.') },
        ]}
      />
    ) : (
      <span className="text-xs text-ink-muted">Waiting for a checker decision</span>
    );
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Ready to disburse"
        description="Fully funded loans go through loan formation here: a maker recommends, a different checker decides, then the agreement is created. Payouts happen on the disbursement desk."
        breadcrumbs={[{ label: 'Ready to disburse' }]}
      />

      {msg && (
        <div className={`p-3 rounded-lg border text-sm ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {msg.text}
        </div>
      )}

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={load} />
      ) : (
        <>
          {funded.length > 0 && (
            <section className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-rule dark:divide-slate-800" aria-labelledby="funded-heading">
              <h2 id="funded-heading" className="px-4 py-3 text-sm font-semibold text-ink dark:text-white">Fully funded, loan formation not started</h2>
              {funded.map((f) => (
                <div key={f.listingId} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-semibold">Listing #{f.listingId} · {f.anonymizedBorrowerCode}</div>
                    <div className="text-xs text-ink-muted">
                      {f.referenceNumber ? `${f.referenceNumber} · ` : ''}
                      {formatInr(Number(f.fundedPaise) / 100)} committed of {formatInr(Number(f.targetPaise) / 100)} · {f.tenureMonths} months ·{' '}
                      {(f.interestRateBps / 100).toFixed(2)}%
                    </div>
                  </div>
                  {canMake ? (
                    <button
                      type="button"
                      onClick={() =>
                        act(
                          () => postJson('/api/v1/operations/loan-formation/evaluations', { marketplaceListingId: f.listingId, loanRequestId: f.loanRequestId || undefined }),
                          'Loan formation started. Review it below.'
                        )
                      }
                      className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold"
                    >
                      Start loan formation
                    </button>
                  ) : (
                    <span className="text-xs text-ink-muted">An operations maker starts loan formation</span>
                  )}
                </div>
              ))}
            </section>
          )}

          {evaluations.length === 0 ? (
            funded.length === 0 && (
              <AdminEmptyState
                title="Nothing to review"
                description="When lenders fully fund a listing it appears here, ready to start loan formation."
              />
            )
          ) : (
            <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-paper dark:bg-slate-800/60 border-b border-rule dark:border-slate-800 text-xs text-ink-muted">
                  <tr>
                    <th className="px-4 py-3">Loan</th>
                    <th className="px-4 py-3">Committed / target</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Next step</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule dark:divide-slate-800">
                  {evaluations.map((e) => (
                    <tr key={e.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="font-semibold">
                          {e.referenceNumber || `Evaluation #${e.id}`}
                          {e.anonymizedBorrowerCode ? ` · ${e.anonymizedBorrowerCode}` : ''}
                        </div>
                        <div className="text-xs text-ink-muted">{e.eligibleLenderCount} lenders</div>
                        {e.blockers.length > 0 && !e.agreementId && (
                          <ul className="mt-1 text-xs text-amber-800 dark:text-amber-300 list-disc pl-4">
                            {e.blockers.slice(0, 4).map((b, i) => (
                              <li key={i}>{blockerText(b)}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        {formatInr(Number(e.eligibleCommittedPaise) / 100)} / {formatInr(Number(e.requestedPrincipalPaise) / 100)}
                      </td>
                      <td className="px-4 py-3"><AdminStatusBadge status={e.readinessStatus} /></td>
                      <td className="px-4 py-3 text-right">{nextStep(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
