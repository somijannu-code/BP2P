'use client';

import React, { useState } from 'react';
import { useP2P } from '@/context/P2PContext';
import { Wallet, TrendingUp, ArrowUpRight, ArrowDownLeft, ShieldCheck, Zap, Layers, RefreshCw, ChevronRight } from 'lucide-react';
import confetti from 'canvas-confetti';

interface LenderDashboardProps {
  onNavigateTab: (tab: string) => void;
}

export default function LenderDashboard({ onNavigateTab }: LenderDashboardProps) {
  const { wallet, user, fmppInvestments, transactions, simulateMonthlyCycle, addMoney, withdrawMoney } = useP2P();
  const [showAddMoney, setShowAddMoney] = useState(false);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [amountInput, setAmountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI / QR Code');
  const [simulating, setSimulating] = useState(false);

  const handleSimulate = async () => {
    setSimulating(true);
    await simulateMonthlyCycle();
    confetti({ particleCount: 70, spread: 60, origin: { y: 0.7 } });
    setSimulating(false);
  };

  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountInput);
    if (amt > 0) {
      const ok = await addMoney(amt, paymentMethod);
      if (ok) {
        setShowAddMoney(false);
        setAmountInput('');
      }
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(amountInput);
    if (amt > 0) {
      const ok = await withdrawMoney(amt);
      if (ok) {
        setShowWithdraw(false);
        setAmountInput('');
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Welcome & Trust Seal Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-gradient-to-r from-slate-900 via-navy-900 to-slate-900 text-white p-6 rounded-3xl border border-slate-800 shadow-xl relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-brand-400">Investor Portfolio</span>
            <span className="text-slate-500">•</span>
            <span className="text-xs text-slate-300">Lender ID: {user?.lenderId}</span>
          </div>
          <h1 className="text-2xl font-black tracking-tight">Welcome, {user?.name}</h1>
          <p className="text-xs text-slate-400 mt-1 max-w-xl">
            Your P2P lending portfolio is held in an institutional escrow account operated by <strong>ICICI Trustee Services Limited</strong> under RBI Non-Banking Financial Company (NBFC-P2P) guidelines.
          </p>
        </div>

        <div className="relative z-10 flex flex-wrap sm:flex-col items-start sm:items-end gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center gap-1.5 text-emerald-400 font-semibold">
            <ShieldCheck className="w-4 h-4" />
            Escrow Trustee Verified
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/80 border border-slate-700/80 flex items-center gap-1.5 text-slate-300 font-medium">
            <span className="w-2 h-2 rounded-full bg-brand-400 animate-pulse"></span>
            Fineract GL Synced
          </div>
        </div>
      </div>

      {/* Escrow Balance & Metrics Grid */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Available Escrow Balance */}
        <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Available in Escrow</span>
            <Wallet className="w-5 h-5 text-brand-500" />
          </div>
          <div className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">
            ₹{wallet?.balance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Ready to deploy into FMPP or direct loans</p>

          <div className="grid grid-cols-2 gap-2 mt-5">
            <button
              onClick={() => setShowAddMoney(true)}
              className="py-2.5 px-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs shadow-md shadow-brand-500/20 flex items-center justify-center gap-1 transition-all active:scale-95"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              Add Money
            </button>
            <button
              onClick={() => setShowWithdraw(true)}
              className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-1 transition-all active:scale-95"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Withdraw
            </button>
          </div>
        </div>

        {/* Locked Principal (Deployed Capital) */}
        <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Active Deployed Capital</span>
            <Layers className="w-5 h-5 text-blue-500" />
          </div>
          <div className="text-3xl font-black text-slate-900 dark:text-white tracking-tight">
            ₹{wallet?.lockedPrincipal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Spread across {fmppInvestments.reduce((acc, curr) => acc + curr.totalSlices, 0)} fractional micro-loans
          </p>
          <div className="mt-6 flex items-center gap-2">
            <span className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 bg-brand-50 dark:bg-brand-950 px-2 py-0.5 rounded-md">
              0.00% Default Rate
            </span>
          </div>
        </div>

        {/* Total Returns Earned */}
        <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Total Interest Earned</span>
            <TrendingUp className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="text-3xl font-black text-emerald-600 dark:text-emerald-400 tracking-tight">
            ₹{wallet?.returnsEarned.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Directly credited to escrow balance</p>
          <div className="mt-6">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Monthly auto-compounding active</span>
          </div>
        </div>

        {/* Net Portfolio IRR */}
        <div className="bg-gradient-to-br from-brand-600 to-emerald-700 p-6 rounded-3xl text-white shadow-lg shadow-brand-500/20">
          <div className="flex items-center justify-between text-brand-100 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">Net Realized IRR</span>
            <Zap className="w-5 h-5 text-amber-300" />
          </div>
          <div className="text-3xl font-black tracking-tight">{wallet?.netIrr}%</div>
          <p className="text-[11px] text-brand-100 mt-1">Annualized post-tax returns</p>
          <div className="mt-6">
            <span className="text-[11px] font-bold bg-white/20 px-2.5 py-1 rounded-full">
              Target: 11.5% - 15.2%
            </span>
          </div>
        </div>
      </div>

      {/* LIVE SIMULATION BANNER: Borrower Monthly EMI Pass-Through */}
      <div className="p-6 rounded-3xl bg-gradient-to-r from-amber-50 via-amber-100/50 to-orange-50 dark:from-amber-950/40 dark:via-orange-950/20 dark:to-amber-950/30 border border-amber-200 dark:border-amber-900/60 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping"></span>
            <h3 className="text-base font-extrabold text-amber-950 dark:text-amber-300">
              Live Cash-Flow Engine: Simulate Monthly Borrower EMI Payout
            </h3>
          </div>
          <p className="text-xs text-amber-900/80 dark:text-amber-200/80 mt-1 max-w-2xl">
            Trigger a real monthly repayment cycle across all active borrower loans. Watch interest and recovered principal credit your Escrow Wallet instantly, backed by double-entry ledger entries.
          </p>
        </div>

        <button
          onClick={handleSimulate}
          disabled={simulating}
          className="whitespace-nowrap px-5 py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-xs shadow-md shadow-amber-600/30 flex items-center justify-center gap-2 transition-all active:scale-95 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${simulating ? 'animate-spin' : ''}`} />
          {simulating ? 'Calculating Cashflows...' : 'Simulate Monthly EMI Payout'}
        </button>
      </div>

      {/* FMPP Showcase & Direct Marketplace Quick Links */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* FMPP Card */}
        <div
          onClick={() => onNavigateTab('fmpp')}
          className="cursor-pointer group p-6 rounded-3xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 hover:border-brand-500 transition-all shadow-sm hover:shadow-md"
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400 font-extrabold text-xs">
                RECOMMENDED
              </span>
              <span className="text-xs font-bold text-slate-500">Auto-Diversified</span>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-brand-500 group-hover:translate-x-1 transition-all" />
          </div>

          <h3 className="text-lg font-black text-slate-900 dark:text-white">
            Fractional Marginal Peer Pool (FMPP)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
            LenDenClub&apos;s proprietary auto-allocation plan that slices your capital into ₹200 micro-shares across 250+ borrowers to eliminate single-borrower risk.
          </p>

          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <span className="text-slate-400">Target IRR:</span>{' '}
              <strong className="text-brand-600 dark:text-brand-400 font-extrabold text-sm">Up to 15.2%</strong>
            </div>
            <div>
              <span className="text-slate-400">Min. Deposit:</span>{' '}
              <strong className="text-slate-800 dark:text-slate-200">₹500</strong>
            </div>
          </div>
        </div>

        {/* Direct Marketplace Card */}
        <div
          onClick={() => onNavigateTab('marketplace')}
          className="cursor-pointer group p-6 rounded-3xl bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-800 hover:border-brand-500 transition-all shadow-sm hover:shadow-md"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-400 font-extrabold text-xs">
              MANUAL SELECTION
            </span>
            <ChevronRight className="w-5 h-5 text-slate-400 group-hover:text-brand-500 group-hover:translate-x-1 transition-all" />
          </div>

          <h3 className="text-lg font-black text-slate-900 dark:text-white">
            P2P Borrower Marketplace
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 mb-4">
            Manually browse and filter institutional borrowers graded by CIBIL credit score (A+ to D), purpose, and risk score. Co-fund specific loans directly.
          </p>

          <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800 text-xs">
            <div>
              <span className="text-slate-400">CIBIL Range:</span>{' '}
              <strong className="text-blue-600 dark:text-blue-400 font-extrabold text-sm">690 – 810</strong>
            </div>
            <div>
              <span className="text-slate-400">Tenure:</span>{' '}
              <strong className="text-slate-800 dark:text-slate-200">6 to 24 Months</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Ledger Transactions */}
      <div className="bg-white dark:bg-navy-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <h3 className="text-base font-extrabold text-slate-900 dark:text-white mb-4">
          Escrow Account Activity & Ledger
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-400 font-semibold uppercase tracking-wider">
                <th className="pb-3">Type</th>
                <th className="pb-3">Reference</th>
                <th className="pb-3">Description</th>
                <th className="pb-3">Timestamp</th>
                <th className="pb-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.slice(0, 5).map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                        tx.type === 'DEPOSIT' || tx.type === 'EMI_PAYOUT_RECEIVED'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {tx.type}
                    </span>
                  </td>
                  <td className="py-3 font-mono text-slate-500 text-[11px]">{tx.referenceId}</td>
                  <td className="py-3 font-medium text-slate-800 dark:text-slate-200">{tx.description}</td>
                  <td className="py-3 text-slate-400">{tx.timestamp}</td>
                  <td className="py-3 text-right font-bold text-slate-900 dark:text-white">
                    {tx.type === 'DEPOSIT' || tx.type === 'EMI_PAYOUT_RECEIVED' ? '+' : '-'}₹
                    {tx.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Money Modal */}
      {showAddMoney && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">Add Money to Escrow</h3>
            <p className="text-xs text-slate-500 mb-4">
              Funds will be deposited into your ICICI Trustee Escrow Account.
            </p>

            <form onSubmit={handleDepositSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Amount (₹)
                </label>
                <input
                  type="number"
                  min="100"
                  placeholder="e.g. 50000"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option>UPI / QR Code (Google Pay, PhonePe, Paytm)</option>
                  <option>NetBanking (Instant IMPS Settlement)</option>
                  <option>NEFT / RTGS Institutional Transfer</option>
                </select>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddMoney(false)}
                  className="w-1/2 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-3 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-bold text-xs shadow-md shadow-brand-500/20"
                >
                  Proceed to Deposit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Withdraw Modal */}
      {showWithdraw && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-navy-900 rounded-3xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl">
            <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">Withdraw Escrow Balance</h3>
            <p className="text-xs text-slate-500 mb-4">
              Funds will be sent via instant IMPS to verified bank ({user?.bankAccount}).
            </p>

            <form onSubmit={handleWithdrawSubmit} className="space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  Amount (Max: ₹{wallet?.balance.toLocaleString('en-IN')})
                </label>
                <input
                  type="number"
                  min="100"
                  max={wallet?.balance}
                  placeholder="e.g. 25000"
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-bold text-lg focus:outline-none focus:ring-2 focus:ring-brand-500"
                  required
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWithdraw(false)}
                  className="w-1/2 py-3 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="w-1/2 py-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs shadow-md"
                >
                  Withdraw Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
