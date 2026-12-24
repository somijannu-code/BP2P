'use client';
import { apiError } from '@/lib/client/api-error';
import { useI18n } from '@/lib/i18n/client';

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
} from '@/components/lender/LenderComponents';
import {
  FileText,
  Download,
  Filter,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldAlert,
} from 'lucide-react';
import { friendlyErrorMessage } from '@/lib/ui/friendly-error';
import { humanizeCode, formatInr } from '@/lib/ui/format';
import { MonthlyStatements } from '@/components/lender/MonthlyStatements';
import { LenderStatementDownload } from '@/components/lender/LenderStatementDownload';

// Plain labels for the internal transaction codes (the CSV export keeps the codes).
const LABELS: Record<string, string> = {
  SIMULATED_REPAYMENT_ATTRIBUTION: 'Repayment received',
  ATTRIBUTED_SIMULATED: 'Sandbox',
  COMMITMENT_RECORDED: 'Commitment',
};
const label = (code: string) => LABELS[code] || humanizeCode(code);

export default function LenderTransactionsPage() {
  const { tp, tpv } = useI18n();
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [filterType, setFilterType] = useState<string>('ALL');

  const fetchLedgerRequest = React.useCallback(() => {
    Promise.all([
      fetch('/api/v1/lender/commitments', { credentials: 'same-origin' }).then((r) => r.json()),
      fetch('/api/v1/lender/investments', { credentials: 'same-origin' }).then((r) => r.json()),
    ])
      .then(([comData, invData]) => {
        if (!comData.success) throw apiError(comData, "Couldn't load commitments. Please try again.");
        if (!invData.success) throw apiError(invData, "Couldn't load investments. Please try again.");

        const txs: any[] = [];

        // Map camelCase LenderCommitmentRecord rows accurately
        (comData.commitments || []).forEach((c: any) => {
          const shortRef = c.commitmentUuid ? String(c.commitmentUuid).slice(0, 8) : c.id;
          txs.push({
            id: `TX-CMT-${c.id}`,
            type: 'COMMITMENT_RECORDED',
            description: tpv('Commitment #{ref} on Opportunity #{listing} ({borrower})', { ref: shortRef, listing: c.marketplaceListingId, borrower: c.anonymizedBorrowerCode || tp('Marketplace') }),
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
              description: tpv('Your share of repayments on loan {loan} (borrower {borrower}, sandbox)', { loan: inv.agreementNumber, borrower: inv.borrowerCode }),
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
  }, [tp, tpv]);
  const fetchLedger = () => {
    setLoading(true);
    setError(null);
    return fetchLedgerRequest();
  };

  useEffect(() => {
    fetchLedgerRequest();
  }, [fetchLedgerRequest]);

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
        title={tp('Statements')}
        description={tp('Every commitment you made and every repayment share credited to you, in date order.')}
        actions={
          <div className="flex items-center gap-2">
            <button type="button"
              onClick={handleDownloadCsv}
              disabled={filtered.length === 0}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 transition-colors shadow-2xs flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {tp("Export this list (CSV)")}
            </button>
          </div>
        }
      />

      <LenderStatementDownload />
      <MonthlyStatements />



      {error && <LenderErrorState title={tp('Couldn\'t load your statement')} message={error} onRetry={fetchLedger} />}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">{tp('Filter Transactions:')}</span>
          <div className="flex items-center gap-1">
            {['ALL', 'DEBITS', 'CREDITS'].map((f) => (
              <button type="button"
                key={f}
                onClick={() => setFilterType(f)}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
                  filterType === f
                    ? 'bg-[var(--bkc-primary)] text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <span className="text-xs text-slate-500">{filtered.length} {tp('entries')}</span>
      </div>

      {/* Transactions Table */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 bkc-skeleton rounded-xl" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <LenderEmptyState
          title={tp('No entries yet')}
          description={tp('Entries appear when you commit to a loan or receive a share of a repayment.')}
          actionText="Browse Marketplace"
          actionHref="/lender/marketplace"
          icon={<FileText className="w-6 h-6" />}
        />
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">{tp("Transaction ID & Description")}</th>
                  <th className="px-5 py-3.5">{tp('Type')}</th>
                  <th className="px-5 py-3.5">{tp("Date & Time")}</th>
                  <th className="px-5 py-3.5 text-right">{tp('Amount')}</th>
                  <th className="px-5 py-3.5 text-right">{tp('Status')}</th>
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
                      <div className="text-xs font-mono text-[var(--bkc-muted)] mt-0.5">{t.id}</div>
                    </td>
                    <td className="px-5 py-4">
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {label(t.type)}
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
                      {formatInr(Number(t.amountPaise) / 100)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {label(t.status)}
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
