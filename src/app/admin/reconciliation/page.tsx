'use client';

import { SelectField } from '@/components/ui/SelectField';

// =============================================================================
// Escrow Reconciliation (Phase 65K) — operations screen over the Phase 65H reconciliation API.
//   Maker: import the bank statement (or, in sandbox only, generate it), run reconciliation, propose
//   how to resolve each exception. Checker: run, approve or return a proposal.
// Every decision needs typed notes; nothing is pre-filled. The server enforces roles, maker ≠ checker
// and which resolution is allowed for which exception.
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
import { formatInr, formatIndiaDate } from '@/lib/ui/format';

interface Account { id: string; label: string; accountType: string; accountNumberMasked: string; bankName: string }
interface Run {
  id: string; escrow_account_id: string; business_date: string; run_number: number; status: string;
  matched_count: number; exception_count: number; statement_lines: number; open_items: number; created_at: string;
}
interface Item {
  id: string; kind: string; direction: string; bank_reference: string | null; app_ref_type: string | null; app_ref_id: string | null;
  expected_paise: string | null; actual_paise: string | null; resolution_status: string; proposed_action: string | null;
  proposed_notes: string | null; resolved_notes: string | null;
  proposed_by_label?: string | null; resolved_by_label?: string | null;
}

type Kind = 'GENERATE' | 'IMPORT' | 'RUN' | 'PROPOSE' | 'APPROVE' | 'RETURN';
interface Pending { kind: Kind; item?: Item }

const MAKERS = ['OPERATIONS_MAKER', 'OPERATIONS', 'ADMIN'];
const CHECKERS = ['OPERATIONS_CHECKER', 'ADMIN'];
const rupees = (p: string | null) => (p === null || p === undefined ? '—' : formatInr(Number(BigInt(p)) / 100));

const KIND_TEXT: Record<string, string> = {
  MATCHED: 'Matched',
  AMOUNT_MISMATCH: 'Amount differs from the bank',
  MISSING_IN_BANK: 'Not on the bank statement',
  MISSING_IN_APP: 'On the bank statement but unknown to the platform',
  UNKNOWN_STATUS_IN_BANK: 'Transfer with unknown status — the bank processed it',
};
const ACTION_TEXT: Record<string, string> = {
  MARK_TRANSFER_SUCCESS: 'Mark transfer SUCCEEDED (bank statement shows it)',
  MARK_TRANSFER_FAILED: 'Mark transfer FAILED (not on any bank statement)',
  ACCEPT_WITH_EXPLANATION: 'Accept with a written explanation',
};

/** Resolutions the server allows for an item (mirrors EscrowReconService.assertActionFits). */
function allowedActions(it: Item): string[] {
  if (it.kind === 'UNKNOWN_STATUS_IN_BANK') return ['MARK_TRANSFER_SUCCESS'];
  if (it.kind === 'MISSING_IN_BANK' && it.app_ref_type === 'TRANSFER') return ['MARK_TRANSFER_FAILED', 'ACCEPT_WITH_EXPLANATION'];
  return ['ACCEPT_WITH_EXPLANATION'];
}

