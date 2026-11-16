'use client';

import React from 'react';
import { useP2P } from '@/context/P2PContext';
import { Download, FileText, X, CheckCircle2 } from 'lucide-react';

interface StatementModalProps {
  onClose: () => void;
}

export default function StatementModal({ onClose }: StatementModalProps) {
  const { user, wallet, transactions } = useP2P();

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl relative max-h-[90vh] overflow-y-auto">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Statement Header */}
        <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-5 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-xl text-slate-900 dark:text-white">LenDen<span className="text-brand-500">Club</span></span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400 border border-amber-300 dark:border-amber-800">
                SANDBOX SIMULATION STATEMENT
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Escrow Account Statement • ICICI Trusteeship (Sandbox Simulation Adapter)
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>Date: {new Date().toLocaleDateString('en-IN')}</div>
            <div>Statement Period: Last 30 Days (Demo)</div>
          </div>
        </div>

        {/* Account Details Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 text-xs mb-5 border border-slate-100 dark:border-slate-700">
          <div>
            <span className="text-slate-400 block text-[10px]">Lender Name</span>
            <strong className="text-slate-900 dark:text-white font-bold">{user?.name}</strong>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Lender ID</span>
            <strong className="text-slate-900 dark:text-white font-mono">{user?.lenderId}</strong>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">PAN / KYC</span>
            <strong className="text-slate-900 dark:text-white font-mono">
              {user?.pan ? `${user.pan.slice(0, 5)}****${user.pan.slice(-1)}` : 'ABCDE****F'} (Masked)
            </strong>
          </div>
          <div>
            <span className="text-slate-400 block text-[10px]">Escrow Balance</span>
            <strong className="text-brand-600 dark:text-brand-400 font-bold">
              ₹{wallet?.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </strong>
          </div>
        </div>

        {/* Transaction History Table */}
        <div className="mb-6">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider mb-2">
            Statement Ledger Entries
          </h4>
          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 dark:bg-slate-800/70 text-slate-500 text-[10px] font-bold uppercase">
                <tr>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Reference</th>
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="text-[11px]">
                    <td className="py-2 px-3 text-slate-500">{tx.timestamp.split(' ')[0]}</td>
                    <td className="py-2 px-3 font-mono text-slate-400">{tx.referenceId}</td>
                    <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">{tx.description}</td>
                    <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                      {tx.type === 'DEPOSIT' || tx.type === 'EMI_PAYOUT_RECEIVED' ? '+' : '-'}
                      {tx.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
            <CheckCircle2 className="w-4 h-4" />
            Digitally certified by LenDenClub Core Ledger
          </div>

          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100"
            >
              Close
            </button>
            <button
              onClick={handlePrint}
              className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs shadow-md shadow-brand-500/20 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Download / Print PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
