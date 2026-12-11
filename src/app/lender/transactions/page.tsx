'use client';

// =============================================================================
// Bankscart Lender Account Statements & Transaction Ledger Page
// Route: /lender/transactions
// Phase 20: Complete Lender Portal Modernization
// Shows immutable transactional ledger events: commitments & simulated repayments
// =============================================================================

import React, { useState, useEffect } from 'react';
import {
  LenderPageHeader,
  LenderEmptyState,
  LenderErrorState,
  ModelABanner,
} from '@/components/lender/LenderComponents';
import {
  FileText,
  Download,
  Filter,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldAlert,
} from 'lucide-react';
import { formatRupees } from '@/lib/utils';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';

export default function LenderTransactionsPage() {
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [filterType, setFilterType] = useState<string>('ALL');

  const fetchLedgerRequest = () => {
    Promise.all([
      fetch('/api/v1/lender/commitments', { credentials: 'same-origin' }).then((r) => r.json()),
      fetch('/api/v1/lender/investments', { credentials: 'same-origin' }).then((r) => r.json()),
    ])
      .then(([comData, invData]) => {
        if (!comData.success) throw new Error(comData.error || 'Failed to load commitments.');
        if (!invData.success) throw new Error(invData.error || 'Failed to load investments.');

        const txs: any[] = [];

        // Map camelCase LenderCommitmentRecord rows accurately
        (comData.commitments || []).forEach((c: any) => {
          const shortRef = c.commitmentUuid ? String(c.commitmentUuid).slice(0, 8) : c.id;
          txs.push({
            id: `TX-CMT-${c.id}`,
            type: 'COMMITMENT_RECORDED',
            description: `Commitment #${shortRef} on Opportunity #${c.marketplaceListingId} (${c.anonymizedBorrowerCode || 'Marketplace'})`,
            amountPaise: String(c.commitmentAmountPaise || '0'),
            isDebit: true,
            status: c.status || 'PENDING_CONFIRMATION',
            date: c.committedAt || c.createdAt,
          });
        });

        // Map recovery attributions on active participations
        (invData.investments || []).forEach((inv: any) => {
          const recPrin = BigInt(inv.principalRecoveredPaise || 0);
          const recInt = BigInt(inv.interestEarnedPaise || 0);
          if (recPrin > 0n || recInt > 0n) {
            txs.push({
              id: `TX-REC-${inv.id}`,
              type: 'SIMULATED_REPAYMENT_ATTRIBUTION',
              description: `Pro-Rata Simulated Recovery on Agreement #${inv.agreementNumber} (${inv.borrowerCode})`,
              amountPaise: (recPrin + recInt).toString(),
              isDebit: false,
              status: 'ATTRIBUTED_SIMULATED',
              date: inv.participationDate,
            });
          }
        });

        txs.sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());
        setTransactions(txs);
      })
      .catch((err) => {
        setError(friendlyErrorMessage(err));
      })
      .finally(() => {
        setLoading(false);
      });
  };
  const fetchLedger = () => {
    setLoading(true);
    setError(null);
    return fetchLedgerRequest();
  };

  useEffect(() => {
    fetchLedgerRequest();
  }, []);

  const filtered = transactions.filter((t) => {
    if (filterType === 'ALL') return true;
    if (filterType === 'DEBITS') return t.isDebit;
    if (filterType === 'CREDITS') return !t.isDebit;
    return true;
  });

  const handleDownloadCsv = () => {
    const header = ['Transaction ID', 'Type', 'Description', 'Direction', 'Amount (INR)', 'Status', 'Timestamp'];
    const rows = filtered.map((t) => [
      t.id,
      t.type,
      `"${String(t.description).replace(/"/g, '""')}"`,
      t.isDebit ? 'OUTFLOW_COMMITMENT' : 'INFLOW_SIMULATED',
      (Number(t.amountPaise) / 100).toFixed(2),
      t.status,
      t.date || '',
    ]);
    const csvContent = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `bankscart-lender-statement-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <LenderPageHeader
        title="Statements & Transaction Ledger"
        description="Audit ledger of explicit commitments and simulated pro-rata repayment attributions."
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={handleDownloadCsv}
              disabled={filtered.length === 0}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Statement (CSV)
            </button>
          </div>
        }
        breadcrumbs={[{ label: 'Statements & Ledger' }]}
      />

      {/* Simulator disclaimer */}
      <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900 bg-amber-50/80 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold uppercase tracking-wider text-[11px] text-amber-800 dark:text-amber-300">
            [SANDBOX TRANSACTION SIMULATOR — NO REAL MONEY MOVEMENT]
          </p>
          <p className="leading-relaxed">
            All ledger entries displayed reflect sandbox commitments and simulated repayment attributions. No actual currency was debited from your personal bank account or settled via platform escrow.
          </p>
        </div>
      </div>

      <ModelABanner />

      {error && <LenderErrorState title="Failed to load ledger" message={error} onRetry={fetchLedger} />}

      {/* Filter Bar */}
      <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Filter Transactions:</span>
          <div className="flex items-center gap-1">
            {['ALL', 'DEBITS', 'CREDITS'].map((f) => (
              <button
                key={f}
                onClick={() => setFilterType(f)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                  filterType === f
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <span className="text-xs text-slate-500">{filtered.length} entries</span>
      </div>

      {/* Transactions Table */}
      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 bg-slate-200 dark:bg-slate-800 rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <LenderEmptyState
          title="No transaction ledger entries"
          description="Entries appear here when you confirm marketplace loan commitments or receive simulated repayment installment attributions."
          actionText="Browse Marketplace"
          actionHref="/lender/marketplace"
          icon={<FileText className="w-6 h-6" />}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase font-bold text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Transaction ID & Description</th>
                  <th className="px-5 py-3.5">Type</th>
                  <th className="px-5 py-3.5">Date & Time</th>
                  <th className="px-5 py-3.5 text-right">Amount</th>
                  <th className="px-5 py-3.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-4">
                      <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        {t.isDebit ? (
                          <div className="p-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </div>
                        ) : (
                          <div className="p-1 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600">
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          </div>
                        )}
                        <span>{t.description}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">{t.id}</div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {t.type.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-slate-500">
                      {t.date ? new Date(t.date).toLocaleString() : 'N/A'}
                    </td>
                    <td
                      className={`px-5 py-4 text-right font-bold text-sm ${
                        t.isDebit ? 'text-slate-900 dark:text-white' : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {t.isDebit ? '-' : '+'}
                      {formatRupees(Number(t.amountPaise) / 100)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {t.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
