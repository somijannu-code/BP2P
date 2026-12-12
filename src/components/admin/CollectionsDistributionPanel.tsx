'use client';
// Phase 70: borrower repayments waiting to be paid out to each lender. The checker pays them out
// (sandbox escrow). The daily T+1 job does the same automatically; this is the manual control.
import React, { useCallback, useEffect, useState } from 'react';
import { getAdminCsrfHeaders } from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode } from '@/lib/ui/format';

type Collection = {
  id: string;
  agreement_number: string | null;
  installment_id: string;
  amount_paise: string;
  status: string;
  received_on: string | null;
  must_clear_by: string | null;
  payouts_total: number;
  payouts_paid: number;
};

const DISTRIBUTE_ROLES = ['OPERATIONS_CHECKER', 'ADMIN'];

export function CollectionsDistributionPanel() {
  const [rows, setRows] = useState<Collection[]>([]);
  const [role, setRole] = useState('');
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    fetch('/api/v1/operations/collections', { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) {
          setHidden(true);
          return;
        }
        const j = await r.json();
        setRows(j.collections || []);
        setRole(String(j.viewerRole || ''));
        setHidden(false);
      })
      .catch(() => setHidden(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const distribute = async (id: string) => {
    setBusy(id);
    setMsg(null);
    try {
      const res = await fetch(`/api/v1/operations/collections/${id}/distribute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAdminCsrfHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.success === false) throw new Error(j.error || `HTTP ${res.status}`);
      const s = j.summary || {};
      setMsg({
        ok: !(s.failed || s.unknown || s.missingBank),
        text: s.failed || s.unknown || s.missingBank
          ? `Some payouts did not go through (failed ${s.failed || 0}, unknown ${s.unknown || 0}, lender bank not verified ${s.missingBank || 0}). Check them today.`
          : 'Paid out to the lenders.',
      });
    } catch (e) {
      setMsg({ ok: false, text: friendlyErrorMessage(e as Error) });
    } finally {
      setBusy(null);
      load();
    }
  };

  if (hidden) return null;
  const canDistribute = DISTRIBUTE_ROLES.includes(role);

  return (
    <section className="rounded-xl border border-rule dark:border-slate-800 bg-white dark:bg-slate-900" aria-labelledby="collections-heading">
      <div className="px-4 py-3 border-b border-rule dark:border-slate-800">
        <h2 id="collections-heading" className="text-sm font-semibold text-ink dark:text-white">Repayments to pay out to lenders</h2>
        <p className="text-xs text-ink-muted">
          Each borrower repayment must reach its lenders by the next working day.
          {canDistribute ? '' : ' An operations checker pays them out.'}
        </p>
      </div>
      {msg && (
        <div className={`mx-4 mt-3 p-2.5 rounded-lg border text-xs ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
          {msg.text}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="px-4 py-4 text-sm text-ink-muted">Nothing waiting. Every repayment received has been paid out.</p>
      ) : (
        <ul className="divide-y divide-rule dark:divide-slate-800">
          {rows.map((c) => (
            <li key={c.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
              <div>
                <div className="font-semibold">
                  {formatRupees(Number(c.amount_paise) / 100)} · {c.agreement_number || `Agreement #${c.installment_id}`}
                </div>
                <div className="text-xs text-ink-muted">
                  Received {c.received_on || '—'} · pay out by {c.must_clear_by || '—'} · {humanizeCode(c.status)} · {c.payouts_paid}/{c.payouts_total} lenders paid
                </div>
              </div>
              {canDistribute && (
                <button
                  type="button"
                  disabled={busy === c.id}
                  onClick={() => distribute(c.id)}
                  className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {busy === c.id ? 'Paying out…' : 'Pay out to lenders'}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