async function getJson(url: string) {
  const r = await fetch(url, { credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
  return j;
}

export default function AdminReconciliationPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [env, setEnv] = useState<'SANDBOX' | 'PRODUCTION'>('SANDBOX');
  const [role, setRole] = useState('');
  const [accountId, setAccountId] = useState('1');
  const [date, setDate] = useState('');
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [text, setText] = useState('');
  const [choice, setChoice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  // Accounts, environment and today's date (once).
  useEffect(() => {
    let cancelled = false;
    getJson('/api/v1/operations/reconciliation/accounts')
      .then((j) => {
        if (cancelled) return;
        setAccounts(j.accounts || []); setEnv(j.environment); setRole(j.viewerRole || ''); setDate((d) => d || j.today);
      })
      .catch((e) => { if (!cancelled) setError({ msg: e.message, forbidden: Boolean(e.forbidden) }); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Runs for the selected account (and the open run's items).
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    getJson(`/api/v1/operations/reconciliation/runs?escrowAccountId=${encodeURIComponent(accountId)}&limit=30`)
      .then((j) => { if (!cancelled) setRuns(j.runs || []); })
      .catch((e) => { if (!cancelled) setFlash({ ok: false, text: e.message }); });
    if (runId) {
      getJson(`/api/v1/operations/reconciliation/runs/${runId}`)
        .then((j) => { if (!cancelled) setItems(j.items || []); })
        .catch((e) => { if (!cancelled) setFlash({ ok: false, text: e.message }); });
    }
    return () => { cancelled = true; };
  }, [accountId, runId, version]);

  const isMaker = MAKERS.includes(role);
  const isChecker = CHECKERS.includes(role);
  const minLen = (k: Kind) => (k === 'PROPOSE' ? 10 : k === 'APPROVE' || k === 'RETURN' ? 5 : 0);

  const open = (kind: Kind, item?: Item) => {
    setText('');
    setChoice(item ? allowedActions(item)[0] : '');
    setPending({ kind, item });
  };

  const submit = async () => {
    if (!pending) return;
    const { kind, item } = pending;
    let url = '';
    let body: Record<string, unknown> = {};
    if (kind === 'GENERATE') { url = '/api/v1/operations/reconciliation/sandbox-statement'; body = { escrowAccountId: accountId, statementDate: date }; }
    if (kind === 'IMPORT') {
      let lines: unknown;
      try { lines = JSON.parse(text); } catch { setFlash({ ok: false, text: 'Statement is not valid JSON.' }); return; }
      if (!Array.isArray(lines) || lines.length === 0) { setFlash({ ok: false, text: 'Statement must be a non-empty JSON array of lines.' }); return; }
      url = '/api/v1/operations/reconciliation/statements'; body = { escrowAccountId: accountId, statementDate: date, lines };
    }
    if (kind === 'RUN') { url = '/api/v1/operations/reconciliation/runs'; body = { escrowAccountId: accountId, businessDate: date }; }
    if (kind === 'PROPOSE') { url = `/api/v1/operations/reconciliation/items/${item!.id}/propose`; body = { action: choice, notes: text.trim() }; }
    if (kind === 'APPROVE') { url = `/api/v1/operations/reconciliation/items/${item!.id}/approve`; body = { notes: text.trim() }; }
    if (kind === 'RETURN') { url = `/api/v1/operations/reconciliation/items/${item!.id}/reject`; body = { notes: text.trim() }; }
    setSubmitting(true);
    try {
      const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.success) {
        const extra = kind === 'GENERATE' || kind === 'IMPORT' ? ` (${j.linesInserted} new line(s), ${j.linesDuplicate} already imported)` : '';
        setFlash({ ok: true, text: `Done${extra}.` });
        if (kind === 'RUN' && j.run?.id) setRunId(String(j.run.id));
      } else {
        setFlash({ ok: false, text: `Refused (${j.code || res.status}): ${j.error || 'request failed'}` });
      }
      setPending(null);
      reload();
    } finally {
      setSubmitting(false);
    }
  };

  const account = accounts.find((a) => a.id === accountId);
  const grouped = items.reduce<Record<string, Item[]>>((acc, it) => { (acc[it.kind] = acc[it.kind] || []).push(it); return acc; }, {});
  const kindOrder = ['UNKNOWN_STATUS_IN_BANK', 'AMOUNT_MISMATCH', 'MISSING_IN_BANK', 'MISSING_IN_APP', 'MATCHED'];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Escrow Reconciliation"
        description="Match the escrow bank statement to every lender payment, payout, refund and repayment. Exceptions are resolved by a maker and an independent checker."
        breadcrumbs={[{ label: 'Escrow reconciliation' }]}
      />

      {flash && (
        <div role="status" className={`p-3 rounded-lg border text-xs ${flash.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>{flash.text}</div>
      )}

      {loading ? <AdminLoadingSkeleton /> : error ? (
        <AdminErrorState title="Couldn&apos;t load this screen" message={error.msg} forbidden={error.forbidden} onRetry={() => window.location.reload()} />
      ) : (
        <>
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-end gap-3 text-xs">
            <label className="space-y-1">
              <span className="block font-semibold">Escrow account</span>
              <SelectField size="sm" value={accountId} onChange={(e) => { setAccountId(e.target.value); setRunId(null); setItems([]); }} className="w-auto min-w-[240px]" aria-label="Escrow account">
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.label} — {a.accountNumberMasked}</option>)}
              </SelectField>
            </label>
            <label className="space-y-1">
              <span className="block font-semibold">Business date (IST)</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-h-[36px] rounded-xl border border-[var(--bkc-rule)] bg-[var(--bkc-surface)] px-3 py-1.5 text-xs text-[var(--bkc-ink)]" />
            </label>
            <div className="flex flex-wrap gap-2">
              {isMaker && env === 'SANDBOX' && (
                <button type="button" onClick={() => open('GENERATE')} className="px-3 py-1.5 rounded bg-slate-700 text-white font-semibold">Generate sandbox statement</button>
              )}
              {isMaker && <button type="button" onClick={() => open('IMPORT')} className="px-3 py-1.5 rounded bg-[var(--bkc-primary)] text-white font-semibold">Import bank statement</button>}
              {(isMaker || isChecker) && <button type="button" onClick={() => open('RUN')} className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold">Run reconciliation</button>}
            </div>
            {env === 'PRODUCTION' && <p className="w-full text-xs text-slate-500">Production: statements come from the bank only; the sandbox simulator is unavailable.</p>}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            {runs.length === 0 ? (
              <AdminEmptyState title="No reconciliation runs yet" description={`No runs yet for ${account?.label || 'this account'}. Import the day's statement, then run reconciliation.`} />
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500">
                  <tr><th className="px-4 py-2">Date / run</th><th className="px-4 py-2">Result</th><th className="px-4 py-2">Matched</th><th className="px-4 py-2">Exceptions</th><th className="px-4 py-2">Still open</th><th className="px-4 py-2">Statement lines</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {runs.map((r) => (
                    <tr key={r.id} className={runId === String(r.id) ? 'bg-indigo-50/60 dark:bg-indigo-950/30' : ''}>
                      <td className="px-4 py-2">
                        <button type="button" onClick={() => setRunId(String(r.id))} className="font-bold text-[var(--bkc-primary)] dark:text-indigo-300 hover:underline">{formatIndiaDate(r.business_date)} · run {r.run_number}</button>
                      </td>
                      <td className="px-4 py-2"><AdminStatusBadge status={r.status} /></td>
                      <td className="px-4 py-2">{r.matched_count}</td>
                      <td className="px-4 py-2">{r.exception_count}</td>
                      <td className={`px-4 py-2 font-semibold ${Number(r.open_items) > 0 ? 'text-rose-600' : ''}`}>{r.open_items}</td>
                      <td className="px-4 py-2">{r.statement_lines}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {runId && (
            <section className="space-y-4">
              {kindOrder.filter((k) => grouped[k]?.length).map((k) => (
                <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                  <h2 className="px-4 pt-3 text-sm font-bold">{KIND_TEXT[k] || k} ({grouped[k].length})</h2>
                  <table className="w-full text-left text-xs">
                    <thead className="text-xs text-slate-500">
                      <tr><th className="px-4 py-2">Bank reference</th><th className="px-4 py-2">Direction</th><th className="px-4 py-2">Platform record</th><th className="px-4 py-2 text-right">Expected</th><th className="px-4 py-2 text-right">Bank</th><th className="px-4 py-2">Resolution</th><th className="px-4 py-2 text-right">Actions</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {grouped[k].map((it) => (
                        <tr key={it.id}>
                          <td className="px-4 py-2 font-mono">{it.bank_reference || '—'}</td>
                          <td className="px-4 py-2">{it.direction}</td>
                          <td className="px-4 py-2">{it.app_ref_type ? `${it.app_ref_type} #${it.app_ref_id}` : '—'}</td>
                          <td className="px-4 py-2 text-right">{rupees(it.expected_paise)}</td>
                          <td className="px-4 py-2 text-right">{rupees(it.actual_paise)}</td>
                          <td className="px-4 py-2">
                            {it.resolution_status === 'NOT_REQUIRED' ? <span className="text-slate-400">—</span> : <AdminStatusBadge status={it.resolution_status} />}
                            {it.proposed_action && <div className="text-xs text-slate-500">{ACTION_TEXT[it.proposed_action] || it.proposed_action}</div>}
                            {it.proposed_notes && <div className="text-xs text-slate-500">“{it.proposed_notes}”{it.proposed_by_label && <> — {it.proposed_by_label}</>}</div>}
                            {it.resolved_notes && <div className="text-xs text-emerald-700">{it.resolved_by_label || 'Checker'}: “{it.resolved_notes}”</div>}
                          </td>
                          <td className="px-4 py-2 text-right space-x-2 whitespace-nowrap">
                            {it.resolution_status === 'OPEN' && isMaker && (
                              <button type="button" onClick={() => open('PROPOSE', it)} className="px-2.5 py-1 rounded bg-[var(--bkc-primary)] text-white font-semibold">Propose</button>
                            )}
                            {it.resolution_status === 'PROPOSED' && isChecker && (
                              <>
                                <button type="button" onClick={() => open('APPROVE', it)} className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold">Approve</button>
                                <button type="button" onClick={() => open('RETURN', it)} className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold">Return</button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </section>
          )}
        </>
      )}

      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="recon-dialog-title">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 text-xs">
            <h2 id="recon-dialog-title" className="text-sm font-bold">
              {{ GENERATE: 'Generate sandbox statement', IMPORT: 'Import bank statement', RUN: 'Run reconciliation', PROPOSE: 'Propose a resolution', APPROVE: 'Approve resolution (checker)', RETURN: 'Return to maker (checker)' }[pending.kind]}
            </h2>
            <p>{account?.label} — {account?.accountNumberMasked} • {date}</p>
            {pending.kind === 'GENERATE' && <p className="text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">Sandbox only: builds a simulated bank statement from this day&apos;s sandbox activity. Lines already imported are skipped.</p>}
            {pending.kind === 'IMPORT' && (
              <label className="block space-y-1">
                <span className="font-semibold">Statement lines (JSON array): refNumber, valueDate, narration, debitPaise, creditPaise, balancePaise</span>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} spellCheck={false}
                  className="w-full font-mono rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2" />
              </label>
            )}
            {pending.item && (
              <dl className="grid grid-cols-2 gap-y-1">
                <dt className="text-slate-500">Exception</dt><dd>{KIND_TEXT[pending.item.kind]}</dd>
                <dt className="text-slate-500">Bank reference</dt><dd className="font-mono">{pending.item.bank_reference || '—'}</dd>
                <dt className="text-slate-500">Expected / bank</dt><dd>{rupees(pending.item.expected_paise)} / {rupees(pending.item.actual_paise)}</dd>
                {pending.item.proposed_action && <><dt className="text-slate-500">Proposed</dt><dd>{ACTION_TEXT[pending.item.proposed_action]}</dd></>}
              </dl>
            )}
            {pending.kind === 'PROPOSE' && pending.item && (
              <fieldset className="space-y-1">
                <legend className="font-semibold mb-1">Resolution</legend>
                {allowedActions(pending.item).map((a) => (
                  <label key={a} className="flex items-center gap-2">
                    <input type="radio" name="recon-action" value={a} checked={choice === a} onChange={() => setChoice(a)} />{ACTION_TEXT[a]}
                  </label>
                ))}
              </fieldset>
            )}
            {minLen(pending.kind) > 0 && (
              <label className="block space-y-1">
                <span className="font-semibold">Your notes (at least {minLen(pending.kind)} characters) — what you checked</span>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2" />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPending(null)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700">Back</button>
              <button type="button" onClick={submit}
                disabled={submitting || (minLen(pending.kind) > 0 && text.trim().length < minLen(pending.kind)) || (pending.kind === 'IMPORT' && text.trim().length === 0)}
                className="px-3 py-1.5 rounded text-white font-semibold bg-[var(--bkc-primary)] hover:bg-[var(--bkc-primary-hover)] disabled:opacity-50">
                {submitting ? 'Working…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
