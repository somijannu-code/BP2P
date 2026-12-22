'use client';
// Phase 69: staff path from an approved loan request to a published listing.
// 1) An operations maker creates the listing; 2) a maker recommends it; 3) a different checker
// publishes or rejects it. Every decision needs the reviewer's own note. Lenders then choose each
// listing themselves (Model A): nothing is matched or allocated automatically.
import { statusLabel, formatInr } from '@/lib/ui/format';
import { PRICING_POLICY_NOTICE } from '@/lib/pricing/draft-pricing-policy';
import React, { useCallback, useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

type Ready = {
  loanRequestId: string;
  reference: string;
  amountPaise: string;
  tenureMonths: number;
  purpose: string;
  disclosureConsentGiven: boolean;
};

type Pending = {
  id: string;
  loanRequestReference: string;
  anonymizedBorrowerCode: string;
  riskGrade: string;
  targetPrincipalPaise: string;
  tenureMonths: number;
  interestRateBps: number;
  makerUserId: number | null;
  makerNotes: string | null;
};

async function post(url: string, body: Record<string, unknown>) {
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

function NoteActions({
  hint,
  actions,
}: {
  hint: string;
  actions: { label: string; tone: 'primary' | 'danger' | 'plain'; run: (note: string) => Promise<void> }[];
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = note.trim().length >= 10;
  const tone = {
    primary: 'bg-brand-600 text-white',
    danger: 'border border-red-300 text-red-700',
    plain: 'border border-rule',
  };
  return (
    <div className="space-y-2 min-w-[260px]">
      <p className="text-xs text-ink-muted">{hint}</p>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        aria-label="Review note"
        placeholder="Your reason, in your own words (at least 10 characters)"
        className="w-full rounded-lg border border-rule dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
      />
      <div className="flex flex-wrap justify-end gap-1.5">
        {actions.map((a) => (
          <button type="button"
            key={a.label}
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
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 ${tone[a.tone]}`}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ListingPipeline({ onChanged }: { onChanged?: () => void }) {
  const [ready, setReady] = useState<Ready[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  const load = useCallback(() => {
    fetch('/api/v1/admin/marketplace/listings/pending', { credentials: 'same-origin' })
      .then(async (r) => {
        if (r.status === 401 || r.status === 403) {
          setForbidden(true);
          return;
        }
        const j = await r.json();
        if (j.success) {
          setReady(j.readyToList || []);
          setPending(j.listings || []);
        }
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: done });
      load();
      onChanged?.();
    } catch (e) {
      setMsg({ ok: false, text: friendlyErrorMessage(e as Error) });
    }
  };

  if (forbidden) {
    return (
      <section className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-sm text-ink-muted" aria-labelledby="listing-pipeline">
        <h2 id="listing-pipeline" className="text-sm font-semibold text-ink dark:text-white">To list</h2>
        <p className="mt-1">You don&apos;t have access to this queue. Listing and publishing loans is done by the operations team.</p>
      </section>
    );
  }
  if (loaded && ready.length === 0 && pending.length === 0 && !msg) {
    return (
      <section className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-sm text-ink-muted" aria-labelledby="listing-pipeline">
        <h2 id="listing-pipeline" className="text-sm font-semibold text-ink dark:text-white">To list</h2>
        <p className="mt-1">Nothing is waiting to be listed or published.</p>
      </section>
    );
  }

  return (
    <section className="space-y-4" aria-labelledby="listing-pipeline">
      <h2 id="listing-pipeline" className="text-lg font-semibold text-ink dark:text-white">
        To list
      </h2>
      {msg && (
        <div className={`p-3 rounded-lg border text-sm ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {msg.text}
        </div>
      )}

      {ready.length > 0 && (
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-rule dark:divide-slate-800">
          <p className="px-4 py-3 text-sm font-semibold text-ink dark:text-white">Approved, not listed yet</p>
          {ready.map((r) => (
            <div key={r.loanRequestId} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <div className="font-semibold font-mono">{r.reference}</div>
                <div className="text-xs text-ink-muted">
                  {formatInr(Number(r.amountPaise) / 100)} · {r.tenureMonths} months · {r.purpose}
                </div>
              </div>
              {r.disclosureConsentGiven ? (
                <NoteActions
                  hint="You are the maker: check the loan and write why it can be listed. A different person publishes it."
                  actions={[
                    { label: 'Create listing', tone: 'primary', run: (note) => act(() => post('/api/v1/marketplace/listings', { loanRequestId: r.loanRequestId, notes: note }), 'Listing created. A checker publishes it next.') },
                  ]}
                />
              ) : (
                <span className="text-xs text-amber-800 dark:text-amber-300">
                  Waiting for the borrower to agree to share their identity with funding lenders
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {pending.length > 0 && (
        <div className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-rule dark:divide-slate-800">
          <p className="px-4 py-3 text-sm font-semibold text-ink dark:text-white">
            Listings waiting for review <span className="font-normal text-xs text-ink-muted">· Rates: {PRICING_POLICY_NOTICE}</span>
          </p>
          {pending.map((l) => (
            <div key={l.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-3 text-sm">
              <div>
                <div className="font-semibold">
                  Listing #{l.id} · {l.anonymizedBorrowerCode}
                </div>
                <div className="text-xs text-ink-muted">
                  {l.loanRequestReference} · {formatInr(Number(l.targetPrincipalPaise) / 100)} · {l.tenureMonths} months ·{' '}
                  {(l.interestRateBps / 100).toFixed(2)}% · {statusLabel(String(l.riskGrade).startsWith('GRADE_') ? l.riskGrade : `GRADE_${l.riskGrade}`)}
                </div>
                {l.makerNotes && l.makerNotes !== 'Staged for Maker review' && (
                  <div className="text-xs text-ink-muted mt-1">Maker note: {l.makerNotes}</div>
                )}
              </div>
              {/* Older listings carry an automatic creation note; they still need a real maker review. */}
              {l.makerUserId && l.makerNotes && l.makerNotes !== 'Staged for Maker review' ? (
                <NoteActions
                  hint="A maker recommended this listing. A different person publishes it."
                  actions={[
                    { label: 'Reject', tone: 'danger', run: (note) => act(() => post(`/api/v1/admin/marketplace/listings/${l.id}/review`, { action: 'DECIDE', decision: 'REJECT', notes: note, rejectionReason: note }), 'Listing rejected.') },
                    { label: 'Publish to lenders', tone: 'primary', run: (note) => act(() => post(`/api/v1/admin/marketplace/listings/${l.id}/review`, { action: 'DECIDE', decision: 'PUBLISH', notes: note }), 'Published. Lenders can now find and choose this loan.') },
                  ]}
                />
              ) : (
                <NoteActions
                  hint="Check the listing details. A different person (checker) publishes it."
                  actions={[
                    { label: 'Recommend decline', tone: 'danger', run: (note) => act(() => post(`/api/v1/admin/marketplace/listings/${l.id}/review`, { action: 'RECOMMEND', recommendation: 'DECLINE', notes: note }), 'Recommendation saved.') },
                    { label: 'Recommend publishing', tone: 'primary', run: (note) => act(() => post(`/api/v1/admin/marketplace/listings/${l.id}/review`, { action: 'RECOMMEND', recommendation: 'APPROVE', notes: note }), 'Recommendation saved. A checker publishes it next.') },
                  ]}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
