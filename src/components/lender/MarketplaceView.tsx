'use client';

import React, { useState } from 'react';
import { useP2P } from '@/context/P2PContext';
import { BorrowerLoan } from '@/types';
import { Filter, Search, ShieldCheck, CheckCircle2, ChevronRight, Check } from 'lucide-react';
import confetti from 'canvas-confetti';

export default function MarketplaceView() {
  const { marketplaceLoans, fundLoan, wallet } = useP2P();
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedLoan, setSelectedLoan] = useState<BorrowerLoan | null>(null);
  const [fundAmount, setFundAmount] = useState<string>('5000');
  const [funding, setFunding] = useState(false);

  const filteredLoans = marketplaceLoans.filter((loan) => {
    const matchesGrade = selectedGrade === 'ALL' || loan.cibilGrade === selectedGrade;
    const matchesSearch =
      loan.borrowerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      loan.purpose.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesGrade && matchesSearch;
  });

  const handleFundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan) return;
    const amt = parseFloat(fundAmount);
    if (amt > 0) {
      setFunding(true);
      const ok = await fundLoan(selectedLoan.id, amt);
      if (ok) {
        confetti({ particleCount: 80, spread: 60, origin: { y: 0.6 } });
        setSelectedLoan(null);
      }
      setFunding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-slate-900 dark:text-white">P2P Borrower Marketplace</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Browse institutionally verified borrowers. Co-fund specific loans with target returns up to 14.5% p.a.
          </p>
        </div>

        {/* Search & CIBIL Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder="Search borrower or purpose..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-navy-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>

          <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
            {['ALL', 'A+', 'A', 'B', 'C'].map((g) => (
              <button
                key={g}
                onClick={() => setSelectedGrade(g)}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  selectedGrade === g
                    ? 'bg-white dark:bg-navy-900 text-brand-600 dark:text-brand-400 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {g === 'ALL' ? 'All Grades' : `Grade ${g}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Loan Marketplace Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredLoans.map((loan) => (
          <div
            key={loan.id}
            className="p-5 rounded-3xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 shadow-sm hover:border-brand-500/50 hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div>
              {/* Header: Name & Grade */}
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="font-extrabold text-slate-900 dark:text-white text-base">{loan.borrowerName}</h3>
                  <p className="text-xs text-slate-400">{loan.purpose}</p>
                </div>

                <div className="text-right">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-black ${
                      loan.cibilGrade === 'A+'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                        : loan.cibilGrade === 'A'
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-400'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400'
                    }`}
                  >
                    Grade {loan.cibilGrade}
                  </span>
                  <div className="text-[10px] text-slate-400 mt-0.5">CIBIL: {loan.cibilScore}</div>
                </div>
              </div>

              {/* Metrics Grid */}
              <div className="grid grid-cols-3 gap-2 py-3 border-y border-slate-100 dark:border-slate-800 text-xs mb-4">
                <div>
                  <span className="text-slate-400 block text-[10px]">Loan Amount</span>
                  <strong className="text-slate-900 dark:text-white font-black">
                    ₹{loan.loanAmount.toLocaleString('en-IN')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Interest Rate</span>
                  <strong className="text-brand-600 dark:text-brand-400 font-black">
                    {loan.interestRate}% p.a.
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Tenure</span>
                  <strong className="text-slate-900 dark:text-white font-black">{loan.tenureMonths} Months</strong>
                </div>
              </div>

              {/* Funding Progress Bar */}
              <div className="mb-4">
                <div className="flex justify-between text-[11px] font-semibold text-slate-500 mb-1">
                  <span>Funded: {loan.fundedPercent}%</span>
                  <span>₹{loan.fundedAmount.toLocaleString('en-IN')} / ₹{loan.loanAmount.toLocaleString('en-IN')}</span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-brand-500 to-emerald-400 rounded-full transition-all duration-500"
                    style={{ width: `${loan.fundedPercent}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Action */}
            <div className="pt-2">
              {loan.status === 'ACTIVE' ? (
                <div className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-emerald-600 dark:text-emerald-400 font-bold text-xs text-center flex items-center justify-center gap-1">
                  <Check className="w-4 h-4" /> 100% Fully Disbursed
                </div>
              ) : (
                <button
                  onClick={() => setSelectedLoan(loan)}
                  className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs shadow-md shadow-brand-500/20 flex items-center justify-center gap-1 transition-all active:scale-95"
                >
                  Fund This Loan
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Funding Modal */}
      {selectedLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">
              Co-Fund {selectedLoan.borrowerName}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              Purpose: <strong>{selectedLoan.purpose}</strong> • CIBIL Score: <strong>{selectedLoan.cibilScore}</strong> ({selectedLoan.cibilGrade})
            </p>

            <form onSubmit={handleFundSubmit} className="space-y-4">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Loan Amount:</span>
                  <span className="font-bold">₹{selectedLoan.loanAmount.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Remaining to Fund:</span>
                  <span className="font-bold text-brand-600 dark:text-brand-400">
                    ₹{(selectedLoan.loanAmount - selectedLoan.fundedAmount).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Interest Rate:</span>
                  <span className="font-bold">{selectedLoan.interestRate}% p.a.</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Your Funding Amount (₹)
                </label>
                <input
                  type="number"
                  min="500"
                  max={selectedLoan.loanAmount - selectedLoan.fundedAmount}
                  value={fundAmount}
                  onChange={(e) => setFundAmount(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Available Escrow:</span>
                <strong className="text-slate-900 dark:text-white">₹{wallet?.balance.toLocaleString('en-IN')}</strong>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedLoan(null)}
                  className="w-1/2 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(funding || (wallet && wallet.balance < parseFloat(fundAmount)))}
                  className="w-1/2 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-brand-500/20"
                >
                  {funding ? 'Funding...' : 'Confirm Funding'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
