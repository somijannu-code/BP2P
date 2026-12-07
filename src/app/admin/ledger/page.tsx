'use client';

// =============================================================================
// Ledger & Escrow Controls (Phase 65K) — read-only trial balance, escrow positions and the automatic
// controls that tie the general ledger to the escrow records. Checkers, admin, compliance and audit.
// =============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { AdminPageHeader, AdminErrorState, AdminLoadingSkeleton } from '@/components/admin/AdminComponents';
import { formatRupees } from '@/lib/utils';

interface TbRow { accountCode: string; accountName: string; accountType: string; totalDebitsPaise: string; totalCreditsPaise: string; netBalancePaise: string }
interface Control { code: string; passed: boolean; detail: Record<string, unknown> }
interface Report {
  trialBalance: { isBalanced: boolean; totalDebitsPaise: string; totalCreditsPaise: string; rows: TbRow[] };
  escrowPositions: Record<string, string>;
  controls: Control[];
  allControlsPassed: boolean;
}

const rupees = (paise: string | undefined) => formatRupees(Number(BigInt(paise || '0')) / 100);

const CONTROL_TEXT: Record<string, string> = {
  GL_BALANCED: 'Total debits equal total credits across the whole ledger',
  LENDER_PAYABLE_MATCHES_FUNDS_HELD: "Amount owed to lenders (2001) equals lender payments currently held in the Lenders' Escrow",
  ESCROW_1_MATCHES_OBLIGATIONS: "Lenders' Escrow balance (1001) equals what is owed: lenders (2001) + fee withheld (2003)",
  COLLECTIONS_PAYABLE_MATCHES_UNPAID_SHARES: "Repayments owed to lenders (2010) equal lender shares not yet paid out",
  ESCROW_2_MATCHES_OBLIGATIONS: "Borrowers' Escrow balance (1002) equals repayments owed to lenders (2010)",
  NO_MISSING_POSTINGS: 'Every pay-in, refund, disbursement, repayment and payout has its ledger entry',
};

const POSITION_TEXT: Record<string, string> = {
  escrow1Paise: "Lenders' Escrow (1001)",
  lenderPayablePaise: 'Owed to lenders — unallocated (2001)',
  feeWithheldPaise: 'Borrower fee withheld (2003)',
  escrow2Paise: "Borrowers' Escrow (1002)",
  collectionsPayablePaise: 'Owed to lenders — repayments (2010)',
};

export default function AdminLedgerPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<{ msg: string; forbidden?: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/operations/ledger/trial-balance', { credentials: 'same-origin' })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok || !j.success) throw { message: j.error || `HTTP ${r.status}`, forbidden: r.status === 403 || r.status === 401 };
        if (!cancelled) { setReport(j); setError(null); }
      })
      .catch((e) => { if (!cancelled) setError({ msg: e.message, forbidden: Boolean(e.forbidden) }); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [version]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Ledger & Escrow Controls"
        description="Trial balance of the general ledger and automatic checks that the books agree with the escrow records. Read-only."
        breadcrumbs={[{ label: 'Ledger & Escrow Controls' }]}
      />

      {loading ? (
        <AdminLoadingSkeleton />
      ) : error ? (
        <AdminErrorState title="Ledger Restricted" message={error.msg} forbidden={error.forbidden} onRetry={reload} />
      ) : report && (
        <>
          <div role="status" className={`p-3 rounded-lg border text-xs font-semibold ${report.allControlsPassed ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
            {report.allControlsPassed ? 'All ledger controls pass.' : 'One or more ledger controls FAILED — investigate before any money moves.'}
            <button type="button" onClick={reload} className="ml-3 underline font-normal">Refresh</button>
          </div>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
            <h2 className="text-sm font-bold">Controls</h2>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {report.controls.map((c) => (
                <li key={c.code} className="py-2 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{CONTROL_TEXT[c.code] || c.code}</div>
                    <div className="text-[11px] text-slate-500 font-mono">{Object.entries(c.detail || {}).map(([k, v]) => `${k}: ${String(v)}`).join(' • ')}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${c.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>{c.passed ? 'PASS' : 'FAIL'}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {Object.entries(report.escrowPositions || {}).map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <div className="text-[11px] text-slate-500">{POSITION_TEXT[k] || k}</div>
                <div className="text-sm font-bold">{rupees(v)}</div>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="text-left px-4 pt-3 text-sm font-bold">
                Trial balance {report.trialBalance.isBalanced ? '— balanced' : '— NOT BALANCED'}
              </caption>
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2">Account</th><th className="px-4 py-2">Type</th>
                  <th className="px-4 py-2 text-right">Debits</th><th className="px-4 py-2 text-right">Credits</th><th className="px-4 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {report.trialBalance.rows.map((r) => (
                  <tr key={r.accountCode}>
                    <td className="px-4 py-2"><span className="font-mono">{r.accountCode}</span> {r.accountName}</td>
                    <td className="px-4 py-2">{r.accountType}</td>
                    <td className="px-4 py-2 text-right">{rupees(r.totalDebitsPaise)}</td>
                    <td className="px-4 py-2 text-right">{rupees(r.totalCreditsPaise)}</td>
                    <td className="px-4 py-2 text-right font-semibold">{rupees(r.netBalancePaise)}</td>
                  </tr>
                ))}
                <tr className="font-bold bg-slate-50 dark:bg-slate-800/60">
                  <td className="px-4 py-2" colSpan={2}>Total</td>
                  <td className="px-4 py-2 text-right">{rupees(report.trialBalance.totalDebitsPaise)}</td>
                  <td className="px-4 py-2 text-right">{rupees(report.trialBalance.totalCreditsPaise)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
