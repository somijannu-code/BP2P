'use client';

import React from 'react';
import { useP2P } from '@/context/P2PContext';
import { Download, FileText, CheckCircle2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { MoneyDisplay } from '@/components/ui/MoneyDisplay';
import { formatRupees } from '@/lib/utils';

interface StatementModalProps {
  onClose: () => void;
}

export default function StatementModal({ onClose }: StatementModalProps) {
  const { user, wallet, transactions } = useP2P();

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title="Escrow Account Statement"
      description="Trustee-Supervised Escrow Account • ICICI Trusteeship Simulation Adapter"
      maxWidth="3xl"
      footer={
        <>
          <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
            <CheckCircle2 className="w-4 h-4" />
            <span>Digitally certified by Apache Fineract GL</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="brand"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={handlePrint}
            >
              Export Statement
            </Button>
          </div>
        </>
      }
    >
      <div className="space-y-4">
        {/* Statement Header Card */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B0F19]/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-slate-100">
                LenDen<span className="text-brand-600 dark:text-brand-400">Club</span> P2P
              </span>
              <Badge variant="warning" size="sm" dot>
                Sandbox Ledger
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Statement Period: Last 30 Days • Core Banking Ref: FIN-GL-2026
            </p>
          </div>
          <div className="text-left sm:text-right text-[11px] text-slate-500 dark:text-slate-400">
            <div>Generated: {new Date().toLocaleDateString('en-IN')}</div>
            <div>Status: <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Reconciled</span></div>
          </div>
        </div>

        {/* Participant & Escrow Balance Tile */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-xs">
          <div>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] uppercase font-semibold">Account Holder</span>
            <strong className="text-slate-900 dark:text-slate-100 font-semibold">{user?.name}</strong>
          </div>
          <div>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] uppercase font-semibold">Participant ID</span>
            <strong className="text-slate-900 dark:text-slate-100 font-mono font-medium">{user?.lenderId || user?.borrowerId || 'USR-1001'}</strong>
          </div>
          <div>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] uppercase font-semibold">Masked PAN</span>
            <strong className="text-slate-900 dark:text-slate-100 font-mono font-medium">
              {user?.pan ? `${user.pan.slice(0, 5)}****${user.pan.slice(-1)}` : 'ABCDE****F'}
            </strong>
          </div>
          <div>
            <span className="text-slate-400 dark:text-slate-500 block text-[10px] uppercase font-semibold">Escrow Balance</span>
            <MoneyDisplay rupees={wallet?.balance || 0} size="sm" variant="success" />
          </div>
        </div>

        {/* Transaction Ledger Table */}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
            Ledger Transaction Entries
          </h4>
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#0B0F19]/60 text-slate-500 dark:text-slate-400 text-[10px] font-semibold uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Reference ID</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-slate-500 dark:text-slate-400">
                      No ledger transactions recorded in this period.
                    </td>
                  </tr>
                ) : (
                  transactions.map((tx) => {
                    const isPositive = tx.type === 'DEPOSIT' || tx.type === 'EMI_PAYOUT_RECEIVED';
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">{tx.timestamp.split(' ')[0]}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-400 text-[11px] whitespace-nowrap">{tx.referenceId}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">{tx.description}</td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap">
                          <span className={isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-800 dark:text-slate-200'}>
                            {isPositive ? '+' : '-'}₹{formatRupees(tx.amount, true)}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}
